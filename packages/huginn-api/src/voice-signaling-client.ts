import type { DtlsParameters, RtpCapabilities, RtpParameters } from "mediasoup-client/types";

import {
   analytics,
   CONSTANTS,
   GatewayCode,
   SpanStatusCode,
   VoiceOperations,
   VoiceSignallingErrorCode,
   type HMediaKind,
   type Snowflake,
   type VoiceCloseConsumerResult,
   type VoiceCloseProducerResult,
   type VoiceConnectTransportResult,
   type VoiceConsumeResult,
   type VoiceCreateTransportResult,
   type VoiceHelloData,
   type VoicePauseConsumerResult,
   type VoicePayload,
   type VoiceProduceResult,
   type VoiceReadyData,
   type VoiceRestartIceResult,
   type VoiceResumeConsumerResult,
   type VoiceWebsocketEvents,
} from "@huginnjs/shared";

import type { HuginnClient, VoiceConnectionData, VoiceOptions, VoiceSignallingResetType } from ".";

import { recordOperationError, traceOperation } from "./telemetry";
import { SharedWebsocket } from "./websocket";

type SignalingClientStatus = "connecting" | "connected" | "helloed" | "authenticated" | "resuming" | "disconnected" | "idle";

type Events = {
   connected: undefined;
   disconnected: undefined;
   status_changed: SignalingClientStatus;
   reacquire_token: { channelId: Snowflake; guildId: Snowflake | null; callback: (token: string) => void; errback: () => void };

   reset: { type: VoiceSignallingResetType };
} & VoiceWebsocketEvents;

export class VoiceSignalingClient extends SharedWebsocket<Events> {
   private client: HuginnClient;
   private options: VoiceOptions;
   public socket?: WebSocket;
   public connectionData?: VoiceConnectionData;
   private intentionalClose = false;

   private heartbeatInterval?: ReturnType<typeof setInterval>;
   private heartbeatAckTimeout?: ReturnType<typeof setTimeout>;
   private reconnectTimeout?: ReturnType<typeof setTimeout>;

   private sequence?: number;
   private _sessionId?: Snowflake;

   public get sessionId(): Snowflake | undefined {
      return this._sessionId;
   }

   private _status: SignalingClientStatus = "idle";
   public get status(): SignalingClientStatus {
      return this._status;
   }

   public get canResume(): boolean {
      return !!this.connectionData && !!this.sessionId && this.sequence !== undefined;
   }

   public constructor(client: HuginnClient, options: VoiceOptions) {
      super();
      this.client = client;
      this.options = options;
   }

   private getDefaultAttributes(): Record<string, string | number | boolean> {
      return {
         "voice.signaling.status": this.status,
         "voice.signaling.can_resume": this.canResume,
         ...(this.sessionId ? { "voice.signaling.session.id": this.sessionId } : {}),
         ...(this.connectionData ? { "voice.channel.id": this.connectionData.channelId } : {}),
      };
   }

   // ============================================================
   // Public API - Connection Management
   // ============================================================

   public async connect(token: string, channelId: Snowflake, guildId: Snowflake | null): Promise<boolean> {
      if (this.status !== "idle" && this.status !== "disconnected") {
         throw new Error("Voice signaling socket is already connected or is connecting");
      }

      this.intentionalClose = false;
      this.connectionData = { token, channelId, guildId };
      this.setStatus("connecting");
      const socket = this.options.createSocket(this.options.url);
      this.socket = socket;

      socket.onopen = () => {
         if (this.socket === socket) this.onOpen();
      };
      socket.onclose = (e) => {
         if (this.socket === socket) this.onClose(e);
      };
      socket.onmessage = (e) => {
         if (this.socket === socket) void this.onMessage(e);
      };

      const result = await this.waitForAnyEvents(["hello", "disconnected"]);

      if (result.event === "disconnected") return false;
      return true;
   }

   public close(): void {
      this.intentionalClose = true;
      this.socket?.close(GatewayCode.INTENTIONAL_CLOSE);
      this.hardReset();
   }

   // ============================================================
   // Private - Connection Lifecycle
   // ============================================================

   private onOpen(): void {
      this.setStatus("connected");
      this.emit("connected", undefined);
   }

   private onClose(e: Pick<CloseEvent, "code" | "reason">): void {
      analytics.log({
         body: "Voice signaling closed",
         level: this.intentionalClose || e.code === GatewayCode.INTENTIONAL_CLOSE ? "info" : "warn",
         attributes: {
            ...this.getDefaultAttributes(),
            "voice.signaling.close.code": e.code,
            "voice.signaling.close.reason": e.reason,
            "voice.signaling.intentional_close": this.intentionalClose,
         },
      });

      // Server told us to disconnect but we didn't intentionally disconnect
      if (!this.intentionalClose && e.code === GatewayCode.INTENTIONAL_CLOSE) {
         this.hardReset();
         return;
      }

      if (!this.intentionalClose && e.code !== GatewayCode.INTENTIONAL_CLOSE) {
         let shouldReacquireToken = false;
         if (e.code === GatewayCode.AUTHENTICATION_FAILED) {
            this.softReset();
            shouldReacquireToken = true;
         } else if (e.code === GatewayCode.INVALID_SESSION) {
            this.resetSession();
            shouldReacquireToken = true;
         } else {
            this.softReset();
         }

         this.setStatus("disconnected");
         this.emit("disconnected", undefined);

         analytics.withRootContext(() => {
            this.scheduleReconnect(shouldReacquireToken);
         });
      }
   }

   // ============================================================
   // Private - Reconnection
   // ============================================================

   private scheduleReconnect(shouldReacquireToken: boolean = false): void {
      this.clearReconnectTimeout();

      this.reconnectTimeout = setTimeout(() => {
         // Token reacquisition can time out; its owner handles leaving voice.
         void this.attemptReconnect(shouldReacquireToken).catch(() => {
            // The recovery span records the failure.
         });
      }, 2000);
   }

   private async attemptReconnect(shouldReacquireToken: boolean) {
      return await traceOperation({ gateway: this.client.gateway, voice: { signaling: this } }, "api.voice.signaling.reconnect", async (span) => {
         span.setAttributes({ ...this.getDefaultAttributes(), "voice.token.reacquire": shouldReacquireToken });
         const stopObserving = this.listen("status_changed", (status) => {
            span.addEvent("voice.signaling.status_changed", { "voice.signaling.status": status });
         });
         try {
            if (!this.connectionData) throw new Error("Connection Data cannot be undefined when reconnecting voice");

            let token = this.connectionData.token;
            if (shouldReacquireToken) {
               span.addEvent("voice.token.requested");
               token = await new Promise<string>((res, rej) => {
                  this.emit("reacquire_token", {
                     channelId: this.connectionData!.channelId,
                     guildId: this.connectionData!.guildId ?? null,
                     callback: res,
                     errback: rej,
                  });
               });
               span.addEvent("voice.token.received");
            }

            const connected = await this.connect(token, this.connectionData.channelId, this.connectionData.guildId);
            span.setAttribute("voice.signaling.connected", connected);
            if (!connected) span.setStatus({ code: SpanStatusCode.ERROR, message: "Disconnected before signaling hello" });
         } finally {
            stopObserving();
         }
      });
   }

   private clearReconnectTimeout(): void {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = undefined;
   }

   // ============================================================
   // Private - Message Processing
   // ============================================================

   private async onMessage(e: MessageEvent): Promise<void> {
      return await analytics.withRootContext(async () => {
         const data: VoicePayload = JSON.parse(e.data);

         switch (data.op) {
            case VoiceOperations.HEARTBEAT_ACK:
               this.clearHeartbeatAckTimeout();
               break;
            case VoiceOperations.HELLO:
               this.handleHello(data.d);
               break;
            case VoiceOperations.DISPATCH:
               this.sequence = data.s;

               switch (data.t) {
                  case "ready":
                     await this.handleReady(data.d);
                     break;
                  case "resumed":
                     await this.handleResumed();
                     break;

                  case "create_transport_result":
                     this.emit("create_transport_result", data.d);
                     break;
                  case "connect_transport_result":
                     this.emit("connect_transport_result", data.d);
                     break;
                  case "restart_ice_result":
                     this.emit("restart_ice_result", data.d);
                     break;

                  case "produce_result":
                     this.emit("produce_result", data.d);
                     break;
                  case "close_producer_result":
                     this.emit("close_producer_result", data.d);
                     break;

                  case "producer_created":
                     this.emit("producer_created", data.d);
                     break;
                  case "producer_closed":
                     this.emit("producer_closed", data.d);
                     break;

                  case "consume_result":
                     this.emit("consume_result", data.d);
                     break;

                  case "resume_consumer_result":
                     this.emit("resume_consumer_result", data.d);
                     break;
                  case "pause_consumer_result":
                     this.emit("pause_consumer_result", data.d);
                     break;

                  case "close_consumer_result":
                     this.emit("close_consumer_result", data.d);
                     break;

                  case "consumer_created":
                     this.emit("consumer_created", data.d);
                     break;
                  case "consumer_closed":
                     this.emit("consumer_closed", data.d);
                     break;

                  case "peer_left":
                     this.emit("peer_left", data.d);
                     break;
               }

               break;
         }
      });
   }

   private handleHello(data: VoiceHelloData) {
      this.setStatus("helloed");
      this.startHeartbeat(data.heartbeatInterval);

      if (!this.sessionId) {
         this._sessionId = data.sessionId;
      }

      if (!this.client.currentUser || !this.connectionData) {
         throw new Error("Tried to identify/resume voice websocket either without user or connection data");
      }

      if (this.canResume) {
         this.setStatus("resuming");
         this.send({
            op: VoiceOperations.RESUME,
            d: {
               token: this.connectionData.token,
               sessionId: this.sessionId!,
               seq: this.sequence!,
            },
         });
      } else {
         this.send({
            op: VoiceOperations.IDENTIFY,
            d: {
               token: this.connectionData.token,
               channelId: this.connectionData.channelId,
               guildId: this.connectionData.guildId,
            },
         });
      }

      this.emit("hello", data);
   }

   private async handleReady(data: VoiceReadyData) {
      this.setStatus("authenticated");
      this.emit("ready", data);
   }

   private async handleResumed() {
      this.setStatus("authenticated");
   }

   // ============================================================
   // Private - Heartbeat
   // ============================================================

   private startHeartbeat(interval: number) {
      this.stopHeartbeat();
      this.heartbeatInterval = setInterval(() => {
         const socket = this.socket;
         if (!socket || this.intentionalClose) return;

         // Further heartbeats must not extend an outstanding ACK deadline.
         if (this.heartbeatAckTimeout === undefined) {
            this.heartbeatAckTimeout = setTimeout(() => {
               if (this.socket !== socket || this.intentionalClose) return;

               // Detach before closing so late events cannot affect recovery.
               this.socket = undefined;
               this.onClose({ code: GatewayCode.SESSION_TIMEOUT, reason: "Heartbeat ACK timed out" });
               socket.close(GatewayCode.SESSION_TIMEOUT, "Heartbeat ACK timed out");
            }, CONSTANTS.HEARTBEAT_ACK_TIMEOUT_MS);
         }
         this.send({ op: VoiceOperations.HEARTBEAT, d: this.sequence });
      }, interval);
   }

   private stopHeartbeat() {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = undefined;
      this.clearHeartbeatAckTimeout();
   }

   private clearHeartbeatAckTimeout(): void {
      clearTimeout(this.heartbeatAckTimeout);
      this.heartbeatAckTimeout = undefined;
   }

   private setStatus(newStatus: SignalingClientStatus) {
      this._status = newStatus;
      this.emit("status_changed", newStatus);
   }

   private send(data: VoicePayload): void {
      if (this.status === "connecting" || this.status === "idle" || this.status === "disconnected") {
         throw new Error("Attempted to send data while voice signaling is not connected");
      }

      this.socket?.send(JSON.stringify(data));
   }

   public softReset(emitEvent = true): void {
      if (this.socket && this.socket.readyState === WebSocket.OPEN) {
         this.socket.close();
      }

      this.socket = undefined;
      this.stopHeartbeat();

      if (emitEvent) this.emit("reset", { type: "soft" });
   }

   public hardReset(): void {
      this.softReset(false);

      this.connectionData = undefined;
      this._sessionId = undefined;
      this.sequence = undefined;

      this.clearReconnectTimeout();
      this.setStatus("idle");

      this.emit("reset", { type: "hard" });
   }

   private resetSession(emitEvent = true): void {
      this.softReset(false);

      this._sessionId = undefined;
      this.sequence = undefined;

      if (emitEvent) this.emit("reset", { type: "session" });
   }

   public checkStatus(): asserts this is this & { connectionData: VoiceConnectionData } {
      if (!this.connectionData || (this.status !== "authenticated" && this.status && this.status !== "resuming")) {
         throw new Error("Voice signaling is not fully initialized");
      }
   }

   public setVoiceToken(token: string): void {
      if (!this.connectionData) return;
      this.connectionData.token = token;
   }

   public async sendCreateTransport(direction: "send" | "recv"): Promise<VoiceCreateTransportResult> {
      const nonce = this.client.generateNonce();
      try {
         this.checkStatus();

         this.send({
            op: VoiceOperations.DISPATCH,
            t: "create_transport",
            d: { channelId: this.connectionData.channelId, direction, nonce },
         });

         return await this.waitForCommandResult("create_transport_result", nonce);
      } catch {
         return Promise.resolve<VoiceCreateTransportResult>({ error: VoiceSignallingErrorCode.WRONG_STATE, nonce });
      }
   }

   public async sendConnectTransport(transportId: string, dtlsParameters: DtlsParameters, direction?: "send" | "recv"): Promise<VoiceConnectTransportResult> {
      return traceOperation({ gateway: this.client.gateway, voice: { signaling: this } }, "api.voice.transport.connect", async (span) => {
         const nonce = this.client.generateNonce();
         const startedAt = performance.now();
         const attributes = {
            ...this.getDefaultAttributes(),
            "voice.transport.id": transportId,
            "voice.signaling.command.nonce": nonce,
            "voice.signaling.server.address": new URL(this.options.url).hostname,
            ...(direction ? { "voice.transport.direction": direction } : {}),
         };
         span.setAttributes(attributes);
         let phase = "check_state";
         const milestone = (event: string, extra: Record<string, string | number | boolean> = {}) => {
            const values = { ...attributes, "voice.transport.connect_duration_ms": performance.now() - startedAt, ...extra };
            span.addEvent(event, values);
            return values;
         };
         try {
            this.checkStatus();
            phase = "send";
            this.send({
               op: VoiceOperations.DISPATCH,
               t: "connect_transport",
               d: { channelId: this.connectionData.channelId, transportId, dtlsParameters, nonce },
            });
            milestone("voice.transport.connect_request_sent");
            phase = "await_response";
            const result = await this.waitForCommandResult("connect_transport_result", nonce);
            milestone("voice.transport.connect_response_received", {
               "voice.transport.success": !("error" in result),
               ...("error" in result ? { "error.code": result.error } : {}),
            });
            if ("error" in result) span.setStatus({ code: SpanStatusCode.ERROR, message: `Transport connect rejected (${result.error})` });
            return result;
         } catch (error) {
            // Keep the existing result contract, but retain the original failure in telemetry.
            recordOperationError(span, error);
            const event = "voice.transport.connect_request_failed";
            const values = milestone(event, {
               "voice.transport.connect_phase": phase,
               "error.type": error instanceof Error ? error.name : "Error",
               "error.message": error instanceof Error ? error.message : String(error),
            });
            analytics.log({ body: event, level: "warn", attributes: { "event.name": event, ...values } });
            return { error: VoiceSignallingErrorCode.WRONG_STATE, nonce };
         } finally {
            span.setAttribute("voice.transport.connect_duration_ms", performance.now() - startedAt);
         }
      });
   }

   public async sendCreateProducer(kind: HMediaKind, transportId: string, rtpParameters: RtpParameters): Promise<VoiceProduceResult> {
      const nonce = this.client.generateNonce();
      try {
         this.checkStatus();
         const channelId = this.connectionData?.channelId;

         this.send({
            op: VoiceOperations.DISPATCH,
            t: "produce",
            d: { channelId, transportId, kind, rtpParameters, nonce },
         });

         return await this.waitForCommandResult("produce_result", nonce);
      } catch {
         return Promise.resolve<VoiceProduceResult>({ error: VoiceSignallingErrorCode.WRONG_STATE, nonce });
      }
   }

   public async sendCloseProducer(producerId: string): Promise<VoiceCloseProducerResult> {
      const nonce = this.client.generateNonce();
      try {
         this.checkStatus();
         const channelId = this.connectionData?.channelId;

         this.send({
            op: VoiceOperations.DISPATCH,
            t: "close_producer",
            d: { producerId, channelId, nonce },
         });

         return await this.waitForCommandResult("close_producer_result", nonce);
      } catch {
         return Promise.resolve<VoiceCloseProducerResult>({ error: VoiceSignallingErrorCode.WRONG_STATE, nonce });
      }
   }

   public async sendCreateConsumer(producerId: string, transportId: string, rtpCapabilities: RtpCapabilities): Promise<VoiceConsumeResult> {
      const nonce = this.client.generateNonce();
      try {
         this.checkStatus();
         const channelId = this.connectionData?.channelId;

         this.send({
            op: VoiceOperations.DISPATCH,
            t: "consume",
            d: { channelId, producerId, rtpCapabilities, transportId, nonce },
         });

         return await this.waitForCommandResult("consume_result", nonce);
      } catch {
         return Promise.resolve<VoiceConsumeResult>({ error: VoiceSignallingErrorCode.WRONG_STATE, nonce });
      }
   }

   public async sendResumeConsumer(consumerId: string): Promise<VoiceResumeConsumerResult> {
      const nonce = this.client.generateNonce();
      try {
         this.checkStatus();
         const channelId = this.connectionData.channelId;

         this.send({
            op: VoiceOperations.DISPATCH,
            t: "resume_consumer",
            d: { channelId, consumerId, nonce },
         });

         return await this.waitForCommandResult("resume_consumer_result", nonce);
      } catch {
         return Promise.resolve<VoiceResumeConsumerResult>({ error: VoiceSignallingErrorCode.WRONG_STATE, nonce });
      }
   }

   public async sendPauseConsumer(consumerId: string): Promise<VoicePauseConsumerResult> {
      const nonce = this.client.generateNonce();
      try {
         this.checkStatus();
         const channelId = this.connectionData.channelId;

         this.send({
            op: VoiceOperations.DISPATCH,
            t: "pause_consumer",
            d: { channelId, consumerId, nonce },
         });

         return await this.waitForCommandResult("pause_consumer_result", nonce);
      } catch {
         return Promise.resolve<VoicePauseConsumerResult>({ error: VoiceSignallingErrorCode.WRONG_STATE, nonce });
      }
   }

   public async sendCloseConsumer(consumerId: string): Promise<VoiceCloseConsumerResult> {
      const nonce = this.client.generateNonce();
      try {
         this.checkStatus();
         const channelId = this.connectionData.channelId;

         this.send({
            op: VoiceOperations.DISPATCH,
            t: "close_consumer",
            d: { channelId, consumerId, nonce },
         });

         return await this.waitForCommandResult("close_consumer_result", nonce);
      } catch {
         return Promise.resolve<VoiceCloseConsumerResult>({ error: VoiceSignallingErrorCode.WRONG_STATE, nonce });
      }
   }

   public async sendRestartIce(transportId: string): Promise<VoiceRestartIceResult> {
      const nonce = this.client.generateNonce();
      try {
         this.checkStatus();
         const channelId = this.connectionData.channelId;

         this.send({
            op: VoiceOperations.DISPATCH,
            t: "restart_ice",
            d: { channelId, transportId, nonce },
         });

         return await this.waitForCommandResult("restart_ice_result", nonce);
      } catch {
         return Promise.resolve<VoiceRestartIceResult>({ error: VoiceSignallingErrorCode.WRONG_STATE, nonce });
      }
   }

   private async waitForCommandResult<K extends keyof VoiceWebsocketEvents>(resultEvent: K, nonce: string): Promise<VoiceWebsocketEvents[K]> {
      const result = await this.waitForAnyEventUntil([resultEvent, "disconnected", "reset"], (event, data) => {
         if (event === "disconnected" || event === "reset") return true;

         return event === resultEvent && (data as any)?.nonce === nonce;
      });

      if (result.event === "disconnected" || result.event === "reset") {
         throw new Error(`Voice signaling closed while waiting for ${resultEvent}`);
      }

      return result.data as VoiceWebsocketEvents[K];
   }
}
