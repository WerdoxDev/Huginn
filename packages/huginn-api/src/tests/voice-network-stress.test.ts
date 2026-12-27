import { CONSTANTS, GatewayCode, VoiceOperations } from "@huginnjs/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { audioTrack, createVoiceSession, installVoiceEnvironment, observeVoiceAction, videoTrack, type VoiceTestSession } from "./voice-test-utils";

let session: VoiceTestSession;

beforeEach(() => {
   vi.useFakeTimers();
   installVoiceEnvironment();
   session = createVoiceSession();
});

afterEach(() => {
   session.voice.signaling.close();
   vi.useRealTimers();
   vi.restoreAllMocks();
   vi.unstubAllGlobals();
});

describe("channel ownership under latency", () => {
   it.each(["success", "failure"])("ignores a late relay credential %s from the previous call", async (result) => {
      const { manager, voice } = session;
      voice.transport.iceTransportPolicy = "relay";
      const credentials = Promise.withResolvers<Response>();
      vi.mocked(fetch).mockReturnValueOnce(credentials.promise);

      const first = observeVoiceAction(manager.connectVoice(null, "old"));
      await vi.advanceTimersByTimeAsync(500);
      expect(fetch).toHaveBeenCalled();
      expect(first.status).toBe("pending");

      await manager.connectVoice(null, "new");
      const sender = voice.transport.sendTransport;
      const track = audioTrack();
      await voice.device.openMicrophone(track);

      if (result === "success") credentials.resolve(Response.json({ iceServers: [{ urls: "turn:old.test:3478" }] }));
      else credentials.reject(new TypeError("Network unavailable"));
      await vi.advanceTimersByTimeAsync(30_000);

      expect(first.status).toBe("rejected");
      expect(manager.voiceState.gatewayVoiceState.channelId).toBe("new");
      expect(voice.status).toBe("ready");
      expect(voice.transport.sendTransport).toBe(sender);
      expect(voice.transport.getProducer("microphone")?.track).toBe(track);
      expect(track.readyState).toBe("live");
   });

   it.each(["leave", "timeout"])("clears membership when a delayed join is confirmed after %s", async (action) => {
      const { gateway, manager, voice } = session;
      const confirm = gateway.updateVoiceState.bind(gateway);
      const delayed = Promise.withResolvers<void>();
      vi.spyOn(gateway, "updateVoiceState").mockImplementationOnce(async (...args) => {
         await delayed.promise;
         await confirm(...args);
      });

      const join = observeVoiceAction(manager.connectVoice(null, "old"));
      await vi.advanceTimersByTimeAsync(200);
      if (action === "leave") await manager.disconnectVoice();
      else await vi.advanceTimersByTimeAsync(CONSTANTS.VOICE_TOKEN_TIMEOUT_MS);

      expect(join.status).toBe("rejected");

      delayed.resolve();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(voice.status).toBe("idle");
      expect(manager.voiceState.gatewayVoiceState.channelId).toBeNull();
   });

   it("keeps the newest channel when 32 join requests overlap", async () => {
      const { manager, voice } = session;
      const channels = Array.from({ length: 32 }, (_, i) => "call-" + i);
      const joins = channels.map((channel) => observeVoiceAction(manager.connectVoice(null, channel)));
      await vi.advanceTimersByTimeAsync(60_000);

      expect({
         pending: channels.filter((_, i) => joins[i].status === "pending"),
         joined: channels.filter((_, i) => joins[i].status === "fulfilled"),
         gateway: manager.voiceState.gatewayVoiceState.channelId,
         signaling: voice.signaling.connectionData?.channelId,
         status: voice.status,
      }).toEqual({ pending: [], joined: ["call-31"], gateway: "call-31", signaling: "call-31", status: "ready" });
   });

   it("cancels a backlog of subscriptions and publications on a channel switch during recovery", async () => {
      const { manager, voice, server } = session;
      await manager.connectVoice(null, "old");
      const peers = Array.from({ length: 64 }, (_, i) => server.addProducer("microphone", "peer-" + i));
      server.socket.close(1006);

      const actions = [
         ...peers.map((peer) => observeVoiceAction(voice.transport.createConsumer(peer.userId, peer.kind))),
         observeVoiceAction(voice.device.openMicrophone(audioTrack())),
         observeVoiceAction(voice.device.openCamera(videoTrack())),
         observeVoiceAction(voice.stream.openStream(videoTrack(), audioTrack())),
      ];
      await vi.advanceTimersByTimeAsync(100);
      server.producers.length = 0;
      const next = observeVoiceAction(manager.connectVoice(null, "new"));
      await vi.advanceTimersByTimeAsync(60_000);

      expect(next).toEqual({ status: "fulfilled" });
      expect(actions.filter((action) => action.status !== "rejected")).toHaveLength(0);
      expect(voice.status).toBe("ready");
      expect(manager.voiceState.gatewayVoiceState).toMatchObject({ channelId: "new", isCameraOn: false, isScreenSharing: false, isAudioStreaming: false });
      expect(voice.transport.getConsumers()).toHaveLength(0);
      expect(voice.transport.getProducers()).toHaveLength(0);
      expect(server.sent("consume")).toHaveLength(0);
      expect(server.sent("produce")).toHaveLength(0);
   });
});

describe("unresponsive signaling", () => {
   it.each(["hello", "ready", "create_transport"])("releases a stalled join with no %s response within five minutes", async (phase) => {
      const { manager, voice, server } = session;
      const respond = server.respond.bind(server);
      vi.spyOn(server, "respond").mockImplementation((socket, message) => {
         if (phase === "ready" && message.op === VoiceOperations.IDENTIFY) return;
         if (phase === "create_transport" && message.t === "create_transport") return;
         respond(socket, message);
      });

      if (phase === "hello") {
         voice.signaling.on("connected", () => {
            vi.spyOn(server.socket, "receive").mockImplementationOnce(() => {});
         });
      }

      const join = observeVoiceAction(manager.connectVoice(null, "call"));
      await vi.advanceTimersByTimeAsync(300_000);

      expect(server.sockets.length).toBeGreaterThan(0);
      if (phase === "ready") expect(server.messages.some((message) => message.op === VoiceOperations.IDENTIFY)).toBe(true);
      if (phase === "create_transport") expect(server.sent("create_transport").length).toBeGreaterThan(0);

      expect({
         join: join.status,
         status: voice.status,
         channel: manager.voiceState.gatewayVoiceState.channelId,
         openSockets: server.sockets.filter((socket) => socket.readyState === WebSocket.OPEN).length,
      }).toEqual({ join: "rejected", status: "idle", channel: null, openSockets: 0 });
   });

   it("settles a stalled publication even when heartbeats still succeed", async () => {
      const { manager, voice, server } = session;
      await manager.connectVoice(null, "call");
      const respond = server.respond.bind(server);
      vi.spyOn(server, "respond").mockImplementation((socket, message) => {
         if (message.t !== "produce") respond(socket, message);
      });

      const publication = observeVoiceAction(voice.device.openCamera(videoTrack()));
      await vi.advanceTimersByTimeAsync(300_000);

      expect(server.sent("produce").length).toBeGreaterThan(0);
      expect({
         publication: publication.status,
         camera: manager.voiceState.gatewayVoiceState.isCameraOn,
         producers: voice.transport.getProducers().length,
      }).toEqual({ publication: "rejected", camera: false, producers: 0 });
   });
});

describe("prolonged network degradation", () => {
   it.each(["reconnect", "leave"])("releases stale media after a minute-long signaling outage followed by %s", async (action) => {
      const { manager, voice, server } = session;
      await manager.connectVoice(null, "call");
      const microphone = audioTrack();
      await voice.device.openMicrophone(microphone);
      await manager.voiceState.updateGatewayVoiceState({ isAudioMuted: true });
      const speaker = server.addProducer();
      const subscription = await voice.transport.createConsumer(speaker.userId, speaker.kind);

      let offline = true;
      const respond = server.respond.bind(server);
      vi.spyOn(server, "respond").mockImplementation((socket, message) => {
         if (offline) return socket.close(1006);
         if (message.op === VoiceOperations.RESUME) return socket.close(GatewayCode.INVALID_SESSION);
         respond(socket, message);
      });

      server.socket.close(1006);
      server.producers.length = 0;
      const camera = observeVoiceAction(voice.device.openCamera(videoTrack()));
      await vi.advanceTimersByTimeAsync(CONSTANTS.VOICE_SESSION_DELETE_TIMEOUT_MS + 1_000);
      expect(voice.status).not.toBe("ready");
      expect(microphone.enabled).toBe(false);

      if (action === "leave") await manager.disconnectVoice();
      offline = false;
      await vi.advanceTimersByTimeAsync(60_000);

      expect(camera.status).toBe("rejected");
      expect(subscription.closed).toBe(true);
      expect(microphone.readyState).toBe("ended");
      expect(voice.transport.getConsumers()).toHaveLength(0);
      expect(voice.transport.getProducers()).toHaveLength(0);
      expect(voice.transport.getRemoteProducers()).toHaveLength(0);
      expect(manager.voiceState.gatewayVoiceState).toMatchObject({ isAudioMuted: true, isCameraOn: false });
      if (action === "leave") {
         expect(voice.status).toBe("idle");
         expect(manager.voiceState.gatewayVoiceState.channelId).toBeNull();
      } else {
         expect(voice.status).toBe("ready");
         await voice.device.openMicrophone(audioTrack());
         expect(voice.transport.getProducer("microphone")?.paused).toBe(true);
      }
   });

   it.each(["all", "relay"] as const)("recovers from a stalled credential endpoint under the %s ICE policy", async (policy) => {
      const { manager, voice } = session;
      voice.transport.iceTransportPolicy = policy;
      vi.mocked(fetch).mockImplementation(
         (_url, options) =>
            new Promise((_resolve, reject) => {
               options?.signal?.addEventListener("abort", () => reject(new DOMException("Request aborted", "AbortError")));
            }),
      );

      const join = observeVoiceAction(manager.connectVoice(null, "call"));
      await vi.advanceTimersByTimeAsync(60_000);
      if (policy === "relay") {
         expect(join.status).toBe("rejected");
         expect(voice.status).toBe("idle");
         expect(manager.voiceState.gatewayVoiceState.channelId).toBeNull();

         installVoiceEnvironment();
         await manager.connectVoice(null, "call");
      } else {
         expect(join).toEqual({ status: "fulfilled" });
      }

      expect(voice.status).toBe("ready");
      await voice.device.openMicrophone(audioTrack());
      expect(voice.transport.getProducer("microphone")?.paused).toBe(false);
   });

   it("keeps local and server playback in sync across repeated outages with 32 simultaneous speakers", async () => {
      const { server, manager, voice } = session;
      await manager.connectVoice(null, "call");
      const peers = Array.from({ length: 32 }, (_, i) => server.addProducer("microphone", "peer-" + i));
      const consumers = await Promise.all(peers.map((peer) => voice.transport.createConsumer(peer.userId, peer.kind)));
      const preferences = peers.map(({ userId }, i) => ({
         userId,
         microphoneVolume: 100,
         streamVolume: 100,
         isMicrophoneMuted: i % 4 === 0,
         isStreamMuted: false,
      }));

      // The service starts each subscription paused. Only delivered commands change playback.
      const playing = new Set<string>();
      const respond = server.respond.bind(server);
      const latency = [20, 1_500, 300, 6_000, 50, 900];
      let attempts = 0;
      vi.spyOn(server, "respond").mockImplementation((socket, message) => {
         if (socket.readyState !== WebSocket.OPEN) return;
         if (message.op === VoiceOperations.RESUME) {
            const attempt = attempts++;
            // Lose every other recovery attempt entirely.
            if (attempt % 2 === 0) socket.close(1006);
            else setTimeout(() => respond(socket, message), latency[Math.floor(attempt / 2) % latency.length]);
            return;
         }

         if (message.t === "resume_consumer") playing.add(String(message.d.consumerId));
         if (message.t === "pause_consumer") playing.delete(String(message.d.consumerId));
         respond(socket, message);
      });

      manager.voiceState.updateVoicePreferences(preferences);
      await vi.advanceTimersByTimeAsync(0);
      const wanted = consumers.filter((_, i) => i % 4 !== 0).map((consumer) => consumer.id);
      expect(playing).toEqual(new Set(wanted));

      for (let round = 0; round < 24; round++) {
         server.socket.close(1006);
         await manager.voiceState.updateGatewayVoiceState({ isAudioDeafened: true });
         expect(consumers.every((consumer) => consumer.paused)).toBe(true);
         await vi.advanceTimersByTimeAsync(2_500);

         // Change the selection during recovery, ending alternate rounds deafened.
         const deafened = round % 2 === 1;
         await manager.voiceState.updateGatewayVoiceState({ isAudioDeafened: false });
         if (deafened) await manager.voiceState.updateGatewayVoiceState({ isAudioDeafened: true });
         await vi.advanceTimersByTimeAsync(12_000);

         const expected = new Set(deafened ? [] : wanted);
         const local = voice.transport.getConsumers().filter((consumer) => !consumer.paused && !consumer.closed);
         expect(voice.status, "round " + round).toBe("ready");
         expect(new Set(local.map((consumer) => consumer.id)), "local playback after round " + round).toEqual(expected);
         expect(playing, "server playback after round " + round).toEqual(expected);
         expect(voice.transport.getConsumers()).toHaveLength(peers.length);
      }
   });

   const replayLimit = CONSTANTS.WEBSOCKET_SESSION_SENT_MESSAGES_LIMIT;
   it.each([replayLimit, replayLimit + 1])("recovers the exact speaker list after missing %i events", async (count) => {
      const { manager, voice, server } = session;
      await manager.connectVoice(null, "call");
      const track = audioTrack();
      await voice.device.openMicrophone(track);
      await manager.voiceState.updateGatewayVoiceState({ isAudioMuted: true });
      const departed = server.addProducer();
      server.socket.close(1006);

      const speakers = Array.from({ length: count - 1 }, (_, i) => ({ userId: "user-" + i, producerId: "mic-" + i, kind: "microphone" as const }));
      server.producers = speakers;
      const missed = [{ t: "producer_closed", d: departed }, ...speakers.map((speaker) => ({ t: "producer_created", d: speaker }))].map((event) => ({
         ...event,
         op: VoiceOperations.DISPATCH,
         s: ++server.sequence,
      }));

      const respond = server.respond.bind(server);
      vi.spyOn(server, "respond").mockImplementation((socket, message) => {
         if (message.op === VoiceOperations.RESUME) {
            const replay = missed.filter((event) => event.s > Number(message.d.seq));
            if (replay.length > replayLimit) {
               socket.close(GatewayCode.INVALID_SEQ);
               return;
            }
            for (const event of replay) socket.receive(event);
         }
         respond(socket, message);
      });

      await vi.advanceTimersByTimeAsync(120_000);
      expect(voice.status).toBe("ready");
      expect(voice.transport.getRemoteProducers()).toHaveLength(speakers.length);
      expect(voice.transport.getRemoteProducers()).toEqual(expect.arrayContaining(speakers));
      expect(manager.voiceState.gatewayVoiceState.isAudioMuted).toBe(true);
      if (count === replayLimit) {
         expect(voice.transport.getProducer("microphone")?.track).toBe(track);
         expect(track.enabled).toBe(false);
      } else {
         expect(track.readyState).toBe("ended");
         expect(voice.transport.getProducers()).toHaveLength(0);
      }

      const peer = speakers.at(-1)!;
      const subscription = await voice.transport.createConsumer(peer.userId, peer.kind);
      expect(subscription.producerId).toBe(peer.producerId);
   });

   it("recovers both directions after heartbeat loss and simultaneous ICE failures", async () => {
      const { manager, voice, server, handlers } = session;
      await manager.connectVoice(null, "call");
      const peer = server.addProducer();
      const consumer = await voice.transport.createConsumer(peer.userId, peer.kind);
      await voice.device.openMicrophone(audioTrack());
      const microphone = voice.transport.getProducer("microphone")!;
      for (const handler of handlers) {
         handler.setConnectionState("connected");
         vi.spyOn(handler, "restartIce").mockImplementation(async () => {
            setTimeout(() => handler.setConnectionState("connected"), 500);
         });
      }

      const respond = server.respond.bind(server);
      const broken = server.socket;
      vi.spyOn(server, "respond").mockImplementation((socket, message) => {
         if (socket !== broken) respond(socket, message);
      });

      // The socket stays open but all traffic disappears until heartbeat detection.
      await vi.advanceTimersByTimeAsync(30_000);
      for (const handler of handlers) handler.setConnectionState("failed");
      await vi.advanceTimersByTimeAsync(60_000);

      expect(server.socket).not.toBe(broken);
      expect(voice.status).toBe("ready");
      expect(voice.transport.sendTransport?.connectionState).toBe("connected");
      expect(voice.transport.recvTransport?.connectionState).toBe("connected");
      expect(microphone.closed).toBe(false);
      expect(consumer.closed).toBe(false);
   });
});
