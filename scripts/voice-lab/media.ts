import { chromium } from "../../node_modules/.pnpm/node_modules/playwright";
import { VoiceOperations } from "../../packages/huginn-shared/src/voice-types";
import { fixture, makePeer } from "./fixtures";
import { networkProfiles, startProxy, type Profile } from "./network";
import { start } from "./sfu";

const host = "127.0.0.1";
const mode = process.argv[2] ?? "matrix";
const modes = [
   "matrix",
   "outages",
   "tcp",
   "blocked",
   "check",
   "signal",
   "publish",
   "close",
   "overflow",
   "limit",
   "constrained",
   "handoff",
   "slow",
   "combined",
   "mute",
   "fastmute",
   "sweep",
   "cancel",
   "switch",
   "duplicate",
   "expiry",
   "retry",
   "duplex",
   "doublemute",
   "screen",
   "camera",
   "consumerequest",
   "consumereply",
];
if (!modes.includes(mode)) throw new Error("Unknown profile");
const port = 42481 + modes.indexOf(mode) * 2;
const { ws, media } = await start(port);
const bundle = await Bun.build({ entrypoints: [import.meta.dir + "/browser.ts"], target: "browser", format: "iife" });
if (!bundle.success) throw bundle.logs;
const script = await bundle.outputs[0].text();

const tcp = mode === "tcp";
let profile: Profile = { name: "clean", block: tcp || mode === "blocked" ? "both" : undefined };
if (mode === "slow") profile = { name: "cold-slow", delay: 170, jitter: 80, loss: 0.05 };
let signalBlocked = false;
const codes: number[] = [];
const proxy = await startProxy(port, profile);
const { udpPort } = proxy;

const persistentCameraOutage = mode === "camera" && process.argv.includes("--persistent");
let interrupted = false;
let interruptSubscription = false;
let replayed = 0;
let resumeStatus: "pending" | "confirmed" | undefined;
let resumeCommands = 0;
const isolatedJoin = ["cancel", "switch", "expiry", "retry"].includes(mode);
const gatewayMode = isolatedJoin || ["doublemute", "screen", "camera", "mute", "fastmute", "sweep"].includes(mode);
let echoDelay = mode === "mute" ? 1200 : 0;
const { ServerGateway } = await import("../../packages/huginn-server/src/gateway/server-gateway");
const gateway = new ServerGateway();
fixture.dispatch = (topic, t, d) => gateway.sendToTopic(topic, { op: 4, t, d } as never);
let releaseLookup: (() => void) | undefined;
const server = Bun.serve({
   hostname: host,
   port: 0,
   fetch(req, server) {
      const url = new URL(req.url);
      if (gatewayMode && url.pathname === "/gateway" && req.headers.get("origin") === url.origin) {
         const peer = makePeer();
         peer.context.gateway = true;
         if (server.upgrade(req, { data: peer })) return;
      }
      if (url.pathname === "/voice" && req.headers.get("origin") === url.origin && server.upgrade(req, { data: makePeer() })) return;
      if (url.pathname === "/voice/ice-servers" && mode === "switch" && !releaseLookup) {
         return new Response(
            new ReadableStream({
               start(controller) {
                  controller.enqueue(new TextEncoder().encode('{"iceServers":'));
                  releaseLookup = () => {
                     controller.enqueue(new TextEncoder().encode("[]}"));
                     controller.close();
                  };
               },
            }),
            { headers: { "Cache-Control": "no-store", "Content-Type": "application/json" } },
         );
      }
      if (url.pathname === "/voice/ice-servers") return Response.json({ iceServers: [] });
      if (url.pathname === "/client.js") return new Response(script, { headers: { "content-type": "application/javascript" } });
      return new Response('<script src="/client.js"></script>', { headers: { "content-type": "text/html" } });
   },
   websocket: {
      data: {} as ReturnType<typeof makePeer>,
      open(socket) {
         const peer = socket.data;
         peer.close = (code) => {
            codes.push(code);
            return socket.close(code);
         };
         if (peer.context.gateway) {
            peer.send = (message) => {
               const payload = JSON.parse(message);
               const delay = payload.t !== "ready" && payload.op === 4 ? echoDelay : 0;
               setTimeout(() => socket.send(message), delay);
               return 1;
            };
            void gateway._internalOnOpen(peer as never).then(async () => {
               const session = gateway.getSession(peer.context.sessionId)!;
               session.user = { id: "1" } as never;
               session.authSessionId = "1";
               session.properties = {} as never;
               peer.subscribe("a");
               peer.subscribe("b");
               peer.subscribe(session.sessionId);
               await session.enqueue(() => session.send({ op: 4, t: "ready", d: { user: session.user } } as never, true, false));
            });
            return;
         }
         peer.send = (message) => {
            const payload = JSON.parse(message);
            if (!interrupted && ((mode === "publish" && payload.t === "produce_result") || (mode === "close" && payload.t === "close_producer_result"))) {
               interrupted = true;
               socket.close(4007);
               return 0;
            }
            if (interruptSubscription && mode === "consumereply" && payload.t === "consume_result" && !interrupted) {
               // Simulate creation without a recoverable reply, even in the session replay buffer.
               ws.getSession(peer.context.sessionId)!.getMessages().delete(payload.s);
               interrupted = true;
               socket.close(4007);
               return 0;
            }
            if (resumeStatus === "pending") {
               if (payload.t === "resumed") resumeStatus = "confirmed";
               else if (payload.t) replayed++;
            }
            if (payload.t === "create_transport_result") {
               const params = payload.d.params;
               params.iceCandidates = params.iceCandidates.filter((candidate: any) => candidate.protocol === "udp" || tcp);
               for (const candidate of params.iceCandidates)
                  if (candidate.protocol === "udp" && (mode !== "duplex" || ws.getSession(peer.context.sessionId)?.user?.id === "1")) candidate.port = udpPort;
            }
            return socket.send(JSON.stringify(payload));
         };
         if (signalBlocked) socket.close(4007);
         else void ws._internalOnOpen(peer as never);
      },
      message(socket, message) {
         if (socket.data.context.gateway) {
            void gateway._internalOnMessage(socket.data as never, { json: () => JSON.parse(String(message)) } as never);
            return;
         }
         const request = JSON.parse(String(message));
         const dropAudio = mode === "screen" && request.t === "produce" && request.d.kind === "stream_audio";
         const dropClose = mode === "camera" && request.t === "close_producer" && (!interrupted || persistentCameraOutage);
         const dropConsume = interruptSubscription && mode === "consumerequest" && request.t === "consume" && !interrupted;
         if (interruptSubscription && request.op === VoiceOperations.RESUME) resumeStatus = "pending";
         if (dropAudio || dropClose || dropConsume) {
            interrupted = true;
            socket.close(4007);
            return;
         }
         if (request.t === "resume_consumer") resumeCommands++;
         void ws._internalOnMessage(socket.data as never, { json: () => JSON.parse(String(message)) } as never);
      },
      close(socket, code) {
         void (socket.data.context.gateway ? gateway : ws)._internalOnClose(socket.data as never, { code });
      },
   },
});

const browser = await chromium.launch({
   executablePath: mode === "camera" || mode === "screen" ? "/usr/bin/chromium" : undefined,
   args: ["--autoplay-policy=no-user-gesture-required", "--disable-background-networking"],
});
try {
   const page = await browser.newPage();
   const watchdog = setTimeout(() => {
      process.exitCode = 2;
      void page.close();
   }, 180_000);
   watchdog.unref();
   page.on("pageerror", (e) => console.error(e.message));
   await page.goto(
      server.url.href +
         (gatewayMode ? "?gateway" : "") +
         (isolatedJoin ? "#join" : mode === "duplicate" ? "#duplicate" : mode === "duplex" ? "#duplex" : mode === "doublemute" ? "#doublemute" : ""),
   );
   await page.evaluate(() => {
      window.lab.start().catch((e) => window.lab.events.push(e.message));
   });
   if (isolatedJoin) {
      await page.waitForFunction(() => window.manager && window.lab.peers.get("1")!.client.gateway.isAuthenticated);
      const inspect = async (step: string) => {
         const local = await page.evaluate(() => {
            const voice = window.lab.peers.get("1")!;
            return {
               join: window.outcome,
               status: voice.status,
               state: window.manager.voiceState.gatewayVoiceState.channelId,
               signaling: voice.signaling.connectionData?.channelId ?? null,
               transport: voice.transport.sendTransport?.id,
               events: window.lab.events.splice(0),
            };
         });
         const server = gateway.voiceManager.getVoiceState("1")?.channelId ?? null;
         const actual = media.routers
            .get(server ?? "")
            ?.peers.values()
            .next().value;
         const owned = local.transport ? !!actual?.transports.has(local.transport) : null;
         delete local.transport;
         const line = JSON.stringify({ step, server, owned, ...local });
         console.log(line);
         if (
            (owned === false && local.status === "ready") ||
            (local.status === "idle" && server) ||
            (mode === "switch" && local.join === "resolved") ||
            (step === "restored" && !owned)
         )
            process.exitCode = 1;
      };
      echoDelay = mode === "cancel" ? 800 : mode === "retry" ? 16000 : 0;
      await page.evaluate(() => {
         window.outcome = "pending";
         void window.manager.connectVoice(null, "a").then(
            () => (window.outcome = "resolved"),
            () => (window.outcome = "rejected"),
         );
      });
      if (mode === "cancel" || mode === "switch") {
         await Bun.sleep(200);
         if (mode === "switch" && !releaseLookup) throw new Error("Missing first ICE request");
         await page.evaluate(() => window.manager.disconnectVoice());
         await Bun.sleep(1000);
         await inspect("after leave");
         if (mode === "switch") {
            await page.evaluate(() => window.manager.connectVoice(null, "b"));
            await inspect("B ready");
            releaseLookup!();
            await Bun.sleep(500);
            await inspect("A lookup returned");
            await page.evaluate(() => window.lab.publish().catch((e) => window.lab.events.push(e.message)));
            await inspect("publish on B");
         }
      } else if (mode === "retry") {
         await Bun.sleep(16500);
         await inspect("after delayed gateway");
         echoDelay = 0;
         await page.evaluate(() => window.manager.connectVoice(null, "a").catch((e) => window.lab.events.push(e.message)));
         await inspect("retry");
      } else {
         await page.waitForFunction(() => window.outcome === "resolved");
         await inspect("before signaling outage");
         signalBlocked = true;
         for (const session of ws.sessions.values()) session.peer.close(4007);
         await Bun.sleep(65000);
         await inspect("after session expiry");
         signalBlocked = false;
         await Bun.sleep(8000);
         await inspect("restored");
      }
   } else if (mode === "duplicate" || mode === "publish" || mode === "close") {
      await page.waitForFunction(
         () =>
            window.lab.events.includes("fulfilled") ||
            window.lab.events.includes("1:disconnected") ||
            window.lab.peers.get("2")?.transport.getConsumers().length,
      );
      if (mode === "close") {
         await page.evaluate(() =>
            window.lab.peers
               .get("1")!
               .device.closeMicrophone()
               .catch((e) => window.lab.events.push(e.message)),
         );
      }
      await Bun.sleep(3500);
      const local = await page.evaluate(() => {
         const sender = window.lab.peers.get("1")!;
         return { status: sender.status, local: sender.transport.getProducers().length, events: window.lab.events };
      });
      const remote = [...media.routers.get("a")!.peers.values()].find((p) => p.userId === "1")!.producers.size;
      const line = JSON.stringify({ mode, interrupted, ...local, remote });
      console.log(line);
      if (local.local !== remote) process.exitCode = 1;
   } else {
      await page
         .waitForFunction(() => window.lab.peers.get("2")?.transport.getConsumers().length, undefined, { timeout: 10000 })
         .catch(async (e) => {
            console.error(await page.evaluate(() => window.lab.events));
            throw e;
         });

      async function sample() {
         return await page.evaluate(() => window.lab.stats());
      }

      if (mode === "camera" || mode === "screen") {
         const result = await page.evaluate(async (mode) => {
            const canvas = document.createElement("canvas");
            canvas.width = 320;
            canvas.height = 240;
            const ctx = canvas.getContext("2d")!;
            const timer = setInterval(() => {
               ctx.fillStyle = Date.now() % 2 ? "red" : "blue";
               ctx.fillRect(0, 0, 320, 240);
            }, 100);
            const video = canvas.captureStream(10).getVideoTracks()[0];
            const voice = window.lab.peers.get("1")!;
            const audio = voice.transport.getProducer("microphone")!.track!.clone();
            let operation = "open";
            try {
               if (mode === "screen") await voice.stream.openStream(video, audio, { useSimulcast: false });
               else {
                  await voice.device.openCamera(video);
                  operation = "close";
                  await voice.device.closeCamera();
               }
            } catch (error) {
               window.lab.events.push(String(error));
            }
            await new Promise((resolve) => setTimeout(resolve, 3500));
            setTimeout(() => clearInterval(timer), 4000);
            return { operation, status: voice.status, local: voice.transport.getProducers().map((p) => p.appData.mediaKind), events: window.lab.events };
         }, mode);
         const state = gateway.voiceManager.getVoiceState("1")!;
         const remote = [...media.routers.get("a")!.peers.values()].find((p) => p.userId === "1")!;
         const kinds = [...remote.producers.values()].map((p) => p.appData.mediaKind);
         const video = [...remote.producers.values()].find((p) => p.kind === "video");
         const bytes = async () => (await video?.getStats())?.reduce((sum, entry) => sum + entry.byteCount, 0) ?? 0;
         const videoId =
            video &&
            (await page.evaluate(async (mode) => {
               const receiver = window.lab.peers.get("2")!.transport;
               const consumer = await receiver.createConsumer("1", mode === "camera" ? "camera" : "stream_video");
               await receiver.resumeConsumer(consumer.id);
               consumer.resume();
               return consumer.id;
            }, mode));
         const before = await bytes();
         await Bun.sleep(1000);
         const videoBytes = (await bytes()) - before;
         const framesDecoded =
            videoId &&
            (await page.evaluate(async (id) => {
               const video = window.lab.peers
                  .get("2")!
                  .transport.getConsumers()
                  .find((c) => c.id === id)!;
               const entries = Array.from((await video.getStats()).values());
               return entries.find((s) => s.type === "inbound-rtp")?.framesDecoded ?? 0;
            }, videoId));
         const line = JSON.stringify({ mode, ...result, kinds, videoBytes, framesDecoded, camera: state.isCameraOn, screen: state.isScreenSharing });
         console.log(line);
         const stopped = result.local.length === 1 && result.local[0] === "microphone" && videoBytes === 0 && !framesDecoded;
         const flagsOff = !state.isCameraOn && !state.isScreenSharing && !state.isAudioStreaming;
         const recovered = result.status === "ready" && kinds.length === 1;
         if (!interrupted || !stopped || !flagsOff || !kinds.includes("microphone") || (!persistentCameraOutage && !recovered)) process.exitCode = 1;
      } else if (mode === "sweep") {
         await Bun.sleep(1000);
         for (const delay of [0, 80, 150, 250, 400, 700, 1200, 400, 700, 1200]) {
            echoDelay = delay;
            const result = await page.evaluate(async (delay) => {
               const state = window.manager.voiceState;
               const sender = window.lab.peers.get("1")!.transport.getProducer("microphone")!;
               const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
               await state.updateGatewayVoiceState({ isAudioMuted: false });
               await wait(300);
               const baseline = (await window.lab.stats()).peak;
               const gap = Math.max(40, Math.round(delay / 2));
               void state.updateGatewayVoiceState({ isCameraInverted: !state.gatewayVoiceState.isCameraInverted });
               await wait(gap);
               void state.updateGatewayVoiceState({ isAudioMuted: true });
               const start = performance.now();
               const transition = [];
               let paused = false;
               let silence = false;
               let toneReturned = false;
               while (performance.now() - start < delay + 350) {
                  if (paused !== sender.paused) {
                     paused = sender.paused;
                     transition.push({ paused, ms: Math.round(performance.now() - start) });
                  }
                  const { peak } = await window.lab.stats();
                  if (peak < 0.001) silence = true;
                  if (silence && peak > 0.2) toneReturned = true;
                  await wait(10);
               }
               return { delay, gap, baseline, transition, silence, toneReturned };
            }, delay);
            const line = JSON.stringify(result);
            console.log(line);
            if (result.transition.some((s) => !s.paused) || result.toneReturned) process.exitCode = 1;
         }
      } else if (gatewayMode) {
         const inspect = async (step: string) => {
            const state = await page.evaluate(() => ({
               muted: window.manager.voiceState.gatewayVoiceState.isAudioMuted,
               paused: window.lab.peers.get("1")!.transport.getProducer("microphone")!.paused,
            }));
            const serverMuted = gateway.voiceManager.getVoiceState("1")!.isAudioMuted;
            const sender = [...media.routers.get("a")!.peers.values()].find((p) => p.userId === "1")!;
            const inventory = await page.evaluate(() => {
               const local = window.lab.peers.get("1")!.transport.getProducer("microphone");
               const received = window.lab.peers.get("2")!.transport.getConsumers()[0];
               return { listeningToTracked: local?.id === received?.producerId };
            });
            const current = await sample();
            const line = JSON.stringify({ step, serverMuted, producers: sender.producers.size, ...inventory, ...state, ...current });
            console.log(line);
            if (serverMuted && (!state.paused || (mode === "doublemute" && current.peak > 0.2))) process.exitCode = 1;
         };
         await Bun.sleep(1500);
         await inspect("initial");
         await page.evaluate(() => {
            void window.manager.voiceState.updateGatewayVoiceState({ isCameraInverted: true });
         });
         await Bun.sleep(650);
         await page.evaluate(() => {
            void window.manager.voiceState.updateGatewayVoiceState({ isAudioMuted: true });
         });
         await Bun.sleep(350);
         await inspect("after mute");
         await Bun.sleep(550);
         await inspect("older confirmation");
         await Bun.sleep(850);
         await inspect("latest confirmation");
      }
      if (mode === "consumerequest" || mode === "consumereply") {
         const receiver = [...media.routers.get("a")!.peers.values()].find((p) => p.userId === "2")!;
         const first = [...receiver.consumers.values()][0];
         await Bun.sleep(750);
         const before = await sample();

         interruptSubscription = true;
         await page.evaluate(() => window.lab.addSpeaker());
         await page.waitForFunction(() => window.lab.peers.get("2")!.signaling.status === "disconnected", undefined, { timeout: 5000 });
         await Bun.sleep(750);
         const offline = await sample();
         await page.waitForFunction(() => window.lab.peers.get("2")!.transport.getConsumer("3", "microphone")?.paused === false, undefined, { timeout: 8000 });
         const resumed = await sample();
         await Bun.sleep(1000);
         const after = await sample();
         const consumers = [...receiver.consumers.values()];
         const local = await page.evaluate(() =>
            window.lab.peers
               .get("2")!
               .transport.getConsumers()
               .map((c) => c.id),
         );
         const packets = after.packets - resumed.packets;
         const addedPackets = (after.addedPackets ?? 0) - (resumed.addedPackets ?? 0);

         const offlinePackets = offline.packets - before.packets;
         const recovered = interrupted && resumeStatus === "confirmed" && !replayed && after.status[1] === "ready";
         const uninterrupted = !first.closed && before.peak > 0.2 && offlinePackets > 0 && offline.peak > 0.2 && resumed.peak > 0.2;
         const audible = packets > 0 && addedPackets > 0 && after.peak > 0.2 && (after.addedPeak ?? 0) > 0.2;
         const matched = consumers.length === 2 && local.length === 2 && consumers.every((c) => !c.paused && local.includes(c.id));

         console.log(
            JSON.stringify({
               mode,
               interrupted,
               resumeStatus,
               replayed,
               server: consumers.length,
               local: local.length,
               offlinePackets,
               offlinePeak: offline.peak,
               deltaPackets: packets,
               addedDeltaPackets: addedPackets,
               ...after,
            }),
         );
         if (!recovered || !uninterrupted || !audible || !matched) process.exitCode = 1;
      }
      if (mode === "signal") {
         const router = media.routers.get("a")!;
         const receiver = () => [...router.peers.values()].find((p) => p.userId === "2")!;
         const receiverSession = ws.getSession(receiver().sessionId)!;
         const inspect = async (step: string) => {
            const local = await page.evaluate(() => window.lab.peers.get("2")!.transport.getConsumers()[0]?.paused);
            const remote = [...receiver().consumers.values()][0]?.paused;
            const line = JSON.stringify({ step, local, remote, resumeCommands, ...(await sample()) });
            if (local !== remote) process.exitCode = 1;
            console.log(line);
         };

         await Bun.sleep(2000);
         await inspect("initial");
         await page.evaluate(async () => {
            const voice = window.lab.peers.get("2")!;
            const preference = [{ userId: "1", isMicrophoneMuted: false, isStreamMuted: false, microphoneVolume: 100, streamVolume: 100 }];
            const apply = (deaf: boolean) =>
               voice.transport.applyVoiceState(
                  { isAudioDeafened: deaf, isAudioMuted: false, isCameraOn: false, isScreenSharing: false, isAudioStreaming: false, isCameraInverted: false },
                  { isAudioPaused: false },
                  preference,
               );
            window.lab.apply = apply;
            await apply(true);
         });
         await Bun.sleep(1000);
         await inspect("deafened");
         receiverSession.peer.close(4007);
         await page.waitForFunction(() => window.lab.peers.get("2")!.signaling.status === "disconnected");
         await page.evaluate(() => window.lab.apply(false).catch((e) => window.lab.events.push(e.message)));
         await Bun.sleep(4000);
         await inspect("undeafen while offline then resume");
         await page.evaluate(() => window.lab.apply(false));
         await Bun.sleep(2000);
         await inspect("reapply same preferences");
         await page.evaluate(async () => {
            await window.lab.apply(true);
            await window.lab.apply(false);
         });
         await Bun.sleep(2000);
         await inspect("toggle deafen again");
      }

      const profiles = networkProfiles(mode, profile);
      if (mode === "duplex") await page.waitForFunction(() => window.lab.peers.get("1")!.transport.getConsumers().length);
      let previous = await sample();
      for (const next of profiles) {
         signalBlocked = next.name === "offline";
         if (signalBlocked) for (const session of ws.sessions.values()) session.peer.close(4007);
         if (next.name === "resume") {
            const receiver = [...ws.sessions.values()].find((s) => s.user?.id === "2")!;
            receiver.peer.close(4007);
            await Bun.sleep(100);
            for (let i = 0; i < (mode === "limit" ? 20 : 21); i++) {
               receiver.send({ op: 4, t: "peer_left", d: { sessionId: String(i), userId: String(i + 10), consumerIds: [], producerIds: [] } }, true, true);
            }

            if (mode === "overflow") {
               await page.waitForFunction(
                  (previousSessionId) => {
                     const peer = window.lab.peers.get("2")!;
                     return peer.signaling.sessionId !== previousSessionId && peer.status === "ready" && peer.transport.getRemoteProducers().length > 0;
                  },
                  receiver.sessionId,
                  { timeout: 7500 },
               );
               await page.evaluate(() => window.lab.listenToSender());
            }
         }
         proxy.switchProfile(next);
         const duration = next.duration ?? 4000;
         await Bun.sleep(duration);
         const current = await sample();
         if (next.name === "resume") {
            const invalidSequences = codes.filter((code) => code === 4006).length;
            if (current.status[1] !== "ready" || invalidSequences !== (mode === "overflow" ? 1 : 0)) process.exitCode = 1;
            if (current.peak < 0.05 || current.packets === 0) process.exitCode = 1;
         }
         if (next === profiles.at(-1) && (current.peak < 0.05 || current.reversePeak === 0 || current.status.includes("disconnected"))) process.exitCode = 1;
         const row = {
            mode,
            codes: codes.splice(0),
            profile: next,
            duration,
            ...proxy.counters(),
            ...current,
            deltaPackets: current.packets - previous.packets,
            deltaEnergy: current.energy - previous.energy,
            deltaConcealed: current.concealed - previous.concealed,
         };
         const line = JSON.stringify(row);
         console.log(line);
         previous = current;
      }
   }
} catch (error) {
   console.error(error);
   process.exitCode = 2;
} finally {
   await browser.close();
   server.stop(true);
   process.exit(process.exitCode ?? 0);
}
