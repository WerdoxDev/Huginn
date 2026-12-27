import type { GatewayUpdateVoiceStateData, GatewayVoiceState, GatewayVoiceStateUpdateData, LocalVoiceState, VoicePreference } from "@huginnjs/shared";

import { EventEmitter, omit, pick } from "@huginnjs/shared";

type VoiceUpdate = Omit<GatewayUpdateVoiceStateData, "nonce">;
export type VoiceUpdateField = keyof VoiceUpdate;

export function matchesVoiceUpdate(expected: GatewayUpdateVoiceStateData, confirmed: GatewayVoiceStateUpdateData): boolean {
   if (confirmed.channelId !== expected.channelId || confirmed.guildId !== expected.guildId) return false;
   if (confirmed.nonce !== undefined) return confirmed.nonce === expected.nonce;

   // Older instances echo the full state without a request nonce.
   return (
      confirmed.isAudioMuted === expected.isAudioMuted &&
      confirmed.isAudioDeafened === expected.isAudioDeafened &&
      confirmed.isCameraOn === expected.isCameraOn &&
      confirmed.isCameraInverted === expected.isCameraInverted &&
      confirmed.isScreenSharing === expected.isScreenSharing &&
      confirmed.isAudioStreaming === expected.isAudioStreaming
   );
}

type Events = {
   update_gateway_voice_state: {
      voiceState: VoiceUpdate;
      fields: VoiceUpdateField[];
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

   public async updateGatewayVoiceState(update: Partial<VoiceUpdate>, optimistic: boolean = true): Promise<void> {
      const fields = Object.keys(update) as VoiceUpdateField[];
      if (fields.every((field) => update[field] === this.gatewayVoiceState[field])) return;

      const newState = { ...this.gatewayVoiceState, ...update };
      if (optimistic) {
         this.gatewayVoiceState = newState;

         this.emit("gateway_voice_state_updated", this.gatewayVoiceState);
      }

      await this.sendGatewayVoiceState(newState, optimistic, fields);
   }

   public async resendGatewayVoiceState(): Promise<void> {
      await this.sendGatewayVoiceState(this.gatewayVoiceState, false, []);
   }

   private async sendGatewayVoiceState(state: GatewayVoiceState, optimistic: boolean, fields: VoiceUpdateField[]): Promise<void> {
      try {
         await new Promise<void>((resolve, reject) => {
            this.emit("update_gateway_voice_state", {
               voiceState: omit(state, ["userId", "sessionId"]),
               fields,
               callback: resolve,
               errback: reject,
            });
         });
      } catch (error) {
         if (!optimistic) throw error;
      }
   }

   public confirmGatewayVoiceState(confirmed: GatewayVoiceState, fields?: VoiceUpdateField[]): void {
      // A disconnect resets every flag on the wire. Retain the local selections for the next call.
      if (confirmed.channelId === null) fields = ["channelId", "guildId"];

      this.gatewayVoiceState = fields
         ? { ...this.gatewayVoiceState, ...pick(confirmed, fields), userId: confirmed.userId, sessionId: confirmed.sessionId }
         : confirmed;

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
