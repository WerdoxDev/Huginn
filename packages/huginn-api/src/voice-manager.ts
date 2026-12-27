import { type Snowflake, VoiceSignallingErrorCode, EventEmitter, CONSTANTS } from "@huginnjs/shared";

import type { HuginnClient, Voice } from ".";
import type { Gateway } from "./gateway";

import { VoiceState } from "./voice-state";

type Events = {
   voice_token_updated: string;
};

export class VoiceManager<V extends Voice = Voice> extends EventEmitter<Events> {
   private client: HuginnClient;
   private gateway: Gateway;
   private voice: V;
   public voiceState: VoiceState;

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
   }

   private listenVoiceEvents() {
      this.voice.on("update_voice_state", async (d) => {
         try {
            // Stopped tracks stay off even if the gateway is unavailable.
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
         } catch {
            d.errback?.();
            if (this.voice.signaling.connectionData === connection) await this.disconnectVoice();
         }
      });
   }

   private listenGatewayEvents() {
      this.gateway.on("ready", async () => {
         if (!this.voiceState.gatewayVoiceState.channelId) return;

         await this.voiceState.resendGatewayVoiceState().catch(() => undefined);
      });

      this.gateway.on("voice_state_update", (d) => {
         if (d.userId !== this.client.currentUser?.id || d.sessionId !== this.gateway.sessionId) return;

         this.voiceState.confirmGatewayVoiceState(d);

         if (d.channelId === null) {
            if (this.voice.signaling.connectionData) this.voice.signaling.close();
            else this.voice.signaling.clearPendingToken();
         }
      });

      this.gateway.on("voice_server_update", (d) => {
         this.voice.signaling.setVoiceToken(d.token);
         this.emit("voice_token_updated", d.token);
      });
   }

   private listenVoiceStateEvents() {
      this.voiceState.on("update_gateway_voice_state", async (d) => {
         try {
            if (d.voiceState.channelId) {
               await this.gateway.updateVoiceState(d.voiceState, d.voiceState.channelId, d.voiceState.guildId);
            } else if (this.gateway.isAuthenticated) {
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

      let stopWaiting = () => {};
      try {
         return await new Promise<string>((resolve, reject) => {
            let stateUpdated = false;

            const finish = () => {
               const value = token ?? this.voice.signaling.voiceToken;
               if (stateUpdated && value && value !== rejectedToken) resolve(value);
            };

            const timeout = setTimeout(() => reject(new Error("Voice token request timed out")), CONSTANTS.VOICE_TOKEN_TIMEOUT_MS);
            const unlistenToken = this.listen("voice_token_updated", finish);
            const unlistenReset = this.voice.signaling.listen("reset", ({ type }) => {
               if (type === "hard") reject(new Error("Voice token request cancelled"));
            });

            stopWaiting = () => {
               clearTimeout(timeout);
               unlistenToken();
               unlistenReset();
            };

            void updateVoiceState().then(() => {
               stateUpdated = true;
               finish();
            }, reject);
         });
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
      if (this.gateway.status !== "authenticated") throw new Error(`Gateway is not in the correct state: ${this.gateway.status}`);
      if (this.voice.signaling.connectionData?.channelId === channelId && this.voice.signaling.connectionData.guildId === guildId) {
         throw new Error("Already connected to the same voice channel");
      }

      const stopObserving: (() => void)[] = [];

      try {
         if (this.voice.status !== "idle") this.voice.signaling.close();

         if (this.voiceState.gatewayVoiceState.channelId !== channelId) this.voice.signaling.clearPendingToken();

         const voiceToken = await this.waitForVoiceToken(() => this.voiceState.updateGatewayVoiceState({ channelId, guildId }, false), { token });
         if (!voiceToken) throw new Error("Couldn't get a token for voice");

         const ready = new Promise<void>((resolve, reject) => {
            stopObserving.push(this.voice.listen("ready", resolve));
            stopObserving.push(
               this.voice.signaling.listen("reset", ({ type }) => {
                  if (type === "hard") reject(new Error("Voice signaling disconnected before the call was ready"));
               }),
            );
         });

         const connection = this.voice.signaling.connect(voiceToken, channelId, guildId).then((connected) => {
            if (!connected) throw new Error("Voice signaling disconnected before the call was ready");
         });

         await Promise.all([connection, ready]);
      } catch (error) {
         if (this.voiceState.gatewayVoiceState.channelId === channelId) {
            void this.disconnectVoice().catch(() => undefined);
         }

         throw error;
      } finally {
         stopObserving.forEach((stop) => stop());
      }
   }

   public async disconnectVoice(): Promise<void> {
      this.voice.signaling.close();

      await this.voiceState.updateGatewayVoiceState({ channelId: null, guildId: null });
   }

   public async applyVoiceState(): Promise<void> {
      await this.voice.transport.applyVoiceState(this.voiceState.gatewayVoiceState, this.voiceState.localVoiceState, this.voiceState.voicePreferences);
   }
}
