import { analytics, type Snowflake, VoiceSignallingErrorCode, EventEmitter, CONSTANTS } from "@huginnjs/shared";

import type { HuginnClient, Voice } from ".";
import type { Gateway } from "./gateway";

import { traceOperation } from "./telemetry";
import { VoiceState } from "./voice-state";

type VoiceToken = { token: string; updatedAt: number };

type Events = {
   voice_token_updated: VoiceToken;
};

export class VoiceManager<V extends Voice = Voice> extends EventEmitter<Events> {
   private client: HuginnClient;
   private gateway: Gateway;
   private voice: V;
   public voiceState: VoiceState;

   private voiceToken: VoiceToken | null = null;
   private pendingVoiceTokenRequests = new Set<() => void>();

   private pendingJoin?: AbortController;
   private requestedChannelId: Snowflake | null = null;
   private ignoringStaleVoiceState = false;
   private hasWorthyVoiceState = false;

   public constructor(client: HuginnClient, gateway: Gateway, voice: V) {
      super();
      this.client = client;
      this.gateway = gateway;
      this.voice = voice;
      this.voiceState = new VoiceState();

      this.listenVoiceStateEvents();
      this.listenVoiceTransportManagerEvents();
      this.listenGatewayEvents();
      this.listenVoiceEvents();

      // When gateway gets authenticated, we need to send the voice state again, like connecting to the voice for the first time
   }

   private getDefaultAttributes() {
      return {
         "gateway.status": this.gateway.status,
         "voice.status": this.voice.status,
      };
   }

   private listenVoiceEvents() {
      this.voice.on("update_voice_state", async (d) => {
         try {
            // Stopped tracks stay off when the gateway reconnects and resends our state.
            const optimistic = !d.isProducing;
            switch (d.mediaKind) {
               case "stream_audio":
                  if (!this.voice.transport.getProducer("stream_video")) {
                     await this.voiceState.updateGatewayVoiceState({ isAudioStreaming: d.isProducing }, optimistic);
                  }
                  break;
               case "stream_video":
                  await this.voiceState.updateGatewayVoiceState({ isScreenSharing: d.isProducing }, optimistic);
                  break;
               case "camera":
                  await this.voiceState.updateGatewayVoiceState({ isCameraOn: d.isProducing }, optimistic);
                  break;
            }

            d.callback(undefined);
         } catch {
            d.callback({ error: VoiceSignallingErrorCode.WRONG_STATE });
         }
      });

      this.voice.signaling.on("reacquire_token", async (d) => {
         const connection = this.voice.signaling.connectionData;

         try {
            const token = await this.waitForVoiceToken(() => this.voiceState.resendGatewayVoiceState(), { rejectedToken: d.rejectedToken });
            if (this.voice.signaling.connectionData !== connection) return d.errback();
            if (!token) throw new Error("Couldn't get a token for voice");

            d.callback(token);
         } catch (error) {
            analytics.log({ level: "warn", body: "Failed to reacquire voice token", exception: error });

            d.errback?.();
            if (this.voice.signaling.connectionData === connection) await this.disconnectVoice();
         }
      });
   }

   private listenGatewayEvents() {
      this.gateway.on("status_changed", async (d) => {
         if (d !== "authenticated" || !this.hasWorthyVoiceState) return;

         try {
            await this.voiceState.resendGatewayVoiceState();
         } catch (e) {
            analytics.log({ level: "warn", body: "Failed to restore voice state after gateway reconnect", exception: e });
         }
      });

      this.gateway.on("voice_state_update", async (d) => {
         if (d.userId !== this.client.currentUser?.id || d.sessionId !== this.gateway.sessionId) return;

         // A join can be cancelled before the gateway has a participant to remove.
         // A leave applies to the whole session, so never send it over a newer join.
         this.ignoringStaleVoiceState = d.channelId !== null && d.channelId !== this.requestedChannelId;
         if (this.ignoringStaleVoiceState) {
            if (this.requestedChannelId || !this.gateway.isAuthenticated) return;

            try {
               await this.gateway.sendDefaultVoiceState();
            } catch (error) {
               analytics.log({ level: "warn", body: "Failed to leave a cancelled voice channel", exception: error });
            }
            return;
         }

         this.voiceState.confirmGatewayVoiceState(d);

         // During a switch the gateway can report leaving the old channel before confirming the new one.
         if (d.channelId !== null || this.pendingJoin) return;

         this.hasWorthyVoiceState = false;
         if (this.requestedChannelId === null) return;

         this.requestedChannelId = null;
         this.voiceToken = null;
         this.voice.signaling.close();
      });

      this.gateway.on("voice_server_update", (d) => {
         // The gateway sends an unlabelled token after the corresponding state.
         if (this.ignoringStaleVoiceState) return;

         this.voiceToken = { token: d.token, updatedAt: Date.now() };
         this.voice.signaling.setVoiceToken(d.token);

         this.emit("voice_token_updated", this.voiceToken);
      });
   }

   private listenVoiceStateEvents() {
      this.voiceState.on("update_gateway_voice_state", async (d) => {
         try {
            if (d.voiceState.channelId) {
               this.hasWorthyVoiceState = true;
               await this.gateway.updateVoiceState(d.voiceState, d.voiceState.channelId, d.voiceState.guildId);
            } else if (this.gateway.isAuthenticated && this.hasWorthyVoiceState) {
               await this.gateway.sendDefaultVoiceState();
            }

            d.callback();
         } catch (e) {
            d.errback?.(e);
         }
      });

      this.voiceState.on("gateway_voice_state_updated", async () => {
         await this.applyVoiceState();
      });

      this.voiceState.on("local_voice_state_updated", async () => {
         await this.applyVoiceState();
      });

      this.voiceState.on("voice_preferences_updated", async () => {
         await this.applyVoiceState();
      });
   }

   private listenVoiceTransportManagerEvents() {
      this.voice.transport.on("reset", async () => {
         await this.voiceState.updateGatewayVoiceState({
            isCameraOn: false,
            isAudioStreaming: false,
            isScreenSharing: false,
         });
      });
   }

   private async waitForVoiceToken(updateVoiceState: () => Promise<void>, options: { token?: string; rejectedToken?: string }): Promise<string> {
      const { token, rejectedToken } = options;
      if (this.voiceToken?.token === rejectedToken) this.voiceToken = null;

      return await new Promise<string>((resolve, reject) => {
         let receivedToken =
            token ?? (this.voiceToken && Date.now() - this.voiceToken.updatedAt < CONSTANTS.VOICE_TOKEN_EXPIRE_TIME_MS ? this.voiceToken.token : undefined);
         let stateUpdated = false;
         let settled = false;

         const cleanup = () => {
            settled = true;
            clearTimeout(timeout);
            unlisten();
            this.pendingVoiceTokenRequests.delete(cancel);
         };

         const fail = (error: unknown) => {
            if (settled) return;
            cleanup();
            reject(error);
         };

         const finish = () => {
            if (settled || !stateUpdated || !receivedToken) return;
            cleanup();
            resolve(receivedToken);
         };

         const cancel = () => fail(new Error("Voice token request cancelled"));
         const timeout = setTimeout(() => fail(new Error("Voice token request timed out")), CONSTANTS.VOICE_TOKEN_TIMEOUT_MS);
         const unlisten = this.listen("voice_token_updated", (d) => {
            if (d.token === rejectedToken) return;

            receivedToken = token ?? d.token;
            finish();
         });

         this.pendingVoiceTokenRequests.add(cancel);

         // Start the deadline before requesting state: its confirmation may
         // never arrive either. Subscribe first so an early token is not lost.
         void Promise.resolve()
            .then(() => {
               if (!settled) return updateVoiceState();
            })
            .then(() => {
               stateUpdated = true;
               finish();
            }, fail);
      });
   }

   private async connectSignalingAndWaitUntilReady(token: string, channelId: Snowflake, guildId: Snowflake | null, signal: AbortSignal): Promise<void> {
      let stopWaiting = () => {};

      // Wait for the signaling to be ready, or fail if it errors out
      const ready = new Promise<void>((resolve, reject) => {
         const cancel = () => reject(signal.reason);
         signal.addEventListener("abort", cancel, { once: true });

         const cleanup = () => {
            signal.removeEventListener("abort", cancel);
            unlistenStatus();
            unlistenError();
         };

         const unlistenStatus = this.voice.listen("status_changed", (status) => {
            if (status !== "ready") return;

            cleanup();
            resolve();
         });

         const unlistenError = this.voice.listen("connection_error", (error) => {
            cleanup();
            reject(error);
         });

         stopWaiting = cleanup;
      });

      try {
         await Promise.all([
            Promise.resolve(this.voice.signaling.connect(token, channelId, guildId)).then((connected) => {
               if (!connected) throw new Error("Voice signaling disconnected before the call was ready");
            }),
            ready,
         ]);
      } catch (error) {
         if (signal.aborted) throw error;

         await this.disconnectVoice().catch(() => {
            // The leave operation records its own error; preserve the join failure.
         });

         throw error;
      } finally {
         stopWaiting();
      }
   }

   /**
    * Connects to a voice channel.
    * @param guildId can be set to null if you are connecting to a direct channel call.
    * @param channelId the channel to connect to
    * @param token if a token is already available, it will use that to connect the voice websocket (use with caution)
    */
   public async connectVoice(guildId: Snowflake | null, channelId: Snowflake, token?: string): Promise<void> {
      return await traceOperation({ gateway: this.gateway, voice: this.voice }, "api.voice.join", async (span): Promise<void> => {
         span.setAttributes({
            ...this.getDefaultAttributes(),
            ...(guildId ? { "voice.guild.id": guildId } : {}),
            "voice.channel.id": channelId,
            "voice.token.provided": !!token,
         });

         const stopObserving = [
            this.voice.listen("status_changed", (status) => span.addEvent("voice.status_changed", { "voice.status": status })),
            this.voice.signaling.listen("status_changed", (status) => span.addEvent("voice.signaling.status_changed", { "voice.signaling.status": status })),
         ];

         const join = new AbortController();

         try {
            if (this.gateway.status !== "authenticated") throw new Error(`Gateway is not in the correct state: ${this.gateway.status}`);
            if (this.pendingJoin) throw new Error("Already trying to connect to a voice channel");
            if (this.voice.signaling.connectionData?.channelId === channelId && this.voice.signaling.connectionData.guildId === guildId) {
               throw new Error("Already connected to the same voice channel");
            }

            this.pendingJoin = join;
            this.requestedChannelId = channelId;

            if (this.voice.status !== "idle") this.voice.signaling.close();

            if (this.voiceState.gatewayVoiceState.channelId !== channelId) this.voiceToken = null;

            span.addEvent("voice.token.requested");
            const voiceToken = await this.waitForVoiceToken(() => this.voiceState.updateGatewayVoiceState({ channelId, guildId }, false), { token });
            join.signal.throwIfAborted();
            if (!voiceToken) throw new Error("Couldn't get a token for voice");

            span.addEvent("voice.token.received");

            await this.connectSignalingAndWaitUntilReady(voiceToken, channelId, guildId, join.signal);
            span.addEvent("voice.ready");
         } catch (error) {
            if (this.pendingJoin === join) {
               // A missing gateway reply must not extend the token deadline.
               void this.disconnectVoice().catch(() => {
                  // The leave operation records its own error.
               });
            }

            throw error;
         } finally {
            stopObserving.forEach((stop) => stop());

            if (this.pendingJoin === join) this.pendingJoin = undefined;
         }
      });
   }

   public async disconnectVoice(): Promise<void> {
      return await traceOperation({ gateway: this.gateway, voice: this.voice }, "api.voice.leave", async (span): Promise<void> => {
         span.setAttributes(this.getDefaultAttributes());

         this.pendingJoin?.abort(new Error("Voice join cancelled"));
         this.pendingJoin = undefined;
         this.voice.signaling.close();

         for (const cancel of this.pendingVoiceTokenRequests) cancel();
         this.voiceToken = null;
         this.requestedChannelId = null;

         await this.voiceState.updateGatewayVoiceState({ channelId: null, guildId: null });
      });
   }

   public async applyVoiceState(): Promise<void> {
      await this.voice.transport.applyVoiceState(this.voiceState.gatewayVoiceState, this.voiceState.localVoiceState, this.voiceState.voicePreferences);
   }
}
