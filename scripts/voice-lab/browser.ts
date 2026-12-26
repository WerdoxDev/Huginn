import { Gateway } from "../../packages/huginn-api/src/gateway";
import { Voice } from "../../packages/huginn-api/src/voice";
import { VoiceManager } from "../../packages/huginn-api/src/voice-manager";

const peers = new Map<string, Voice>();
const events: string[] = [];
const context = new AudioContext();
const analyser = context.createAnalyser();
const reverse = context.createAnalyser();
const source = context.createOscillator();
const destination = context.createMediaStreamDestination();
source.connect(destination);
source.start();

async function join(id: string) {
   const client = { currentUser: { id }, tokenHandler: {}, generateNonce: () => crypto.randomUUID() };
   const voice = new Voice(client as never, { api: location.origin + "/voice", url: "ws://" + location.host + "/voice" });
   Object.assign(client, { voice });
   peers.set(id, voice);

   voice.on("status_changed", (status) => events.push(id + ":" + status));
   voice.on("connection_error", (e) => events.push(e.message));
   if (id === "1" && location.search === "?gateway") {
      const gateway = new Gateway(client as never, { url: "ws://" + location.host + "/gateway" });
      const manager = new VoiceManager(client as never, gateway, voice);
      Object.assign(client, { gateway, voiceManager: manager });
      Object.assign(window, { manager });
      const ready = new Promise<void>((resolve) => gateway.on("ready", () => resolve()));
      await gateway.connect();
      await ready;
      if (location.hash === "#join") return;
      await manager.connectVoice(null, "a");
      return;
   }
   voice.on("update_voice_state", (d) => d.callback(undefined));
   voice.transport.on("restart_ice", () => events.push(id + ":ice"));
   const ready = new Promise<void>((resolve) => voice.on("ready", () => resolve()));
   const token = JSON.stringify({ userId: id, channelId: "a", guildId: null });
   voice.signaling.on("reacquire_token", ({ callback }) => callback(token));
   await voice.signaling.connect(token, "a", null);
   await ready;
}

async function start() {
   await context.resume();
   await join("1");
   if (location.hash === "#join") return;
   if (location.hash === "#duplicate" || location.hash === "#doublemute") {
      const open = () => peers.get("1")!.device.openMicrophone(destination.stream.getAudioTracks()[0].clone());
      const results = await Promise.allSettled([open(), open()]);
      events.push(...results.map((x) => x.status));
      if (location.hash === "#duplicate") return;
   } else await peers.get("1")!.device.openMicrophone(destination.stream.getAudioTracks()[0]);
   await join("2");
   await listen("2", "1", analyser);
   if (location.hash === "#duplex") {
      const sender = peers.get("1")!.transport;
      const announced = new Promise<void>((resolve) => sender.on("remote_producer_created", () => resolve()));
      await peers.get("2")!.device.openMicrophone(destination.stream.getAudioTracks()[0].clone());
      await announced;
      await listen("1", "2", reverse);
   }
}

async function listen(id: string, remote: string, monitor: AnalyserNode) {
   const receiver = peers.get(id)!.transport;
   const consumer = await receiver.createConsumer(remote, "microphone");
   await play(id, consumer, monitor);
}

async function play(id: string, consumer: ReturnType<Voice["transport"]["getConsumers"]>[number], monitor: AnalyserNode) {
   const receiver = peers.get(id)!.transport;
   await receiver.resumeConsumer(consumer.id);
   consumer.resume();

   const output = context.createMediaStreamSource(new MediaStream([consumer.track]));
   const silent = context.createGain();
   silent.gain.value = 0;
   output.connect(monitor).connect(silent).connect(context.destination);
   const sink = new Audio();
   sink.srcObject = new MediaStream([consumer.track]);
   sink.volume = 0;
   await sink.play();
   Object.assign(window, { ["sink" + consumer.id]: sink });
}

async function addSpeaker() {
   const receiver = peers.get("2")!.transport;
   receiver.on("remote_producer_created", (producer) => {
      if (producer.userId !== "3") return;
      void receiver.createConsumer("3", "microphone").catch((error) => events.push(error.message));
   });
   receiver.on("consumer_created", async (consumer) => {
      if (consumer.appData.userId === "3") await play("2", consumer, reverse);
   });

   await join("3");
   await peers.get("3")!.device.openMicrophone(destination.stream.getAudioTracks()[0].clone());
}

function readPeak(monitor: AnalyserNode) {
   const frame = new Float32Array(monitor.fftSize);
   monitor.getFloatTimeDomainData(frame);
   return Math.max(...frame.map(Math.abs));
}

async function stats() {
   const sender = peers.get("1")!;
   const receiver = peers.get("2")!;
   const consumer = receiver.transport.getConsumers()[0];
   const added = receiver.transport.getConsumer("3", "microphone");
   const addedStats = added && Array.from((await added.getStats()).values()).find((s) => s.type === "inbound-rtp");
   const entries = consumer ? Array.from((await consumer.getStats()).values()) : [];
   const inbound = entries.find((s) => s.type === "inbound-rtp");
   const transport = receiver.transport.recvTransport;
   const report = transport ? await transport.getStats() : new Map();
   const selected = Array.from(report.values()).find((s) => s.type === "transport")?.selectedCandidatePairId;
   const protocol = report.get(report.get(selected)?.remoteCandidateId)?.protocol;
   const peak = readPeak(analyser);
   return {
      ...(location.hash === "#duplex"
         ? { reversePeak: readPeak(reverse), reverseIce: [receiver.transport.sendTransport?.connectionState, sender.transport.recvTransport?.connectionState] }
         : {}),
      ...(peers.has("3") ? { addedPeak: readPeak(reverse), addedPackets: addedStats?.packetsReceived ?? 0 } : {}),
      peak,
      status: [sender.status, receiver.status],
      ice: [sender.transport.sendTransport?.connectionState, receiver.transport.recvTransport?.connectionState],
      packets: inbound?.packetsReceived ?? 0,
      lost: inbound?.packetsLost ?? 0,
      energy: inbound?.totalAudioEnergy ?? 0,
      samples: inbound?.totalSamplesReceived ?? 0,
      concealed: inbound?.concealedSamples ?? 0,
      protocol,
      events: events.splice(0),
   };
}

const publish = () => peers.get("1")!.device.openMicrophone(destination.stream.getAudioTracks()[0].clone());
const listenToSender = () => listen("2", "1", analyser);
Object.assign(window, { lab: { start, stats, peers, events, publish, listenToSender, addSpeaker } });

declare global {
   interface Window {
      lab: {
         addSpeaker: typeof addSpeaker;
         publish: typeof publish;
         start: typeof start;
         stats: typeof stats;
         peers: typeof peers;
         events: string[];
         listenToSender: typeof listenToSender;
         apply(deaf: boolean): Promise<void>;
      };
      manager: VoiceManager;
      outcome: string;
   }
}
