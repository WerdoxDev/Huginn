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
import { defaultClientOptions } from "./utils";

type Events = {
   send_transport_ready: undefined;
   recv_transport_ready: undefined;
   connect_transport: {
      transportId: string;
      dtlsParameters: DtlsParameters;
      callback: (d: VoiceConnectTransportResult) => void;
   };
   restart_ice: { transportId: string; callback: (d: VoiceRestartIceResult) => void };

   create_producer: {
      kind: HMediaKind;
      transportId: string;
      rtpParameters: RtpParameters;
      isCancelled: () => boolean;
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
   };
   resume_consumer: { id: string; callback: (d: VoiceResumeConsumerResult) => void };
   pause_consumer: { id: string; callback: (d: VoicePauseConsumerResult) => void };
   close_consumer: { id: string; callback?: (error?: VoiceError) => void };
   consumer_created: Consumer<MediasoupAppData>;
   consumer_closed: ConsumerData;
   remote_consumer_created: ConsumerData;
   remote_consumer_closed: ConsumerData;

   transport_disconnected: { direction: "send" | "recv" };

   status_changed: TransportManagerStatus;
   reset: undefined;
};

type PendingConsumer = {
   onSettled?: () => void;
   consumerId?: string;
   cancelled?: { skipSignalling: boolean };
};

type IceRecovery = {
   retryDelay?: number;
   timer?: ReturnType<typeof setTimeout>;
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

   private options?: TransportOptions;
   private iceServersUrl: string;
   public iceTransportPolicy: RTCIceTransportPolicy;

   private readonly pendingProducers = new Map<HMediaKind, { appData: MediasoupAppData; track: MediaStreamTrack }>();
   private readonly pendingConsumers = new Map<string, PendingConsumer>();
   private readonly pendingRemoteProducers = new Map<string, ProducerData>();

   private readonly iceRecovery = new Map<Transport, IceRecovery>();
   private restartingTransport?: Transport;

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

      if ((sendState !== "new" && sendState !== "connected") || (recvState !== "new" && recvState !== "connected")) {
         if (this.status === "restarting") this.setStatus("disconnected");
         return;
      }

      this.setStatus("ready");

      // Remote producers announced before the receive transport was created are queued.
      for (const producer of this.pendingRemoteProducers.values()) this.addRemoteProducer(producer);
      this.pendingRemoteProducers.clear();
   }

   private isCurrentTransport(transport: Transport): boolean {
      return transport === (transport.direction === "send" ? this.sendTransport : this.recvTransport);
   }

   private clearIceRecovery(transport: Transport): void {
      clearTimeout(this.iceRecovery.get(transport)?.timer);
      this.iceRecovery.delete(transport);
   }

   private forgetTransport(transport: Transport): void {
      this.clearIceRecovery(transport);
      if (this.restartingTransport !== transport) return;

      this.restartingTransport = undefined;
      // Let replacement or reset finish before checking the other direction.
      queueMicrotask(() => {
         if (this.status === "restarting" && !this.restartingTransport) this.updateReadiness();
         this.checkIceRecovery();
      });
   }

   private scheduleIceRecovery(transport: Transport, retryDelay?: number): void {
      this.clearIceRecovery(transport);

      const recovery: IceRecovery = { retryDelay };
      recovery.timer = setTimeout(() => {
         recovery.timer = undefined;
         this.checkIceRecovery();
      }, retryDelay ?? CONSTANTS.VOICE_ICE_DISCONNECT_GRACE_MS);
      this.iceRecovery.set(transport, recovery);
   }

   public retryPendingIceRestarts(): void {
      for (const recovery of this.iceRecovery.values()) {
         if (!recovery.retryDelay) continue;

         clearTimeout(recovery.timer);
         recovery.timer = undefined;
      }

      this.checkIceRecovery();
   }

   private checkIceRecovery(): void {
      for (const transport of [this.sendTransport, this.recvTransport]) {
         if (!transport || transport.closed || this.restartingTransport === transport) continue;

         const state = transport.connectionState;
         if (state !== "failed" && state !== "disconnected") continue;

         const recovery = this.iceRecovery.get(transport);
         if (!recovery && state === "disconnected") {
            this.scheduleIceRecovery(transport);
            continue;
         }

         // Failure bypasses the disconnect grace period, but respects retry backoff.
         if (recovery?.timer !== undefined && (recovery.retryDelay !== undefined || state === "disconnected")) continue;
         if (!this.restartingTransport) void this.restartIce(transport.direction).catch(() => undefined);
      }
   }

   private onTransportStateChanged(transport: Transport, state: ConnectionState): void {
      if (!this.isCurrentTransport(transport)) return;

      if (state === "disconnected" || state === "failed") {
         if (!this.restartingTransport) this.setStatus("disconnected");
         this.checkIceRecovery();
         return;
      }

      if (state === "connected" || state === "closed") this.clearIceRecovery(transport);
      if (!this.restartingTransport) this.updateReadiness();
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
      const iceServers = await this.fetchTurnCredentials();
      if (device !== this.device) return;

      const transport = device.createSendTransport({ ...options, iceServers, iceTransportPolicy: this.iceTransportPolicy });
      if (this.sendTransport) this.forgetTransport(this.sendTransport);
      this.sendTransport = transport;

      this.emit("send_transport_ready", undefined);

      this.wireTransportConnection(transport);

      transport.on("produce", ({ rtpParameters, appData }, callback, errback) => {
         const kind = (appData as MediasoupAppData).mediaKind;
         // Mediasoup passes the original appData back, even for a queued start superseded by a reopen.
         const isCancelled = () => !this.isCurrentTransport(transport) || this.pendingProducers.get(kind)?.appData !== appData;
         if (isCancelled()) {
            errback(new DOMException("Publication cancelled", "AbortError"));
            return;
         }

         this.emit("create_producer", {
            kind,
            transportId: transport.id,
            rtpParameters,
            isCancelled,
            callback: (d) => {
               if (isCancelled()) {
                  if ("producerId" in d && this.isCurrentTransport(transport)) void this.sendCloseProducer(d.producerId, kind).catch(() => undefined);
                  errback(new DOMException("Publication cancelled", "AbortError"));
                  return;
               }

               if ("error" in d) {
                  errback(new TransportError(`Failed to create producer: ${d.error}`, d.error));
                  return;
               }

               callback({ id: d.producerId });
            },
         });
      });

      this.updateReadiness();
   }

   public async createRecvTransport(options: MediasoupTransportOptions): Promise<void> {
      this.checkDevice();

      const device = this.device;
      const iceServers = await this.fetchTurnCredentials();
      if (device !== this.device) return;

      const finalOptions = { ...options, iceServers, iceTransportPolicy: this.iceTransportPolicy };

      const transport = device.createRecvTransport(finalOptions);
      if (this.recvTransport) this.forgetTransport(this.recvTransport);
      this.recvTransport = transport;

      this.emit("recv_transport_ready", undefined);

      this.wireTransportConnection(transport);

      this.updateReadiness();
   }

   private wireTransportConnection(transport: Transport): void {
      transport.observer.once("close", () => this.forgetTransport(transport));
      transport.on("connectionstatechange", (state) => this.onTransportStateChanged(transport, state));

      transport.on("connect", ({ dtlsParameters }, callback, errback) => {
         if (!this.isCurrentTransport(transport)) {
            errback(new DOMException("Transport closed", "AbortError"));
            return;
         }

         this.emit("connect_transport", {
            transportId: transport.id,
            dtlsParameters,
            callback: (result) => {
               if ("error" in result) {
                  errback(new TransportError(`Failed to connect ${transport.direction} transport: ${result.error}`, result.error));
                  return;
               }

               callback();
            },
         });
      });
   }

   private async fetchTurnCredentials(): Promise<RTCIceServer[] | undefined> {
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
      } catch {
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
         throw new TransportError("This instance has no TURN relay configured.", VoiceTransportErrorCode.RELAY_NOT_CONFIGURED);
      }

      return iceServers;
   }

   public hasActiveOrPendingProducer(kind: HMediaKind): boolean {
      return this.pendingProducers.has(kind) || this.producers.has(kind);
   }

   public async createProducer(
      kind: HMediaKind,
      track: MediaStreamTrack,
      options?: { codecOptions?: ProducerCodecOptions; encodings?: RtpEncodingParameters[] },
   ): Promise<Producer<MediasoupAppData>> {
      this.checkSendTransport();

      const transport = this.sendTransport;
      if (this.hasActiveOrPendingProducer(kind)) {
         throw new TransportError(`Producer with kind ${kind} already exists`, VoiceTransportErrorCode.PRODUCER_ALREADY_EXISTS);
      }

      // Keep audio private until publication finishes and the latest mute state is known.
      const voiceState = kind === "microphone" && track.enabled ? this.client.voiceManager?.voiceState : undefined;
      if (voiceState) track.enabled = false;

      const pending = { appData: { mediaKind: kind, userId: this.client.currentUser!.id }, track };
      this.pendingProducers.set(kind, pending);

      let producer: Producer<MediasoupAppData>;
      try {
         producer = await transport.produce<MediasoupAppData>({
            codecOptions: options?.codecOptions,
            encodings: options?.encodings,
            appData: pending.appData,
            track,
         });

         if (this.pendingProducers.get(kind) !== pending || producer.closed || !this.isCurrentTransport(transport) || track.readyState === "ended") {
            producer.close();
            if (this.isCurrentTransport(transport)) void this.sendCloseProducer(producer.id, kind).catch(() => undefined);

            throw new DOMException("Publication cancelled", "AbortError");
         }
      } finally {
         if (this.pendingProducers.get(kind) === pending) this.pendingProducers.delete(kind);
      }

      this.producers.set(kind, producer);
      if (voiceState && !this.shouldPauseMicrophone(voiceState.gatewayVoiceState, voiceState.localVoiceState)) producer.resume();

      producer.on("trackended", () => {
         if (this.producers.get(kind) === producer) void this.closeProducer(kind).catch(() => undefined);
      });

      this.emit("producer_created", producer);

      return producer;
   }

   public async closeProducer(kind: HMediaKind): Promise<void> {
      const pending = this.pendingProducers.get(kind);
      if (pending) {
         this.pendingProducers.delete(kind);
         pending.track.stop();
         return;
      }

      const producer = this.producers.get(kind);
      if (!producer) throw new TransportError(`Producer of kind ${kind} doesn't exist`, VoiceTransportErrorCode.PRODUCER_NOT_FOUND);

      // A signaling outage must never keep the user's track live.
      this.producers.delete(kind);
      producer.close();

      this.emit("producer_closed", {
         producerId: producer.id,
         kind: producer.appData.mediaKind,
         userId: producer.appData.userId,
      });

      await this.sendCloseProducer(producer.id, kind);
   }

   private async sendCloseProducer(id: string, kind: HMediaKind): Promise<void> {
      const error = await new Promise<VoiceError | undefined>((resolve) => {
         this.emit("close_producer", { id, kind, callback: resolve });
      });

      if (error) throw new TransportError(`Failed to close producer: ${error.error}`, error.error);
   }

   public async createConsumer(userId: Snowflake, kind: HMediaKind, requestedProducerId?: string): Promise<Consumer<MediasoupAppData>> {
      const producer = requestedProducerId
         ? this.remoteProducers.get(requestedProducerId)
         : this.getRemoteProducers().find((x) => x.userId === userId && x.kind === kind);
      if (!producer || producer.userId !== userId || producer.kind !== kind) {
         throw new TransportError(`Remote producer from user ${userId} and kind of ${kind} doesn't exist`, VoiceTransportErrorCode.REMOTE_PRODUCER_NOT_FOUND);
      }

      const { producerId } = producer;
      const pending = this.pendingConsumers.get(producerId);
      const live = this.getConsumers().some((consumer) => consumer.producerId === producerId && !consumer.closed);
      if (live || (pending && !pending.cancelled)) {
         throw new TransportError(`Consumer for producer ${producerId} already exists`, VoiceTransportErrorCode.CONSUMER_ALREADY_EXISTS);
      }

      this.checkRecvTransport();
      const transport = this.recvTransport;
      const request: PendingConsumer = {};
      this.pendingConsumers.set(producerId, request);

      // The service reuses a consumer per producer. Wait for the cancelled request to release it.
      if (pending) {
         await new Promise<void>((resolve) => {
            pending.onSettled = resolve;
         });
      }

      const isAvailable = () => !transport.closed && this.isCurrentTransport(transport) && this.remoteProducers.has(producerId);
      const unavailable = () => new TransportError(`The remote producer ${producerId} is no longer available`, VoiceTransportErrorCode.REMOTE_PRODUCER_DELETED);
      const checkRequest = () => {
         if (!isAvailable()) throw unavailable();
         if (request.cancelled) throw new DOMException("Subscription cancelled", "AbortError");
      };

      let consumer: Consumer<MediasoupAppData> | undefined;
      try {
         checkRequest();
         this.checkDevice();

         const result = await new Promise<VoiceConsumeResult>((resolve) => {
            this.emit("create_consumer", {
               producerId,
               rtpCapabilities: this.device.recvRtpCapabilities,
               transportId: transport.id,
               callback: resolve,
            });
         });

         if ("error" in result) {
            checkRequest();
            throw new TransportError(`Failed to create consumer: ${result.error}`, result.error);
         }
         if (result.producerId !== producerId || result.producerUserId !== userId || result.kind !== kind) throw unavailable();

         request.consumerId = result.consumerId;
         checkRequest();

         consumer = await transport.consume({
            id: result.consumerId,
            producerId,
            appData: { mediaKind: kind, userId },
            rtpParameters: result.rtpParameters,
            kind: convertToMediaKind(kind),
         });
         checkRequest();
      } catch (error) {
         consumer?.close();
         if (request.consumerId && isAvailable() && !request.cancelled?.skipSignalling) this.emit("close_consumer", { id: request.consumerId });
         throw error;
      } finally {
         if (this.pendingConsumers.get(producerId) === request) this.pendingConsumers.delete(producerId);
         request.onSettled?.();
      }

      consumer.pause();
      this.consumers.set(consumer.id, consumer);
      this.emit("consumer_created", consumer);

      return consumer;
   }

   public async cancelSubscription(producerId: string): Promise<void> {
      const pending = this.pendingConsumers.get(producerId);
      if (pending) pending.cancelled = { skipSignalling: false };

      const consumer = this.getConsumers().find((x) => x.producerId === producerId);
      if (consumer) await this.closeConsumer(consumer.id);
   }

   public async resumeConsumer(consumerId: string): Promise<void> {
      const consumer = this.consumers.get(consumerId);
      if (!consumer) throw new TransportError(`Consumer with id ${consumerId} doesn't exist`, VoiceTransportErrorCode.CONSUMER_NOT_FOUND);

      const result = await new Promise<VoiceResumeConsumerResult>((res) => {
         this.emit("resume_consumer", { id: consumerId, callback: res });
      });

      if ("error" in result) {
         throw new TransportError(`Failed to resume consumer: ${result.error}`, result.error);
      }
   }

   public async pauseConsumer(consumerId: string): Promise<void> {
      const consumer = this.consumers.get(consumerId);
      if (!consumer) throw new TransportError(`Consumer with id ${consumerId} doesn't exist`, VoiceTransportErrorCode.CONSUMER_NOT_FOUND);

      const result = await new Promise<VoicePauseConsumerResult>((res) => {
         this.emit("pause_consumer", { id: consumerId, callback: res });
      });

      if ("error" in result) {
         throw new TransportError(`Failed to pause consumer: ${result.error}`, result.error);
      }
   }

   public async closeConsumer(consumerId: string, skipSignalling: boolean = false): Promise<void> {
      this.checkDevice();

      const consumer = this.consumers.get(consumerId);
      if (!consumer) {
         for (const pending of this.pendingConsumers.values()) {
            if (pending.consumerId !== consumerId) continue;
            pending.cancelled = { skipSignalling };
            return;
         }
         throw new TransportError(`Consumer with id ${consumerId} doesn't exist`, VoiceTransportErrorCode.CONSUMER_NOT_FOUND);
      }

      consumer.close();
      this.consumers.delete(consumer.id);

      this.emit("consumer_closed", {
         consumerId: consumer.id,
         kind: consumer.appData.mediaKind,
         producerId: consumer.producerId,
         userId: consumer.appData.userId,
      });

      if (skipSignalling) return;

      const error = await new Promise<VoiceError | undefined>((resolve) => {
         this.emit("close_consumer", { id: consumerId, callback: resolve });
      });

      if (error) throw new TransportError(`Failed to close consumer: ${error.error}`, error.error);
   }

   public async checkAndRestartIce(): Promise<void> {
      const recv = this.recvTransport;
      if (this.sendTransport) await this.restartIce("send");
      if (recv && this.isCurrentTransport(recv)) await this.restartIce("recv");
   }

   public async restartIce(direction: "send" | "recv"): Promise<void> {
      let transport: Transport;
      if (direction === "send") {
         this.checkSendTransport();
         transport = this.sendTransport;
      } else {
         this.checkRecvTransport();
         transport = this.recvTransport;
      }

      const isCancelled = () => transport.closed || !this.isCurrentTransport(transport);
      if (this.restartingTransport || isCancelled() || (transport.connectionState !== "disconnected" && transport.connectionState !== "failed")) return;

      const recovery = this.iceRecovery.get(transport) ?? {};
      clearTimeout(recovery.timer);
      recovery.timer = undefined;
      this.iceRecovery.set(transport, recovery);
      this.restartingTransport = transport;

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

         const iceServers = await this.fetchTurnCredentials();
         if (isCancelled()) return;

         if (iceServers) await transport.updateIceServers({ iceServers });

         if (isCancelled()) return;

         await transport.restartIce({ iceParameters: result.iceParameters });
      } finally {
         if (this.restartingTransport === transport) {
            this.restartingTransport = undefined;

            if (!isCancelled() && this.iceRecovery.get(transport) === recovery) {
               const delay = recovery.retryDelay ? recovery.retryDelay * 2 : CONSTANTS.VOICE_ICE_RETRY_INITIAL_DELAY_MS;
               this.scheduleIceRecovery(transport, Math.min(delay, CONSTANTS.VOICE_ICE_RETRY_MAX_DELAY_MS));
            }

            this.updateReadiness();
            this.checkIceRecovery();
         }
      }
   }

   public async applyVoiceState(
      gatewayVoiceState: GatewayVoiceStateFlags,
      localVoiceState: LocalVoiceState,
      voicePreferences: VoicePreference[],
   ): Promise<void> {
      const micProducer = this.producers.get("microphone");
      if (micProducer) {
         const shouldPause = this.shouldPauseMicrophone(gatewayVoiceState, localVoiceState);

         if (shouldPause && !micProducer.paused) {
            micProducer.pause();
         } else if (!shouldPause && micProducer.paused) {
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

         if (consumer.paused === paused) continue;

         if (paused) {
            consumer.pause();
            promises.push(this.pauseConsumer(consumer.id));
         } else {
            consumer.resume();
            promises.push(this.resumeConsumer(consumer.id));
         }
      }

      await Promise.all(promises);
   }

   public async replaceProducerTrack(kind: HMediaKind, track: MediaStreamTrack): Promise<void> {
      const producer = this.producers.get(kind);
      if (!producer) throw new TransportError(`No producer with kind ${kind} was found`, VoiceTransportErrorCode.PRODUCER_NOT_FOUND);

      await producer.replaceTrack({ track });

      this.emit("producer_updated", { id: producer.id, kind: producer.appData.mediaKind, track });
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

   public async removeRemoteProducer(producerId: string): Promise<void> {
      this.pendingRemoteProducers.delete(producerId);
      this.pendingConsumers.delete(producerId);

      const producer = this.remoteProducers.get(producerId);
      this.remoteProducers.delete(producerId);
      if (producer) this.emit("remote_producer_closed", producer);

      for (const consumer of this.remoteConsumers.values()) {
         if (consumer.producerId === producerId) this.removeRemoteConsumer(consumer.consumerId);
      }

      const consumer = this.getConsumers().find((x) => x.producerId === producerId);
      if (consumer) await this.closeConsumer(consumer.id, true);
   }

   public removeRemoteConsumer(consumerId: string): void {
      const consumer = this.remoteConsumers.get(consumerId);
      if (!consumer) return;

      this.remoteConsumers.delete(consumerId);

      this.emit("remote_consumer_closed", consumer);
   }

   public reset(): void {
      this.sendTransport?.close();
      this.recvTransport?.close();

      this.device = undefined;
      this.sendTransport = undefined;
      this.recvTransport = undefined;

      this.remoteProducers.clear();
      this.pendingRemoteProducers.clear();
      this.remoteConsumers.clear();

      for (const pending of this.pendingProducers.values()) pending.track.stop();
      this.pendingProducers.clear();
      this.producers.clear();
      this.pendingConsumers.clear();
      this.consumers.clear();

      this.setStatus("idle");

      this.emit("reset", undefined);
   }

   shouldPauseMicrophone(gatewayVoiceState: GatewayVoiceStateFlags, localVoiceState: LocalVoiceState): boolean {
      return localVoiceState.isAudioPaused === true || gatewayVoiceState.isAudioMuted === true;
   }
}
