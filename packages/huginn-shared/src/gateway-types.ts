import type {
   Activity,
   APIChannelUser,
   APIContribution,
   APIEmoji,
   APIExpression,
   APIGuild,
   APIGuildBan,
   APIGuildChannel,
   APIGuildMember,
   ExpressionKind,
   APIMessage,
   APIPublicUser,
   APIReadStateWithoutUser,
   APIRelationshipWithoutOwner,
   APIRole,
   APIUser,
   DirectChannel,
   PresenceStatus,
   UserPresence,
   UserSettings,
} from "./api-types";
import type { Snowflake } from "./snowflake";

export type GatewayStatus = "disconnected" | "connecting" | "connected" | "authenticated" | "idle" | "helloed";

export enum GatewayOperations {
   HELLO = 0,
   IDENTIFY = 1,
   HEARTBEAT = 2,
   HEARTBEAT_ACK = 3,
   DISPATCH = 4,
   RESUME = 5,
   VOICE_STATE_UPDATE = 6,
   PRESENCE_UPDATE = 7,
   REQUEST_GUILD_MEMBERS = 8,
   GUILD_SUBSCRIPTIONS_BULK = 37,
}

export type GatewayOperationTypes = {
   [GatewayOperations.HELLO]: GatewayHello;
   [GatewayOperations.IDENTIFY]: GatewayIdentify;
   [GatewayOperations.HEARTBEAT]: GatewayHeartbeat;
   [GatewayOperations.HEARTBEAT_ACK]: GatewayHeartbeatAck;
   [GatewayOperations.DISPATCH]: GatewayDispatch;
   [GatewayOperations.PRESENCE_UPDATE]: GatewayUpdatePresence;
   [GatewayOperations.VOICE_STATE_UPDATE]: GatewayUpdateVoiceState;
   [GatewayOperations.REQUEST_GUILD_MEMBERS]: GatewayRequestGuildMembers;
   [GatewayOperations.GUILD_SUBSCRIPTIONS_BULK]: GatewayGuildSubscriptionsBulk;
   [GatewayOperations.RESUME]: GatewayResume;
};

export type GatewayWebsocketEvents = {
   hello: GatewayHelloData;
   identify: GatewayIdentifyData;
   ready: GatewayReadyData;
   ready_supplemental: GatewayReadySupplementalData;
   resumed: undefined;
   message_create: GatewayMessageCreateData;
   message_delete: GatewayMessageDeleteData;
   message_update: GatewayMessageUpdateData;
   message_ack: GatewayMessageAckData;
   expression_update: GatewayExpressionUpdatedData;
   typing_start: GatewayTypingStartData;
   relationship_add: GatewayRelationshipCreateData;
   relationship_remove: Snowflake;
   channel_create: GatewayChannelCreateData;
   channel_update: GatewayChannelUpdateData;
   channel_delete: GatewayChannelDeleteData;
   guild_create: GatewayGuildCreateData;
   guild_delete: GatewayGuildDeleteData;
   guild_update: GatewayGuildUpdateData;
   guild_member_update: GatewayGuildMemberUpdateData;
   guild_member_list_update: GatewayGuildMemberListUpdateData;
   guild_members_chunk: GatewayGuildMembersChunkData;
   guild_members_remove: GatewayGuildMembersRemoveData;
   guild_ban_add: GatewayGuildBanAddData;
   guild_ban_remove: GatewayGuildBanRemoveData;
   guild_role_create: GatewayGuildRoleCreateData;
   guild_role_update: GatewayGuildRoleUpdateData;
   guild_role_delete: GatewayGuildRoleDeleteData;
   channel_recipient_add: GatewayDMChannelRecipientAddData;
   channel_recipient_remove: GatewayDMCannelRecipientRemoveData;
   user_update: GatewayUserUpdateData;
   presence_update: GatewayPresenceUpdateData;
   voice_state_update: GatewayVoiceStateUpdateData;
   voice_server_update: GatewayVoiceServerUpdateData;
   call_create: GatewayCallCreateData;
   call_update: GatewayCallUpdateData;
   call_delete: GatewayCallDeleteData;
   settings_update: GatewaySettingsUpdateData;
   session_update: GatewaySessionUpdateData;
   message_reaction_add: GatewayMessageReactionAddData;
   message_reaction_remove: GatewayMessageReactionRemoveData;
   application_contribution_add: GatewayApplicationContributionAddData;
   application_contribution_update: GatewayApplicationContributionUpdateData;
   application_catalog_update: undefined;
};

export type GatewayPayload<Event extends keyof GatewayWebsocketEvents | undefined = undefined> = Event extends undefined
   ? {
        [K in keyof GatewayOperationTypes]: GatewayOperationTypes[K]["op"] extends GatewayOperations.DISPATCH
           ? GatewayDispatch
           : {
                op: K;
                // biome-ignore lint/complexity/noBannedTypes: it's required here
             } & ("d" extends keyof GatewayOperationTypes[K] ? { d: GatewayOperationTypes[K]["d"] } : {}) &
                ("s" extends keyof GatewayOperationTypes[K] ? { s: number } : {}) &
                ("t" extends keyof GatewayOperationTypes[K] ? { t: string } : {});
     }[keyof GatewayOperationTypes]
   : {
        op: GatewayOperations.DISPATCH;
        s?: number;
        d: GatewayWebsocketEvents[Extract<Event, keyof GatewayWebsocketEvents>];
        t: Event;
     };

export type GatewayDispatch = {
   [K in keyof GatewayWebsocketEvents]: {
      op: GatewayOperations.DISPATCH;
      s?: number;
      t: K;
      d: GatewayWebsocketEvents[K];
   };
}[keyof GatewayWebsocketEvents];

export type GatewayHello = {
   op: GatewayOperations.HELLO;
   d: GatewayHelloData;
};

export type GatewayHelloData = {
   heartbeatInterval: number;
   sessionId: string;
};

export type GatewayHeartbeat = {
   op: GatewayOperations.HEARTBEAT;
   d: GatewayHeartbeatData;
};

export type GatewayHeartbeatData = number | undefined;

export type GatewayHeartbeatAck = {
   op: GatewayOperations.HEARTBEAT_ACK;
};

export type GatewayIdentify = {
   op: GatewayOperations.IDENTIFY;
   d: GatewayIdentifyData;
};

export type GatewayIdentifyData = {
   token: string;
   properties: GatewayIdentifyProperties;
   intents: number;
};

export type GatewayIdentifyProperties = {
   os: string;
   library?: string;
   device?: string;
   client?: string;
   clientVersion?: string;
   osVersion?: string;
   osArch?: string;
   browserVersion?: string;
   electronVersion?: string;
   browserUserAgent?: string;
};

export type GatewayReadyMember = Omit<APIGuildMember, "user"> & ({ userId: Snowflake } | { user: APIPublicUser });

export type GatewayReadyChannel<T extends DirectChannel = DirectChannel> = T extends DirectChannel
   ? Omit<T, "recipients"> & { recipientIds: Snowflake[] }
   : never;

export type GatewayReadyData = {
   user: APIUser;
   users: APIPublicUser[];
   guilds: Omit<GatewayGuildCreateData, "members" | "presences" | "voiceStates">[];
   /** Both dispatches index merged arrays by the original READY guild order. */
   mergedMembers: GatewayReadyMember[][];
   relationships: (Omit<APIRelationshipWithoutOwner, "user"> & { userId: Snowflake })[];
   privateChannels: GatewayReadyChannel[];
   userSettings: UserSettings;
   readStates: APIReadStateWithoutUser[];
   sessions: GatewaySession[];
};

export type GatewayReadySupplementalData = {
   callStates: GatewayCallState[];
   voiceStates: GatewayVoiceState[];
   guilds: { id: Snowflake; voiceStates: GatewayVoiceState[] }[];
   mergedMembers: GatewayReadyMember[][];
   mergedPresences: {
      friends: UserPresence[];
      guilds: UserPresence[][];
   };
};

export type GatewayResume = {
   op: GatewayOperations.RESUME;
   d: GatewayResumeData;
};

export type GatewayResumeData = {
   token: string;
   sessionId: string;
   seq: number;
};

export type GatewayUpdateVoiceStateData = {
   nonce?: Snowflake;
   guildId: Snowflake | null;
   channelId: Snowflake | null;
} & GatewayVoiceStateFlags;

export type GatewayUpdateVoiceState = {
   op: GatewayOperations.VOICE_STATE_UPDATE;
   d: GatewayUpdateVoiceStateData;
};

export type GatewayMemberListRange = [start: number, end: number];

export type GatewayGuildSubscription = {
   typing?: boolean;
   /** Replace this guild's channel windows. Ranges include both endpoints. Omit to keep existing windows. */
   channels?: Record<Snowflake, GatewayMemberListRange[]>;
};

export type GatewayGuildSubscriptionsBulkData = {
   subscriptions: Record<Snowflake, GatewayGuildSubscription>;
};

export type GatewayGuildSubscriptionsBulk = {
   op: GatewayOperations.GUILD_SUBSCRIPTIONS_BULK;
   d: GatewayGuildSubscriptionsBulkData;
};

export type GatewayRequestGuildMembers = {
   op: GatewayOperations.REQUEST_GUILD_MEMBERS;
   d: GatewayRequestGuildMembersData;
};

export type GatewayRequestGuildMembersData = {
   guildId: Snowflake;
   /** Up to 100 matches for a prefix or up to 100 requested IDs. Use an empty query and zero limit for the full list. */
   limit?: number;
   presences?: boolean;
   nonce?: string;
} & ({ query: string; userIds?: never } | { userIds: Snowflake[]; query?: never });

export type GatewayMessageCreateData = APIMessage & GatewayMessageEventExtraFields;
export type GatewayMessageUpdateData = APIMessage & GatewayMessageEventExtraFields;
export type GatewayMessageDeleteData = {
   id: Snowflake;
   channelId: Snowflake;
   guildId?: Snowflake;
};

type GatewayMessageEventExtraFields = {
   guildId?: Snowflake;
   // TODO: Implement Guild Member
   // member?:
   // mentions: (APIUser & {member: Omit<APIGuildMember, "user">})[];
};

export type GatewayMessageAckData = { channelId: Snowflake; messageId: Snowflake };

export type GatewayExpressionUpdatedData = { kind: ExpressionKind; expression: APIExpression };

export type GatewayRelationshipCreateData = APIRelationshipWithoutOwner;
export type GatewayDMChannelCreateData = DirectChannel;
export type GatewayDMChannelDeleteData = Omit<DirectChannel, "recipients">;
export type GatewayDMChannelUpdateData = DirectChannel;
export type GatewayChannelCreateData = GatewayDMChannelCreateData | APIGuildChannel;
export type GatewayChannelUpdateData = GatewayDMChannelUpdateData | APIGuildChannel;
export type GatewayChannelDeleteData = GatewayDMChannelDeleteData | Pick<APIGuildChannel, "id" | "guildId" | "type">;
export type GatewayGuildCreateData = APIGuild & GatewayGuildEventExtraFields;
export type GatewayGuildDeleteData = { id: Snowflake };
export type GatewayGuildUpdateData = APIGuild;
export type GatewayGuildMemberUpdateData = { guildId: Snowflake; member: APIGuildMember };
export type GatewayMemberListGroup = { readonly id: string; readonly count: number };
export type GatewayMemberListItem =
   | { group: { id: string; count?: number } }
   | { member: APIGuildMember & { presence?: UserPresence | null } };

export type GatewayMemberListOp =
   | { op: "SYNC"; range: GatewayMemberListRange; items: GatewayMemberListItem[] }
   | { op: "INVALIDATE"; range: GatewayMemberListRange; items?: GatewayMemberListItem[] }
   | { op: "INSERT"; index: number; item: GatewayMemberListItem }
   | { op: "UPDATE"; index: number; item: GatewayMemberListItem }
   | { op: "DELETE"; index: number };

export type GatewayGuildMemberListUpdateData = {
   guildId: Snowflake;
   id: string;
   memberCount: number;
   onlineCount: number;
   groups: readonly GatewayMemberListGroup[];
   ops: GatewayMemberListOp[];
};

export type GatewayGuildMembersChunkData = {
   guildId: Snowflake;
   members: APIGuildMember[];
   chunkIndex: number;
   chunkCount: number;
   /** Missing requested IDs are reported once, on the last chunk. */
   notFound: Snowflake[];
   presences: UserPresence[];
   nonce?: string;
};
export type GatewayGuildMembersRemoveData = { guildId: Snowflake; userId: Snowflake };
export type GatewayGuildBanAddData = APIGuildBan;
export type GatewayGuildBanRemoveData = Pick<APIGuildBan, "guildId" | "userId">;
export type GatewayGuildRoleCreateData = { guildId: Snowflake; role: APIRole };
export type GatewayGuildRoleUpdateData = GatewayGuildRoleCreateData;
export type GatewayGuildRoleDeleteData = { guildId: Snowflake; roleId: Snowflake };

type GatewayGuildEventExtraFields = {
   channels: APIGuildChannel[];
   memberCount: number;
   members: APIGuildMember[];
   presences: UserPresence[];
   voiceStates: GatewayVoiceState[];
   joinedAt: string;
};

export type GatewayDMChannelRecipientAddData = { user: APIChannelUser; channelId: Snowflake };
export type GatewayDMCannelRecipientRemoveData = { user: APIChannelUser; channelId: Snowflake };
export type GatewayUserUpdateData = APIUser;
export type GatewayPresenceUpdateData = UserPresence;

export type GatewayTypingStartData = {
   channelId: Snowflake;
   guildId?: Snowflake;
   userId: Snowflake;
   timestamp: number;
};

export type GatewayVoiceState = {
   userId: Snowflake;
   guildId: Snowflake | null;
   channelId: Snowflake | null;
   sessionId: Snowflake;
} & GatewayVoiceStateFlags;

export type GatewayVoiceStateFlags = {
   isAudioMuted: boolean;
   isAudioDeafened: boolean;
   isScreenSharing: boolean;
   isAudioStreaming: boolean;
   isCameraOn: boolean;
   isCameraInverted: boolean;
};

export type GatewayVoiceStateUpdateData = GatewayVoiceState & { nonce?: Snowflake };
export type GatewayCallState = {
   ringing: Snowflake[];
   messageId: Snowflake;
   channelId: Snowflake;
};

export type GatewayVoiceServerUpdateData = {
   token: string;
};

export type GatewayCallCreateData = GatewayCallState;
export type GatewayCallUpdateData = GatewayCallState;

export type GatewayCallDeleteData = {
   channelId: Snowflake;
};

export type GatewayUpdatePresence = {
   op: GatewayOperations.PRESENCE_UPDATE;
   d: GatewayUpdatePresenceData;
};

export type GatewayUpdatePresenceData = {
   status: PresenceStatus;
   activities: Activity[];
   overallStatus?: boolean;
};

export type GatewaySettingsUpdateData = Partial<UserSettings>;

export type GatewaySession = {
   sessionId: Snowflake;
   status: PresenceStatus;
   clientInfo: {
      browser: string;
      os: string;
   };
   activities: Activity[];
};

export type GatewaySessionUpdateData = GatewaySession[];
// export type GatewaySessionUpdateData = {
//    status: PresenceStatus;
//    activities: Activity[];
//    clientStatus: ClientStatus;
//    sessions: Array<{ sessionId: Snowflake; platform: string; status: PresenceStatus }>;
// };

export type GatewayMessageReactionAddData = {
   userId: Snowflake;
   channelId: Snowflake;
   guildId?: Snowflake;
   messageId: Snowflake;
   emoji: APIEmoji;
   // messageAuthorId: Snowflake;
};

export type GatewayMessageReactionRemoveData = {
   userId: Snowflake;
   channelId: Snowflake;
   guildId?: Snowflake;
   messageId: Snowflake;
   emoji: APIEmoji;
};

export type GatewayApplicationContributionAddData = APIContribution;
export type GatewayApplicationContributionUpdateData = APIContribution;
