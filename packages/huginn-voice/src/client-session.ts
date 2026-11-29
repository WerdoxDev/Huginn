import type { Peer } from "crossws";

import { CommonClientSession } from "@huginn/backend-shared";
import { WorkerID, type Snowflake, type VoicePayload } from "@huginnjs/shared";

import type { ClientSessionProperties } from "#utils/types";

export class ClientSession extends CommonClientSession<VoicePayload, ClientSessionProperties> {
   public constructor(peer: Peer, sessionId: Snowflake, sentMessagesLimit: number) {
      super(peer, sessionId, WorkerID.VOICE, sentMessagesLimit);
   }

   public override getDefaultAttributes(prefix = "voice.signaling.session") {
      // CommonClientSession otherwise exports every property, including the voice token.
      return {
         [`${prefix}.id`]: this.sessionId,
         [`${prefix}.peer.id`]: this.peer.id,
         [`${prefix}.connection_epoch`]: this.connectionEpoch,
         [`${prefix}.authenticated`]: this.authenticated,
         [`${prefix}.stale`]: this.isStale,
         ...(this.sequence !== undefined ? { [`${prefix}.sequence`]: this.sequence } : {}),
         ...(this.user ? { "user.id": this.user.id } : {}),
         ...(this.properties ? { "voice.channel.id": this.properties.channelId } : {}),
         ...(this.properties?.guildId ? { "voice.guild.id": this.properties.guildId } : {}),
      };
   }
}
