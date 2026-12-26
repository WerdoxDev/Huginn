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
   type VoiceDispatch,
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

import { traceOperation } from "./telemetry";
import { startTransportConnectTrace, voiceSignalingAttributes, type ConnectPhase } from "./voice-telemetry";
import { SharedWebsocket } from "./websocket";

type SignalingClientStatus = "connecting" | "connected" | "helloed" | "authenticated" | "resuming" | "disconnected" | "idle";

type VoiceCommandName = {
   [Event in keyof VoiceWebsocketEvents]: `${Event}_result` extends keyof VoiceWebsocketEvents ? Event : never;
}[keyof VoiceWebsocketEvents];
type VoiceCommandResultEvent = `${VoiceCommandName}_result`;

type Events = {
   connected: undefined;
   disconnected: undefined;
   status_changed: SignalingClientStatus;
   reacquire_token: { channelId: Snowflake; guildId: Snowflake | null; rejectedToken?: string; callback: (token: string) => void; errback: () => void };

   reset: { type: VoiceSignallingResetType };
} & VoiceWebsocketEvents;

export class VoiceSignalingClient extends SharedWebsocket<Events> {
   private client: HuginnClient;
   private options: VoiceOptions;

   public socket?: WebSocket;
   public connectionData?: VoiceConnectionData;
   private handshakeToken?: string;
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

      const result = await this.waitForAnyEventUntil(["hello", "disconnected", "reset"], () => true);
      return result.event === "hello";
   }

   public invalidateSession(): void {
      if (this.status !== "authenticated") return;

      this.closeForReconnect(GatewayCode.INVALID_SESSION, "Voice transport missing on server");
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

   private closeForReconnect(code: GatewayCode, reason: string): void {
      const socket = this.socket;
      if (!socket) return;

      // Detach before closing so late events cannot affect recovery.
      this.socket = undefined;
      this.onClose({ code, reason });
      socket.close(code, reason);
   }

   private onClose(e: Pick<CloseEvent, "code" | "reason">): void {
      analytics.log({
         body: "Voice signaling closed",
         level: this.intentionalClose || e.code === GatewayCode.INTENTIONAL_CLOSE ? "info" : "warn",
         attributes: {
            ...voiceSignalingAttributes(this),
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
         let rejectedToken: string | undefined;
         let shouldReacquireToken = false;

         if (e.code === GatewayCode.AUTHENTICATION_FAILED) {
            rejectedToken = this.handshakeToken;
            this.softReset();
            shouldReacquireToken = true;
         } else if (e.code === GatewayCode.INVALID_SESSION || e.code === GatewayCode.INVALID_SEQ) {
            this.resetSession();
            shouldReacquireToken = true;
         } else {
            this.softReset();
         }

         this.setStatus("disconnected");

         this.emit("disconnected", undefined);

         analytics.withRootContext(() => {
            this.scheduleReconnect(shouldReacquireToken, rejectedToken);
         });
      }
   }

   // ============================================================
   // Private - Reconnection
   // ============================================================

   private scheduleReconnect(shouldReacquireToken: boolean, rejectedToken?: string): void {
      this.clearReconnectTimeout();

      this.reconnectTimeout = setTimeout(() => {
         // Token reacquisition can time out; its owner handles leaving voice.
         void this.attemptReconnect(shouldReacquireToken, rejectedToken).catch(() => {
            // The recovery span records the failure.
         });
      }, 2000);
   }

   private async attemptReconnect(shouldReacquireToken: boolean, rejectedToken?: string) {
      return await traceOperation({ gateway: this.client.gateway, voice: { signaling: this } }, "api.voice.signaling.reconnect", async (span) => {
         span.setAttributes({ ...voiceSignalingAttributes(this), "voice.token.reacquire": shouldReacquireToken });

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
                     rejectedToken,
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

      // Gateway updates can rotate connectionData.token before the socket closes.
      this.handshakeToken = this.connectionData.token;

      if (this.canResume) {
         this.setStatus("resuming");

         this.send({
            op: VoiceOperations.RESUME,
            d: {
               token: this.handshakeToken,
               sessionId: this.sessionId!,
               seq: this.sequence!,
            },
         });
      } else {
         this.send({
            op: VoiceOperations.IDENTIFY,
            d: {
               token: this.handshakeToken,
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

               this.closeForReconnect(GatewayCode.SESSION_TIMEOUT, "Heartbeat ACK timed out");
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
      this.handshakeToken = undefined;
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

   public sendCreateTransport(direction: "send" | "recv"): Promise<VoiceCreateTransportResult> {
      return this.sendCommand("create_transport", { direction });
   }

   public async sendConnectTransport(transportId: string, dtlsParameters: DtlsParameters, direction?: "send" | "recv"): Promise<VoiceConnectTransportResult> {
      return traceOperation({ gateway: this.client.gateway, voice: { signaling: this } }, "api.voice.transport.connect", async (span) => {
         const nonce = this.client.generateNonce();
         const trace = startTransportConnectTrace(span, this, { transportId, nonce, direction, signalingUrl: this.options.url });
         let phase: ConnectPhase = "check_state";

         try {
            this.checkStatus();

            phase = "send";
            this.send({
               op: VoiceOperations.DISPATCH,
               t: "connect_transport",
               d: { channelId: this.connectionData.channelId, transportId, dtlsParameters, nonce },
            });
            trace.requestSent();

            phase = "await_response";
            const result = await this.waitForCommandResult("connect_transport_result", nonce);

            trace.responseReceived(result);

            return result;
         } catch (error) {
            trace.requestFailed(phase, error);

            return { error: VoiceSignallingErrorCode.WRONG_STATE, nonce };
         } finally {
            trace.finish();
         }
      });
   }

   public sendCreateProducer(kind: HMediaKind, transportId: string, rtpParameters: RtpParameters): Promise<VoiceProduceResult> {
      return this.sendCommand("produce", { transportId, kind, rtpParameters });
   }

   public sendCloseProducer(producerId: string): Promise<VoiceCloseProducerResult> {
      return this.sendCommand("close_producer", { producerId });
   }

   public sendCreateConsumer(producerId: string, transportId: string, rtpCapabilities: RtpCapabilities): Promise<VoiceConsumeResult> {
      return this.sendCommand("consume", { producerId, rtpCapabilities, transportId });
   }

   public sendResumeConsumer(consumerId: string): Promise<VoiceResumeConsumerResult> {
      return this.sendCommand("resume_consumer", { consumerId });
   }

   public sendPauseConsumer(consumerId: string): Promise<VoicePauseConsumerResult> {
      return this.sendCommand("pause_consumer", { consumerId });
   }

   public sendCloseConsumer(consumerId: string): Promise<VoiceCloseConsumerResult> {
      return this.sendCommand("close_consumer", { consumerId });
   }

   public sendRestartIce(transportId: string): Promise<VoiceRestartIceResult> {
      return this.sendCommand("restart_ice", { transportId });
   }

   private async sendCommand<K extends VoiceCommandName>(
      command: K,
      data: Omit<VoiceWebsocketEvents[K], "channelId" | "nonce">,
   ): Promise<VoiceWebsocketEvents[`${K}_result`]> {
      const nonce = this.client.generateNonce();

      try {
         this.checkStatus();
         // K pairs the command with its payload when rebuilding the wire message.
         const payload = { channelId: this.connectionData.channelId, ...data, nonce } as VoiceWebsocketEvents[K];

         this.send({ op: VoiceOperations.DISPATCH, t: command, d: payload } as VoiceDispatch);

         return await this.waitForCommandResult(`${command}_result`, nonce);
      } catch {
         return { error: VoiceSignallingErrorCode.WRONG_STATE, nonce };
      }
   }

   private async waitForCommandResult<K extends VoiceCommandResultEvent>(resultEvent: K, nonce: string): Promise<VoiceWebsocketEvents[K]> {
      const result = await this.waitForAnyEventUntil([resultEvent, "disconnected", "reset"], (event, data) => {
         if (event === "disconnected" || event === "reset") return true;

         return (data as VoiceWebsocketEvents[K] | undefined)?.nonce === nonce;
      });

      if (result.event === "disconnected" || result.event === "reset") {
         throw new Error(`Voice signaling closed while waiting for ${resultEvent}`);
      }

      return result.data as VoiceWebsocketEvents[K];
   }
}
