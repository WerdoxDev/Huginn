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
   type VoiceConnectTransportResult,
   type VoiceConsumeResult,
   type VoiceError,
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
import { VoiceIceRestartQueue } from "./voice-ice-restart-queue";
import { startPublishTrace, voiceTransportAttributes } from "./voice-telemetry";
import { createTurnDiagnostics, VoiceTransportDiagnostics } from "./voice-transport-diagnostics";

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
   close_producer: { id: string; kind: HMediaKind; callback: (error?: VoiceError) => void };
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

   // A failed command leaves local playback unconfirmed until the next apply or reconnect.
   private readonly pendingConsumerUpdates = new WeakMap<Consumer<MediasoupAppData>, Promise<void> | "retry">();
   private readonly pendingProducers = new Map<HMediaKind, Transport>();
   private readonly pendingRemoteProducers = new Map<string, ProducerData>();

   private readonly iceRestarts = new VoiceIceRestartQueue(
      (transport, signal) => this.applyIceRestart(transport, signal),
      () => {
         if (this.status === "restarting") this.setStatus("disconnected");
      },
   );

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

   private setStatus(newStatus: TransportManagerStatus) {
      this._status = newStatus;
      this.emit("status_changed", newStatus);
   }

   private updateReadiness(): void {
      const sendState = this.sendTransport?.connectionState;
      const recvState = this.recvTransport?.connectionState;

      if (sendState !== "new" && sendState !== "connected") return;
      if (recvState !== "new" && recvState !== "connected") return;

      this.setStatus("ready");

      // Remote producers announced before the receive transport was created are queued.
      for (const producer of this.pendingRemoteProducers.values()) this.addRemoteProducer(producer);
      this.pendingRemoteProducers.clear();
   }

   private isCurrentTransport(transport: Transport): boolean {
      return transport === (transport.direction === "send" ? this.sendTransport : this.recvTransport);
   }

   private onTransportStateChanged(transport: Transport, state: ConnectionState): void {
      if (!this.isCurrentTransport(transport)) return;

      if (state === "disconnected" || state === "failed") {
         if (this.status !== "restarting") this.setStatus("disconnected");

         void this.iceRestarts.request(transport).catch(() => {
            // The restart span records the failure.
         });

         return;
      }

      this.iceRestarts.skipPendingFor(transport, () => this.updateReadiness());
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

      const device = this.device;
      const iceServers = await this.fetchTurnCredentials("send");
      if (device !== this.device) return;

      const transport = device.createSendTransport({ ...options, iceServers, iceTransportPolicy: this.iceTransportPolicy });
      this.sendTransport = transport;

      this.emit("send_transport_ready", undefined);

      this.wireTransportConnection(transport);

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

      this.updateReadiness();
   }

   public async createRecvTransport(options: MediasoupTransportOptions): Promise<void> {
      this.checkDevice();

      const device = this.device;
      const iceServers = await this.fetchTurnCredentials("recv");
      if (device !== this.device) return;

      const finalOptions = { ...options, iceServers, iceTransportPolicy: this.iceTransportPolicy };

      const transport = device.createRecvTransport(finalOptions);
      this.recvTransport = transport;

      this.emit("recv_transport_ready", undefined);

      this.wireTransportConnection(transport);

      transport.on("connectionstatechange", (state) => this.onTransportStateChanged(transport, state));

      this.updateReadiness();
   }

   private wireTransportConnection(transport: Transport): void {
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
               if ("error" in result) {
                  diagnostics.connectFailed(result.error, startedAt);
                  errback(new TransportError(`Failed to connect ${transport.direction} transport: ${result.error}`, result.error));
                  return;
               }

               callback();
            },
         });
      });
   }

   private async fetchTurnCredentials(direction: "send" | "recv"): Promise<RTCIceServer[] | undefined> {
      const diagnostics = createTurnDiagnostics(this.client.voice?.signaling, direction, this.iceTransportPolicy);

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
         diagnostics.iceServersUnavailable(e);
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
         diagnostics.relayUnavailable();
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
         const trace = startPublishTrace(span, this, kind, track);

         this.checkSendTransport();

         const transport = this.sendTransport;
         if (this.producers.has(kind) || this.pendingProducers.get(kind) === transport) {
            throw new TransportError(`Producer with kind ${kind} already exists`, VoiceTransportErrorCode.PRODUCER_ALREADY_EXISTS);
         }

         const publishing = trace.producing(transport.id, this.diagnostics.get(transport));
         let producer: Producer<MediasoupAppData>;

         this.pendingProducers.set(kind, transport);
         try {
            producer = await transport.produce<MediasoupAppData>({
               codecOptions: options?.codecOptions,
               encodings: options?.encodings,
               appData: { mediaKind: kind, userId: this.client.currentUser!.id },
               track,
            });

            if (!this.isCurrentTransport(transport)) {
               producer.close();
               throw new TransportError("Send transport changed during publication", VoiceTransportErrorCode.SEND_TRANSPORT_NOT_INITIALIZED);
            }

            this.producers.set(kind, producer);
         } catch (error) {
            publishing.failed(error);
            throw error;
         } finally {
            if (this.pendingProducers.get(kind) === transport) this.pendingProducers.delete(kind);
         }

         publishing.succeeded(producer.id);

         producer.on("trackended", () => {
            if (this.producers.get(kind) === producer) void this.closeProducer(kind).catch(() => undefined);
         });

         this.emit("producer_created", producer);

         return producer;
      });
   }

   public async closeProducer(kind: HMediaKind): Promise<void> {
      return await traceOperation(this.client, "api.voice.unpublish", async (span) => {
         span.setAttributes({
            ...voiceTransportAttributes(this),
            "voice.media.kind": kind,
         });

         const producer = this.producers.get(kind);
         if (!producer) throw new TransportError(`Producer of kind ${kind} doesn't exist`, VoiceTransportErrorCode.PRODUCER_NOT_FOUND);

         span.setAttribute("voice.producer.id", producer.id);

         // A signaling outage must never keep the user's track live.
         this.producers.delete(kind);
         producer.close();

         this.emit("producer_closed", {
            producerId: producer.id,
            kind: producer.appData.mediaKind,
            userId: producer.appData.userId,
         });

         const error = await new Promise<VoiceError | undefined>((resolve) => {
            this.emit("close_producer", { id: producer.id, kind, callback: resolve });
         });

         if (error) throw new TransportError(`Failed to close producer: ${error.error}`, error.error);
      });
   }

   public async createConsumer(userId: Snowflake, kind: HMediaKind): Promise<Consumer<MediasoupAppData>> {
      return await traceOperation(this.client, "api.voice.subscribe", async (span) => {
         span.setAttributes({
            ...voiceTransportAttributes(this),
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
            ...voiceTransportAttributes(this),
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
            ...voiceTransportAttributes(this),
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
         span.setAttributes({ ...voiceTransportAttributes(this), "voice.consumer.id": consumerId });

         await close();
      });
   }

   public checkAndRestartIce(): Promise<void> {
      return this.iceRestarts.resume([this.sendTransport, this.recvTransport]);
   }

   public cancelRestartIce(): void {
      this.iceRestarts.pause();

      if (this.status === "restarting") this.setStatus("disconnected");
   }

   public async restartIce(direction: "send" | "recv"): Promise<void> {
      if (direction === "send") {
         this.checkSendTransport();

         return this.iceRestarts.request(this.sendTransport);
      }

      this.checkRecvTransport();

      return this.iceRestarts.request(this.recvTransport);
   }

   private async applyIceRestart(transport: Transport, signal: AbortSignal): Promise<void> {
      const direction = transport.direction;
      const isCancelled = () => signal.aborted || transport.closed || !this.isCurrentTransport(transport);

      return await traceOperation(this.client, "api.voice.ice.restart", async (span) => {
         if (isCancelled() || (transport.connectionState !== "disconnected" && transport.connectionState !== "failed")) return;

         span.setAttributes({ ...voiceTransportAttributes(this), "voice.transport.direction": direction });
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

            await this.diagnostics.get(transport)?.snapshotBeforeIceRestart();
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

      const promises: Promise<void>[] = [];

      for (const consumer of this.consumers.values()) {
         const { mediaKind, userId } = consumer.appData;
         let paused = false;

         if (mediaKind === "microphone" || mediaKind === "stream_audio") {
            const preference = voicePreferences.find((x) => x.userId === userId);
            const muted = mediaKind === "microphone" ? preference?.isMicrophoneMuted : preference?.isStreamMuted;
            if (!gatewayVoiceState.isAudioDeafened && muted === undefined) continue;

            paused = gatewayVoiceState.isAudioDeafened || muted === true;
         }

         promises.push(this.applyConsumerPlayback(consumer, paused));
      }

      await Promise.all(promises);
   }

   public retryConsumerUpdates(): void {
      for (const consumer of this.consumers.values()) {
         if (this.pendingConsumerUpdates.get(consumer) !== "retry") continue;

         void this.applyConsumerPlayback(consumer, consumer.paused).catch(() => undefined);
      }
   }

   private async applyConsumerPlayback(consumer: Consumer<MediasoupAppData>, paused: boolean): Promise<void> {
      const pending = this.pendingConsumerUpdates.get(consumer);
      if (consumer.paused === paused) {
         if (pending !== "retry") return pending;
      } else if (paused) {
         consumer.pause();
      } else {
         consumer.resume();
      }

      const request = paused ? this.pauseConsumer(consumer.id) : this.resumeConsumer(consumer.id);
      this.pendingConsumerUpdates.set(consumer, request);

      try {
         await request;
         if (this.pendingConsumerUpdates.get(consumer) === request) this.pendingConsumerUpdates.delete(consumer);
      } catch (error) {
         if (this.pendingConsumerUpdates.get(consumer) === request) this.pendingConsumerUpdates.set(consumer, "retry");
         throw error;
      }
   }

   public async replaceProducerTrack(kind: HMediaKind, track: MediaStreamTrack): Promise<void> {
      return await traceOperation(this.client, "api.voice.track.replace", async (span) => {
         span.setAttributes({
            ...voiceTransportAttributes(this),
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
         this.pendingRemoteProducers.set(producer.producerId, producer);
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
      this.pendingRemoteProducers.delete(producerId);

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
      this.iceRestarts.clear();

      this.sendTransport?.close();
      this.recvTransport?.close();

      this.device = undefined;
      this.sendTransport = undefined;
      this.recvTransport = undefined;

      this.remoteProducers.clear();
      this.pendingRemoteProducers.clear();
      this.remoteConsumers.clear();

      this.producers.clear();
      this.pendingProducers.clear();
      this.consumers.clear();

      this.setStatus("idle");

      this.emit("reset", undefined);
   }
}
