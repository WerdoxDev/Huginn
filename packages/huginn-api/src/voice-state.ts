import { EventEmitter, omit, type GatewayUpdateVoiceStateData, type GatewayVoiceState, type LocalVoiceState, type VoicePreference } from "@huginnjs/shared";

type Events = {
   update_gateway_voice_state: {
      voiceState: GatewayUpdateVoiceStateData;
      callback: () => void;
      errback?: (e: unknown) => void;
   };
   gateway_voice_state_updated: GatewayVoiceState;
   local_voice_state_updated: LocalVoiceState;
   voice_preferences_updated: VoicePreference[];
};

export class VoiceState extends EventEmitter<Events> {
   public gatewayVoiceState: GatewayVoiceState = {
      userId: "",
      guildId: null,
      channelId: null,
      sessionId: "",
      isAudioDeafened: false,
      isAudioMuted: false,
      isCameraOn: false,
      isCameraInverted: false,
      isScreenSharing: false,
      isAudioStreaming: false,
   };
   public localVoiceState: LocalVoiceState = { isAudioPaused: false };
   public voicePreferences: VoicePreference[] = [];

   public async updateGatewayVoiceState(update: Partial<GatewayUpdateVoiceStateData>, optimistic: boolean = true): Promise<void> {
      const newState = { ...this.gatewayVoiceState, ...update };

      // If the provided update is the same as the current state, ignore
      if (JSON.stringify(newState) === JSON.stringify(this.gatewayVoiceState)) {
         return;
      }

      if (optimistic) {
         this.gatewayVoiceState = newState;

         this.emit("gateway_voice_state_updated", this.gatewayVoiceState);
      }

      await new Promise<void>((res, rej) => {
         this.emit("update_gateway_voice_state", {
            voiceState: omit(newState, ["userId", "sessionId"]) as GatewayUpdateVoiceStateData,
            callback: res,
            errback: (e) => (optimistic ? res() : rej(e)), // When optimistic is true, we don't want to reject the promise if the update fails, since we've already updated the state optimistically
         });
      });
   }

   public async resendGatewayVoiceState(): Promise<void> {
      await new Promise<void>((res, rej) => {
         this.emit("update_gateway_voice_state", {
            voiceState: this.gatewayVoiceState,
            callback: res,
            errback: rej,
         });
      });
   }

   public confirmGatewayVoiceState(confirmed: GatewayVoiceState): void {
      // A disconnected gateway state uses false for every flag. Keep the locally
      // selected flags so they can be applied again on the next voice connection.
      this.gatewayVoiceState = confirmed.channelId
         ? { ...confirmed }
         : {
              ...confirmed,
              isAudioDeafened: this.gatewayVoiceState.isAudioDeafened,
              isAudioMuted: this.gatewayVoiceState.isAudioMuted,
              isCameraOn: this.gatewayVoiceState.isCameraOn,
              isCameraInverted: this.gatewayVoiceState.isCameraInverted,
              isScreenSharing: this.gatewayVoiceState.isScreenSharing,
              isAudioStreaming: this.gatewayVoiceState.isAudioStreaming,
           };

      this.emit("gateway_voice_state_updated", this.gatewayVoiceState);
   }

   public updateLocalVoiceState(update: Partial<LocalVoiceState>): void {
      this.localVoiceState = { ...this.localVoiceState, ...update };

      this.emit("local_voice_state_updated", this.localVoiceState);
   }

   public updateVoicePreferences(preferences: VoicePreference[]): void {
      this.voicePreferences = preferences;

      this.emit("voice_preferences_updated", this.voicePreferences);
   }
}
