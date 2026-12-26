import type { GatewayUpdateVoiceStateData, GatewayVoiceState, GatewayVoiceStateFlags, LocalVoiceState, VoicePreference } from "@huginnjs/shared";

import { EventEmitter, omit } from "@huginnjs/shared";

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

   private pendingSelection?: { flags: Partial<GatewayVoiceStateFlags>; confirmed: boolean };
   private pendingRequests = 0;

   public async updateGatewayVoiceState(update: Partial<GatewayUpdateVoiceStateData>, optimistic: boolean = true): Promise<void> {
      const newState = { ...this.gatewayVoiceState, ...update };

      // If the provided update is the same as the current state, ignore
      if (JSON.stringify(newState) === JSON.stringify(this.gatewayVoiceState)) {
         return;
      }

      if (optimistic) {
         // Protect user preferences while leaving membership and producer state to the gateway.
         const flags = { ...this.pendingSelection?.flags };
         for (const key of ["isAudioMuted", "isAudioDeafened", "isCameraInverted"] as const) {
            if (update[key] !== undefined) flags[key] = update[key];
         }

         this.pendingSelection = { flags, confirmed: false };
         this.gatewayVoiceState = newState;

         this.emit("gateway_voice_state_updated", this.gatewayVoiceState);
      }

      await this.sendGatewayVoiceState(newState, optimistic);
   }

   public async resendGatewayVoiceState(): Promise<void> {
      await this.sendGatewayVoiceState(this.gatewayVoiceState, false);
   }

   private async sendGatewayVoiceState(state: GatewayVoiceState, optimistic: boolean): Promise<void> {
      const selection = this.pendingSelection;
      this.pendingRequests++;

      try {
         await new Promise<void>((resolve, reject) => {
            this.emit("update_gateway_voice_state", {
               voiceState: omit(state, ["userId", "sessionId"]),
               callback: resolve,
               errback: reject,
            });
         });

         // Each request can only confirm the selection it actually sent.
         if (selection) selection.confirmed = true;
      } catch (error) {
         // Keep optimistic selections for the next resend.
         if (!optimistic) throw error;
      } finally {
         this.pendingRequests--;

         // Earlier snapshots may still arrive after the newest confirmation.
         if (this.pendingRequests === 0 && this.pendingSelection?.confirmed) this.pendingSelection = undefined;
      }
   }

   public confirmGatewayVoiceState(confirmed: GatewayVoiceState): void {
      // A disconnected gateway state uses false for every flag. Keep the locally
      // selected flags so they can be applied again on the next voice connection.
      this.gatewayVoiceState = confirmed.channelId
         ? { ...confirmed, ...this.pendingSelection?.flags }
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
