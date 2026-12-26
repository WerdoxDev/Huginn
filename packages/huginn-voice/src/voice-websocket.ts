import { CommonWebsocket, verifyToken } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import { selectPrivateUser } from "@huginn/backend-shared/database/common";
import {
   CONSTANTS,
   type ConsumerData,
   convertToMediaKind,
   GatewayCode,
   type MediasoupAppData,
   type ProducerData,
   type VoiceCloseConsumerData,
   type VoiceCloseProducerData,
   type VoiceConnectTransportData,
   type VoiceConsumeData,
   type VoiceCreateTransportData,
   type VoiceIdentifyData,
   VoiceOperations,
   type VoicePayload,
   type VoiceProduceData,
   type VoiceRestartIceData,
   type VoiceResumeConsumerData,
   type VoiceResumeData,
   VoiceSignallingErrorCode,
   WorkerID,
   type VoicePauseConsumerData,
} from "@huginnjs/shared";

import type { Consumer } from "mediasoup/types";

import type { RouterData, RTCPeer } from "#utils/types";

import { createRouter, createTransport, getRouterConsumers, getRouterProducers, routers, verifySession } from "#mediasoup";

import { ClientSession } from "./client-session";
import { recordSignalingError, traceOperation, traceRequest } from "./telemetry";
import { getTransportAttributes } from "./transport-telemetry";

export class VoiceWebsocket extends CommonWebsocket<ClientSession, VoicePayload> {
   public constructor() {
      super(
         {
            workerId: WorkerID.VOICE,
            sessionDeleteTimeout: CONSTANTS.VOICE_SESSION_DELETE_TIMEOUT_MS,
            sessionSentMessagesLimit: CONSTANTS.WEBSOCKET_SESSION_SENT_MESSAGES_LIMIT,
         },
         ClientSession,
      );
   }

   public async onOpen(session: ClientSession) {
      return traceOperation("voice.sfu.signaling.open", session, async () => {
         session.send(
            {
               op: VoiceOperations.HELLO,
               d: { heartbeatInterval: CONSTANTS.HEARTBEAT_INTERVAL, sessionId: session.sessionId },
            },
            false,
            false,
         );
      });
   }

   public async onClose(session: ClientSession, event: { code?: number; reason?: string }): Promise<void> {
      return traceOperation("voice.sfu.signaling.close", session, async (span) => {
         if (event.code !== undefined) span.setAttribute("voice.signaling.close.code", event.code);
         if (event.reason) span.setAttribute("voice.signaling.close.reason", event.reason);
      });
   }

   public async onDeleteSession(session: ClientSession) {
      return traceOperation("voice.sfu.session.delete", session, async (span) => {
         if (!session.authenticated) return;

         const router = Array.from(routers.values()).find((x) => x.peers.has(session.sessionId));

         span.setAttribute("voice.router.found", !!router);

         if (router) {
            span.setAttribute("voice.router.id", router.router.id);
            const rtcPeer = router.peers.get(session.sessionId);

            if (!rtcPeer) return;

            for (const [_, transportData] of rtcPeer.transports) {
               transportData.transport.close();
            }

            router.peers.delete(session.sessionId);
            const producerIds = Array.from(rtcPeer.producers.values().map((x) => x.id));
            const consumerIds = Array.from(rtcPeer.consumers.values().map((x) => x.id));

            span.setAttribute("voice.peer.producer.count", producerIds.length);
            span.setAttribute("voice.peer.consumer.count", consumerIds.length);

            for (const producer of rtcPeer.producers.values()) {
               producer.close();

               for (const otherPeer of router.peers.values()) {
                  for (const consumer of otherPeer.consumers.values().filter((x) => x.producerId === producer.id)) {
                     consumer.close();
                     otherPeer.consumers.delete(consumer.id);
                  }
               }
            }

            this.broadcastToRouter(router, {
               op: VoiceOperations.DISPATCH,
               t: "peer_left",
               d: { sessionId: session.sessionId, producerIds, consumerIds, userId: rtcPeer.userId },
            });

            if (router.peers.size === 0) {
               router.router.close();
               routers.delete(router.channelId);
               span.setAttribute("voice.router.closed", true);
            }
         }
      });
   }

   public async onMessage(session: ClientSession, data: VoicePayload) {
      // Heartbeats are intentionally untraced.
      if (data.op === VoiceOperations.HEARTBEAT) {
         this.onHeartbeat(session);
         return;
      }

      switch (data.op) {
         case VoiceOperations.IDENTIFY:
            await this.onIdentify(session, data.d);
            break;
         case VoiceOperations.RESUME:
            await this.onResume(session, data.d);
            break;
         case VoiceOperations.DISPATCH:
            switch (data.t) {
               case "create_transport":
                  await this.handleCreateTransport(session, data.d);
                  break;
               case "connect_transport":
                  await this.handleConnectTransport(session, data.d);
                  break;
               case "restart_ice":
                  await this.handleRestartIce(session, data.d);
                  break;
               case "produce":
                  await this.handleProduce(session, data.d);
                  break;
               case "close_producer":
                  await this.handleCloseProducer(session, data.d);
                  break;
               case "consume":
                  await this.handleConsume(session, data.d);
                  break;
               case "resume_consumer":
                  await this.handleResumeConsumer(session, data.d);
                  break;
               case "pause_consumer":
                  await this.handlePauseConsumer(session, data.d);
                  break;
               case "close_consumer":
                  await this.handleCloseConsumer(session, data.d);
                  break;
            }
            break;
      }
   }

   private async handleResumeConsumer(session: ClientSession, data: VoiceResumeConsumerData) {
      return traceRequest(session, "resume_consumer", data, async (span) => {
         const router = routers.get(data.channelId);

         if (!verifySession(router, session, data.channelId, span)) return;

         const rtcPeer = router.peers.get(session.sessionId)!;
         const consumer = rtcPeer?.consumers.get(data.consumerId);

         if (!consumer) {
            recordSignalingError(span, VoiceSignallingErrorCode.UNKNOWN_CONSUMER);
            session.send(
               {
                  op: VoiceOperations.DISPATCH,
                  t: "resume_consumer_result",
                  d: { error: VoiceSignallingErrorCode.UNKNOWN_CONSUMER, nonce: data.nonce },
               },
               true,
               true,
            );
            return;
         }

         await consumer.resume();

         session.send(
            {
               op: VoiceOperations.DISPATCH,
               t: "resume_consumer_result",
               d: { consumerId: data.consumerId, nonce: data.nonce },
            },
            true,
            true,
         );
      });
   }

   private async handlePauseConsumer(session: ClientSession, data: VoicePauseConsumerData) {
      return traceRequest(session, "pause_consumer", data, async (span) => {
         const router = routers.get(data.channelId);

         if (!verifySession(router, session, data.channelId, span)) return;

         const rtcPeer = router.peers.get(session.sessionId)!;
         const consumer = rtcPeer?.consumers.get(data.consumerId);

         if (!consumer) {
            recordSignalingError(span, VoiceSignallingErrorCode.UNKNOWN_CONSUMER);
            session.send(
               {
                  op: VoiceOperations.DISPATCH,
                  t: "pause_consumer_result",
                  d: { error: VoiceSignallingErrorCode.UNKNOWN_CONSUMER, nonce: data.nonce },
               },
               true,
               true,
            );
            return;
         }

         await consumer.pause();

         session.send(
            {
               op: VoiceOperations.DISPATCH,
               t: "pause_consumer_result",
               d: { consumerId: data.consumerId, nonce: data.nonce },
            },
            true,
            true,
         );
      });
   }

   private async handleConsume(session: ClientSession, data: VoiceConsumeData) {
      return traceRequest(session, "consume", data, async (span) => {
         const router = routers.get(data.channelId);

         if (!verifySession(router, session, data.channelId, span)) return;

         const rtcPeer = router.peers.get(session.sessionId)!;
         const producerPeer = router.peers.values().find((x) => x.producers.values().find((y) => y.id === data.producerId));
         const producer = producerPeer?.producers.get(data.producerId);
         const transportData = rtcPeer?.transports.get(data.transportId);

         if (!producerPeer || !producer) {
            recordSignalingError(span, VoiceSignallingErrorCode.UNKNOWN_PRODUCER);
            session.send(
               {
                  op: VoiceOperations.DISPATCH,
                  t: "consume_result",
                  d: { error: VoiceSignallingErrorCode.UNKNOWN_PRODUCER, nonce: data.nonce },
               },
               true,
               true,
            );
            return;
         }

         if (!transportData) {
            recordSignalingError(span, VoiceSignallingErrorCode.UNKNOWN_TRANSPORT);
            session.send(
               {
                  op: VoiceOperations.DISPATCH,
                  t: "consume_result",
                  d: { error: VoiceSignallingErrorCode.UNKNOWN_TRANSPORT, nonce: data.nonce },
               },
               true,
               true,
            );
            return;
         }

         if (transportData.direction !== "recv") {
            recordSignalingError(span, VoiceSignallingErrorCode.WRONG_TRANSPORT_DIRECTION);
            session.send(
               {
                  op: VoiceOperations.DISPATCH,
                  t: "consume_result",
                  d: { error: VoiceSignallingErrorCode.WRONG_TRANSPORT_DIRECTION, nonce: data.nonce },
               },
               true,
               true,
            );
            return;
         }

         if (
            !router.router.canConsume({
               producerId: data.producerId,
               rtpCapabilities: data.rtpCapabilities,
            })
         ) {
            recordSignalingError(span, VoiceSignallingErrorCode.ROUTER_CANT_CONSUME);
            session.send(
               {
                  op: VoiceOperations.DISPATCH,
                  t: "consume_result",
                  d: { error: VoiceSignallingErrorCode.ROUTER_CANT_CONSUME, nonce: data.nonce },
               },
               true,
               true,
            );
            return;
         }

         // A retry can arrive after creation but without the original result reaching the listener.
         const { transport, consumersByProducer } = transportData;
         const existing = consumersByProducer.has(producer.id);
         const consumer = await consumersByProducer.getOrInsertComputed(producer.id, async () => {
            let consumer: Consumer<MediasoupAppData> | undefined;
            try {
               consumer = await transport.consume<MediasoupAppData>({
                  producerId: producer.id,
                  rtpCapabilities: data.rtpCapabilities,
                  appData: { mediaKind: producer.appData.mediaKind, userId: rtcPeer.userId },
                  paused: true,
               });

               if (producer.appData.mediaKind === "stream_audio" || producer.appData.mediaKind === "stream_video") {
                  await consumer.setPriority(2);
               }

               if (producer.closed || transport.closed || consumer.closed) throw new Error("Subscription closed during creation");
            } catch (error) {
               consumersByProducer.delete(producer.id);
               consumer?.close();
               throw error;
            }

            rtcPeer.consumers.set(consumer.id, consumer);
            consumer.observer.once("close", () => consumersByProducer.delete(producer.id));
            return consumer;
         });

         span.setAttributes({
            "voice.consumer.id": consumer.id,
            "voice.media.kind": consumer.appData.mediaKind,
            "voice.producer.user.id": producerPeer.userId,
         });

         session.send(
            {
               op: VoiceOperations.DISPATCH,
               t: "consume_result",
               d: {
                  consumerId: consumer.id,
                  producerId: data.producerId,
                  kind: consumer.appData.mediaKind,
                  rtpParameters: consumer.rtpParameters,
                  producerUserId: producerPeer.userId,
                  nonce: data.nonce,
               },
            },
            true,
            true,
         );

         if (existing) return;

         this.broadcastToRouter(
            router,
            {
               op: VoiceOperations.DISPATCH,
               t: "consumer_created",
               d: {
                  kind: consumer.appData.mediaKind,
                  consumerId: consumer.id,
                  producerId: producer.id,
                  userId: rtcPeer.userId,
               },
            },
            { excludeSession: session },
         );
      });
   }

   private async handleProduce(session: ClientSession, data: VoiceProduceData) {
      return traceRequest(session, "produce", data, async (span) => {
         const router = routers.get(data.channelId);

         if (!verifySession(router, session, data.channelId, span)) return;

         const rtcPeer = router.peers.get(session.sessionId)!;
         const transportData = rtcPeer?.transports.get(data.transportId);
         const producerMediaKind = convertToMediaKind(data.kind);

         if (!producerMediaKind) {
            recordSignalingError(span, VoiceSignallingErrorCode.UNKNOWN_MEDIA_KIND);
            session.send(
               {
                  op: VoiceOperations.DISPATCH,
                  t: "produce_result",
                  d: { error: VoiceSignallingErrorCode.UNKNOWN_MEDIA_KIND, nonce: data.nonce },
               },
               true,
               true,
            );
            return;
         }

         if (!transportData) {
            recordSignalingError(span, VoiceSignallingErrorCode.UNKNOWN_TRANSPORT);
            session.send(
               {
                  op: VoiceOperations.DISPATCH,
                  t: "produce_result",
                  d: { error: VoiceSignallingErrorCode.UNKNOWN_TRANSPORT, nonce: data.nonce },
               },
               true,
               true,
            );
            return;
         }

         if (transportData.direction !== "send") {
            recordSignalingError(span, VoiceSignallingErrorCode.WRONG_TRANSPORT_DIRECTION);
            session.send(
               {
                  op: VoiceOperations.DISPATCH,
                  t: "produce_result",
                  d: { error: VoiceSignallingErrorCode.WRONG_TRANSPORT_DIRECTION, nonce: data.nonce },
               },
               true,
               true,
            );
            return;
         }

         const producer = await transportData.transport.produce<MediasoupAppData>({
            kind: producerMediaKind,
            rtpParameters: data.rtpParameters,
            appData: { mediaKind: data.kind, userId: rtcPeer.userId },
         });

         rtcPeer.producers.set(producer.id, producer);

         span.setAttributes({
            "voice.producer.id": producer.id,
            "voice.media.kind": producer.appData.mediaKind,
         });

         session.send(
            {
               op: VoiceOperations.DISPATCH,
               t: "produce_result",
               d: { producerId: producer.id, kind: producer.appData.mediaKind, nonce: data.nonce },
            },
            true,
            true,
         );

         this.broadcastToRouter(
            router,
            {
               op: VoiceOperations.DISPATCH,
               t: "producer_created",
               d: { kind: data.kind, producerId: producer.id, userId: rtcPeer.userId },
            },
            { excludeSession: session },
         );
      });
   }

   private async handleConnectTransport(session: ClientSession, data: VoiceConnectTransportData) {
      return traceRequest(session, "connect_transport", data, async (span) => {
         const router = routers.get(data.channelId);

         if (!verifySession(router, session, data.channelId, span)) return;

         const rtcPeer = router.peers.get(session.sessionId)!;
         const transportData = rtcPeer.transports.get(data.transportId);

         if (!transportData) {
            recordSignalingError(span, VoiceSignallingErrorCode.UNKNOWN_TRANSPORT);
            session.send(
               {
                  op: VoiceOperations.DISPATCH,
                  t: "connect_transport_result",
                  d: { error: VoiceSignallingErrorCode.UNKNOWN_TRANSPORT, nonce: data.nonce },
               },
               true,
               true,
            );
            return;
         }

         span.setAttributes(getTransportAttributes(transportData.transport));
         span.setAttribute("voice.transport.direction", transportData.direction);
         await transportData.transport.connect({ dtlsParameters: data.dtlsParameters });

         span.setAttributes(getTransportAttributes(transportData.transport));
         session.send(
            {
               op: VoiceOperations.DISPATCH,
               t: "connect_transport_result",
               d: { transportId: transportData.transport.id, nonce: data.nonce },
            },
            true,
            true,
         );
      });
   }

   private async handleCreateTransport(session: ClientSession, data: VoiceCreateTransportData) {
      return traceRequest(session, "create_transport", data, async (span) => {
         const router = routers.get(data.channelId);

         if (!verifySession(router, session, data.channelId, span)) return;

         const transport = await createTransport(router.router, session, data.direction);
         const rtcPeer = router.peers.get(session.sessionId);
         rtcPeer?.transports.set(transport.id, { transport, direction: data.direction, consumersByProducer: new Map() });

         span.setAttributes(getTransportAttributes(transport));

         session.send(
            {
               op: VoiceOperations.DISPATCH,
               t: "create_transport_result",
               d: {
                  transportId: transport.id,
                  direction: data.direction,
                  params: {
                     id: transport.id,
                     iceParameters: transport.iceParameters,
                     iceCandidates: transport.iceCandidates,
                     dtlsParameters: transport.dtlsParameters,
                  },
                  nonce: data.nonce,
               },
            },
            true,
            true,
         );
      });
   }

   private async handleRestartIce(session: ClientSession, data: VoiceRestartIceData) {
      return traceRequest(session, "restart_ice", data, async (span) => {
         const router = routers.get(data.channelId);

         if (!verifySession(router, session, data.channelId, span)) return;

         const rtcPeer = router.peers.get(session.sessionId)!;
         const transportData = rtcPeer.transports.get(data.transportId);

         if (!transportData) {
            recordSignalingError(span, VoiceSignallingErrorCode.UNKNOWN_TRANSPORT);
            session.send(
               {
                  op: VoiceOperations.DISPATCH,
                  t: "restart_ice_result",
                  d: { error: VoiceSignallingErrorCode.UNKNOWN_TRANSPORT, nonce: data.nonce },
               },
               true,
               true,
            );
            return;
         }

         span.setAttributes(getTransportAttributes(transportData.transport));
         span.setAttribute("voice.transport.direction", transportData.direction);
         span.addEvent("voice.transport.ice_restart_requested");
         const iceParameters = await transportData.transport.restartIce();

         span.setAttributes(getTransportAttributes(transportData.transport));
         span.addEvent("voice.transport.ice_restarted");
         session.send(
            {
               op: VoiceOperations.DISPATCH,
               t: "restart_ice_result",
               d: { iceParameters, nonce: data.nonce },
            },
            true,
            true,
         );
      });
   }

   private async handleCloseProducer(session: ClientSession, data: VoiceCloseProducerData) {
      return traceRequest(session, "close_producer", data, async (span) => {
         const router = routers.get(data.channelId);

         if (!verifySession(router, session, data.channelId, span)) return;

         const rtcPeer = router.peers.get(session.sessionId)!;
         const producer = rtcPeer?.producers.get(data.producerId);

         if (!producer) {
            recordSignalingError(span, VoiceSignallingErrorCode.UNKNOWN_PRODUCER);
            session.send(
               {
                  op: VoiceOperations.DISPATCH,
                  t: "close_producer_result",
                  d: { error: VoiceSignallingErrorCode.UNKNOWN_PRODUCER, nonce: data.nonce },
               },
               true,
               true,
            );
            return;
         }

         producer.close();
         rtcPeer.producers.delete(producer.id);

         span.setAttributes({
            "voice.producer.id": producer.id,
            "voice.media.kind": producer.appData.mediaKind,
         });

         session.send(
            {
               op: VoiceOperations.DISPATCH,
               t: "close_producer_result",
               d: {
                  producerId: producer.id,
                  userId: rtcPeer.userId,
                  kind: producer.appData.mediaKind,
                  nonce: data.nonce,
               },
            },
            true,
            true,
         );

         for (const otherPeer of router.peers.values()) {
            for (const consumer of otherPeer.consumers.values().filter((x) => x.producerId === producer.id)) {
               consumer.close();
               otherPeer.consumers.delete(consumer.id);
            }
         }

         this.broadcastToRouter(
            router,
            {
               op: VoiceOperations.DISPATCH,
               t: "producer_closed",
               d: {
                  producerId: producer.id,
                  userId: rtcPeer.userId,
                  kind: producer.appData.mediaKind,
               },
            },
            { excludeSession: session },
         );
      });
   }

   private async handleCloseConsumer(session: ClientSession, data: VoiceCloseConsumerData) {
      return traceRequest(session, "close_consumer", data, async (span) => {
         const router = routers.get(data.channelId);

         if (!verifySession(router, session, data.channelId, span)) return;

         const rtcPeer = router.peers.get(session.sessionId)!;
         const consumer = rtcPeer?.consumers.get(data.consumerId);

         if (!consumer) {
            recordSignalingError(span, VoiceSignallingErrorCode.UNKNOWN_CONSUMER);
            session.send(
               {
                  op: VoiceOperations.DISPATCH,
                  t: "close_consumer_result",
                  d: { error: VoiceSignallingErrorCode.UNKNOWN_CONSUMER, nonce: data.nonce },
               },
               true,
               true,
            );
            return;
         }

         consumer.close();
         rtcPeer.consumers.delete(consumer?.id);

         span.setAttributes({
            "voice.consumer.id": consumer.id,
            "voice.media.kind": consumer.appData.mediaKind,
            "voice.producer.id": consumer.producerId,
         });

         session.send(
            {
               op: VoiceOperations.DISPATCH,
               t: "close_consumer_result",
               d: {
                  consumerId: consumer.id,
                  kind: consumer.appData.mediaKind,
                  producerId: consumer.producerId,
                  userId: rtcPeer.userId,
                  nonce: data.nonce,
               },
            },
            true,
            true,
         );

         this.broadcastToRouter(
            router,
            {
               op: VoiceOperations.DISPATCH,
               t: "consumer_closed",
               d: {
                  producerId: consumer.producerId,
                  userId: rtcPeer.userId,
                  consumerId: consumer.id,
                  kind: consumer.appData.mediaKind,
               },
            },
            { excludeSession: session },
         );
      });
   }

   private async onIdentify(session: ClientSession, data: VoiceIdentifyData) {
      return traceOperation("voice.sfu.signaling.identify", session, async (span) => {
         span.setAttribute("voice.channel.id", data.channelId);
         if (data.guildId) span.setAttribute("voice.guild.id", data.guildId);

         const { valid, payload } = await verifyToken("voice", data.token);
         span.setAttribute("voice.signaling.token.valid", valid);

         if (!valid || !payload || payload.channelId !== data.channelId || payload.guildId !== data.guildId) {
            recordSignalingError(span, GatewayCode.AUTHENTICATION_FAILED);
            session.peer.close(GatewayCode.AUTHENTICATION_FAILED, "AUTHENTICATION_FAILED");
            return;
         }

         const user = await prisma.user.getById(payload.userId, { select: selectPrivateUser });
         span.setAttribute("user.id", user.id);

         const conflictingSession = this.sessions.values().find((x) => x.authenticated && x.user?.id === user.id);
         if (conflictingSession) {
            span.setAttribute("voice.signaling.session.conflict_resolved", true);
            conflictingSession.peer.close(GatewayCode.INTENTIONAL_CLOSE, "INTENTIONAL_CLOSE");
            await this.deleteSession(conflictingSession.sessionId);
         }

         await session.initialize(user, {
            token: data.token,
            user,
            channelId: data.channelId,
            guildId: data.guildId,
         });

         const router = await createRouter(data.channelId);
         span.setAttribute("voice.router.id", router.router.id);

         const rtcPeer: RTCPeer = {
            sessionId: session.sessionId,
            consumers: new Map(),
            producers: new Map(),
            transports: new Map(),
            userId: user.id,
         };
         router.peers.set(session.sessionId, rtcPeer);

         const producers = getRouterProducers(router)
            .filter((x) => x.appData.userId !== user.id)
            .map((x) => {
               const producer: ProducerData = {
                  userId: x.appData.userId,
                  kind: x.appData.mediaKind,
                  producerId: x.id,
               };
               return producer;
            });

         const consumers = getRouterConsumers(router)
            .filter((x) => x.appData.userId !== user.id)
            .map((x) => {
               const consumer: ConsumerData = {
                  userId: x.appData.userId,
                  kind: x.appData.mediaKind,
                  consumerId: x.id,
                  producerId: x.producerId,
               };
               return consumer;
            });

         span.setAttributes({
            "voice.channel.id": data.channelId,
            "voice.signaling.ready.producer.count": producers.length,
            "voice.signaling.ready.consumer.count": consumers.length,
         });

         session.send(
            {
               op: VoiceOperations.DISPATCH,
               t: "ready",
               d: { rtpCapabilities: router.router.rtpCapabilities, producers, consumers },
            },
            true,
            false,
         );
      });
   }

   private async onResume(session: ClientSession, data: VoiceResumeData) {
      return traceOperation("voice.sfu.signaling.resume", session, async (span) => {
         span.setAttributes({ "voice.signaling.resume.session.id": data.sessionId, "voice.signaling.resume.sequence": data.seq });
         const { valid, payload } = await verifyToken("voice", data.token);
         span.setAttribute("voice.signaling.token.valid", valid);

         const previous = this.getSession(data.sessionId)?.properties;
         if (!valid || !payload || (previous && (payload.channelId !== previous.channelId || payload.guildId !== previous.guildId))) {
            recordSignalingError(span, GatewayCode.AUTHENTICATION_FAILED);
            session.peer.close(GatewayCode.AUTHENTICATION_FAILED, "AUTHENTICATION_FAILED");
            return;
         }

         const result = await this.resumeSession(session, data.sessionId, data.seq, payload.userId);
         span.setAttribute("voice.signaling.resume.success", !!result);

         if (!result) {
            recordSignalingError(span, GatewayCode.INVALID_SESSION);
            return;
         }

         span.setAttribute("user.id", result.user.id);
         if (result.oldSession.properties) span.setAttribute("voice.channel.id", result.oldSession.properties.channelId);
         result.oldSession.send({ op: VoiceOperations.DISPATCH, t: "resumed", d: undefined }, true, false);
      });
   }

   private onHeartbeat(session: ClientSession) {
      session.resetHeartbeatTimeout();
      session.send({ op: VoiceOperations.HEARTBEAT_ACK }, false, true);
   }

   private broadcastToRouter(router: RouterData, data: VoicePayload, options?: { excludeSession?: ClientSession }) {
      for (const [otherSessionId] of router.peers) {
         if (otherSessionId === options?.excludeSession?.sessionId) continue;

         const otherSession = this.getSession(otherSessionId);
         if (!otherSession) continue;

         otherSession.send(data, true, true);
      }
   }
}
