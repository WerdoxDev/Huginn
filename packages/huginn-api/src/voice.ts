import { EventEmitter, VoiceSignallingErrorCode, type HMediaKind, type VoiceError, type VoiceReadyData } from "@huginnjs/shared";

import type { HuginnClient, VoiceOptions, VoiceStatus } from ".";

import { defaultClientOptions } from "./utils";
import { VoiceDeviceManager } from "./voice-device-manager";
import { VoiceSignalingClient } from "./voice-signaling-client";
import { VoiceStreamManager } from "./voice-stream-manager";
import { VoiceTransportManager } from "./voice-transport-manager";

type UpdateVoiceStateResult = undefined | VoiceError;
type Events = {
   command_timeout: undefined;
   status_changed: VoiceStatus;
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

   private listenSignalingEvents() {
      this.signaling.on("command_timeout", () => this.emit("command_timeout", undefined));

      this.signaling.on("status_changed", (status) => {
         this.recalculateStatus();
         if (status === "authenticated") this.transport.retryPendingIceRestarts();
      });

      this.signaling.on("reset", ({ type }) => {
         if (type === "soft") return;

         this.transport.reset();
         this.emit("reset", undefined);
         this.canEmitReady = true;
      });

      this.signaling.on("ready", (d) => {
         const sessionId = this.signaling.sessionId;
         const isCancelled = () => sessionId !== this.signaling.sessionId;

         void this.handleSignalingReady(d, isCancelled).catch(() => {
            if (!isCancelled()) this.signaling.close();
         });
      });

      this.signaling.on("producer_created", (d) => {
         this.transport.addRemoteProducer(d);
      });

      this.signaling.on("consumer_created", (d) => {
         this.transport.addRemoteConsumer(d);
      });

      this.signaling.on("producer_closed", (d) => this.transport.removeRemoteProducer(d.producerId));
      this.signaling.on("consumer_closed", (d) => this.transport.removeRemoteConsumer(d.consumerId));

      this.signaling.on("peer_left", async (d) => {
         for (const consumerId of d.consumerIds) this.transport.removeRemoteConsumer(consumerId);
         await Promise.all(d.producerIds.map((id) => this.transport.removeRemoteProducer(id)));
      });
   }

   private listenTransportEvents() {
      this.transport.on("status_changed", () => {
         this.recalculateStatus();
      });

      this.transport.on("connect_transport", async (d) => {
         const result = await this.signaling.sendConnectTransport(d.transportId, d.dtlsParameters);
         d.callback(result);
      });

      this.transport.on("create_producer", async (d) => {
         const stateResult = await this.updateVoiceState(d.kind, true);
         if (stateResult?.error) {
            d.callback({ error: stateResult.error });
            return;
         }

         if (d.transportId !== this.transport.sendTransport?.id) {
            d.callback({ error: VoiceSignallingErrorCode.WRONG_STATE });
            return;
         }

         if (d.isCancelled()) {
            await this.updateVoiceState(d.kind, false);
            d.callback({ error: VoiceSignallingErrorCode.WRONG_STATE });
            return;
         }

         const result = await this.signaling.sendCreateProducer(d.kind, d.transportId, d.rtpParameters);
         if ("error" in result && d.transportId === this.transport.sendTransport?.id) {
            await this.updateVoiceState(d.kind, false);
         }

         d.callback(result);
      });

      this.transport.on("close_producer", async (d) => {
         const [result, stateError] = await Promise.all([this.signaling.sendCloseProducer(d.id), this.updateVoiceState(d.kind, false)]);
         d.callback("error" in result && result.error !== VoiceSignallingErrorCode.UNKNOWN_PRODUCER ? result : stateError);
      });

      this.transport.on("create_consumer", async (d) => {
         const result = await this.signaling.sendCreateConsumer(d.producerId, d.transportId, d.rtpCapabilities);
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
         d.callback?.("error" in result && result.error !== VoiceSignallingErrorCode.UNKNOWN_CONSUMER ? result : undefined);
      });

      this.transport.on("restart_ice", async (d) => {
         d.callback(await this.signaling.sendRestartIce(d.transportId));
      });
   }

   public retryMediaSetup(): void {
      this.signaling.invalidateSession();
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
      // Queue the snapshot before setup yields so later departures can remove producers.
      for (const producer of d.producers) {
         this.transport.addRemoteProducer(producer);
      }

      await this.transport.initializeDevice(d.rtpCapabilities);
      if (isCancelled()) return;

      const sendResult = await this.signaling.sendCreateTransport("send");
      if (isCancelled()) return;

      const recvResult = await this.signaling.sendCreateTransport("recv");
      if (isCancelled()) return;

      if ("error" in sendResult) {
         throw new Error(`Creating send transport failed: ${sendResult.error}`);
      }

      if ("error" in recvResult) {
         throw new Error(`Creating receive transport failed: ${recvResult.error}`);
      }

      await this.transport.createSendTransport(sendResult.params);
      if (isCancelled()) return;

      await this.transport.createRecvTransport(recvResult.params);
      if (isCancelled()) return;

      for (const consumer of d.consumers) {
         this.transport.addRemoteConsumer(consumer);
      }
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
