import type { VoicePreference } from "@huginnjs/shared";

import { CONSTANTS, GatewayCode, VoiceOperations } from "@huginnjs/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { audioTrack, createVoiceSession, installVoiceEnvironment } from "./voice-test-utils";

let session: ReturnType<typeof createVoiceSession>;

beforeEach(() => {
   installVoiceEnvironment();
   session = createVoiceSession();
});

afterEach(() => {
   session.voice.signaling.close();
   vi.useRealTimers();
   vi.unstubAllGlobals();
});

describe("voice channel management", () => {
   it("uses the gateway token to join the requested channel", async () => {
      const { server, manager } = session;

      await manager.connectVoice("guild", "channel");

      expect(server.messages.find((message) => message.op === VoiceOperations.IDENTIFY)).toMatchObject({
         d: { token: "voice-token", channelId: "channel", guildId: "guild" },
      });
      expect(manager.voiceState.gatewayVoiceState).toMatchObject({ channelId: "channel", guildId: "guild" });
   });

   it.each(["missing", "delayed", "already rotated"])("handles a rejected resume when the replacement token is %s", async (replacement) => {
      vi.useFakeTimers();
      const { gateway, manager, server, voice } = session;
      await manager.connectVoice(null, "channel");

      vi.spyOn(gateway, "updateVoiceState").mockImplementation(async (flags, channelId, guildId) => {
         gateway.emit("voice_state_update", { ...flags, channelId, guildId, userId: gateway.user.id, sessionId: gateway.sessionId });
      });
      vi.spyOn(server, "respond").mockImplementationOnce((socket) => {
         if (replacement === "already rotated") gateway.emit("voice_server_update", { token: "replacement" });
         socket.close(GatewayCode.AUTHENTICATION_FAILED);
      });

      server.socket.close(1006);
      await vi.advanceTimersByTimeAsync(4000);
      if (replacement === "delayed") {
         gateway.emit("voice_server_update", { token: "voice-token" });
         await vi.advanceTimersByTimeAsync(100);
         gateway.emit("voice_server_update", { token: "replacement" });
      }
      await vi.advanceTimersByTimeAsync(CONSTANTS.VOICE_TOKEN_TIMEOUT_MS);

      const resumes = server.messages.filter((message) => message.op === VoiceOperations.RESUME);
      expect(resumes.map((message) => message.d.token)).toEqual(replacement === "missing" ? ["voice-token"] : ["voice-token", "replacement"]);
      expect(voice.status).toBe(replacement === "missing" ? "idle" : "ready");
      expect(manager.voiceState.gatewayVoiceState.channelId).toBe(replacement === "missing" ? null : "channel");
   });

   it("can rejoin the same channel after membership is confirmed without a token", async () => {
      vi.useFakeTimers();
      const { gateway, manager, voice } = session;
      const update = vi.spyOn(gateway, "updateVoiceState").mockImplementationOnce(async (flags, channelId, guildId) => {
         gateway.emit("voice_state_update", { ...flags, channelId, guildId, userId: gateway.user.id, sessionId: gateway.sessionId });
      });

      const first = expect(manager.connectVoice(null, "channel")).rejects.toThrow("Voice token request timed out");
      await vi.advanceTimersByTimeAsync(0);
      expect(manager.voiceState.gatewayVoiceState.channelId).toBe("channel");

      await vi.advanceTimersByTimeAsync(CONSTANTS.VOICE_TOKEN_TIMEOUT_MS);
      await first;
      expect(manager.voiceState.gatewayVoiceState.channelId).toBeNull();

      const retry = expect(manager.connectVoice(null, "channel")).resolves.toBeUndefined();
      await vi.advanceTimersByTimeAsync(CONSTANTS.VOICE_TOKEN_TIMEOUT_MS);
      await retry;

      expect(update).toHaveBeenCalledTimes(2);
      expect(voice.status).toBe("ready");
   });

   it.each([null, "guild"])("closes an established call when the gateway confirms a leave for guild %s", async (guildId) => {
      const { gateway, manager, voice } = session;
      await manager.connectVoice(guildId, "channel");

      await gateway.sendDefaultVoiceState();

      expect(voice.status).toBe("idle");
      expect(manager.voiceState.gatewayVoiceState.channelId).toBeNull();
   });

   it("keeps the new call active and able to leave after an intermediate leave during a switch", async () => {
      const { gateway, manager, voice } = session;
      await manager.connectVoice(null, "first");

      const send = gateway.updateVoiceState.bind(gateway);
      vi.spyOn(gateway, "updateVoiceState").mockImplementationOnce(async (...args) => {
         await gateway.sendDefaultVoiceState();
         await send(...args);
      });

      await manager.connectVoice(null, "second");

      expect(voice.status).toBe("ready");
      expect(manager.voiceState.gatewayVoiceState.channelId).toBe("second");

      const leave = vi.spyOn(gateway, "sendDefaultVoiceState");
      await manager.disconnectVoice();
      expect(leave).toHaveBeenCalledOnce();
   });

   it("rejects a join until the gateway is authenticated", async () => {
      session.gateway.status = "disconnected";

      await expect(session.manager.connectVoice(null, "channel")).rejects.toThrow(/Gateway/);
      expect(session.server.sockets).toEqual([]);
   });

   it("rejects joining the current channel without interrupting the call", async () => {
      await session.manager.connectVoice(null, "channel");

      await expect(session.manager.connectVoice(null, "channel")).rejects.toThrow(/same voice channel/);
      expect(session.voice.status).toBe("ready");
   });

   it("keeps the microphone paused until both local silence and gateway mute are cleared", async () => {
      const { voice, manager } = session;
      await manager.connectVoice(null, "channel");
      await voice.device.openMicrophone(audioTrack());
      const mic = voice.transport.getProducer("microphone")!;

      manager.voiceState.updateLocalVoiceState({ isAudioPaused: true });

      expect(mic.paused).toBe(true);

      await manager.voiceState.updateGatewayVoiceState({ isAudioMuted: true });
      manager.voiceState.updateLocalVoiceState({ isAudioPaused: false });

      expect(mic.paused).toBe(true);

      await manager.voiceState.updateGatewayVoiceState({ isAudioMuted: false });

      expect(mic.paused).toBe(false);
   });

   it.each([
      { first: "camera", second: "mute" },
      { first: "mute", second: "camera" },
   ] as const)("keeps the microphone muted when $first is confirmed before $second", async ({ first, second }) => {
      const { voice, manager, gateway } = session;
      await manager.connectVoice(null, "channel");
      await voice.device.openMicrophone(audioTrack());
      const mic = voice.transport.getProducer("microphone")!;

      const send = gateway.updateVoiceState.bind(gateway);
      const confirmations = { camera: Promise.withResolvers<void>(), mute: Promise.withResolvers<void>() };
      vi.spyOn(gateway, "updateVoiceState").mockImplementation(async (...args) => {
         await confirmations[args[0].isAudioMuted ? "mute" : "camera"].promise;
         await send(...args);
      });

      const requests = {
         camera: manager.voiceState.updateGatewayVoiceState({ isCameraInverted: true }),
         mute: manager.voiceState.updateGatewayVoiceState({ isAudioMuted: true }),
      };
      expect(mic.paused).toBe(true);

      for (const key of [first, second]) {
         confirmations[key].resolve();
         await requests[key];

         expect(mic.paused).toBe(true);
         expect(manager.voiceState.gatewayVoiceState).toMatchObject({ isAudioMuted: true, isCameraInverted: true });
      }
   });

   it("applies participant mute and deafen preferences to audio while keeping video visible", async () => {
      const { voice, server, manager } = session;
      await manager.connectVoice(null, "channel");

      server.addProducer("microphone");
      server.addProducer("camera");
      const mic = await voice.transport.createConsumer("remote-user", "microphone");
      const camera = await voice.transport.createConsumer("remote-user", "camera");
      const preference: VoicePreference = { userId: "remote-user", microphoneVolume: 100, streamVolume: 100, isMicrophoneMuted: false, isStreamMuted: false };

      manager.voiceState.updateVoicePreferences([preference]);
      await manager.applyVoiceState();

      expect(mic.paused).toBe(false);
      expect(camera.paused).toBe(false);

      manager.voiceState.updateVoicePreferences([{ ...preference, isMicrophoneMuted: true }]);
      await manager.applyVoiceState();

      expect(mic.paused).toBe(true);
      expect(camera.paused).toBe(false);

      manager.voiceState.updateVoicePreferences([preference]);
      await manager.voiceState.updateGatewayVoiceState({ isAudioDeafened: true });

      expect(mic.paused).toBe(true);
      expect(camera.paused).toBe(false);

      await manager.voiceState.updateGatewayVoiceState({ isAudioDeafened: false });

      expect(mic.paused).toBe(false);
   });

   it("ignores another user's or session's confirmation", () => {
      const { gateway, manager } = session;

      gateway.emit("voice_state_update", { userId: "other", sessionId: gateway.sessionId, channelId: "wrong" });
      gateway.emit("voice_state_update", { userId: "user-me", sessionId: "other-session", channelId: "wrong" });

      expect(manager.voiceState.gatewayVoiceState.channelId).toBeNull();
   });
});
