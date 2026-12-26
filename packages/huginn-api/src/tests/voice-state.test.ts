import { describe, expect, it, vi } from "vitest";

import { VoiceState } from "../voice-state";

describe("voice state", () => {
   it("shows optimistic changes immediately and accepts the server's final state", async () => {
      const state = new VoiceState();
      const request = vi.fn();
      state.on("update_gateway_voice_state", request);

      const pending = state.updateGatewayVoiceState({ isAudioMuted: true });

      expect(state.gatewayVoiceState.isAudioMuted).toBe(true);
      const update = request.mock.calls[0][0];
      expect(update.voiceState).toMatchObject({ isAudioMuted: true });
      expect(update.voiceState).not.toHaveProperty("sessionId");

      update.callback();
      await pending;

      state.confirmGatewayVoiceState({ ...state.gatewayVoiceState, channelId: "channel", isAudioMuted: false });

      expect(state.gatewayVoiceState).toMatchObject({ channelId: "channel", isAudioMuted: false });
   });

   it("keeps an optimistic selection if sending it fails", async () => {
      const state = new VoiceState();
      state.on("update_gateway_voice_state", ({ errback }) => errback?.(new Error("offline")));

      await expect(state.updateGatewayVoiceState({ isAudioMuted: true })).resolves.toBeUndefined();
      expect(state.gatewayVoiceState.isAudioMuted).toBe(true);
   });

   it("keeps a failed mute through older confirmations until it can be resent", async () => {
      const state = new VoiceState();
      state.confirmGatewayVoiceState({ ...state.gatewayVoiceState, channelId: "channel" });
      const request = vi.fn();
      state.on("update_gateway_voice_state", request);

      const camera = state.updateGatewayVoiceState({ isCameraInverted: true });
      const mute = state.updateGatewayVoiceState({ isAudioMuted: true });
      request.mock.calls[1][0].errback(new Error("offline"));
      await mute;

      request.mock.calls[0][0].callback();
      await camera;
      state.confirmGatewayVoiceState({ ...state.gatewayVoiceState, isAudioMuted: false, isCameraOn: true });

      expect(state.gatewayVoiceState).toMatchObject({ isAudioMuted: true, isCameraOn: true });

      const resend = state.resendGatewayVoiceState();
      expect(request.mock.calls[2][0].voiceState.isAudioMuted).toBe(true);
      request.mock.calls[2][0].callback();
      await resend;

      state.confirmGatewayVoiceState({ ...state.gatewayVoiceState, isAudioMuted: false });
      expect(state.gatewayVoiceState.isAudioMuted).toBe(false);
   });

   it("keeps the last mute selection through a rapid mute, unmute and mute", async () => {
      const state = new VoiceState();
      state.confirmGatewayVoiceState({ ...state.gatewayVoiceState, channelId: "channel" });
      const request = vi.fn();
      state.on("update_gateway_voice_state", request);

      const changes = [true, false, true].map((isAudioMuted) => state.updateGatewayVoiceState({ isAudioMuted }));

      for (const [index, change] of changes.entries()) {
         const { voiceState, callback } = request.mock.calls[index][0];
         state.confirmGatewayVoiceState({ ...state.gatewayVoiceState, ...voiceState });
         callback();
         await change;

         expect(state.gatewayVoiceState.isAudioMuted).toBe(true);
      }

      state.confirmGatewayVoiceState({ ...state.gatewayVoiceState, isAudioMuted: false });
      expect(state.gatewayVoiceState.isAudioMuted).toBe(false);
   });

   it("accepts a confirmed camera start after an optimistic transport reset failed", async () => {
      const state = new VoiceState();
      state.confirmGatewayVoiceState({ ...state.gatewayVoiceState, channelId: "channel", isCameraOn: true });
      const request = vi.fn();
      state.on("update_gateway_voice_state", request);

      const reset = state.updateGatewayVoiceState({ isCameraOn: false });
      request.mock.calls[0][0].errback(new Error("offline"));
      await reset;

      const start = state.updateGatewayVoiceState({ isCameraOn: true }, false);
      state.confirmGatewayVoiceState({ ...state.gatewayVoiceState, isCameraOn: true });
      request.mock.calls[1][0].callback();
      await start;

      expect(state.gatewayVoiceState.isCameraOn).toBe(true);
   });

   it("rejects a failed confirmed update without changing the selected state", async () => {
      const state = new VoiceState();
      state.on("update_gateway_voice_state", ({ errback }) => errback?.(new Error("offline")));

      await expect(state.updateGatewayVoiceState({ channelId: "channel" }, false)).rejects.toThrow("offline");
      expect(state.gatewayVoiceState.channelId).toBeNull();
   });

   it("preserves mute, deafen and camera inversion selections after leaving a channel", () => {
      const state = new VoiceState();
      state.confirmGatewayVoiceState({
         ...state.gatewayVoiceState,
         channelId: "channel",
         isAudioMuted: true,
         isAudioDeafened: true,
         isCameraInverted: true,
      });

      state.confirmGatewayVoiceState({
         ...state.gatewayVoiceState,
         channelId: null,
         isAudioMuted: false,
         isAudioDeafened: false,
         isCameraInverted: false,
      });

      expect(state.gatewayVoiceState).toMatchObject({ channelId: null, isAudioMuted: true, isAudioDeafened: true, isCameraInverted: true });
   });

   it("resends the selected state after reconnecting", async () => {
      const state = new VoiceState();
      state.confirmGatewayVoiceState({ ...state.gatewayVoiceState, channelId: "channel", isCameraOn: true, isCameraInverted: true });
      const request = vi.fn(({ callback }) => callback());
      state.on("update_gateway_voice_state", request);

      await state.resendGatewayVoiceState();

      expect(request).toHaveBeenCalledWith(
         expect.objectContaining({ voiceState: expect.objectContaining({ channelId: "channel", isCameraOn: true, isCameraInverted: true }) }),
      );
   });
});
