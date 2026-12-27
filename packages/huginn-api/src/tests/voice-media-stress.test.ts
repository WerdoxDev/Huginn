import { VoiceOperations } from "@huginnjs/shared";
import { testFakeParameters } from "mediasoup-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
   audioTrack,
   createVoiceSession,
   installVoiceEnvironment,
   observeVoiceAction,
   videoTrack,
   type VoiceTestSession,
   type WireMessage,
} from "./voice-test-utils";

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

describe("competing voice actions", () => {
   it("attaches just one live track when 64 requests for the same speaker complete together", async () => {
      const { manager, voice, server } = session;
      await manager.connectVoice(null, "call");
      const peer = server.addProducer();
      const attached = new Set<MediaStreamTrack>();
      voice.transport.on("consumer_created", (consumer) => attached.add(consumer.track));

      // The service reuses a consumer for the same producer and receive transport.
      const params = testFakeParameters.generateConsumerRemoteParameters({ codecMimeType: "audio/opus" });
      const respond = server.respond.bind(server);
      vi.spyOn(server, "respond").mockImplementation((socket, message) => {
         if (message.t !== "consume") return respond(socket, message);
         socket.dispatch("consume_result", {
            nonce: message.d.nonce,
            producerId: peer.producerId,
            producerUserId: peer.userId,
            kind: peer.kind,
            consumerId: params.id,
            rtpParameters: params.rtpParameters,
         });
      });

      const requests = Array.from({ length: 64 }, () => observeVoiceAction(voice.transport.createConsumer(peer.userId, peer.kind)));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(requests.some((result) => result.status === "fulfilled")).toBe(true);
      expect(requests.some((result) => result.status === "pending")).toBe(false);
      expect.soft(attached.size).toBe(1);

      server.socket.dispatch("producer_closed", peer);
      await vi.advanceTimersByTimeAsync(0);
      expect([...attached].filter((track) => track.readyState === "live")).toHaveLength(0);
      expect(voice.transport.getConsumers()).toHaveLength(0);
   });

   it("keeps the microphone silent when an older gateway echo arrives after mute", async () => {
      const { gateway, manager, voice } = session;
      await manager.connectVoice(null, "call");
      const track = audioTrack();
      await voice.device.openMicrophone(track);
      expect(track.enabled).toBe(true);

      // Replies stay in order, but the user can act faster than the round trip.
      const confirm = gateway.updateVoiceState.bind(gateway);
      vi.spyOn(gateway, "updateVoiceState").mockImplementation(async (...args) => {
         await new Promise((resolve) => setTimeout(resolve, 800));
         await confirm(...args);
      });

      const invert = manager.voiceState.updateGatewayVoiceState({ isCameraInverted: true });
      await vi.advanceTimersByTimeAsync(50);
      const mute = manager.voiceState.updateGatewayVoiceState({ isAudioMuted: true });
      expect(track.enabled).toBe(false);

      await vi.advanceTimersByTimeAsync(750);
      await invert;
      expect.soft(track.enabled, "older camera confirmation arrived while mute was pending").toBe(false);

      await vi.advanceTimersByTimeAsync(50);
      await mute;
      expect(track.enabled).toBe(false);
      expect(manager.voiceState.gatewayVoiceState).toMatchObject({ isAudioMuted: true, isCameraInverted: true });
   });
});

const interruptions = ["lost request", "lost reply", "disconnect during replay"] as const;

function interruptOnce(matches: (message: WireMessage) => boolean, fault: (typeof interruptions)[number]) {
   const { server } = session;
   const respond = server.respond.bind(server);
   const delivered: WireMessage[] = [];
   let interrupted = false;
   let missed: { frame: unknown; sequence: number } | undefined;

   vi.spyOn(server, "respond").mockImplementation((socket, message) => {
      if (socket.readyState !== WebSocket.OPEN) return;

      if (!interrupted && matches(message)) {
         interrupted = true;
         if (fault !== "lost request") {
            delivered.push(message);
            // Let the server allocate the resource. Save its actual result and sequence.
            vi.spyOn(socket, "receive").mockImplementationOnce((frame) => {
               missed = { frame, sequence: server.sequence };
            });
            respond(socket, message);
         }

         socket.close(1006);
         return;
      }

      // The service replays missed dispatches before acknowledging resume.
      if (message.op === VoiceOperations.RESUME && missed && Number(message.d.seq) < missed.sequence) {
         socket.receive(missed.frame);
         if (fault === "disconnect during replay") {
            socket.close(1006);
            return;
         }
      }

      delivered.push(message);
      respond(socket, message);
   });

   return delivered;
}

describe.each(interruptions)("signaling interruption: %s", (fault) => {
   it.each(["microphone", "camera"] as const)("keeps the %s off when closed before publication completes", async (kind) => {
      const { manager, voice } = session;
      await manager.connectVoice(null, "call");
      interruptOnce((message) => message.t === "produce", fault);
      const track = kind === "camera" ? videoTrack() : audioTrack();
      const opening = observeVoiceAction(kind === "camera" ? voice.device.openCamera(track) : voice.device.openMicrophone(track));
      await vi.advanceTimersByTimeAsync(0);
      expect(voice.status).toBe("disconnected");

      const published: string[] = [];
      voice.transport.on("producer_created", (producer) => published.push(producer.appData.mediaKind));

      const closing = observeVoiceAction(kind === "camera" ? voice.device.closeCamera() : voice.device.closeMicrophone());
      await vi.advanceTimersByTimeAsync(10_000);
      expect(voice.status).toBe("ready");
      expect(opening.status).not.toBe("pending");
      expect(closing.status).not.toBe("pending");
      expect({ publishedAfterStop: published, remaining: voice.transport.getProducers().map((producer) => producer.appData.mediaKind) }).toEqual({
         publishedAfterStop: [],
         remaining: [],
      });
      expect(manager.voiceState.gatewayVoiceState.isCameraOn).toBe(false);
   });

   it("cancels a pending subscription on leave and never sends it into a later call", async () => {
      const { manager, server, voice } = session;
      await manager.connectVoice(null, "old");
      const peer = server.addProducer();
      interruptOnce((message) => message.t === "consume", fault);
      const subscription = observeVoiceAction(voice.transport.createConsumer(peer.userId, peer.kind));
      await vi.advanceTimersByTimeAsync(0);
      expect(voice.status).toBe("disconnected");

      // For the replay case, leave after the missed result but before a full resume.
      if (fault === "disconnect during replay") await vi.advanceTimersByTimeAsync(2_500);
      await manager.disconnectVoice();
      server.producers.length = 0;
      await manager.connectVoice(null, "new");
      const replacement = server.addProducer("microphone", peer.userId);
      const current = await voice.transport.createConsumer(replacement.userId, replacement.kind);
      await vi.advanceTimersByTimeAsync(60_000);

      expect(subscription.status).toBe("rejected");
      expect(current.closed).toBe(false);
      expect(voice.transport.getConsumers().map((consumer) => consumer.producerId)).toEqual([replacement.producerId]);
      const subscriptions = server.sent("consume").filter((message) => message.d.channelId === "new");
      expect(subscriptions.map((message) => message.d.producerId)).toEqual([replacement.producerId]);
   });

   it.each(["send", "recv"])("finishes a join interrupted while creating the %s transport", async (direction) => {
      const { manager, voice, server } = session;
      interruptOnce((message) => message.t === "create_transport" && message.d.direction === direction, fault);

      const join = observeVoiceAction(manager.connectVoice(null, "call"));
      await vi.advanceTimersByTimeAsync(0);
      expect(voice.status).toBe("disconnected");

      await vi.advanceTimersByTimeAsync(10_000);
      expect(join).toEqual({ status: "fulfilled" });
      expect(voice.status).toBe("ready");

      const peer = server.addProducer();
      await Promise.all([voice.device.openMicrophone(audioTrack()), voice.transport.createConsumer(peer.userId, peer.kind)]);
      expect(voice.transport.getConsumers()[0]?.producerId).toBe(peer.producerId);
      expect(voice.transport.getProducer("microphone")?.paused).toBe(false);
   });

   it.each(["connect_transport", "produce"])("honors mute while the first microphone %s is interrupted", async (command) => {
      const { manager, voice } = session;
      await manager.connectVoice(null, "call");
      const delivered = interruptOnce((message) => message.t === command, fault);

      const track = audioTrack();
      const opening = observeVoiceAction(voice.device.openMicrophone(track));
      await vi.advanceTimersByTimeAsync(0);
      expect(voice.status).toBe("disconnected");
      await manager.voiceState.updateGatewayVoiceState({ isAudioMuted: true });
      expect(track.enabled).toBe(false);

      await vi.advanceTimersByTimeAsync(10_000);
      expect(opening).toEqual({ status: "fulfilled" });
      expect(voice.status).toBe("ready");
      expect(track.enabled).toBe(false);
      expect(voice.transport.getProducer("microphone")?.paused).toBe(true);

      // A replayed success must never create a second sender at the service.
      expect(delivered.filter((message) => message.t === "produce")).toHaveLength(1);

      await manager.voiceState.updateGatewayVoiceState({ isAudioMuted: false });
      expect(track.enabled).toBe(true);
   });

   it("restores a new speaker exactly once without interrupting an existing stream", async () => {
      const { manager, voice, server } = session;
      await manager.connectVoice(null, "call");
      const stream = server.addProducer("stream_video", "presenter");
      const video = await voice.transport.createConsumer(stream.userId, stream.kind);
      await manager.applyVoiceState();
      expect(video.paused).toBe(false);

      const peer = server.addProducer("microphone", "speaker");
      interruptOnce((message) => message.t === "consume", fault);
      const subscription = observeVoiceAction(voice.transport.createConsumer(peer.userId, peer.kind));
      await vi.advanceTimersByTimeAsync(0);
      expect(voice.status).toBe("disconnected");

      await vi.advanceTimersByTimeAsync(10_000);
      expect(subscription).toEqual({ status: "fulfilled" });
      const sources = voice.transport.getConsumers().map((consumer) => consumer.producerId);
      expect(sources.sort()).toEqual([stream.producerId, peer.producerId].sort());
      expect(video.closed).toBe(false);
      expect(video.paused).toBe(false);
      expect(voice.transport.getConsumer(peer.userId, peer.kind)?.track.readyState).toBe("live");
   });

   it("stops a camera locally during a lost close and leaves its replacement live", async () => {
      const { manager, voice } = session;
      await manager.connectVoice(null, "call");
      const first = videoTrack();
      await voice.device.openCamera(first);
      interruptOnce((message) => message.t === "close_producer", fault);

      const close = observeVoiceAction(voice.device.closeCamera());
      await vi.advanceTimersByTimeAsync(0);
      expect(voice.status).toBe("disconnected");
      expect(first.readyState).toBe("ended");
      expect(manager.voiceState.gatewayVoiceState.isCameraOn).toBe(false);

      const next = videoTrack();
      const reopen = observeVoiceAction(voice.device.openCamera(next));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(close).toEqual({ status: "fulfilled" });
      expect(reopen).toEqual({ status: "fulfilled" });
      expect(voice.transport.getProducer("camera")?.track).toBe(next);
      expect(manager.voiceState.gatewayVoiceState.isCameraOn).toBe(true);
   });

   it("never starts sharing audio after stop was requested during the second half of a share", async () => {
      const { manager, voice } = session;
      await manager.connectVoice(null, "call");
      interruptOnce((message) => message.t === "produce" && message.d.kind === "stream_audio", fault);

      const video = videoTrack();
      const audio = audioTrack();
      const opening = observeVoiceAction(voice.stream.openStream(video, audio));
      await vi.advanceTimersByTimeAsync(0);
      expect(voice.status).toBe("disconnected");
      expect(voice.transport.getProducer("stream_video")?.track).toBe(video);

      const published: string[] = [];
      voice.transport.on("producer_created", (producer) => published.push(producer.appData.mediaKind));

      const stop = observeVoiceAction(voice.stream.closeStream());
      expect(video.readyState).toBe("ended");
      await vi.advanceTimersByTimeAsync(10_000);

      expect(stop).toEqual({ status: "fulfilled" });
      expect(opening.status).not.toBe("pending");
      expect({ publishedAfterStop: published, remaining: voice.transport.getProducers().map((producer) => producer.appData.mediaKind) }).toEqual({
         publishedAfterStop: [],
         remaining: [],
      });
      expect(manager.voiceState.gatewayVoiceState).toMatchObject({ isAudioStreaming: false, isScreenSharing: false });
   });
});
