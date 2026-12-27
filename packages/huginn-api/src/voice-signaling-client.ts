import type { DtlsParameters, RtpCapabilities, RtpParameters } from "mediasoup-client/types";

import {
   CONSTANTS,
   GatewayCode,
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

import { SharedWebsocket } from "./websocket";

type SignalingClientStatus = "connecting" | "connected" | "helloed" | "authenticated" | "resuming" | "disconnected" | "idle";

type VoiceCommandName = {
   [Event in keyof VoiceWebsocketEvents]: `${Event}_result` extends keyof VoiceWebsocketEvents ? Event : never;
}[keyof VoiceWebsocketEvents];
type VoiceCommandResultEvent = `${VoiceCommandName}_result`;
type VoiceCommandResult = VoiceWebsocketEvents[VoiceCommandResultEvent];

type PendingVoiceCommand = {
   message: VoicePayload<VoiceCommandName>;
   result?: VoiceCommandResult;
   resolve: (result: VoiceCommandResult) => void;
};

type Events = {
   command_timeout: VoiceCommandName;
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
   private connection?: VoiceConnectionData | { token: string };
   private handshakeToken?: string;
   private intentionalClose = false;

   private heartbeatInterval?: ReturnType<typeof setInterval>;
   private heartbeatAckTimeout?: ReturnType<typeof setTimeout>;
   private reconnectTimeout?: ReturnType<typeof setTimeout>;

   private sequence?: number;
   private _sessionId?: Snowflake;
   private readonly pendingCommands = new Map<Snowflake, PendingVoiceCommand>();

   public get connectionData(): VoiceConnectionData | undefined {
      return this.connection && "channelId" in this.connection ? this.connection : undefined;
   }

   public get voiceToken(): string | undefined {
      return this.connection?.token;
   }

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

      if (this.connectionData && (this.connectionData.channelId !== channelId || this.connectionData.guildId !== guildId)) {
         this.resetSession();
      }

      this.clearReconnectTimeout();
      this.intentionalClose = false;
      this.connection = { token, channelId, guildId };
      this.setStatus("connecting");

      try {
         this.socket = this.options.createSocket(this.options.url);
      } catch (error) {
         // A failed socket constructor won't emit close to restart recovery.
         if (this.canResume) this.onClose({ code: GatewayCode.UNKNOWN, reason: "Failed to reopen voice signaling" });
         throw error;
      }

      const socket = this.socket;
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
      // Server told us to disconnect but we didn't intentionally disconnect
      if (!this.intentionalClose && e.code === GatewayCode.INTENTIONAL_CLOSE) {
         this.hardReset();
         return;
      }

      if (!this.intentionalClose && e.code !== GatewayCode.INTENTIONAL_CLOSE) {
         const connection = this.connectionData;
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

         if (this.connectionData !== connection) return;
         this.scheduleReconnect(shouldReacquireToken, rejectedToken);
         this.setStatus("disconnected");

         if (this.connectionData === connection) this.emit("disconnected", undefined);
      }
   }

   // ============================================================
   // Private - Reconnection
   // ============================================================

   private scheduleReconnect(shouldReacquireToken: boolean, rejectedToken?: string): void {
      this.clearReconnectTimeout();

      this.reconnectTimeout = setTimeout(() => {
         // Token reacquisition can time out; its owner handles leaving voice.
         void this.attemptReconnect(shouldReacquireToken, rejectedToken).catch(() => undefined);
      }, 2000);
   }

   private async attemptReconnect(shouldReacquireToken: boolean, rejectedToken?: string) {
      const connection = this.connectionData;
      if (!connection) throw new Error("Connection Data cannot be undefined when reconnecting voice");

      let token = connection.token;
      if (shouldReacquireToken) {
         token = await new Promise<string>((res, rej) => {
            this.emit("reacquire_token", {
               channelId: connection.channelId,
               guildId: connection.guildId,
               rejectedToken,
               callback: res,
               errback: rej,
            });
         });

         if (connection !== this.connectionData) return;
      }

      await this.connect(token, connection.channelId, connection.guildId);
   }

   private clearReconnectTimeout(): void {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = undefined;
   }

   // ============================================================
   // Private - Message Processing
   // ============================================================

   private async onMessage(e: MessageEvent): Promise<void> {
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
                  this.handleResumed();
                  break;

               case "create_transport_result":
               case "connect_transport_result":
               case "restart_ice_result":
               case "produce_result":
               case "close_producer_result":
               case "consume_result":
               case "resume_consumer_result":
               case "pause_consumer_result":
               case "close_consumer_result":
                  this.handleCommandResult(data.t, data.d);
                  this.emit(data.t, data.d);
                  break;

               case "producer_created":
                  this.emit("producer_created", data.d);
                  break;
               case "producer_closed":
                  this.emit("producer_closed", data.d);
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
   }

   private handleHello(data: VoiceHelloData) {
      this.setStatus("helloed");
      this.startHeartbeat(data.heartbeatInterval);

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
         this._sessionId = data.sessionId;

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
      if (this.status === "resuming") {
         this.closeForReconnect(GatewayCode.INVALID_SESSION, "Expected voice session resume");
         return;
      }

      this.setStatus("authenticated");

      this.emit("ready", data);
   }

   private handleResumed(): void {
      if (this.status !== "resuming") return;

      // The server drains the old session's queue and replays results before "resumed".
      // Retry only unanswered commands, before status listeners can start new work.
      for (const [nonce, pending] of this.pendingCommands) {
         if (!pending.result) this.dispatchCommand(nonce, pending);
         if (this.status !== "resuming") return;

         if (pending.result) pending.resolve(pending.result);
      }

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
      const socket = this.socket;
      this.socket = undefined;
      if (socket?.readyState === WebSocket.OPEN) socket.close();

      this.handshakeToken = undefined;
      this.stopHeartbeat();

      if (!this.canResume) this.cancelCommands();
      if (emitEvent) this.emit("reset", { type: "soft" });
   }

   public hardReset(): void {
      this.resetSession(false);

      // The gateway can keep membership when the server closes signaling.
      this.connection = !this.intentionalClose && this.connection ? { token: this.connection.token } : undefined;

      this.clearReconnectTimeout();

      this.setStatus("idle");

      this.emit("reset", { type: "hard" });
   }

   private resetSession(emitEvent = true): void {
      this._sessionId = undefined;
      this.sequence = undefined;
      this.softReset(false);

      if (emitEvent) this.emit("reset", { type: "session" });
   }

   public checkStatus(): asserts this is this & { connectionData: VoiceConnectionData } {
      const authenticated = this.status === "authenticated" && this.socket?.readyState === WebSocket.OPEN;
      if (!this.connectionData || (!authenticated && !this.canResume)) {
         throw new Error("Voice signaling is not fully initialized");
      }
   }

   public setVoiceToken(token: string): void {
      if (this.connection) this.connection.token = token;
      else this.connection = { token };
   }

   public clearPendingToken(): void {
      if (!this.connectionData) this.connection = undefined;
   }

   public sendCreateTransport(direction: "send" | "recv"): Promise<VoiceCreateTransportResult> {
      return this.sendCommand("create_transport", { direction });
   }

   public sendConnectTransport(transportId: string, dtlsParameters: DtlsParameters): Promise<VoiceConnectTransportResult> {
      return this.sendCommand("connect_transport", { transportId, dtlsParameters });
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
      } catch {
         return { error: VoiceSignallingErrorCode.WRONG_STATE, nonce };
      }

      const payload = { channelId: this.connectionData.channelId, ...data, nonce };
      const message = { op: VoiceOperations.DISPATCH, t: command, d: payload } as VoicePayload<K>;

      return new Promise((resolve) => {
         const pending: PendingVoiceCommand = {
            message,
            resolve: (result) => {
               clearTimeout(timeout);
               this.pendingCommands.delete(nonce);
               resolve(result as VoiceWebsocketEvents[`${K}_result`]);
            },
         };
         const timeout = setTimeout(() => {
            pending.resolve({ error: VoiceSignallingErrorCode.COMMAND_TIMEOUT, nonce });
            this.emit("command_timeout", command);
         }, CONSTANTS.VOICE_COMMAND_TIMEOUT_MS);

         this.pendingCommands.set(nonce, pending);
         if (this.status === "authenticated") this.dispatchCommand(nonce, pending);
      });
   }

   private dispatchCommand(nonce: Snowflake, pending: PendingVoiceCommand): void {
      if (this.socket?.readyState !== WebSocket.OPEN) return;

      try {
         this.send(pending.message);
      } catch {
         if (this.canResume && this.socket?.readyState !== WebSocket.OPEN) return;

         pending.resolve({ error: VoiceSignallingErrorCode.WRONG_STATE, nonce });
      }
   }

   private handleCommandResult(event: VoiceCommandResultEvent, result: VoiceCommandResult): void {
      if (!result.nonce) return;

      const pending = this.pendingCommands.get(result.nonce);
      if (!pending || pending.result || event !== `${pending.message.t}_result`) return;

      if (this.status === "resuming") {
         pending.result = result;
         return;
      }

      pending.resolve(result);
   }

   private cancelCommands(): void {
      for (const [nonce, pending] of this.pendingCommands) {
         pending.resolve({ error: VoiceSignallingErrorCode.WRONG_STATE, nonce });
      }
   }
}
