import type {
   Consumer,
   DtlsParameters,
   Producer,
   ProducerCodecOptions,
   RtpCapabilities,
   RtpParameters,
   Transport,
   TransportOptions as MediasoupTransportOptions,
   RtpEncodingParameters,
   ConnectionState,
} from "mediasoup-client/types";

import {
   analytics,
   CONSTANTS,
   convertToMediaKind,
   EventEmitter,
   VoiceTransportErrorCode,
   type APIGetIceServersResult,
   type ConsumerData,
   type GatewayVoiceStateFlags,
   type HMediaKind,
   type LocalVoiceState,
   type MediasoupAppData,
   type ProducerData,
   type Snowflake,
   type VoiceCloseConsumerResult,
   type VoiceCloseProducerResult,
   type VoiceConnectTransportResult,
   type VoiceConsumeResult,
   type VoicePauseConsumerResult,
   type VoicePreference,
   type VoiceProduceResult,
   type VoiceRestartIceResult,
   type VoiceResumeConsumerResult,
} from "@huginnjs/shared";
import * as mediasoupClient from "mediasoup-client";

import type { TransportOptions } from "./types";

import { TransportError, type HuginnClient } from ".";
import { traceOperation } from "./telemetry";
import { defaultClientOptions } from "./utils";
import { VoiceTransportDiagnostics } from "./voice-transport-diagnostics";

type Events = {
   send_transport_ready: undefined;
   recv_transport_ready: undefined;
   connect_transport: {
      direction: "send" | "recv";
      transportId: string;
      dtlsParameters: DtlsParameters;
      callback: (d: VoiceConnectTransportResult) => void;
   };
   restart_ice: { transportId: string; callback: (d: VoiceRestartIceResult) => void };

   create_producer: {
      kind: HMediaKind;
      transportId: string;
      rtpParameters: RtpParameters;
      callback: (d: VoiceProduceResult) => void;
   };
   close_producer: { id: string; kind: HMediaKind; callback: (d: VoiceCloseProducerResult) => void };
   producer_updated: { id: string; kind: HMediaKind; track: MediaStreamTrack | null };
   producer_created: Producer<MediasoupAppData>;
   producer_closed: ProducerData;
   remote_producer_created: ProducerData;
   remote_producer_closed: ProducerData;

   create_consumer: {
      producerId: string;
      transportId: string;
      rtpCapabilities: RtpCapabilities;
      callback: (d: VoiceConsumeResult) => void;
      // errback: (d: VoiceConsumeResultData) => void;
   };
   resume_consumer: { id: string; callback: (d: VoiceResumeConsumerResult) => void };
   pause_consumer: { id: string; callback: (d: VoicePauseConsumerResult) => void };
   close_consumer: { id: string; callback: (d: VoiceCloseConsumerResult) => void };
   consumer_created: Consumer<MediasoupAppData>;
   consumer_closed: ConsumerData;
   remote_consumer_created: ConsumerData;
   remote_consumer_closed: ConsumerData;

   transport_disconnected: { direction: "send" | "recv" };

   status_changed: TransportManagerStatus;
   reset: undefined;
};

type TransportManagerStatus = "idle" | "disconnected" | "ready" | "restarting";
type IceRestartRequest = {
   readyAt: number;
   promise: Promise<void>;
   resolve: () => void;
   reject: (error: unknown) => void;
};

const ICE_DISCONNECT_GRACE_MS = 5_000;

export class VoiceTransportManager extends EventEmitter<Events> {
   public readonly client: HuginnClient;
   public device?: mediasoupClient.Device;
   public sendTransport?: Transport;
   public recvTransport?: Transport;
   public remoteProducers: Map<string, ProducerData> = new Map();
   public remoteConsumers: Map<string, ConsumerData> = new Map();
   public producers: Map<HMediaKind, Producer<MediasoupAppData>> = new Map();
   public consumers: Map<string, Consumer<MediasoupAppData>> = new Map();
   private diagnostics = new WeakMap<Transport, VoiceTransportDiagnostics>();
   private options?: TransportOptions;
   private iceServersUrl: string;
   public iceTransportPolicy: RTCIceTransportPolicy;

   private pendingRemoteProducers = new Map<string, ProducerData>();
   private pendingIceRestarts = new Map<Transport, IceRestartRequest>();
   private iceRestartTimer?: ReturnType<typeof setTimeout>;
   private iceRestartsPaused = true;
   private activeIceRestart?: { transport: Transport; request: IceRestartRequest; controller: AbortController };

   private _status: TransportManagerStatus = "idle";
   public get status(): TransportManagerStatus {
      return this._status;
   }

   public constructor(client: HuginnClient, options?: TransportOptions, voiceApi: string = defaultClientOptions.voice.api) {
      super();
      this.client = client;
      this.options = options;
      this.iceTransportPolicy = options?.iceTransportPolicy ?? "all";

      const url = new URL(voiceApi);
      url.pathname = url.pathname + `/ice-servers`;
      this.iceServersUrl = url.toString();
   }

   private getDefaultAttributes() {
      return {
         "voice.transport.send_state": this.sendTransport?.connectionState ?? "none",
         "voice.transport.recv_state": this.recvTransport?.connectionState ?? "none",
         "voice.transport.ice_policy": this.iceTransportPolicy,
      };
   }

   private setStatus(newStatus: TransportManagerStatus) {
      this._status = newStatus;
      this.emit("status_changed", newStatus);
   }

   private checkAndSetStatus() {
      if (this.recvTransport && this.sendTransport) {
         const sendStatus = this.sendTransport.connectionState;
         const recvStatus = this.recvTransport.connectionState;

         if ((sendStatus === "new" || sendStatus === "connected") && (recvStatus === "new" || recvStatus === "connected")) {
            this.setStatus("ready");

            // When transports are not connected and a remote producer is added, it gets into a pending list which then gets flushed here
            if (this.pendingRemoteProducers.size !== 0) {
               for (const tempProducer of this.pendingRemoteProducers.values()) this.addRemoteProducer(tempProducer);
               this.pendingRemoteProducers.clear();
            }
         }
      }
   }

   private isCurrentTransport(transport: Transport): boolean {
      return transport === (transport.direction === "send" ? this.sendTransport : this.recvTransport);
   }

   private onTransportStateChanged(transport: Transport, state: ConnectionState): void {
      if (!this.isCurrentTransport(transport)) return;

      if (state === "disconnected" || state === "failed") {
         if (this.status !== "restarting") this.setStatus("disconnected");
         void this.requestIceRestart(transport).catch(() => {
            // The restart span records the failure.
         });
      } else {
         this.pendingIceRestarts.get(transport)?.resolve();
         this.pendingIceRestarts.delete(transport);
         this.checkAndSetStatus();
         void this.processIceRestarts();
      }
   }

   public async checkAndRestartIce(): Promise<void> {
      this.iceRestartsPaused = false;
      await Promise.all([this.sendTransport, this.recvTransport].map((transport) => transport && this.requestIceRestart(transport)));
   }

   public cancelRestartIce(): void {
      this.iceRestartsPaused = true;
      clearTimeout(this.iceRestartTimer);
      // Keep the restart slot until the active operation settles.
      this.activeIceRestart?.controller.abort();
      if (this.status === "restarting") this.setStatus("disconnected");
   }

   private requestIceRestart(transport: Transport): Promise<void> {
      const state = transport.connectionState;
      if (transport.closed || (state !== "disconnected" && state !== "failed")) return Promise.resolve();

      const active = this.activeIceRestart;
      if (active?.transport === transport && !active.controller.signal.aborted) return active.request.promise;

      const readyAt = state === "failed" ? 0 : performance.now() + ICE_DISCONNECT_GRACE_MS;
      let request = this.pendingIceRestarts.get(transport);
      if (!request) {
         let completion!: Pick<IceRestartRequest, "resolve" | "reject">;
         const promise = new Promise<void>((resolve, reject) => {
            completion = { resolve, reject };
         });
         request = { ...completion, promise, readyAt };
         this.pendingIceRestarts.set(transport, request);
      } else if (state === "failed" || request.readyAt === 0) {
         request.readyAt = readyAt;
      }

      void this.processIceRestarts();
      return request.promise;
   }

   private async processIceRestarts(): Promise<void> {
      clearTimeout(this.iceRestartTimer);
      if (this.iceRestartsPaused || this.activeIceRestart) return;

      const next = [...this.pendingIceRestarts].sort((a, b) => a[1].readyAt - b[1].readyAt)[0];
      if (!next) return;

      const [transport, request] = next;
      const wait = request.readyAt - performance.now();
      if (wait > 0) {
         this.iceRestartTimer = setTimeout(() => void this.processIceRestarts(), Math.ceil(wait));
         return;
      }

      this.pendingIceRestarts.delete(transport);
      const controller = new AbortController();
      this.activeIceRestart = { transport, request, controller };

      try {
         await this.applyIceRestart(transport, controller.signal);
         request.resolve();
      } catch (error) {
         if (!controller.signal.aborted && this.status === "restarting") this.setStatus("disconnected");
         request.reject(error);
      } finally {
         this.activeIceRestart = undefined;
         void this.processIceRestarts();
      }
   }

   public checkDevice(): asserts this is this & {
      device: mediasoupClient.Device;
   } {
      if (!this.device) {
         throw new TransportError("Transport manager's device is not initialized", VoiceTransportErrorCode.DEVICE_NOT_INITIALIZED);
      }
   }

   public checkSendTransport(): asserts this is this & {
      device: mediasoupClient.Device;
      sendTransport: Transport<MediasoupAppData>;
   } {
      this.checkDevice();
      if (!this.sendTransport)
         throw new TransportError("Transport manager's send transport is not initialized", VoiceTransportErrorCode.SEND_TRANSPORT_NOT_INITIALIZED);
   }

   public checkRecvTransport(): asserts this is this & {
      device: mediasoupClient.Device;
      recvTransport: Transport<MediasoupAppData>;
   } {
      this.checkDevice();
      if (!this.recvTransport)
         throw new TransportError("Transport manager's recv transport is not initialized", VoiceTransportErrorCode.RECV_TRANSPORT_NOT_INITIALIZED);
   }

   public async initializeDevice(rtpCapabilities: RtpCapabilities): Promise<void> {
      this.device = new mediasoupClient.Device(this.options?.deviceOptions);
      await this.device.load({ routerRtpCapabilities: rtpCapabilities });
   }

   public async createSendTransport(options: MediasoupTransportOptions): Promise<void> {
      this.checkDevice();

      const iceServers = await this.fetchTurnCredentials("send");
      const transport = this.device.createSendTransport({ ...options, iceServers, iceTransportPolicy: this.iceTransportPolicy });
      this.sendTransport = transport;
      this.emit("send_transport_ready", undefined);

      this.instrumentTransport(transport);

      transport.on("produce", async ({ rtpParameters, appData }, callback, errback) => {
         const kind = (appData as MediasoupAppData).mediaKind;

         this.emit("create_producer", {
            kind,
            transportId: transport.id,
            rtpParameters,
            callback: (d) => {
               if ("error" in d) {
                  errback(new TransportError(`Failed to create producer: ${d.error}`, d.error));
                  return;
               }

               callback({ id: d.producerId });
            },
         });
      });

      transport.on("connectionstatechange", (state) => this.onTransportStateChanged(transport, state));
      this.checkAndSetStatus();
   }

   public async createRecvTransport(options: MediasoupTransportOptions): Promise<void> {
      this.checkDevice();

      const iceServers = await this.fetchTurnCredentials("recv");
      const finalOptions = { ...options, iceServers, iceTransportPolicy: this.iceTransportPolicy };
      const transport = this.device.createRecvTransport(finalOptions);
      this.recvTransport = transport;
      this.emit("recv_transport_ready", undefined);

      this.instrumentTransport(transport);

      transport.on("connectionstatechange", (state) => this.onTransportStateChanged(transport, state));
      this.checkAndSetStatus();
   }

   private instrumentTransport(transport: Transport): void {
      const diagnostics = new VoiceTransportDiagnostics(this.client, transport, this.iceTransportPolicy);
      this.diagnostics.set(transport, diagnostics);
      transport.on("connect", ({ dtlsParameters }, callback, errback) => {
         const startedAt = performance.now();
         diagnostics.startConnectionDeadline();
         this.emit("connect_transport", {
            direction: transport.direction,
            transportId: transport.id,
            dtlsParameters,
            callback: (result) => {
               const attributes = { "voice.transport.connect_duration_ms": performance.now() - startedAt };
               if ("error" in result) {
                  diagnostics.clearConnectionDeadline();
                  diagnostics.log("voice.transport.connect_errback", { ...attributes, "error.code": result.error });
                  void diagnostics.snapshot("connect_error");
                  errback(new TransportError(`Failed to connect ${transport.direction} transport: ${result.error}`, result.error));
                  return;
               }
               callback();
            },
         });
      });
   }

   private async fetchTurnCredentials(direction: "send" | "recv"): Promise<RTCIceServer[] | undefined> {
      const signaling = this.client.voice?.signaling;
      const attributes = {
         "voice.transport.direction": direction,
         "voice.transport.ice_policy": this.iceTransportPolicy,
         ...(signaling?.sessionId ? { "voice.signaling.session.id": signaling.sessionId } : {}),
         ...(signaling?.connectionData ? { "voice.channel.id": signaling.connectionData.channelId } : {}),
      };
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), CONSTANTS.TURN_CREDENTIAL_TIMEOUT_MS);

      let iceServers: RTCIceServer[] | undefined;
      try {
         const response = await fetch(this.iceServersUrl, {
            headers: { Authorization: `Bearer ${this.client.tokenHandler.token ?? ""}` },
            signal: controller.signal,
         });
         if (!response.ok) throw new Error(`ICE server request failed (${response.status})`);

         const result = (await response.json()) as APIGetIceServersResult;
         iceServers = result.iceServers;
      } catch (e) {
         analytics.log({
            level: "warn",
            body: "voice.transport.ice_servers_unavailable",
            attributes: { "event.name": "voice.transport.ice_servers_unavailable", ...attributes },
            exception: e,
         });
         if (this.iceTransportPolicy === "relay")
            throw new TransportError("Could not get relay credentials.", VoiceTransportErrorCode.RELAY_CREDENTIALS_UNAVAILABLE);
      } finally {
         clearTimeout(timeout);
      }

      const hasTurnServer = iceServers?.some((server) => {
         const urls = typeof server.urls === "string" ? [server.urls] : server.urls;
         return urls.some((url) => /^turns?:/i.test(url));
      });
      if (this.iceTransportPolicy === "relay" && !hasTurnServer) {
         analytics.log({
            level: "warn",
            body: "voice.transport.relay_unavailable",
            attributes: { "event.name": "voice.transport.relay_unavailable", ...attributes, "error.code": VoiceTransportErrorCode.RELAY_NOT_CONFIGURED },
         });
         throw new TransportError("This instance has no TURN relay configured.", VoiceTransportErrorCode.RELAY_NOT_CONFIGURED);
      }

      return iceServers;
   }

   public async createProducer(
      kind: HMediaKind,
      track: MediaStreamTrack,
      options?: { codecOptions?: ProducerCodecOptions; encodings?: RtpEncodingParameters[] },
   ): Promise<Producer<MediasoupAppData>> {
      return await traceOperation(this.client, "api.voice.publish", async (span) => {
         span.setAttributes({
            ...this.getDefaultAttributes(),
            "voice.media.kind": kind,
            "voice.track.id": track.id,
            "voice.track.kind": track.kind,
         });

         this.checkSendTransport();

         if (this.producers.has(kind)) throw new TransportError(`Producer with kind ${kind} already exists`, VoiceTransportErrorCode.PRODUCER_ALREADY_EXISTS);

         const transport = this.sendTransport;
         const diagnostics = this.diagnostics.get(transport);
         span.setAttributes({ "voice.transport.id": transport.id, "voice.transport.direction": "send", "voice.publish.phase": "produce" });
         diagnostics?.startConnectionDeadline();
         span.addEvent("voice.media.publish_started");
         const startedAt = performance.now();
         let producer: Producer<MediasoupAppData>;
         try {
            producer = await transport.produce<MediasoupAppData>({
               codecOptions: options?.codecOptions,
               encodings: options?.encodings,
               appData: { mediaKind: kind, userId: this.client.currentUser!.id },
               track,
            });
         } catch (error) {
            diagnostics?.clearConnectionDeadline();
            diagnostics?.log("voice.media.publish_failed", {
               "voice.media.kind": kind,
               "voice.publish.duration_ms": performance.now() - startedAt,
               ...(error instanceof Error ? { "error.type": error.name } : {}),
               ...(error instanceof TransportError ? { "error.code": error.code } : {}),
            });
            void diagnostics?.snapshot("publish_error");
            throw error;
         }
         span.setAttribute("voice.publish.duration_ms", performance.now() - startedAt);
         span.setAttributes({ "voice.producer.id": producer.id, "voice.publish.phase": "complete" });
         span.addEvent("voice.media.published");
         this.producers.set(kind, producer);

         track.onended = () => {
            this.closeProducer(kind);
         };

         this.emit("producer_created", producer);

         return producer;
      });
   }

   public async closeProducer(kind: HMediaKind): Promise<void> {
      return await traceOperation(this.client, "api.voice.unpublish", async (span) => {
         span.setAttributes({
            ...this.getDefaultAttributes(),
            "voice.media.kind": kind,
         });

         const producer = this.producers.get(kind);
         if (!producer) throw new TransportError(`Producer of kind ${kind} doesn't exist`, VoiceTransportErrorCode.PRODUCER_NOT_FOUND);

         const result = await new Promise<VoiceCloseProducerResult>((res) => {
            this.emit("close_producer", { id: producer.id, kind: producer.appData.mediaKind, callback: res });
         });

         if ("error" in result) {
            throw new TransportError(`Failed to close producer: ${result.error}`, result.error);
         }

         span.setAttribute("voice.producer.id", producer.id);
         producer.close();
         this.producers.delete(producer.appData.mediaKind);
         this.emit("producer_closed", {
            producerId: producer.id,
            kind: producer.appData.mediaKind,
            userId: producer.appData.userId,
         });
      });
   }

   public async createConsumer(userId: Snowflake, kind: HMediaKind): Promise<Consumer<MediasoupAppData>> {
      return await traceOperation(this.client, "api.voice.subscribe", async (span) => {
         span.setAttributes({
            ...this.getDefaultAttributes(),
            "voice.peer.id": userId,
            "voice.media.kind": kind,
         });

         this.checkRecvTransport();

         const remoteProducer = this.getRemoteProducers().find((x) => x.userId === userId && x.kind === kind);
         if (!remoteProducer)
            throw new TransportError(
               `Remote producer from user ${userId} and kind of ${kind} doesn't exist`,
               VoiceTransportErrorCode.REMOTE_PRODUCER_NOT_FOUND,
            );

         const createResult = await new Promise<VoiceConsumeResult>((res) => {
            this.emit("create_consumer", {
               producerId: remoteProducer.producerId,
               rtpCapabilities: this.device.recvRtpCapabilities,
               transportId: this.recvTransport.id,
               callback: res,
            });
         });

         if ("error" in createResult) {
            throw new TransportError(`Failed to create consumer: ${createResult.error}`, createResult.error);
         }

         const consumer = await this.recvTransport.consume({
            id: createResult.consumerId,
            producerId: createResult.producerId,
            appData: { mediaKind: createResult.kind, userId: createResult.producerUserId },
            rtpParameters: createResult.rtpParameters,
            kind: convertToMediaKind(createResult.kind),
         });

         // To avoid a race condition that could happen when consumer is created and right after that the producer is removed
         if (!this.remoteProducers.has(remoteProducer.producerId)) {
            consumer.close();
            throw new TransportError(`Remote producer with id ${remoteProducer.producerId} was deleted`, VoiceTransportErrorCode.REMOTE_PRODUCER_DELETED);
         }

         span.setAttributes({
            "voice.consumer.id": consumer.id,
            "voice.producer.id": consumer.producerId,
            "voice.transport.id": this.recvTransport.id,
         });
         span.addEvent("voice.media.subscribed");
         this.consumers.set(consumer.id, consumer);
         this.emit("consumer_created", consumer);

         consumer.pause();

         // await this.resumeConsumer(consumer.id);

         return consumer;
      });
   }

   public async resumeConsumer(consumerId: string): Promise<void> {
      return await traceOperation(this.client, "api.voice.consumer.resume", async (span) => {
         span.setAttributes({
            ...this.getDefaultAttributes(),
            "voice.consumer.id": consumerId,
         });

         const consumer = this.consumers.get(consumerId);
         if (!consumer) throw new TransportError(`Consumer with id ${consumerId} doesn't exist`, VoiceTransportErrorCode.CONSUMER_NOT_FOUND);

         const result = await new Promise<VoiceResumeConsumerResult>((res) => {
            this.emit("resume_consumer", { id: consumerId, callback: res });
         });

         if ("error" in result) {
            throw new TransportError(`Failed to resume consumer: ${result.error}`, result.error);
         }
      });
   }

   public async pauseConsumer(consumerId: string): Promise<void> {
      return await traceOperation(this.client, "api.voice.consumer.pause", async (span) => {
         span.setAttributes({
            ...this.getDefaultAttributes(),
            "voice.consumer.id": consumerId,
         });

         const consumer = this.consumers.get(consumerId);
         if (!consumer) throw new TransportError(`Consumer with id ${consumerId} doesn't exist`, VoiceTransportErrorCode.CONSUMER_NOT_FOUND);

         const result = await new Promise<VoicePauseConsumerResult>((res) => {
            this.emit("pause_consumer", { id: consumerId, callback: res });
         });

         if ("error" in result) {
            throw new TransportError(`Failed to pause consumer: ${result.error}`, result.error);
         }
      });
   }

   public async closeConsumer(consumerId: string, skipSignalling: boolean = false): Promise<void> {
      const close = async (): Promise<void> => {
         this.checkDevice();

         const consumer = this.consumers.get(consumerId);
         if (!consumer) throw new TransportError(`Consumer with id ${consumerId} doesn't exist`, VoiceTransportErrorCode.CONSUMER_NOT_FOUND);

         if (!skipSignalling) {
            const result = await new Promise<VoiceCloseConsumerResult>((res) => {
               this.emit("close_consumer", { id: consumerId, callback: res });
            });

            if ("error" in result) {
               throw new TransportError(`Failed to close consumer: ${result.error}`, result.error);
            }
         }

         consumer.close();
         this.consumers.delete(consumer.id);
         this.emit("consumer_closed", {
            consumerId: consumer.id,
            kind: consumer.appData.mediaKind,
            producerId: consumer.producerId,
            userId: consumer.appData.userId,
         });
      };

      // A peer departure only releases local media; there is no request to time.
      if (skipSignalling) return close();

      return traceOperation(this.client, "api.voice.unsubscribe", async (span) => {
         span.setAttributes({ ...this.getDefaultAttributes(), "voice.consumer.id": consumerId });
         await close();
      });
   }

   public async restartIce(direction: "send" | "recv"): Promise<void> {
      if (direction === "send") {
         this.checkSendTransport();
         return this.requestIceRestart(this.sendTransport);
      }

      this.checkRecvTransport();
      return this.requestIceRestart(this.recvTransport);
   }

   private async applyIceRestart(transport: Transport, signal: AbortSignal): Promise<void> {
      const direction = transport.direction;
      const isCancelled = () => signal.aborted || transport.closed || !this.isCurrentTransport(transport);

      return await traceOperation(this.client, "api.voice.ice.restart", async (span) => {
         if (isCancelled() || (transport.connectionState !== "disconnected" && transport.connectionState !== "failed")) return;

         span.setAttributes({ ...this.getDefaultAttributes(), "voice.transport.direction": direction });
         span.setAttribute("voice.transport.id", transport.id);
         const startedAt = performance.now();
         try {
            this.setStatus("restarting");
            if (isCancelled()) return;

            const result = await new Promise<VoiceRestartIceResult>((res) => {
               this.emit("restart_ice", { transportId: transport.id, callback: res });
            });
            if (isCancelled()) return;
            if ("error" in result) {
               throw new TransportError(`Failed to restart ice server for ${direction} transport: ${result.error}`, result.error);
            }
            span.addEvent("voice.ice.parameters_received");

            const iceServers = await this.fetchTurnCredentials(direction);
            if (isCancelled()) return;
            if (iceServers) await transport.updateIceServers({ iceServers });
            await this.diagnostics.get(transport)?.snapshot("before_ice_restart");
            if (isCancelled()) return;
            await transport.restartIce({ iceParameters: result.iceParameters });
            span.addEvent("voice.ice.restart_applied");
            span.setAttribute("voice.ice.restart.outcome", "applied");
         } catch (error) {
            span.setAttribute("voice.ice.restart.outcome", "failed");
            throw error;
         } finally {
            span.setAttribute("voice.ice.restart.duration_ms", performance.now() - startedAt);
         }
      });
   }

   public async applyVoiceState(
      gatewayVoiceState: GatewayVoiceStateFlags,
      localVoiceState: LocalVoiceState,
      voicePreferences: VoicePreference[],
   ): Promise<void> {
      const micProducer = this.producers.get("microphone");

      if (micProducer) {
         const shouldBePaused = localVoiceState.isAudioPaused === true || gatewayVoiceState.isAudioMuted === true;

         if (shouldBePaused && !micProducer.paused) {
            micProducer.pause();
         } else if (!shouldBePaused && micProducer.paused) {
            micProducer.resume();
         }
      }

      let promises: Promise<void>[] = [];
      for (const consumer of this.consumers.values()) {
         if (consumer.appData.mediaKind !== "stream_audio" && consumer.appData.mediaKind !== "microphone") {
            // no other kind of consumer should be paused.
            if (consumer.paused) {
               promises.push(this.resumeConsumer(consumer.id));
               consumer.resume();
            }
            continue;
         }

         const voicePreference = voicePreferences.find((x) => x.userId === consumer.appData.userId);
         const isMuted =
            consumer.appData.mediaKind === "microphone"
               ? voicePreference?.isMicrophoneMuted
               : consumer.appData.mediaKind === "stream_audio"
                 ? voicePreference?.isStreamMuted
                 : false;

         // If state is deafened consume is not paused, pause consumer
         if ((gatewayVoiceState.isAudioDeafened === true || isMuted === true) && !consumer.paused) {
            promises.push(this.pauseConsumer(consumer.id));
            consumer.pause();
         }
         // If state is not deafened, consumer is paused, resume consumer
         else if (gatewayVoiceState.isAudioDeafened === false && isMuted === false && consumer.paused) {
            promises.push(this.resumeConsumer(consumer.id));
            consumer.resume();
         }
      }

      await Promise.all(promises);
   }

   public async replaceProducerTrack(kind: HMediaKind, track: MediaStreamTrack): Promise<void> {
      return await traceOperation(this.client, "api.voice.track.replace", async (span) => {
         span.setAttributes({
            ...this.getDefaultAttributes(),
            "voice.media.kind": kind,
            "voice.track.id": track.id,
            "voice.track.kind": track.kind,
         });

         const producer = this.producers.get(kind);
         if (!producer) throw new TransportError(`No producer with kind ${kind} was found`, VoiceTransportErrorCode.PRODUCER_NOT_FOUND);

         span.setAttribute("voice.producer.id", producer.id);
         await producer.replaceTrack({ track });
         this.emit("producer_updated", { id: producer.id, kind: producer.appData.mediaKind, track });
      });
   }

   public getProducer(kind: HMediaKind): Producer<MediasoupAppData> | undefined {
      return this.producers.get(kind);
   }

   public getConsumer(userId: Snowflake, kind: HMediaKind): Consumer<MediasoupAppData> | undefined {
      return Array.from(this.consumers.values()).find((x) => x.appData.userId === userId && x.appData.mediaKind === kind);
   }

   public getConsumers(): Consumer<MediasoupAppData>[] {
      return Array.from(this.consumers.values());
   }

   public getProducers(): Producer<MediasoupAppData>[] {
      return Array.from(this.producers.values());
   }

   public getRemoteProducers(): ProducerData[] {
      return Array.from(this.remoteProducers.values());
   }

   public getRemoteConsumers(): ConsumerData[] {
      return Array.from(this.remoteConsumers.values());
   }

   public addRemoteProducer(producer: ProducerData): void {
      if (!this.recvTransport) {
         this.pendingRemoteProducers?.set(producer.producerId, producer);
         return;
      }

      this.remoteProducers.set(producer.producerId, producer);
      this.emit("remote_producer_created", producer);
   }

   public addRemoteConsumer(consumer: ConsumerData): void {
      this.remoteConsumers.set(consumer.consumerId, consumer);
      this.emit("remote_consumer_created", consumer);
   }

   public removeRemoteProducer(producerId: string): void {
      const producer = this.remoteProducers.get(producerId);
      if (!producer) return;

      this.remoteProducers.delete(producerId);
      this.emit("remote_producer_closed", producer);
   }

   public removeRemoteConsumer(consumerId: string): void {
      const consumer = this.remoteConsumers.get(consumerId);
      if (!consumer) return;

      this.remoteConsumers.delete(consumerId);
      this.emit("remote_consumer_closed", consumer);
   }

   public reset(): void {
      clearTimeout(this.iceRestartTimer);
      this.activeIceRestart?.controller.abort();
      for (const request of this.pendingIceRestarts.values()) request.resolve();
      this.pendingIceRestarts.clear();

      this.sendTransport?.close();
      this.recvTransport?.close();

      this.device = undefined;
      this.sendTransport = undefined;
      this.recvTransport = undefined;

      this.remoteProducers.clear();
      this.remoteConsumers.clear();

      this.producers.clear();
      this.consumers.clear();

      this.setStatus("idle");
      this.emit("reset", undefined);
   }
}
