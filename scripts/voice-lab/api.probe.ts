import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Gateway } from "../../packages/huginn-api/src/gateway";
import {
   audioTrack,
   videoTrack,
   createVoiceSession,
   installVoiceEnvironment,
   type VoiceTestSession,
   VoiceTestSocket,
} from "../../packages/huginn-api/src/tests/voice-test-utils";
import { GatewayCode, GatewayOperations, VoiceOperations } from "../../packages/huginn-shared/src/index";

let session: VoiceTestSession;

beforeEach(() => {
   vi.useFakeTimers();
   installVoiceEnvironment();
   session = createVoiceSession();
});

afterEach(() => {
   session.voice.signaling.close();
   vi.useRealTimers();
   vi.unstubAllGlobals();
});

function observe(promise: Promise<unknown>) {
   const result = { status: "pending" };
   void promise.then(
      () => (result.status = "resolved"),
      () => (result.status = "rejected"),
   );
   return result;
}

it.each(["after HELLO", "during setup"])("leave settles a join %s", async (phase) => {
   const { manager, server } = session;
   const reply = server.respond.bind(server);
   server.respond = (socket, message) => {
      if (phase === "during setup" && message.op === VoiceOperations.IDENTIFY) reply(socket, message);
   };
   const result = observe(manager.connectVoice(null, "a"));
   await vi.advanceTimersByTimeAsync(1);
   await manager.disconnectVoice();
   await vi.advanceTimersByTimeAsync(120_000);

   expect(result.status).toBe("rejected");
});

it("does not satisfy a cancelled join with another channel's ready", async () => {
   const { manager, server } = session;
   const reply = server.respond.bind(server);
   server.respond = () => {};
   const result = observe(manager.connectVoice(null, "a"));
   await vi.advanceTimersByTimeAsync(1);
   await manager.disconnectVoice();

   server.respond = reply;
   await manager.connectVoice(null, "b");
   await vi.advanceTimersByTimeAsync(1);
   expect(result.status).toBe("rejected");
});

it("can retry a join after state confirmation with no token", async () => {
   const { manager, gateway } = session;
   const normal = gateway.updateVoiceState.bind(gateway);
   gateway.updateVoiceState = async (flags, channelId, guildId) => {
      gateway.emit("voice_state_update", { ...flags, channelId, guildId, userId: gateway.user.id, sessionId: gateway.sessionId });
   };
   const first = observe(manager.connectVoice(null, "a"));
   await vi.advanceTimersByTimeAsync(16_000);
   expect(first.status).toBe("rejected");

   gateway.updateVoiceState = normal;
   const retry = observe(manager.connectVoice(null, "a"));
   await vi.advanceTimersByTimeAsync(16_000);
   expect(retry.status).toBe("resolved");
});

it.each(["peer_left", "producer_closed", "snapshot"])("excludes departed producers at readiness after %s", async (event) => {
   const { manager, voice, server } = session;
   const producer = { userId: "peer", producerId: "old", kind: "microphone" as const };
   if (event === "snapshot") server.producers.push(producer);

   server.autoReply = false;
   const join = manager.connectVoice(null, "a");
   await vi.advanceTimersByTimeAsync(1);
   expect(server.sent("create_transport")).toHaveLength(1);
   if (event !== "snapshot") server.socket.dispatch("producer_created", producer);
   if (event === "peer_left") server.socket.dispatch(event, { userId: "peer", producerIds: ["old"], consumerIds: [] });
   else server.socket.dispatch("producer_closed", producer);

   server.autoReply = true;
   server.respond(server.socket, server.sent("create_transport")[0]);
   await join;
   expect(voice.transport.getRemoteProducers()).toEqual([]);
});

it("recovers after the replay window overflows", async () => {
   const { manager, server, voice } = session;
   await manager.connectVoice(null, "a");
   const reply = server.respond.bind(server);
   server.respond = (socket, message) => {
      if (message.op === VoiceOperations.RESUME) socket.close(GatewayCode.INVALID_SEQ);
      else reply(socket, message);
   };
   server.socket.close(1006);
   await vi.advanceTimersByTimeAsync(120_000);

   expect(voice.status).toBe("ready");
   expect(server.messages.filter((m) => m.op === VoiceOperations.RESUME)).toHaveLength(1);
   expect(server.messages.filter((m) => m.op === VoiceOperations.IDENTIFY)).toHaveLength(2);
   expect(server.sent("create_transport").map(({ d }) => d.direction)).toEqual(["send", "recv", "send", "recv"]);
});

it("removes a producer closed after setup", async () => {
   const { manager, voice, server } = session;
   await manager.connectVoice(null, "a");
   const producer = server.addProducer();
   server.socket.dispatch("producer_closed", producer);
   expect(voice.transport.getRemoteProducers()).toEqual([]);
});

it("does not carry queued producers into a different call", async () => {
   const { manager, voice, server } = session;
   server.autoReply = false;
   const first = observe(manager.connectVoice(null, "a"));
   await vi.advanceTimersByTimeAsync(1);
   server.addProducer();
   server.producers.length = 0;
   await manager.disconnectVoice();
   await vi.advanceTimersByTimeAsync(1);
   expect(first.status).toBe("rejected");

   server.autoReply = true;
   await manager.connectVoice(null, "b");
   expect(voice.transport.getRemoteProducers()).toEqual([]);
});

it.each([0, 40, 250, 800, 2000, 8000, 14999, 15001, 45000])("gateway reply after %i ms converges or cleans up", async (delay) => {
   const { gateway, manager, voice } = session;
   const normal = gateway.updateVoiceState.bind(gateway);
   gateway.updateVoiceState = async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, delay));
      await normal(...args);
   };
   const join = observe(manager.connectVoice(null, "a"));
   await vi.advanceTimersByTimeAsync(60000);
   expect(join.status).toBe(delay < 15000 ? "resolved" : "rejected");
   expect(manager.voiceState.gatewayVoiceState.channelId).toBe(voice.status === "ready" ? "a" : null);
});

it.each([0, 20, 200, 3000, 14999, 15001])("heartbeat ACK at %i ms", async (delay) => {
   const { server, manager } = session;
   await manager.connectVoice(null, "a");
   const reply = server.respond.bind(server);
   server.respond = (socket, message) => {
      if (message.op === VoiceOperations.HEARTBEAT) setTimeout(() => reply(socket, message), delay);
      else reply(socket, message);
   };
   await vi.advanceTimersByTimeAsync(48_000);
   expect(server.sockets).toHaveLength(delay < 15000 ? 1 : 2);
});

it.each(["all", "relay"] as const)("hung TURN request respects %s policy", async (policy) => {
   const { voice, manager } = session;
   voice.transport.iceTransportPolicy = policy;
   vi.mocked(fetch).mockImplementation(
      (_url, options) =>
         new Promise((_res, reject) => {
            options?.signal?.addEventListener("abort", () => reject(new Error("offline")));
         }),
   );

   const join = observe(manager.connectVoice(null, "a"));
   await vi.advanceTimersByTimeAsync(21_000);
   expect(join.status).toBe(policy === "all" ? "resolved" : "rejected");
});

it("limits time spent waiting for setup while heartbeats succeed", async () => {
   const { manager, server } = session;
   server.autoReply = false;
   const result = observe(manager.connectVoice(null, "a"));
   await vi.advanceTimersByTimeAsync(300_000);
   expect(server.sent("create_transport")).toHaveLength(1);
   expect(result.status).toBe("rejected");
});

it("does not allow old TURN completion to disrupt a new call", async () => {
   const { manager, voice } = session;
   let release!: () => void;
   vi.mocked(fetch).mockImplementationOnce(
      () =>
         new Promise<Response>((resolve) => {
            release = () => resolve(Response.json({ iceServers: [] }));
         }),
   );
   const first = observe(manager.connectVoice(null, "a"));
   await vi.advanceTimersByTimeAsync(1);
   await manager.disconnectVoice();
   await manager.connectVoice(null, "b");
   const transport = voice.transport.sendTransport!.id;
   release();
   await vi.advanceTimersByTimeAsync(100);

   expect({ first: first.status, channel: voice.signaling.connectionData?.channelId, transport: voice.transport.sendTransport?.id }).toEqual({
      first: "rejected",
      channel: "b",
      transport,
   });
});

it.each(["matching", "other-session", "old-flags", "other-user"])("gateway confirmation from %s", async (source) => {
   const socket = { send: vi.fn(), close: vi.fn() } as unknown as WebSocket;
   const gateway = new Gateway(session.client, { createSocket: () => socket });
   const deliver = (data: unknown) => socket.onmessage?.(new MessageEvent("message", { data: JSON.stringify(data) }));
   const connection = gateway.connect();
   await vi.advanceTimersByTimeAsync(1);
   deliver({ op: GatewayOperations.HELLO, d: { sessionId: "current", heartbeatInterval: 40000 } });
   await connection;
   deliver({ op: GatewayOperations.DISPATCH, s: 0, t: "ready", d: { user: { id: "me" } } });
   await vi.advanceTimersByTimeAsync(1);
   const flags = { isAudioDeafened: false, isAudioMuted: true, isScreenSharing: false, isAudioStreaming: false, isCameraOn: false, isCameraInverted: false };
   const update = observe(gateway.updateVoiceState(flags, "a", null));
   await vi.advanceTimersByTimeAsync(1);
   expect(socket.send).toHaveBeenCalledOnce();
   const confirmed = { ...flags, userId: "me", sessionId: "current", channelId: "a", guildId: null };
   deliver({
      op: GatewayOperations.DISPATCH,
      s: 1,
      t: "voice_state_update",
      d: {
         ...confirmed,
         sessionId: source === "other-session" ? "old" : "current",
         isAudioMuted: source !== "old-flags",
         userId: source === "other-user" ? "peer" : "me",
      },
   });
   await vi.advanceTimersByTimeAsync(100);
   const early = update.status;
   deliver({ op: GatewayOperations.DISPATCH, s: 2, t: "voice_state_update", d: confirmed });
   await vi.advanceTimersByTimeAsync(1);
   gateway.close();
   expect(update.status).toBe("resolved");
   expect(early).toBe(source === "matching" ? "resolved" : "pending");
});

it.each(["microphone", "camera"] as const)("single %s publication when opening twice in the same tick", async (kind) => {
   const { manager, voice, server } = session;
   await manager.connectVoice(null, "a");
   const open = () => voice.transport.createProducer(kind, kind === "camera" ? videoTrack() : audioTrack());
   const results = await Promise.allSettled([open(), open()]);
   expect({
      commands: server.sent("produce").length,
      accepted: results.filter((x) => x.status === "fulfilled").length,
      local: voice.transport.getProducers().length,
   }).toEqual({ commands: 1, accepted: 1, local: 1 });
});

it("retries a failed ICE request without a second connection change", async () => {
   const { manager, handlers, voice, server } = session;
   await manager.connectVoice(null, "a");
   server.errors.set("restart_ice", 2003);
   handlers[0].setConnectionState("failed");
   await vi.advanceTimersByTimeAsync(1);
   expect(voice.status).toBe("disconnected");
   server.errors.delete("restart_ice");
   await vi.advanceTimersByTimeAsync(120000);
   expect(server.sent("restart_ice").length).toBeGreaterThan(1);
});

it.each([null, "guild"])("server-originated leave closes voice for guild %s", async (guildId) => {
   const { manager, gateway, voice } = session;
   await manager.connectVoice(guildId, "a");
   gateway.emit("voice_state_update", { ...manager.voiceState.gatewayVoiceState, channelId: null, guildId: null });
   await vi.advanceTimersByTimeAsync(1);
   expect(voice.status).toBe("idle");
});

it("keeps local mute active through an older gateway echo", async () => {
   const { manager, voice, gateway } = session;
   await manager.connectVoice(null, "a");
   await voice.device.openMicrophone(audioTrack());
   const normal = gateway.updateVoiceState.bind(gateway);
   gateway.updateVoiceState = async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      await normal(...args);
   };
   const older = manager.voiceState.updateGatewayVoiceState({ isCameraInverted: true });
   await vi.advanceTimersByTimeAsync(200);
   const mute = manager.voiceState.updateGatewayVoiceState({ isAudioMuted: true });
   const mic = voice.transport.getProducer("microphone")!;
   expect(mic.paused).toBe(true);
   await vi.advanceTimersByTimeAsync(201);
   const pausedDuringEcho = mic.paused;

   await vi.advanceTimersByTimeAsync(200);
   await Promise.all([older, mute]);
   expect(mic.paused).toBe(true);
   expect(pausedDuringEcho).toBe(true);
});

it("does not leave a partial screen share if publishing its audio fails", async () => {
   const { manager, voice, server } = session;
   await manager.connectVoice(null, "a");
   const reply = server.respond.bind(server);
   server.respond = (socket, message) => {
      if (message.t === "produce" && message.d.kind === "stream_audio") {
         socket.dispatch("produce_result", { error: 2003, nonce: message.d.nonce });
      } else reply(socket, message);
   };
   await expect(voice.stream.openStream(videoTrack(), audioTrack())).rejects.toThrow();
   expect({ video: !!voice.transport.getProducer("stream_video"), sharing: manager.voiceState.gatewayVoiceState.isScreenSharing }).toEqual({
      video: false,
      sharing: false,
   });
});

it("keeps camera state consistent when close is rejected", async () => {
   const { manager, voice, server } = session;
   await manager.connectVoice(null, "a");
   await voice.device.openCamera(videoTrack());
   server.errors.set("close_producer", 2003);
   await expect(voice.device.closeCamera()).rejects.toThrow();
   expect(manager.voiceState.gatewayVoiceState.isCameraOn).toBe(!!voice.transport.getProducer("camera"));
});

it("leaves no participant after cancellation before the gateway echo", async () => {
   const { manager, voice, gateway } = session;
   const normal = gateway.updateVoiceState.bind(gateway);
   gateway.updateVoiceState = async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 800));
      await normal(...args);
   };
   const join = observe(manager.connectVoice(null, "a"));
   await vi.advanceTimersByTimeAsync(200);
   const leave = observe(manager.disconnectVoice());
   await vi.advanceTimersByTimeAsync(2000);
   expect({ join: join.status, leave: leave.status, status: voice.status, channel: manager.voiceState.gatewayVoiceState.channelId }).toEqual({
      join: "rejected",
      leave: "resolved",
      status: "idle",
      channel: null,
   });
});

it("does not keep retrying a rejected but locally unexpired token", async () => {
   const { manager, voice, gateway, server } = session;
   await manager.connectVoice(null, "a");
   const reply = server.respond.bind(server);
   gateway.updateVoiceState = async (flags, channelId, guildId) => {
      gateway.emit("voice_state_update", { ...flags, channelId, guildId, userId: gateway.user.id, sessionId: gateway.sessionId });
   };
   server.respond = (socket, message) => {
      if (message.op === VoiceOperations.RESUME && message.d.token === "voice-token") socket.close(GatewayCode.AUTHENTICATION_FAILED);
      else reply(socket, message);
   };
   server.socket.close(1006);
   await vi.advanceTimersByTimeAsync(120_000);
   const resumes = server.messages.filter((m) => m.op === VoiceOperations.RESUME);
   expect({ status: voice.status, stale: resumes.length }).toMatchObject({ stale: 1 });
});

it.each(["leave", "timeout"])("settles the join when HELLO never arrives (%s)", async (action) => {
   const { manager, voice } = session;
   const receive = vi.spyOn(VoiceTestSocket.prototype, "receive").mockImplementation(() => {});
   try {
      const result = observe(manager.connectVoice(null, "a"));
      await vi.advanceTimersByTimeAsync(10);
      expect(voice.signaling.status).toBe("connected");
      if (action === "leave") await manager.disconnectVoice();
      await vi.advanceTimersByTimeAsync(300000);

      expect(result.status).toBe("rejected");
   } finally {
      receive.mockRestore();
   }
});

it.each([5, 59, 61, 300, 601, 1800])("recovers after %i seconds with signaling unavailable", async (seconds) => {
   const { manager, server, voice } = session;
   await manager.connectVoice(null, "a");
   const reply = server.respond.bind(server);
   const started = Date.now();
   server.respond = (socket, message) => {
      if (Date.now() - started < seconds * 1000) socket.close(1006);
      else if (seconds >= 60 && message.op === VoiceOperations.RESUME) socket.close(GatewayCode.INVALID_SESSION);
      else reply(socket, message);
   };
   server.socket.close(1006);
   await vi.advanceTimersByTimeAsync(seconds * 1000 + 6000);

   expect(voice.status).toBe("ready");
   expect(voice.signaling.connectionData?.channelId).toBe("a");
});

it.each([1, 4, 10, 30])("survives %i signaling interruptions while already joined", async (count) => {
   const { manager, server, voice } = session;
   await manager.connectVoice(null, "a");
   const original = voice.transport.sendTransport;
   for (let i = 0; i < count; i++) {
      server.socket.close(1006);
      await vi.advanceTimersByTimeAsync(2050);
      expect(voice.status).toBe("ready");
   }
   expect(voice.transport.sendTransport).toBe(original);
});

it("cancels the disconnected call without rejoining after network restoration", async () => {
   const { manager, voice, server } = session;
   await manager.connectVoice(null, "a");
   server.socket.close(1006);
   await vi.advanceTimersByTimeAsync(1900);
   await manager.disconnectVoice();
   await vi.advanceTimersByTimeAsync(600000);
   expect(voice.status).toBe("idle");
   expect(server.sockets).toHaveLength(1);
});
