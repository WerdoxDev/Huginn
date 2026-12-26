import type {
   APIUser,
   GatewayGuildSubscriptionsBulkData,
   GatewayPayload,
   GatewayRequestGuildMembersData,
   GatewayStatus,
   GatewayUpdatePresenceData,
   GatewayUpdateVoiceStateData,
   GatewayVoiceState,
   GatewayVoiceStateFlags,
   Snowflake,
   Span,
} from "@huginnjs/shared";

import {
   GatewayCode,
   type GatewayWebsocketEvents,
   type GatewayHello,
   GatewayOperations,
   type GatewayReadyData,
   analytics,
   SpanStatusCode,
   HuginnAPIError,
} from "@huginnjs/shared";

import type { GatewayOptions } from "./types";

import { CONSTANTS, type HuginnClient } from ".";
import { traceOperation, recordOperationError, telemetryIdentityAttributes } from "./telemetry";
import { defaultClientOptions } from "./utils";
import { SharedWebsocket } from "./websocket";

export type AuthenticationStatus = "success" | "authentication_failed" | "not_connected" | "network_error";
type AuthenticationResult = {
   authenticated: boolean;
   status: AuthenticationStatus;
   retryable: boolean;
};

type Events = {
   reconnected: undefined;
   reset: undefined;
   session_revoked: undefined;
   message: GatewayPayload;
   send: GatewayPayload;
   connected: undefined;
   disconnected: number;
   status_changed: GatewayStatus;
} & GatewayWebsocketEvents;

export class Gateway extends SharedWebsocket<Events> {
   public readonly options: GatewayOptions;
   private readonly client: HuginnClient;

   public socket?: WebSocket;
   public sessionId?: Snowflake;

   private heartbeatInterval?: ReturnType<typeof setInterval>;
   private heartbeatAckTimeout?: ReturnType<typeof setTimeout>;

   private reconnectTimeout?: ReturnType<typeof setTimeout>;
   private connectionPromise?: Promise<boolean>;

   private sequence?: number;
   private intentionalClose = false;

   private _status: GatewayStatus = "idle";
   private _user?: APIUser;

   public constructor(client: HuginnClient, options?: Partial<GatewayOptions>) {
      super();
      this.options = { ...defaultClientOptions.gateway, ...options };
      this.client = client;
   }

   private setStatus(newStatus: GatewayStatus) {
      this._status = newStatus;

      this.emit("status_changed", newStatus);
   }

   public get status(): GatewayStatus {
      return this._status;
   }

   public get user(): APIUser | undefined {
      return this._user;
   }

   private setUser(user: APIUser | undefined): void {
      this._user = user;
   }

   public get isConnected(): boolean {
      return this._status === "helloed" || this._status === "authenticated";
   }

   public get isAuthenticated(): boolean {
      return this._status === "authenticated";
   }

   public get canResume(): boolean {
      return !!this.sessionId && this.sequence !== undefined && this._status !== "authenticated" && !!this.user && !!this.client.tokenHandler.token;
   }

   // ============================================================
   // Public API - Connection Management
   // ============================================================

   public async connect(): Promise<boolean> {
      if (this.connectionPromise) {
         return await this.connectionPromise;
      }

      const connectionPromise = this.openConnection();
      this.connectionPromise = connectionPromise;

      try {
         return await connectionPromise;
      } finally {
         if (this.connectionPromise === connectionPromise) {
            this.connectionPromise = undefined;
         }
      }
   }

   private async openConnection(): Promise<boolean> {
      return await traceOperation({ gateway: this, voice: this.client.voice }, "api.gateway.connect", async (span) => {
         span.setAttributes(this.getDefaultAttributes());
         const stopObserving = this.observeConnection(span);

         try {
            if (this.status !== "idle" && this.status !== "disconnected") {
               throw new Error("Gateway socket is already connected or is connecting");
            }

            this.intentionalClose = false;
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

            const result = await analytics.withRootContext(async () => {
               return await this.waitForAnyEvents(["hello", "disconnected", "reset"]);
            });

            span.setAttribute("gateway.connect.result", result.event);
            if (result.event === "disconnected" || result.event === "reset") {
               span.setStatus({ code: SpanStatusCode.ERROR, message: "Disconnected before gateway hello" });
               return false;
            }

            return true;
         } finally {
            stopObserving();
         }
      });
   }

   /**
    * Intentionally closes the connection and prevents automatic reconnection. This should be used when the user explicitly wants to disconnect, such as logging out or switching accounts.
    */
   public close(): void {
      this.intentionalClose = true;

      this.stopHeartbeat();
      this.clearReconnectTimeout();

      this.socket?.close(GatewayCode.INTENTIONAL_CLOSE);
   }

   public async authenticate(): Promise<AuthenticationResult> {
      if (this.isAuthenticated) {
         return { authenticated: true, retryable: true, status: "success" };
      }

      return await traceOperation({ gateway: this, voice: this.client.voice }, "api.gateway.authenticate", async (span): Promise<AuthenticationResult> => {
         span.setAttributes(this.getDefaultAttributes());

         const finish = (result: AuthenticationResult): AuthenticationResult => {
            span.setAttributes({ "gateway.auth.result": result.status, "gateway.auth.retryable": result.retryable });
            if (!result.authenticated) span.setStatus({ code: SpanStatusCode.ERROR, message: result.status });
            return result;
         };
         const stopObserving = this.observeConnection(span);

         try {
            if (!this.isConnected) {
               return finish({ authenticated: false, retryable: true, status: "not_connected" });
            }

            const socket = this.socket;
            const version = this.client.tokenHandler.sessionVersion;

            try {
               if (!(await this.client.tokenHandler.ensureValidToken())) {
                  return finish({ authenticated: false, retryable: false, status: "authentication_failed" });
               }
            } catch (error) {
               recordOperationError(span, error);

               const invalidToken = error instanceof HuginnAPIError && (error.status === 401 || error.status === 403);
               return finish({ authenticated: false, retryable: !invalidToken, status: invalidToken ? "authentication_failed" : "network_error" });
            }

            if (!this.isConnected || this.socket !== socket || this.intentionalClose) {
               return finish({ authenticated: false, retryable: true, status: "not_connected" });
            }
            if (version !== this.client.tokenHandler.sessionVersion) {
               return finish({ authenticated: false, retryable: false, status: "authentication_failed" });
            }

            span.setAttribute("gateway.auth.mode", this.canResume ? "resume" : "identify");
            span.addEvent("gateway.auth.sent");

            if (this.canResume) {
               this.sendResume();
            } else {
               this.sendIdentify();
            }

            return finish(await this.waitForAuthentication(span));
         } finally {
            stopObserving();
         }
      });
   }

   // ============================================================
   // Private - Connection Lifecycle
   // ============================================================

   private observeConnection(span: Span): () => void {
      const stopStatus = this.listen("status_changed", (status) => span.addEvent("gateway.status_changed", { "gateway.status": status }));
      const stopDisconnected = this.listen("disconnected", (code) => span.addEvent("gateway.disconnected", { "gateway.close.code": code }));

      return () => {
         stopStatus();
         stopDisconnected();
      };
   }

   private onOpen() {
      this.setStatus("connected");
      this.emit("connected", undefined);
   }

   private onClose(e: Pick<CloseEvent, "code" | "reason">) {
      analytics.log({
         body: "Gateway closed",
         level: this.intentionalClose ? "info" : "warn",
         attributes: {
            ...this.getDefaultAttributes(),
            "gateway.close.code": e.code,
            "gateway.close.reason": e.reason,
            "gateway.intentional_close": this.intentionalClose,
         },
      });

      this.cleanup();

      const shouldReset = this.shouldReset(e.code);
      // Completely reset if it was intentionally closed or session was invalid
      if (shouldReset) {
         this.reset();
      } else {
         this.setStatus("disconnected");

         this.emit("disconnected", e.code);
      }

      if (e.reason === "SESSION_REVOKED") {
         this.intentionalClose = true;

         this.emit("session_revoked", undefined);
      }

      // Don't reconnect if it was intentionally closed
      if (!this.intentionalClose) {
         analytics.withRootContext(() => {
            this.scheduleReconnect();
         });
      }
   }

   // ============================================================
   // Private - Message Processing
   // ============================================================

   private async onMessage(e: MessageEvent) {
      return await analytics.withRootContext(async () => {
         const data: GatewayPayload = JSON.parse(e.data);

         switch (data.op) {
            case GatewayOperations.HEARTBEAT_ACK:
               this.clearHeartbeatAckTimeout();
               break;
            case GatewayOperations.HELLO: {
               await this.handleHello(data);
               break;
            }
            case GatewayOperations.DISPATCH: {
               this.sequence = data.s;

               switch (data.t) {
                  case "ready":
                     this.handleReady(data.d);
                     break;
                  case "resumed":
                     this.handleResumed();
                     break;
               }

               this.emit(data.t, data.d);
            }
         }

         this.emit("message", data);
      });
   }

   private async handleHello(data: GatewayHello) {
      this.setStatus("helloed");
      this.startHeartbeat(data.d.heartbeatInterval);

      if (!this.sessionId) {
         this.sessionId = data.d.sessionId;
      }

      this.emit("hello", data.d);
   }

   private handleResumed() {
      this.setStatus("authenticated");
   }

   private handleReady(data: GatewayReadyData) {
      this.setUser(data.user);
      this.setStatus("authenticated");
   }

   // ============================================================
   // Public API - Voice State Management
   // ============================================================

   public async sendDefaultVoiceState(): Promise<void> {
      await this.requestVoiceStateUpdate({
         channelId: null,
         guildId: null,
         isAudioDeafened: false,
         isAudioMuted: false,
         isAudioStreaming: false,
         isScreenSharing: false,
         isCameraOn: false,
         isCameraInverted: false,
      });
   }

   public async updateVoiceState(options: GatewayVoiceStateFlags, channelId: Snowflake, guildId: Snowflake | null): Promise<GatewayVoiceState> {
      return this.requestVoiceStateUpdate({ channelId, guildId, ...options });
   }

   private async requestVoiceStateUpdate(state: GatewayUpdateVoiceStateData): Promise<GatewayVoiceState> {
      return traceOperation({ gateway: this, voice: this.client.voice }, "api.voice.state.update", async (span) => {
         span.setAttributes({
            ...(state.channelId ? { "voice.channel.id": state.channelId } : {}),
            ...(state.guildId ? { "voice.guild.id": state.guildId } : {}),
            "voice.state.disconnect": state.channelId === null,
            "voice.state.is_camera_on": !!state.isCameraOn,
            "voice.state.is_audio_deafened": !!state.isAudioDeafened,
            "voice.state.is_audio_muted": !!state.isAudioMuted,
            "voice.state.is_audio_streaming": !!state.isAudioStreaming,
            "voice.state.is_screen_sharing": !!state.isScreenSharing,
         });

         this.sendVoiceStateUpdate(state);
         const confirmed = await this.waitForVoiceStateUpdate(state);

         span.addEvent("voice.state.confirmed");
         return confirmed;
      });
   }

   // ============================================================
   // Public API - Guild Members
   // ============================================================

   /** Send all desired channel windows for each changed guild. Use channels: {} to clear them. */
   public updateGuildSubscriptions(data: GatewayGuildSubscriptionsBulkData): void {
      if (this.status !== "authenticated") return;

      this.send({ op: GatewayOperations.GUILD_SUBSCRIPTIONS_BULK, d: data });
   }

   /** Listen for guild_members_chunk events with the same nonce before requesting members. */
   public requestGuildMembers(options: GatewayRequestGuildMembersData): void {
      if (this.status !== "authenticated") return;

      this.send({ op: GatewayOperations.REQUEST_GUILD_MEMBERS, d: options });
   }

   // ============================================================
   // Public API - Presence Management
   // ============================================================

   public updatePresence(options: GatewayUpdatePresenceData): void {
      if (this.status !== "authenticated") return;

      const updatePresenceData: GatewayPayload = {
         op: GatewayOperations.PRESENCE_UPDATE,
         d: { status: options.status, activities: options.activities, overallStatus: options.overallStatus },
      };

      this.send(updatePresenceData);
   }

   // ============================================================
   // Private - Authentication
   // ============================================================

   private async waitForAuthentication(span: Span): Promise<AuthenticationResult> {
      const result = await this.waitForAnyEvents(["ready", "resumed", "disconnected", "reset"]);

      span.addEvent("gateway.auth.received", { "gateway.auth.event": result.event });

      switch (result.event) {
         case "ready":
         case "resumed":
            return { authenticated: true, retryable: true, status: "success" };
         case "reset":
         case "disconnected":
            return {
               authenticated: false,
               retryable: result.data !== GatewayCode.AUTHENTICATION_FAILED && !!result.data,
               status: result.data !== GatewayCode.AUTHENTICATION_FAILED && result.data ? "network_error" : "authentication_failed",
            };
      }
   }

   private sendResume(): void {
      const token = this.client.tokenHandler.token;
      if (!token || !this.sessionId || this.sequence === undefined) {
         throw new Error("Cannot resume: missing token, session or sequence");
      }

      this.send({
         op: GatewayOperations.RESUME,
         d: { token, sessionId: this.sessionId, seq: this.sequence },
      });
   }

   private sendIdentify(): void {
      const token = this.client.tokenHandler.token;
      if (!token) throw new Error("Cannot identify: no token");

      this.send({
         op: GatewayOperations.IDENTIFY,
         d: {
            token,
            intents: this.options.intents,
            properties: this.options.properties,
         },
      });
   }

   // ============================================================
   // Private - Voice State Helpers
   // ============================================================

   private sendVoiceStateUpdate(state: GatewayUpdateVoiceStateData): void {
      this.send({
         op: GatewayOperations.VOICE_STATE_UPDATE,
         d: state,
      });
   }

   private async waitForVoiceStateUpdate(expected: GatewayUpdateVoiceStateData): Promise<GatewayVoiceState> {
      const userId = this.user?.id;
      const sessionId = this.sessionId;

      const result = await this.waitForAnyEventUntil(["voice_state_update", "disconnected", "reset"], (event, data) => {
         if (event === "disconnected" || event === "reset") return true;
         if (!data || typeof data === "number") return false;

         return (
            data.userId === userId &&
            data.sessionId === sessionId &&
            data.channelId === expected.channelId &&
            data.guildId === expected.guildId &&
            data.isAudioMuted === expected.isAudioMuted &&
            data.isAudioDeafened === expected.isAudioDeafened &&
            data.isCameraOn === expected.isCameraOn &&
            data.isCameraInverted === expected.isCameraInverted &&
            data.isScreenSharing === expected.isScreenSharing &&
            data.isAudioStreaming === expected.isAudioStreaming
         );
      });

      if (result.event === "disconnected" || result.event === "reset") throw new Error("Disconnected while waiting for voice state update");

      const data = result.data as GatewayVoiceState;
      return data;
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

               // Recover locally even when the old socket never emits close.
               this.onClose({ code: GatewayCode.SESSION_TIMEOUT, reason: "Heartbeat ACK timed out" });
               socket.close(GatewayCode.SESSION_TIMEOUT, "Heartbeat ACK timed out");
            }, CONSTANTS.HEARTBEAT_ACK_TIMEOUT_MS);
         }

         this.send({ op: GatewayOperations.HEARTBEAT, d: this.sequence });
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

   // ============================================================
   // Private - Reconnection
   // ============================================================

   private scheduleReconnect(): void {
      this.clearReconnectTimeout();

      this.reconnectTimeout = setTimeout(async () => {
         await this.attemptReconnect();
      }, 2000);
   }

   private async attemptReconnect(): Promise<void> {
      return traceOperation({ gateway: this, voice: this.client.voice }, "api.gateway.reconnect", async (span) => {
         span.setAttributes(this.getDefaultAttributes());

         if (!this.isConnected) {
            const connected = await this.connect();

            span.addEvent("gateway.reconnect.socket", { "gateway.connected": connected });
            if (!connected) span.setStatus({ code: SpanStatusCode.ERROR, message: "Gateway connection failed" });
         }

         span.setAttribute("gateway.had_user", !!this.user);
         // If we had a user, re-authenticate
         if (this.user) {
            const result = await this.authenticate();

            span.setAttribute("gateway.auth.result", result.status);
            if (!result.authenticated) span.setStatus({ code: SpanStatusCode.ERROR, message: result.status });

            if (result.authenticated) this.emit("reconnected", undefined);
            else if (result.retryable && !this.intentionalClose) this.scheduleReconnect();
         }
      });
   }

   private clearReconnectTimeout(): void {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = undefined;
   }

   // ============================================================
   // Private - Cleanup
   // ============================================================

   /**
    * This is called when socket is closed to cleanup heartbeat and socket instance.
    */
   private cleanup() {
      this.socket = undefined;

      this.stopHeartbeat();
   }

   /**
    * This is called when we determine that the session is invalid and we need to reset everything, including sequence and session ID.
    */
   public reset(): void {
      this.stopHeartbeat();

      this.sequence = undefined;
      this.sessionId = undefined;

      this.setStatus("idle");

      this.emit("reset", undefined);
   }

   private shouldReset(closeCode: number): boolean {
      return (
         this.intentionalClose ||
         closeCode === GatewayCode.INVALID_SESSION ||
         closeCode === GatewayCode.INVALID_SEQ ||
         closeCode === GatewayCode.AUTHENTICATION_FAILED
      );
   }

   // ============================================================
   // Private - Utilities
   // ============================================================

   private send(data: GatewayPayload): void {
      if (this.status === "connecting" || this.status === "idle" || this.status === "disconnected") {
         throw new Error("Attempted to send data while gateway is not connected");
      }

      this.socket?.send(JSON.stringify(data));

      this.emit("send", data as GatewayPayload);
   }

   private getDefaultAttributes(): Record<string, any> {
      return {
         "gateway.url": this.options.url,
         "gateway.status": this.status,
         ...telemetryIdentityAttributes({ gatewaySessionId: this.sessionId }),
      };
   }
}
