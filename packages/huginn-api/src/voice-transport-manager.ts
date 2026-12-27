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

   private readonly pendingRemoteProducers = new Map<string, ProducerData>();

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

   private async onTransportStateChanged(transport: Transport, state: ConnectionState): Promise<void> {
      if (!this.isCurrentTransport(transport) || this.status === "restarting") return;

      if (state === "disconnected" || state === "failed") {
         this.setStatus("disconnected");

         // A disconnect can recover on its own. Wait for failure.
         if (state === "disconnected") return;

         // Recheck the other transport after the first restart finishes.
         const other = transport.direction === "send" ? this.recvTransport : this.sendTransport;
         for (const failed of [transport, other]) {
            if (failed?.connectionState !== "failed" || !this.isCurrentTransport(failed)) continue;

            await this.restartIce(failed.direction).catch(() => undefined);
         }
         return;
      }

      this.updateReadiness();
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
      this.sendTransport = transport;

      this.emit("send_transport_ready", undefined);

      this.wireTransportConnection(transport);

      // Register each live producer before mediasoup starts its next queued produce call.
      transport.observer.on("newproducer", (producer) => {
         if (!this.isCurrentTransport(transport)) return;

         const live = producer as Producer<MediasoupAppData>;
         this.producers.set(live.appData.mediaKind, live);
      });

      transport.on("produce", ({ rtpParameters, appData }, callback, errback) => {
         if (!this.isCurrentTransport(transport)) {
            errback(new DOMException("Publication cancelled", "AbortError"));
            return;
         }

         const kind = (appData as MediasoupAppData).mediaKind;
         if (this.producers.has(kind)) {
            errback(new TransportError(`Producer with kind ${kind} already exists`, VoiceTransportErrorCode.PRODUCER_ALREADY_EXISTS));
            return;
         }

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
      const iceServers = await this.fetchTurnCredentials();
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

   public async createProducer(
      kind: HMediaKind,
      track: MediaStreamTrack,
      options?: { codecOptions?: ProducerCodecOptions; encodings?: RtpEncodingParameters[] },
   ): Promise<Producer<MediasoupAppData>> {
      this.checkSendTransport();

      const transport = this.sendTransport;
      if (this.producers.has(kind)) {
         throw new TransportError(`Producer with kind ${kind} already exists`, VoiceTransportErrorCode.PRODUCER_ALREADY_EXISTS);
      }

      // Keep audio private until publication finishes and the latest mute state is known.
      const voiceState = kind === "microphone" && track.enabled ? this.client.voiceManager?.voiceState : undefined;
      if (voiceState) track.enabled = false;

      const producer = await transport.produce<MediasoupAppData>({
         codecOptions: options?.codecOptions,
         encodings: options?.encodings,
         appData: { mediaKind: kind, userId: this.client.currentUser!.id },
         track,
      });

      if (producer.closed || !this.isCurrentTransport(transport) || track.readyState === "ended") {
         if (this.producers.get(kind) === producer) void this.closeProducer(kind).catch(() => undefined);
         else producer.close();

         throw new DOMException("Publication cancelled", "AbortError");
      }

      if (voiceState && !this.shouldPauseMicrophone(voiceState.gatewayVoiceState, voiceState.localVoiceState)) producer.resume();

      producer.on("trackended", () => {
         if (this.producers.get(kind) === producer) void this.closeProducer(kind).catch(() => undefined);
      });

      this.emit("producer_created", producer);

      return producer;
   }

   public async closeProducer(kind: HMediaKind): Promise<void> {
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

      const error = await new Promise<VoiceError | undefined>((resolve) => {
         this.emit("close_producer", { id: producer.id, kind, callback: resolve });
      });

      if (error) throw new TransportError(`Failed to close producer: ${error.error}`, error.error);
   }

   public async createConsumer(userId: Snowflake, kind: HMediaKind, producerId?: string): Promise<Consumer<MediasoupAppData>> {
      const producer = producerId ? this.remoteProducers.get(producerId) : this.getRemoteProducers().find((x) => x.userId === userId && x.kind === kind);
      if (!producer || producer.userId !== userId || producer.kind !== kind) {
         throw new TransportError(`Remote producer from user ${userId} and kind of ${kind} doesn't exist`, VoiceTransportErrorCode.REMOTE_PRODUCER_NOT_FOUND);
      }

      const live = this.getConsumers().find((consumer) => consumer.producerId === producer.producerId && !consumer.closed);
      if (live) return live;

      this.checkRecvTransport();
      const transport = this.recvTransport;
      const remoteProducerId = producer.producerId;

      const createResult = await new Promise<VoiceConsumeResult>((res) => {
         this.emit("create_consumer", {
            producerId: remoteProducerId,
            rtpCapabilities: this.device.recvRtpCapabilities,
            transportId: transport.id,
            callback: res,
         });
      });

      if ("error" in createResult) {
         throw new TransportError(`Failed to create consumer: ${createResult.error}`, createResult.error);
      }

      const checkCurrent = (consumer?: Consumer<MediasoupAppData>) => {
         const matches = createResult.producerId === remoteProducerId && createResult.producerUserId === userId && createResult.kind === kind;
         if (matches && this.remoteProducers.has(remoteProducerId) && this.isCurrentTransport(transport) && !transport.closed) return;

         consumer?.close();
         throw new TransportError(`Subscription to producer ${remoteProducerId} is no longer current`, VoiceTransportErrorCode.REMOTE_PRODUCER_DELETED);
      };

      checkCurrent();
      const existing = this.consumers.get(createResult.consumerId);
      if (existing) return existing;

      const consumer = await transport.consume({
         id: createResult.consumerId,
         producerId: createResult.producerId,
         appData: { mediaKind: createResult.kind, userId: createResult.producerUserId },
         rtpParameters: createResult.rtpParameters,
         kind: convertToMediaKind(createResult.kind),
      });

      checkCurrent(consumer);

      consumer.pause();
      this.consumers.set(consumer.id, consumer);
      this.emit("consumer_created", consumer);

      return consumer;
   }

   public async cancelSubscription(producerId: string, skipSignalling = false): Promise<void> {
      const consumer = this.getConsumers().find((consumer) => consumer.producerId === producerId);
      if (consumer) await this.closeConsumer(consumer.id, skipSignalling);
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
      if (!consumer) throw new TransportError(`Consumer with id ${consumerId} doesn't exist`, VoiceTransportErrorCode.CONSUMER_NOT_FOUND);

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
      if (isCancelled() || (transport.connectionState !== "disconnected" && transport.connectionState !== "failed")) return;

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
         if (!isCancelled()) this.updateReadiness();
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

      const producer = this.remoteProducers.get(producerId);
      this.remoteProducers.delete(producerId);
      if (producer) this.emit("remote_producer_closed", producer);

      for (const consumer of this.remoteConsumers.values()) {
         if (consumer.producerId === producerId) this.removeRemoteConsumer(consumer.consumerId);
      }

      await this.cancelSubscription(producerId, true);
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

      this.producers.clear();
      this.consumers.clear();

      this.setStatus("idle");

      this.emit("reset", undefined);
   }

   shouldPauseMicrophone(gatewayVoiceState: GatewayVoiceStateFlags, localVoiceState: LocalVoiceState): boolean {
      return localVoiceState.isAudioPaused === true || gatewayVoiceState.isAudioMuted === true;
   }
}
