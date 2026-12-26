import { VoiceOperations, VoiceSignallingErrorCode, VoiceTransportErrorCode } from "@huginnjs/shared";
import { testFakeParameters } from "mediasoup-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { audioTrack, createVoiceSession, installVoiceEnvironment, videoTrack } from "./voice-test-utils";

let session: ReturnType<typeof createVoiceSession>;

beforeEach(() => {
   installVoiceEnvironment();
   session = createVoiceSession();
});

afterEach(() => {
   session.voice.signaling.close();
   vi.useRealTimers();
   vi.restoreAllMocks();
   vi.unstubAllGlobals();
});

describe("media transport", () => {
   beforeEach(async () => {
      await session.manager.connectVoice(null, "channel");
   });

   it("publishes a track and stops publishing when the track ends", async () => {
      const { transport } = session.voice;
      const track = audioTrack();

      const producer = await transport.createProducer("microphone", track);

      expect(transport.getProducer("microphone")).toBe(producer);

      track.dispatchEvent(new Event("ended"));

      await vi.waitFor(() => expect(producer.closed).toBe(true));
      expect(transport.getProducer("microphone")).toBeUndefined();
   });

   it("rejects duplicate media without replacing the active track", async () => {
      const { transport } = session.voice;
      const first = await transport.createProducer("microphone", audioTrack());

      await expect(transport.createProducer("microphone", audioTrack())).rejects.toMatchObject({ code: VoiceTransportErrorCode.PRODUCER_ALREADY_EXISTS });
      expect(transport.getProducer("microphone")).toBe(first);
      expect(first.closed).toBe(false);
   });

   it("publishes only the first of two concurrent microphone opens and pauses it on mute", async () => {
      const { voice, manager, server } = session;
      const track = audioTrack();

      const first = voice.device.openMicrophone(track);
      const duplicate = voice.device.openMicrophone(audioTrack());

      await Promise.all([first, expect(duplicate).rejects.toMatchObject({ code: VoiceTransportErrorCode.PRODUCER_ALREADY_EXISTS })]);
      expect(server.sent("produce")).toHaveLength(1);

      const mic = voice.transport.getProducer("microphone")!;
      expect(mic.track).toBe(track);
      expect(mic.paused).toBe(false);

      await manager.voiceState.updateGatewayVoiceState({ isAudioMuted: true });

      expect(mic.paused).toBe(true);
   });

   it("allows another microphone open after publication fails", async () => {
      const { voice, server } = session;
      server.errors.set("produce", VoiceSignallingErrorCode.WRONG_STATE);

      await expect(voice.device.openMicrophone(audioTrack())).rejects.toMatchObject({ code: VoiceSignallingErrorCode.WRONG_STATE });

      server.errors.delete("produce");
      const retry = audioTrack();
      await voice.device.openMicrophone(retry);

      expect(voice.transport.getProducer("microphone")?.track).toBe(retry);
   });

   function interruptCreation(command: "produce" | "consume") {
      const { server } = session;
      const respond = server.respond.bind(server);
      const dispatch = server.socket.dispatch.bind(server.socket);
      let missedResult: unknown;

      vi.spyOn(server.socket, "dispatch").mockImplementation((type, data) => {
         if (type !== `${command}_result`) return dispatch(type, data);

         const idField = command === "produce" ? "producerId" : "consumerId";
         missedResult = { ...(data as object), [idField]: "orphan" };
         server.socket.close(1006);
      });

      vi.spyOn(server, "respond").mockImplementation((socket, message) => {
         if (message.op === VoiceOperations.RESUME && missedResult) {
            socket.dispatch(`${command}_result`, missedResult);
            missedResult = undefined;
         }

         respond(socket, message);
      });
   }

   it("closes only the producer whose publish result was lost and replayed on resume", async () => {
      const { voice, server } = session;
      vi.useFakeTimers();
      interruptCreation("produce");

      await expect(voice.device.openMicrophone(audioTrack())).rejects.toMatchObject({ code: VoiceSignallingErrorCode.WRONG_STATE });
      await vi.advanceTimersByTimeAsync(2000);

      expect(voice.transport.getProducers()).toHaveLength(0);
      expect(server.sent("close_producer").map((message) => message.d.producerId)).toEqual(["orphan"]);

      await voice.device.openMicrophone(audioTrack());
      expect(voice.transport.getProducer("microphone")?.closed).toBe(false);
      expect(server.sent("close_producer")).toHaveLength(1);
   });

   it("stops publishing locally even if the server rejects the close", async () => {
      const { voice, server } = session;
      const producer = await voice.transport.createProducer("microphone", audioTrack());
      server.errors.set("close_producer", VoiceSignallingErrorCode.WRONG_STATE);

      await expect(voice.transport.closeProducer("microphone")).rejects.toThrow();

      expect(producer.closed).toBe(true);
      expect(voice.transport.getProducer("microphone")).toBeUndefined();
   });

   it("stops the camera before acknowledgement and retries its close once signaling resumes", async () => {
      const { voice, server, manager } = session;
      const track = videoTrack();
      await voice.device.openCamera(track);
      const camera = voice.transport.getProducer("camera")!;
      const closed = vi.fn();
      voice.transport.on("producer_closed", closed);

      vi.useFakeTimers();
      server.autoReply = false;
      const closing = voice.device.closeCamera();
      await vi.waitFor(() => expect(server.sent("close_producer")).toHaveLength(1));

      expect(track.readyState).toBe("ended");
      expect(voice.transport.getProducer("camera")).toBeUndefined();
      expect(manager.voiceState.gatewayVoiceState.isCameraOn).toBe(false);

      server.socket.close(1006);
      await expect(closing).rejects.toMatchObject({ code: VoiceSignallingErrorCode.WRONG_STATE });

      server.autoReply = true;
      server.errors.set("close_producer", VoiceSignallingErrorCode.UNKNOWN_PRODUCER);
      await vi.advanceTimersByTimeAsync(2000);
      expect(server.sent("close_producer").map((message) => message.d.producerId)).toEqual([camera.id, camera.id]);

      await voice.device.openCamera(videoTrack());
      server.socket.close(1006);
      await vi.advanceTimersByTimeAsync(2000);

      expect(server.sent("close_producer")).toHaveLength(2);
      expect(closed).toHaveBeenCalledTimes(1);
      expect(voice.transport.getProducer("camera")?.closed).toBe(false);
   });

   it("closes the camera at the SFU while the gateway is down and resends camera off on reconnect", async () => {
      const { voice, server, gateway } = session;
      await voice.device.openCamera(videoTrack());
      const update = vi.spyOn(gateway, "updateVoiceState").mockRejectedValueOnce(new Error("Gateway disconnected"));

      await voice.device.closeCamera();

      expect(server.sent("close_producer")).toHaveLength(1);
      expect(voice.transport.getProducer("camera")).toBeUndefined();

      gateway.emit("status_changed", "authenticated");
      expect(update).toHaveBeenCalledTimes(2);
      expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ isCameraOn: false }), "channel", null);
   });

   it("does not retry a close in a different call", async () => {
      const { voice, server, manager } = session;
      await voice.device.openCamera(videoTrack());
      server.errors.set("close_producer", VoiceSignallingErrorCode.WRONG_STATE);
      await expect(voice.device.closeCamera()).rejects.toThrow();

      await manager.connectVoice(null, "another-channel");
      expect(server.sent("close_producer")).toHaveLength(1);
   });

   it("receives remote media paused until playback is selected, then closes it", async () => {
      const { voice, server } = session;
      const remote = server.addProducer();

      const received = await voice.transport.createConsumer(remote.userId, remote.kind);

      expect(received.track.kind).toBe("audio");
      expect(received.paused).toBe(true);
      expect(voice.transport.getConsumer(remote.userId, remote.kind)).toBe(received);

      await voice.transport.closeConsumer(received.id);

      expect(received.closed).toBe(true);
      expect(voice.transport.getConsumers()).toEqual([]);
   });

   it("recovers only the missing microphone when resume replays no events", async () => {
      const { voice, server } = session;
      vi.useFakeTimers();
      const first = server.addProducer();
      const playing = await voice.transport.createConsumer(first.userId, first.kind);
      playing.resume();

      server.addProducer("stream_video", "other");
      const next = server.addProducer("microphone", "other");
      server.autoReply = false;
      const request = voice.transport.createConsumer(next.userId, next.kind);
      await vi.advanceTimersByTimeAsync(0);
      server.socket.close(1006);
      await expect(request).rejects.toMatchObject({ code: VoiceSignallingErrorCode.WRONG_STATE });

      server.autoReply = true;
      await vi.advanceTimersByTimeAsync(2000);

      expect(voice.transport.getConsumers().map((consumer) => consumer.producerId)).toEqual([first.producerId, next.producerId]);
      expect(voice.transport.getConsumer(first.userId, first.kind)).toBe(playing);
      expect(playing.paused).toBe(false);
      expect(playing.closed).toBe(false);
      expect(server.sent("consume").map(({ d }) => d.producerId)).toEqual([first.producerId, next.producerId, next.producerId]);
   });

   it("uses the latest mute and deafen settings after two speakers recover together", async () => {
      vi.useFakeTimers();
      const { voice, server, manager } = session;
      voice.transport.on("consumer_created", () => manager.applyVoiceState());
      const speakers = ["one", "two"].map((id) => server.addProducer("microphone", id));

      server.socket.close(1006);
      await Promise.all(speakers.map((speaker) => expect(voice.transport.createConsumer(speaker.userId, speaker.kind)).rejects.toThrow()));
      server.autoReply = false;
      await vi.advanceTimersByTimeAsync(2000);
      expect(server.sent("consume")).toHaveLength(2);

      server.socket.close(1006);
      const preferences = speakers.map(({ userId }) => ({
         userId,
         microphoneVolume: 100,
         streamVolume: 100,
         isMicrophoneMuted: userId === "one",
         isStreamMuted: false,
      }));
      manager.voiceState.updateVoicePreferences(preferences);
      await manager.voiceState.updateGatewayVoiceState({ isAudioDeafened: true });

      server.autoReply = true;
      await vi.advanceTimersByTimeAsync(2000);
      expect(voice.transport.getConsumers()).toHaveLength(2);
      expect(server.sent("resume_consumer")).toHaveLength(0);

      await manager.voiceState.updateGatewayVoiceState({ isAudioDeafened: false });
      expect(voice.transport.getConsumer("one", "microphone")?.paused).toBe(true);
      expect(voice.transport.getConsumer("two", "microphone")?.paused).toBe(false);
      expect(server.sent("resume_consumer")).toHaveLength(1);
   });

   it("shares pending subscriptions and retries transient failures only after signaling resumes", async () => {
      vi.useFakeTimers();
      const { voice, server } = session;
      const remote = server.addProducer();
      server.errors.set("consume", VoiceSignallingErrorCode.WRONG_STATE);
      const subscribe = () => voice.transport.createConsumer(remote.userId, remote.kind);

      await Promise.all([expect(subscribe()).rejects.toThrow(), expect(subscribe()).rejects.toThrow()]);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(server.sent("consume")).toHaveLength(1);

      server.errors.clear();
      server.socket.close(1006);
      await vi.advanceTimersByTimeAsync(2000);
      expect(voice.transport.getConsumers()).toHaveLength(1);
      expect(await subscribe()).toBe(voice.transport.getConsumers()[0]);
      expect(server.sent("consume")).toHaveLength(2);
   });

   it.each(["leave", "departure", "cancel", "refused"])("stops subscription retries on %s", async (action) => {
      vi.useFakeTimers();
      const { voice, server, manager } = session;
      const remote = server.addProducer();
      server.errors.set("consume", action === "refused" ? VoiceSignallingErrorCode.ROUTER_CANT_CONSUME : VoiceSignallingErrorCode.WRONG_STATE);
      await expect(voice.transport.createConsumer(remote.userId, remote.kind)).rejects.toThrow();

      if (action === "leave") {
         await manager.disconnectVoice();
         await manager.connectVoice(null, "another-channel");
      }
      if (action === "departure") server.socket.dispatch("producer_closed", remote);
      if (action === "cancel") voice.transport.cancelSubscription(remote.producerId);

      server.errors.clear();
      await vi.advanceTimersByTimeAsync(1500);
      server.socket.close(1006);
      await vi.advanceTimersByTimeAsync(5000);
      expect(server.sent("consume")).toHaveLength(1);
      expect(voice.transport.getConsumers()).toEqual([]);
   });

   it("attaches a replayed consumer once when the microphone is still wanted", async () => {
      const { voice, server } = session;
      const remote = server.addProducer();
      vi.useFakeTimers();
      interruptCreation("consume");

      await expect(voice.transport.createConsumer(remote.userId, remote.kind)).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(2000);

      expect(voice.transport.getConsumers().map((consumer) => consumer.id)).toEqual(["orphan"]);
      expect(server.sent("close_consumer")).toHaveLength(0);
      expect(server.sent("consume")).toHaveLength(1);
   });

   it("closes a replayed consumer if the listener stopped watching before resume", async () => {
      const { voice, server } = session;
      const remote = server.addProducer("stream_video");
      vi.useFakeTimers();
      interruptCreation("consume");

      await expect(voice.transport.createConsumer(remote.userId, remote.kind)).rejects.toMatchObject({ code: VoiceSignallingErrorCode.WRONG_STATE });
      voice.transport.cancelSubscription(remote.producerId);
      await vi.advanceTimersByTimeAsync(2000);

      expect(voice.transport.getConsumers()).toHaveLength(0);
      expect(server.sent("close_consumer").map(({ d }) => d.consumerId)).toEqual(["orphan"]);
      expect(server.sent("close_producer")).toHaveLength(0);

      const retry = await voice.transport.createConsumer(remote.userId, remote.kind);
      expect(voice.transport.getConsumers()).toEqual([retry]);
      expect(server.sent("close_consumer")).toHaveLength(1);
   });

   it("retries an interrupted orphan close until the SFU confirms the consumer is gone", async () => {
      const { voice, server } = session;
      const remote = server.addProducer("stream_video");
      vi.useFakeTimers();
      interruptCreation("consume");

      await expect(voice.transport.createConsumer(remote.userId, remote.kind)).rejects.toThrow();
      voice.transport.cancelSubscription(remote.producerId);
      server.autoReply = false;
      await vi.advanceTimersByTimeAsync(2000);
      expect(server.sent("close_consumer")).toHaveLength(1);

      server.socket.close(1006);
      server.autoReply = true;
      server.errors.set("close_consumer", VoiceSignallingErrorCode.UNKNOWN_CONSUMER);
      await vi.advanceTimersByTimeAsync(2000);
      expect(server.sent("close_consumer").map(({ d }) => d.consumerId)).toEqual(["orphan", "orphan"]);

      server.socket.close(1006);
      await vi.advanceTimersByTimeAsync(2000);
      expect(server.sent("close_consumer")).toHaveLength(2);
   });

   it("reports a server refusal without retaining a consumer", async () => {
      const { voice, server } = session;
      const remote = server.addProducer();
      server.errors.set("consume", VoiceSignallingErrorCode.WRONG_STATE);

      await expect(voice.transport.createConsumer(remote.userId, remote.kind)).rejects.toThrow();

      expect(voice.transport.getConsumers()).toEqual([]);
   });

   it("releases a stream consumer if the listener cancels during resubscription on resume", async () => {
      vi.useFakeTimers();
      const { voice, server } = session;
      const remote = server.addProducer("stream_video");
      server.errors.set("consume", VoiceSignallingErrorCode.WRONG_STATE);
      await expect(voice.transport.createConsumer(remote.userId, remote.kind)).rejects.toThrow();

      server.errors.clear();
      server.autoReply = false;
      server.socket.close(1006);
      await vi.advanceTimersByTimeAsync(2000);
      expect(server.sent("consume")).toHaveLength(2);

      voice.transport.cancelSubscription(remote.producerId);

      server.autoReply = true;
      server.respond(server.socket, server.sent("consume")[1]);
      await vi.advanceTimersByTimeAsync(5000);
      expect(voice.transport.getConsumers()).toEqual([]);
      expect(server.sent("close_consumer")).toHaveLength(1);
      expect(server.sent("consume")).toHaveLength(2);
   });

   it("does not retain a consumer if its producer leaves during subscription", async () => {
      const { voice, server } = session;
      const remote = server.addProducer();
      server.autoReply = false;

      const pending = voice.transport.createConsumer(remote.userId, remote.kind);
      const rejected = expect(pending).rejects.toMatchObject({ code: VoiceTransportErrorCode.REMOTE_PRODUCER_DELETED });
      await vi.waitFor(() => expect(server.sent("consume")).toHaveLength(1));

      server.socket.dispatch("producer_closed", remote);
      server.autoReply = true;
      server.respond(server.socket, server.sent("consume")[0]);

      await rejected;
      expect(voice.transport.getConsumers()).toEqual([]);
   });

   async function receiveMicrophone() {
      const { voice, server, manager } = session;
      const remote = server.addProducer();
      const received = await voice.transport.createConsumer(remote.userId, remote.kind);
      const preferences = [{ userId: remote.userId, microphoneVolume: 100, streamVolume: 100, isMicrophoneMuted: false, isStreamMuted: false }];
      const setDeafened = (isAudioDeafened: boolean) =>
         voice.transport.applyVoiceState({ ...manager.voiceState.gatewayVoiceState, isAudioDeafened }, manager.voiceState.localVoiceState, preferences);

      return { received, setDeafened };
   }

   it("retries an offline undeafen once signaling resumes", async () => {
      const { server } = session;
      const { received, setDeafened } = await receiveMicrophone();

      await setDeafened(false);
      await setDeafened(true);
      expect(received.paused).toBe(true);

      vi.useFakeTimers();
      server.socket.close(1006);
      await expect(setDeafened(false)).rejects.toMatchObject({ code: VoiceSignallingErrorCode.WRONG_STATE });
      expect(received.paused).toBe(false);

      await vi.advanceTimersByTimeAsync(2000);
      expect(server.sent("resume_consumer").map(({ d }) => d.consumerId)).toEqual([received.id, received.id]);

      await setDeafened(false);
      expect(server.sent("resume_consumer")).toHaveLength(2);
   });

   it("respects a new deafen after losing the resume acknowledgement", async () => {
      const { server } = session;
      const { received, setDeafened } = await receiveMicrophone();

      vi.useFakeTimers();
      server.autoReply = false;
      const resume = setDeafened(false);
      await vi.waitFor(() => expect(server.sent("resume_consumer")).toHaveLength(1));

      server.socket.close(1006);
      await expect(resume).rejects.toThrow();
      await expect(setDeafened(true)).rejects.toThrow();

      server.autoReply = true;
      await vi.advanceTimersByTimeAsync(2000);

      expect(received.paused).toBe(true);
      expect(server.sent("resume_consumer")).toHaveLength(1);
      expect(server.sent("pause_consumer").map(({ d }) => d.consumerId)).toEqual([received.id]);
   });

   it("retries a rejected pause when the same preferences are applied again", async () => {
      const { voice, server, manager } = session;
      const remote = server.addProducer("stream_audio");
      const received = await voice.transport.createConsumer(remote.userId, remote.kind);
      const preference = { userId: remote.userId, microphoneVolume: 100, streamVolume: 100, isMicrophoneMuted: false, isStreamMuted: false };
      const apply = (isStreamMuted: boolean) =>
         voice.transport.applyVoiceState(manager.voiceState.gatewayVoiceState, manager.voiceState.localVoiceState, [{ ...preference, isStreamMuted }]);

      await apply(false);
      server.errors.set("pause_consumer", VoiceSignallingErrorCode.WRONG_STATE);
      await expect(apply(true)).rejects.toThrow();
      expect(received.paused).toBe(true);

      server.errors.delete("pause_consumer");
      await apply(true);
      await apply(true);
      expect(server.sent("pause_consumer")).toHaveLength(2);
   });

   it("reports resume errors to the caller instead of silently accepting them", async () => {
      const { voice, server } = session;
      const remote = server.addProducer();
      const received = await voice.transport.createConsumer(remote.userId, remote.kind);
      server.errors.set("resume_consumer", VoiceSignallingErrorCode.WRONG_STATE);

      await expect(voice.transport.resumeConsumer(received.id)).rejects.toThrow();

      expect(received.paused).toBe(true);
   });

   it.each(["send", "recv"] as const)("immediately restarts only the %s transport when its disconnection becomes a failure", async (direction) => {
      vi.useFakeTimers();
      const { voice, server, handlers } = session;
      const [send, receive] = handlers;
      send.setConnectionState("connected");
      receive.setConnectionState("connected");

      const handler = direction === "send" ? send : receive;
      const transport = direction === "send" ? voice.transport.sendTransport : voice.transport.recvTransport;
      const applyRestart = vi.spyOn(handler, "restartIce");

      handler.setConnectionState("disconnected");
      await vi.advanceTimersByTimeAsync(2_000);

      expect(server.sent("restart_ice")).toHaveLength(0);

      handler.setConnectionState("failed");
      await vi.advanceTimersByTimeAsync(0);

      expect(server.sent("restart_ice").map(({ d }) => d.transportId)).toEqual([transport?.id]);
      expect(applyRestart).toHaveBeenCalledOnce();

      handler.setConnectionState("connected");
      await vi.advanceTimersByTimeAsync(5_000);

      expect(voice.status).toBe("ready");
      expect(server.sent("restart_ice")).toHaveLength(1);
   });

   it("backs off failed ICE requests until a restart succeeds without another state change", async () => {
      vi.useFakeTimers();
      const { server, handlers } = session;
      const restart = vi.spyOn(handlers[0], "restartIce");
      server.errors.set("restart_ice", VoiceSignallingErrorCode.WRONG_STATE);

      handlers[0].setConnectionState("failed");
      await vi.advanceTimersByTimeAsync(0);

      const delays = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000];
      for (const [index, delay] of delays.entries()) {
         await vi.advanceTimersByTimeAsync(delay - 1);
         expect(server.sent("restart_ice")).toHaveLength(index + 1);

         if (index === delays.length - 1) server.errors.delete("restart_ice");
         await vi.advanceTimersByTimeAsync(1);
      }

      expect(restart).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(server.sent("restart_ice")).toHaveLength(delays.length + 1);
   });

   it.each(["recover", "close", "replace", "reset"])("stops pending ICE retries on %s", async (action) => {
      vi.useFakeTimers();
      const { voice, server, handlers } = session;
      server.errors.set("restart_ice", VoiceSignallingErrorCode.WRONG_STATE);

      handlers[0].setConnectionState("failed");
      await vi.advanceTimersByTimeAsync(0);

      if (action === "recover") handlers[0].setConnectionState("connected");
      if (action === "close") voice.transport.sendTransport?.close();
      if (action === "replace") await voice.transport.createSendTransport(testFakeParameters.generateTransportRemoteParameters());
      if (action === "reset") voice.transport.reset();

      await vi.advanceTimersByTimeAsync(60_000);
      expect(server.sent("restart_ice")).toHaveLength(1);
   });

   it("restarts a transport after it stays disconnected for five seconds", async () => {
      vi.useFakeTimers();
      const { voice, server, handlers } = session;

      handlers[1].setConnectionState("disconnected");
      await vi.advanceTimersByTimeAsync(4_999);

      expect(server.sent("restart_ice")).toHaveLength(0);

      await vi.advanceTimersByTimeAsync(1);

      expect(server.sent("restart_ice").map(({ d }) => d.transportId)).toEqual([voice.transport.recvTransport?.id]);
   });

   it("skips a restart when the transport recovers during the grace period", async () => {
      vi.useFakeTimers();
      const { voice, server, handlers } = session;
      const [send] = handlers;

      send.setConnectionState("disconnected");
      await vi.advanceTimersByTimeAsync(4_000);
      send.setConnectionState("connected");
      await vi.advanceTimersByTimeAsync(2_000);

      expect(voice.status).toBe("ready");
      expect(server.sent("restart_ice")).toHaveLength(0);
   });

   it("waits for the first restart to finish applying before starting the second", async () => {
      vi.useFakeTimers();
      const { voice, server, handlers } = session;
      const [send, receive] = handlers;
      const { promise: applyRestart, resolve: finishRestart } = Promise.withResolvers<void>();
      const restartSend = vi.spyOn(send, "restartIce").mockReturnValue(applyRestart);
      const sendId = voice.transport.sendTransport?.id;
      const receiveId = voice.transport.recvTransport?.id;

      try {
         send.setConnectionState("failed");
         await vi.advanceTimersByTimeAsync(0);

         expect(server.sent("restart_ice").map(({ d }) => d.transportId)).toEqual([sendId]);
         expect(restartSend).toHaveBeenCalledOnce();

         send.setConnectionState("connected");
         receive.setConnectionState("failed");
         await vi.advanceTimersByTimeAsync(0);

         expect(server.sent("restart_ice")).toHaveLength(1);
      } finally {
         finishRestart();
      }

      await vi.advanceTimersByTimeAsync(0);

      expect(server.sent("restart_ice").map(({ d }) => d.transportId)).toEqual([sendId, receiveId]);
   });

   it("skips a queued restart when the second transport recovers before its turn", async () => {
      vi.useFakeTimers();
      const { voice, server, handlers } = session;
      const [send, receive] = handlers;
      server.autoReply = false;

      send.setConnectionState("failed");
      receive.setConnectionState("failed");
      receive.setConnectionState("connected");

      server.autoReply = true;
      server.respond(server.socket, server.sent("restart_ice")[0]);
      await vi.advanceTimersByTimeAsync(0);

      expect(server.sent("restart_ice").map(({ d }) => d.transportId)).toEqual([voice.transport.sendTransport?.id]);
   });

   it("releases tracks and peer listings when reset", async () => {
      const { voice, server } = session;
      const local = await voice.transport.createProducer("microphone", audioTrack());
      const remote = server.addProducer();
      const received = await voice.transport.createConsumer(remote.userId, remote.kind);

      voice.transport.reset();

      expect(local.closed).toBe(true);
      expect(received.closed).toBe(true);
      expect(voice.transport.getRemoteProducers()).toEqual([]);
      expect(voice.transport.getProducers()).toEqual([]);
      expect(voice.transport.getConsumers()).toEqual([]);
      expect(voice.transport.status).toBe("idle");
   });
});

describe("relay selection", () => {
   it("can connect directly when optional relay credentials are unavailable", async () => {
      vi.mocked(fetch).mockRejectedValue(new Error("relay offline"));

      await session.manager.connectVoice(null, "channel");

      expect(session.voice.status).toBe("ready");
   });

   it("connects with TURN credentials when a relay is required", async () => {
      session.voice.transport.iceTransportPolicy = "relay";

      await session.manager.connectVoice(null, "channel");

      expect(session.voice.status).toBe("ready");
      expect(fetch).toHaveBeenCalledWith("https://voice.test/voice/ice-servers", expect.objectContaining({ headers: { Authorization: "Bearer test-token" } }));
   });

   it.each(["unavailable", "STUN-only"])("fails without falling back to a direct connection for %s relay credentials", async (failure) => {
      session.voice.transport.iceTransportPolicy = "relay";
      if (failure === "unavailable") vi.mocked(fetch).mockRejectedValue(new Error("offline"));
      else vi.mocked(fetch).mockResolvedValue(Response.json({ iceServers: [{ urls: "stun:stun.test" }] }));

      await expect(session.manager.connectVoice(null, "channel")).rejects.toThrow(/relay/i);

      expect(session.voice.transport.sendTransport).toBeUndefined();
      expect(session.voice.status).toBe("idle");
   });
});
