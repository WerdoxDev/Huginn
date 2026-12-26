import {
   analytics,
   EventEmitter,
   VoiceSignallingErrorCode,
   type HMediaKind,
   type VoiceConsumeResult,
   type VoiceError,
   type VoiceProduceResult,
   type VoiceReadyData,
} from "@huginnjs/shared";

import type { HuginnClient, VoiceOptions, VoiceStatus } from ".";

import { traceOperation } from "./telemetry";
import { defaultClientOptions } from "./utils";
import { VoiceDeviceManager } from "./voice-device-manager";
import { VoiceSignalingClient } from "./voice-signaling-client";
import { VoiceStreamManager } from "./voice-stream-manager";
import { VoiceTransportManager } from "./voice-transport-manager";

type MediaResource = "producer" | "consumer";
type UpdateVoiceStateResult = undefined | VoiceError;
type Events = {
   status_changed: VoiceStatus;
   connection_error: Error;
   ready: undefined;
   disconnected: undefined;
   reset: undefined;
   update_voice_state: { mediaKind: HMediaKind; isProducing: boolean; callback: (d: undefined | { error: number }) => void };
};

export class Voice extends EventEmitter<Events> {
   public client: HuginnClient;
   public signaling: VoiceSignalingClient;
   public transport: VoiceTransportManager;
   public device: VoiceDeviceManager;
   public stream: VoiceStreamManager;

   private options: VoiceOptions;

   private readonly interruptedCreationNonces = new Set<string>();
   private readonly pendingCloses = new Map<string, MediaResource>();
   private setupGeneration = 0;
   private canEmitReady: boolean = true;

   private _status: VoiceStatus = "idle";

   public get status(): VoiceStatus {
      return this._status;
   }

   public constructor(client: HuginnClient, options?: Partial<VoiceOptions>) {
      super();
      this.options = { ...defaultClientOptions.voice, ...options };
      this.client = client;

      this.signaling = new VoiceSignalingClient(client, this.options);
      this.transport = new VoiceTransportManager(client, this.options.transportOptions, this.options.api);
      this.device = new VoiceDeviceManager(this.transport);
      this.stream = new VoiceStreamManager(this.transport);

      this.listenSignalingEvents();
      this.listenTransportEvents();
   }

   private getDefaultAttributes() {
      return {
         "voice.status": this.status,
         "voice.signaling.status": this.signaling.status,
         "voice.transport.status": this.transport.status,
      };
   }

   private listenSignalingEvents() {
      this.signaling.on("status_changed", async (d) => {
         this.recalculateStatus();

         if (d === "authenticated") {
            // The SFU replays missed results before confirming resume.
            this.interruptedCreationNonces.clear();
            for (const [id, resource] of this.pendingCloses) void this.requestClose(resource, id);
            this.transport.retryConsumerUpdates();
            await this.transport.checkAndRestartIce();
         } else {
            this.transport.cancelRestartIce();
         }
      });

      this.signaling.on("reset", ({ type }) => {
         if (type === "hard" || type === "session") {
            this.setupGeneration++;
            this.interruptedCreationNonces.clear();
            this.pendingCloses.clear();
            this.transport.reset();
            this.emit("reset", undefined);
            this.canEmitReady = true;
         }
      });

      this.signaling.on("ready", (d) => {
         const generation = ++this.setupGeneration;
         const isCancelled = () => generation !== this.setupGeneration;

         void this.handleSignalingReady(d, isCancelled).catch((error: unknown) => {
            if (isCancelled()) return;

            this.emit("connection_error", error instanceof Error ? error : new Error(String(error)));

            this.signaling.close();
         });
      });

      const reconcileCreation = (result: VoiceProduceResult | VoiceConsumeResult) => {
         if (!result.nonce || !this.interruptedCreationNonces.delete(result.nonce) || "error" in result) return;

         if ("consumerId" in result) this.pendingCloses.set(result.consumerId, "consumer");
         else this.pendingCloses.set(result.producerId, "producer");
      };

      this.signaling.on("produce_result", reconcileCreation);
      this.signaling.on("consume_result", reconcileCreation);

      this.signaling.on("producer_created", (d) => {
         this.transport.addRemoteProducer(d);
      });

      this.signaling.on("consumer_created", (d) => {
         this.transport.addRemoteConsumer(d);
      });

      this.signaling.on("producer_closed", async (d) => {
         this.transport.removeRemoteProducer(d.producerId);

         // Remove any remote consumers that are consuming this producer
         const remoteConsumerId = this.transport.getRemoteConsumers().find((x) => x.producerId === d.producerId)?.consumerId;
         if (remoteConsumerId) {
            this.transport.removeRemoteConsumer(remoteConsumerId);
         }

         const consumer = this.transport.getConsumer(d.userId, d.kind);
         if (consumer) {
            await this.transport.closeConsumer(consumer.id, true);
         }
      });

      this.signaling.on("consumer_closed", (d) => {
         this.transport.removeRemoteConsumer(d.consumerId);
      });

      this.signaling.on("peer_left", async (d) => {
         for (const producerId of d.producerIds) {
            this.transport.removeRemoteProducer(producerId);

            const consumers = this.transport.getConsumers().filter((x) => x.producerId === producerId);
            for (const consumer of consumers) {
               await this.transport.closeConsumer(consumer.id, true);
            }
         }

         // Remove the user's consumers
         for (const consumerId of d.consumerIds) {
            this.transport.removeRemoteConsumer(consumerId);
         }

         // Remove remote consumers of the left peer's producers
         for (const consumer of this.transport.remoteConsumers.values()) {
            if (d.producerIds.includes(consumer.producerId)) {
               this.transport.removeRemoteConsumer(consumer.consumerId);
            }
         }
      });
   }

   private listenTransportEvents() {
      this.transport.on("status_changed", () => {
         this.recalculateStatus();
      });

      this.transport.on("connect_transport", async (d) => {
         const result = await this.signaling.sendConnectTransport(d.transportId, d.dtlsParameters, d.direction);
         d.callback(result);
      });

      this.transport.on("create_producer", async (d) => {
         const stateResult = await this.updateVoiceState(d.kind, true);
         if (stateResult?.error) {
            d.callback({ error: stateResult.error });
            return;
         }

         const result = await this.signaling.sendCreateProducer(d.kind, d.transportId, d.rtpParameters);

         if ("error" in result) {
            this.trackInterruptedCreation(result);

            const rollbackResult = await this.updateVoiceState(d.kind, false);

            if (rollbackResult?.error)
               analytics.log({ level: "warn", body: "Failed to roll back voice state", attributes: { "error.code": rollbackResult.error } });
         }

         d.callback(result);
      });

      this.transport.on("close_producer", async (d) => {
         const [closeError, stateError] = await Promise.all([this.requestClose("producer", d.id), this.updateVoiceState(d.kind, false)]);
         d.callback(closeError ?? stateError);
      });

      this.transport.on("create_consumer", async (d) => {
         const result = await this.signaling.sendCreateConsumer(d.producerId, d.transportId, d.rtpCapabilities);
         if ("error" in result) this.trackInterruptedCreation(result);

         d.callback(result);
      });

      this.transport.on("resume_consumer", async (d) => {
         const result = await this.signaling.sendResumeConsumer(d.id);
         d.callback(result);
      });

      this.transport.on("pause_consumer", async (d) => {
         const result = await this.signaling.sendPauseConsumer(d.id);
         d.callback(result);
      });

      this.transport.on("close_consumer", async (d) => {
         const result = await this.signaling.sendCloseConsumer(d.id);
         d.callback(result);
      });

      this.transport.on("restart_ice", async (d) => {
         const result = await this.signaling.sendRestartIce(d.transportId);
         d.callback(result);
      });
   }

   private trackInterruptedCreation(result: VoiceError) {
      if (result.nonce && this.signaling.status === "disconnected" && this.signaling.canResume) {
         this.interruptedCreationNonces.add(result.nonce);
      }
   }

   private async requestClose(resource: MediaResource, id: string): Promise<VoiceError | undefined> {
      // A disconnect can lose either the request or the acknowledgement.
      this.pendingCloses.set(id, resource);

      const isProducer = resource === "producer";
      const result = isProducer ? await this.signaling.sendCloseProducer(id) : await this.signaling.sendCloseConsumer(id);
      const unknown = isProducer ? VoiceSignallingErrorCode.UNKNOWN_PRODUCER : VoiceSignallingErrorCode.UNKNOWN_CONSUMER;
      if ("error" in result && result.error !== unknown) return result;

      this.pendingCloses.delete(id);
   }

   private updateVoiceState(mediaKind: HMediaKind, isProducing: boolean): Promise<UpdateVoiceStateResult> {
      return new Promise((resolve) => {
         this.emit("update_voice_state", {
            mediaKind,
            isProducing,
            callback: resolve,
         });
      });
   }

   private async handleSignalingReady(d: VoiceReadyData, isCancelled: () => boolean) {
      return await traceOperation({ gateway: this.client.gateway, voice: this }, "api.voice.setup", async (span) => {
         span.setAttributes({
            ...this.getDefaultAttributes(),
            "voice.remote.producer_count": d.producers.length,
            "voice.remote.consumer_count": d.consumers.length,
         });

         // Queue the snapshot before setup yields so later departures can remove producers.
         for (const producer of d.producers) {
            this.transport.addRemoteProducer(producer);
         }

         span.setAttribute("voice.setup.phase", "device");
         await this.transport.initializeDevice(d.rtpCapabilities);
         if (isCancelled()) return;

         span.addEvent("voice.device.initialized");

         span.setAttribute("voice.setup.phase", "transport_request");
         const sendResult = await this.signaling.sendCreateTransport("send");
         if (isCancelled()) return;

         span.addEvent("voice.transport.response", { "voice.transport.direction": "send", "voice.transport.success": !("error" in sendResult) });
         const recvResult = await this.signaling.sendCreateTransport("recv");
         if (isCancelled()) return;

         span.addEvent("voice.transport.response", { "voice.transport.direction": "recv", "voice.transport.success": !("error" in recvResult) });

         if ("error" in sendResult) {
            span.setAttributes({ "error.code": sendResult.error, "voice.transport.direction": "send" });
            throw new Error(`Creating send transport failed: ${sendResult.error}`);
         }

         if ("error" in recvResult) {
            span.setAttributes({ "error.code": recvResult.error, "voice.transport.direction": "recv" });
            throw new Error(`Creating receive transport failed: ${recvResult.error}`);
         }

         span.setAttribute("voice.setup.phase", "transport_configuration");
         await this.transport.createSendTransport(sendResult.params);
         if (isCancelled()) return;

         span.addEvent("voice.transport.created", { "voice.transport.direction": "send", "voice.transport.id": sendResult.params.id });
         await this.transport.createRecvTransport(recvResult.params);
         if (isCancelled()) return;

         span.addEvent("voice.transport.created", { "voice.transport.direction": "recv", "voice.transport.id": recvResult.params.id });

         span.setAttribute("voice.setup.phase", "remote_media");
         for (const consumer of d.consumers) {
            this.transport.addRemoteConsumer(consumer);
         }

         span.setAttribute("voice.setup.phase", "complete");
      });
   }

   private recalculateStatus() {
      const transportStatus = this.transport.status;
      const signalingStatus = this.signaling.status;

      let finalStatus: VoiceStatus = "idle";
      if (signalingStatus === "idle" && transportStatus === "idle") {
         finalStatus = "idle";
      } else if (signalingStatus === "disconnected" || transportStatus === "disconnected") {
         finalStatus = "disconnected";
      } else if (signalingStatus !== "authenticated") {
         finalStatus = "connecting";
      } else if (transportStatus === "restarting") {
         finalStatus = "connecting";
      } else if (transportStatus !== "ready") {
         finalStatus = "signaling";
      } else {
         finalStatus = "ready";
      }

      if (finalStatus !== this._status) {
         this.setStatus(finalStatus);
      }
   }

   private setStatus(newStatus: VoiceStatus) {
      this._status = newStatus;

      this.emit("status_changed", newStatus);

      switch (newStatus) {
         // case "idle":
         // case "signaling":
         case "ready":
            if (this.canEmitReady) {
               this.emit("ready", undefined);
               this.canEmitReady = false;
            }
            break;

         case "disconnected":
            this.emit("disconnected", undefined);
            break;
      }
   }
}
