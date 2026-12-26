import "dotenv/config";
import type { Router, RouterRtpCodecCapability, TransportProtocol, WebRtcServer, Worker } from "mediasoup/types";

import { logger } from "@huginn/backend-shared/logger";
import { analytics, GatewayCode, type Snowflake, type Span } from "@huginnjs/shared";
import mediasoup from "mediasoup";

import type { ClientSession } from "#client-session";
import type { RouterData } from "#utils/types";

import { env } from "./env";
import { recordSignalingError, traceOperation } from "./telemetry";
import { observeTransport } from "./transport-telemetry";

export const routers = new Map<string, RouterData>();
const pendingRouters = new Map<Snowflake, Promise<RouterData>>();

export const mediaCodecs: RouterRtpCodecCapability[] = [
   {
      kind: "audio",
      mimeType: "audio/opus",
      clockRate: 48000,
      channels: 2,
   },
   {
      kind: "video",
      mimeType: "video/h264",
      clockRate: 90000,
      parameters: {
         "packetization-mode": 1,
         "profile-level-id": "42e01f",
         "level-asymmetry-allowed": 1,
         "x-google-start-bitrate": 1000,
      },
   },
];

let worker: Worker;
let webRtcServer: WebRtcServer;

export async function runMediasoupWorker() {
   return traceOperation("voice.sfu.worker.start", undefined, async (span) => {
      worker = await mediasoup.createWorker({
         logLevel: "debug",
      });

      const listenInfos = env.MEDIA_LISTEN_INFOS?.trim()
         .split(";")
         .map((x) => {
            const split = x.trim().split(":");
            return {
               protocol: split[0] as TransportProtocol,
               port: Number(split[1]),
               ip: split[2],
               announcedAddress: split[3],
            };
         });

      if (!listenInfos) throw new Error("MEDIA_LISTEN_INFOS was undefined");
      span.setAttribute("voice.worker.listen_info.count", listenInfos.length);

      webRtcServer = await worker.createWebRtcServer({
         listenInfos: listenInfos,
      });

      span.setAttributes({ "voice.worker.pid": worker.pid, "voice.webrtc_server.id": webRtcServer.id });
      logger.info("mediasoup worker created");

      worker.on("died", (error) => {
         analytics.withRootContext(() =>
            analytics.log({
               body: "voice.worker.died",
               level: "fatal",
               attributes: { "event.name": "voice.worker.died", "voice.worker.pid": worker.pid },
               exception: error,
            }),
         );
         logger.error("mediasoup worker died, exiting...");
         process.exit(1);
      });
   });
}

export async function createRouter(channelId: Snowflake) {
   const existing = routers.get(channelId);
   if (existing) return existing;

   const pending = pendingRouters.get(channelId);
   if (pending) return pending;

   const creation = initializeRouter(channelId).finally(() => pendingRouters.delete(channelId));
   pendingRouters.set(channelId, creation);

   return creation;
}

async function initializeRouter(channelId: Snowflake) {
   const router = await worker.createRouter({ mediaCodecs });

   const actualRouter: RouterData = {
      channelId: channelId,
      router,
      peers: new Map(), // peerId -> peer
   };

   routers.set(channelId, actualRouter);

   return actualRouter;
}

export async function createTransport(router: Router, session: ClientSession, direction: "send" | "recv") {
   const transport = await router.createWebRtcTransport({
      webRtcServer: webRtcServer,
      enableUdp: true,
      enableTcp: true,
      preferUdp: true,
   });

   observeTransport(transport, {
      "voice.signaling.session.id": session.sessionId,
      "voice.channel.id": session.properties!.channelId,
      "user.id": session.user!.id,
      "voice.router.id": router.id,
      "voice.worker.pid": worker.pid,
      "voice.transport.direction": direction,
   });

   return transport;
}

export function verifySession(router: RouterData | undefined, session: ClientSession, channelId: Snowflake, span: Span): router is RouterData {
   if (!router || router.channelId !== channelId) {
      recordSignalingError(span, GatewayCode.NOT_AUTHORIZED);
      session.peer.close(GatewayCode.NOT_AUTHORIZED, "NOT_AUTHORIZED");
      return false;
   }

   const peerExists = router.peers.has(session.sessionId);
   span.setAttribute("voice.router.id", router.router.id);

   if (!peerExists) {
      recordSignalingError(span, GatewayCode.NOT_AUTHENTICATED);
      session.peer.close(GatewayCode.NOT_AUTHENTICATED, "NOT_AUTHENTICATED");
   }

   return peerExists;
}

export function getRouterProducers(router: RouterData) {
   const peers = router.peers.values();
   const peersProducers = Array.from(peers.map((x) => x.producers));
   const producers = peersProducers.map((x) => Array.from(x.values())).flat();

   return producers;
}

export function getRouterConsumers(router: RouterData) {
   const peers = router.peers.values();
   const peersConsumers = Array.from(peers.map((x) => x.consumers));
   const consumers = peersConsumers.map((x) => Array.from(x.values())).flat();

   return consumers;
}

export function getProducerConsumers(router: RouterData, producerId: string) {
   const consumers = getRouterConsumers(router);
   const producerConsumers = consumers.filter((x) => x.producerId === producerId);
   return producerConsumers;
}
