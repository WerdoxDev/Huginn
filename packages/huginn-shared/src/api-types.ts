import type { Snowflake } from "./snowflake";

export type ThemeType = "cerulean" | "pine-green" | "plum" | "coffee" | "violet" | "rose";

export type LoginCredentials = APIPostLoginJSONBody;
export type RegisterUser = APIPostRegisterJSONBody;

export type DirectChannel = APIDMChannel | APIGroupDMChannel;
export type AuthType = "password" | "oauth";

export type UserTokenPayload = {
   id: Snowflake;
   sessionId: Snowflake;
   authType: AuthType;
   authProvider?: OAuthProvider;
   lastAuthenticatedAt: number;
};

export type UserRefreshTokenPayload = {
   id: Snowflake;
   sessionId: Snowflake;
   tokenId: string;
   authType: AuthType;
   authProvider?: OAuthProvider;
   lastAuthenticatedAt: number;
};

export type OAuthTokenPayload = {
   providerId: Snowflake;
   providerUserId: Snowflake;
   username: string;
   email: string;
   fullName: string;
   avatarHash: string | null;
};

//#region USER
type APIBaseUser = {
   id: Snowflake;
};

export enum UserFlags {
   NONE = 0,
   STAFF = 1 << 0,
   BUG_HUNTER = 1 << 1,
   EARLY_HUGINN_SUPPORTER = 1 << 2,
}

export type APIUser = {
   username: string;
   displayName: string | null;
   avatar: string | null;
   banner: string | null;
   bannerColor?: string | null;
   accentColor?: string | null;
   bio: string | null;
   system?: boolean;
   email: string;
   password?: string | null;
   // TODO: Actually implement flags
   flags: UserFlags;
} & APIBaseUser;

export type APIPublicUser = {
   username: string;
   displayName: string | null;
   avatar: string | null;
   banner: string | null;
   bannerColor?: string | null;
   accentColor?: string | null;
   bio: string | null;
   flags: UserFlags;
} & APIBaseUser;

export type APIChannelUser = APIPublicUser;
export type APIMessageUser = APIPublicUser;
export type APIRelationUser = APIPublicUser;

export type Tokens = {
   token: string;
   refreshToken: string;
};

export type APIGetCurrentUserResult = APIUser;
export type APIGetUserByIdResult = APIPublicUser;
export type APIGetAuthMethodsResult = {
   password: { configured: boolean };
   providers: { type: OAuthProvider; connected: boolean; available: boolean; accountIdentifier: string | null }[];
};
export type APIPostConnectOAuthProviderResult = { linkToken: string };
export type APIDevice = {
   id: string;
   userAgent: string | null;
   deviceName: string | null;
   clientName: string | null;
   clientOs: string | null;
   ipAddress: string | null;
   authType: AuthType;
   authProvider: OAuthProvider | null;
   createdAt: string;
   lastSeenAt: string;
   current: boolean;
};
export type APIGetDevicesResult = APIDevice[];
export type APIGetIceServersResult = { iceServers: RTCIceServer[] };

export type APIPostRefreshTokenJSONBody = {
   refreshToken: string;
};

export type APIPostRefreshTokenResult = Tokens;
export type APIPostOAuthHandoffJSONBody = { code: string };
export type APIPostOAuthHandoffResult = Tokens;

export type APIPostLoginJSONBody = {
   email?: string;
   username?: string;
   password: string;
};

export type APIPostPasswordResetRequestJSONBody = { email: string };
export type APIPostPasswordResetConfirmJSONBody = { email: string; code: string; newPassword: string };

export type APIPostRegisterJSONBody = {
   username: string;
   displayName: string | null;
   email: string;
   password: string;
};

export type EmailVerificationPurpose = "registration" | "email_change";

export type APIPatchCurrentUserJSONBody = {
   email?: string;
   displayName?: string | null;
   username?: string;
   avatar?: string | null;
   banner?: string | null;
   bannerColor?: string | null;
   accentColor?: string | null;
   bio?: string | null;
   password?: string;
   newPassword?: string | null;
};

export type APIPostOAuthConfirmJSONBody = {
   username: string;
   displayName: string | null;
   avatar: string | null;
};

export type APIPostLoginResult = APIUser & (Tokens | { pendingEmail: string });
export type APIPostRegisterResult = APIUser & { pendingEmail?: string };
export type APIPatchCurrentUserResult = APIUser & { pendingEmail?: string };
export type APIPostOAuthConfirmResult = APIUser & Tokens;

export type APIPostUniqueUsernameJSONBody = {
   username: string;
};

export type APIPostUniqueUsernameResult = {
   taken: boolean;
};
//#endregion

//#region RELATIONSHIP
export type APIRelationship = {
   id: Snowflake;
   type: RelationshipType;
   nickname: string;
   since: Date | string | null;
   user: APIRelationUser;
   owner: APIRelationUser;
};

export type APIRelationshipWithoutOwner = Omit<APIRelationship, "owner">;

export enum RelationshipType {
   NONE = 0,
   FRIEND = 1,
   BLOCKED = 2,
   PENDING_INCOMING = 3,
   PENDING_OUTGOING = 4,
}

export type APIGetUserRelationshipsResult = APIRelationshipWithoutOwner[];
export type APIGetUserRelationshipByIdResult = APIRelationshipWithoutOwner;

export type APIPostRelationshipJSONBody = {
   username: string;
};
//#endregion

//#region CHANNEL
export enum PermissionOverwriteType {
   ROLE = 0,
   MEMBER = 1,
}
export type APIPermissionOverwrite = {
   id?: Snowflake;
   type: PermissionOverwriteType;
   allow?: string;
   deny?: string;
};
type APIBaseChannel = {
   id: Snowflake;
   type: ChannelType;
};

export type APIDMChannel = {
   type: ChannelType.DM;
   lastMessageId: Snowflake | null;
   recipients: APIChannelUser[];
} & APIBaseChannel;

export type APIGroupDMChannel = {
   type: ChannelType.GROUP_DM;
   name: string | null;
   icon: string | null;
   ownerId: Snowflake;
   lastMessageId: Snowflake | null;
   recipients: APIChannelUser[];
} & APIBaseChannel;

export type APIGuildCategoryChannel = {
   position: number;
   type: ChannelType.GUILD_CATEGORY;
   guildId: Snowflake;
   name: string;
   topic: string | null;
   permissionOverwrites: APIPermissionOverwrite[];
} & APIBaseChannel;

export type APIGuildTextChannel = {
   position: number;
   type: ChannelType.GUILD_TEXT;
   guildId: Snowflake;
   parentId: Snowflake | null;
   lastMessageId: Snowflake | null;
   name: string;
   topic: string | null;
   permissionOverwrites: APIPermissionOverwrite[];
} & APIBaseChannel;

export type APIGuildVoiceChannel = {
   position: number;
   type: ChannelType.GUILD_VOICE;
   guildId: Snowflake;
   parentId: Snowflake | null;
   name: string;
   topic: string | null;
   permissionOverwrites: APIPermissionOverwrite[];
} & APIBaseChannel;

export type APIGuildChannel = APIGuildCategoryChannel | APIGuildTextChannel | APIGuildVoiceChannel;

export type APIGuild = {
   id: Snowflake;
   name: string;
   ownerId: Snowflake;
   icon: string | null;
   banner: string | null;
   description: string | null;
   roles: APIRole[];
};

export type APIGuildMember = {
   user: APIPublicUser;
   joinedAt: string;
   nick: string | null;
   timedOutUntil: string | null;
   roles: Snowflake[];
};

export type APIGetGuildMemberResult = APIGuildMember;
export type APIGetGuildMembersResult = APIGuildMember[];
export type APIPatchGuildMemberJSONBody = { nick?: string | null; timedOutUntil?: string | null; roles?: Snowflake[] };
export type APIPatchGuildMemberResult = APIGuildMember;

export type APIGuildBan = {
   guildId: Snowflake;
   userId: Snowflake;
   bannedBy: Snowflake | null;
   reason: string | null;
   createdAt: string;
};

export type APIGetGuildBansResult = APIGuildBan[];
export type APIGetGuildBanResult = APIGuildBan;
export type APIPutGuildBanJSONBody = { reason?: string | null };

export type APIGetUserGuildsResult = APIGuild[];
export type APIPostGuildResult = APIGuild;
export type APIPatchGuildResult = APIGuild;
export type APIPatchGuildJSONBody = {
   name?: string;
   description?: string | null;
   /** Base64 image data URL or null to remove the icon. */
   icon?: string | null;
   /** Base64 image data URL or null to remove the banner. */
   banner?: string | null;
};

export type APIInvite = {
   type: InviteType;
   code: string;
   guild?: Pick<APIGuild, "id" | "name" | "icon" | "banner" | "description">;
   channel: Pick<APIGuildTextChannel, "id" | "name" | "type"> | Pick<APIGroupDMChannel, "id" | "name" | "type" | "recipients" | "icon">;
   inviter: APIPublicUser;
   expiresAt: string;
};

export type APIPostChannelInviteResult = APIInvite;
export type APIGetChannelInvitesResult = APIInvite[];
export type APIGetGuildInvitesResult = APIInvite[];
export type APIGetInviteResult = APIInvite & { memberCount: number; onlineCount: number };
export type APIPostInviteResult = APIInvite & { newMember: boolean };

export type APIGetGuildChannelsResult = APIGuildChannel[];
export type APIPatchGuildChannelJSONBody = {
   name?: string;
   topic?: string | null;
   position?: number;
   parentId?: Snowflake | null;
   permissionOverwrites?: Required<APIPermissionOverwrite>[];
};
export type APIPatchGuildChannelPositionJSONBody = Array<{
   id: Snowflake;
   position?: number;
   lockPermissions?: boolean;
   parentId?: Snowflake | null;
}>;
export type APIGuildChannelInput = { name: string; parentId?: Snowflake | null };

export enum ChannelType {
   DM = 0,
   GROUP_DM = 1,
   GUILD_TEXT = 2,
   GUILD_VOICE = 3,
   GUILD_CATEGORY = 4,
}

export type APIPostDMChannelJSONBody = {
   name?: string;
   recipients: Snowflake[];
};

export type APIPatchDMChannelJSONBody = {
   name?: string | null;
   icon?: string | null;
   owner?: string;
};

export type APIGetChannelByIdResult = DirectChannel | APIGuildChannel;
export type APIGetChannelPermissionsResult = { permissions: string };
export type APIPostDMChannelResult = DirectChannel;
export type APIPatchDMChannelResult = DirectChannel;
export type APIDeleteDMChannelResult = DirectChannel;
export type APIGetUserChannelsResult = DirectChannel[];
//#endregion

//#region MESSAGE
export type APIBaseMessage = {
   id: Snowflake;
   type: MessageType;
   channelId: Snowflake;
   author: APIMessageUser;
   content: string;
   timestamp: Date | string;
   editedTimestamp: Date | string | null;
   attachments: APIAttachment[];
   embeds: APIEmbed[];
   gifs?: APIExpressionReference[];
   stickers?: APIExpressionReference[];
   pinned: boolean;
   mentions: APIMessageUser[];
   mentionRoles?: Snowflake[];
   mentionEveryone: boolean;
   mentionOwner: boolean;
   call?: APIMessageCall;
   flags?: MessageFlags | null;
   nonce?: string;
   reactions?: APIReaction[];
};

export type APIDefaultMessage = APIBaseMessage & {
   type:
      | MessageType.DEFAULT
      | MessageType.RECIPIENT_ADD
      | MessageType.RECIPIENT_REMOVE
      | MessageType.CHANNEL_ICON_CHANGED
      | MessageType.CHANNEL_NAME_CHANGED
      | MessageType.CHANNEL_OWNER_CHANGED;
};

export type APICallMessage = APIBaseMessage & {
   type: MessageType.CALL;
   call: APIMessageCall;
};

export type APIReferenceMessage = APIBaseMessage & {
   type: MessageType.REPLY | MessageType.CHANNEL_PINNED_MESSAGE;
   messageReference: APIMessageReference;
   referencedMessage?: APIMessage | null;
};

export type APIMessage = APICallMessage | APIDefaultMessage | APIReferenceMessage;

export enum MessageFlags {
   NONE = 0,
   SUPPRESS_NOTIFICATIONS = 1 << 0,
   SUPPRESS_EMBEDS = 1 << 1,
   URGENT = 1 << 2,
   EPHEMERAL = 1 << 3,
   VOICE_MESSAGE = 1 << 4,
}

export type APIMessageCall = { participants: Snowflake[]; endedTimestamp: Date | string | null };

export type APIPostMessageJSONBody = {
   content?: string;
   gifs?: APIExpressionReference[];
   stickers?: APIExpressionReference[];
   attachments?: APIPostAttachmentJSONBody[];
   embeds?: APIEmbed[];
   flags?: MessageFlags;
   nonce?: number | string;
   messageReference?: APIPostMessageReferenceJSONBody;
};

export enum MessageReferenceType {
   DEFAULT = 0,
}

export type APIPostMessageReferenceJSONBody = APIMessageReference;

export type APIMessageReference = {
   type: MessageReferenceType;
   messageId: Snowflake;
   channelId: Snowflake;
};

export type APIEmbedProvider = {
   name?: string;
   url?: string;
};

export type APIEmbedFooter = {
   text: string;
   iconUrl?: string;
};

export type APIEmbed = {
   provider?: APIEmbedProvider;
   author?: { name: string; url?: string; iconUrl?: string };
   footer?: APIEmbedFooter;
   media?: APIExpression;
   title?: string;
   type: "rich" | "video" | "image" | "gif" | "sticker" | (string & {});
   description?: string;
   url?: string;
   timestamp?: string;
   thumbnail?: APIThumbnail;
   video?: APIVideo;
};

export type APIThumbnail = {
   url: string;
   width?: number;
   height?: number;
};

export type APIVideo = {
   url: string;
   width: number;
   height: number;
};

export type APIPostAttachmentJSONBody = {
   id: number;
   description?: string;
   waveform?: string;
   filename: string;
};

export type APIAttachment = {
   id: Snowflake;
   description?: string;
   filename: string;
   width?: number;
   height?: number;
   contentType: string;
   duration?: number;
   waveform?: string;
   url: string;
   size: number;
   flags: number;
};

export type APIPostMessageResult = APIMessage;
export type APIPatchMessageResult = APIDefaultMessage;

export type APIPatchMessageJSONBody = {
   content?: string;
   gifs?: APIExpressionReference[];
   stickers?: APIExpressionReference[];
   embeds?: APIEmbed[];
   attachments?: APIPostAttachmentJSONBody[];
};

export type APIGetMessageByIdResult = APIMessage;
export type APIGetChannelMessagesResult = APIMessage[];
export type MessageSearchHas = "image" | "video" | "audio" | "file" | "link" | "embed";

export type APIPostChannelSearchJSONBody = {
   content?: string;
   channelId?: Snowflake;
   authorId?: Snowflake;
   /** Every listed user must be mentioned. */
   mentions?: Snowflake[];
   /** Every listed content category must be present. */
   has?: MessageSearchHas[];
   sortOrder?: "asc" | "desc";
   /** Defaults to 25; maximum 25. */
   limit?: number;
   offset?: number;
   pinned?: boolean;
   attachmentFilename?: string;
   /** An extension with or without its leading dot, e.g. "png" or ".png". */
   attachmentExtension?: string;
   embedType?: string;
   /** Exclusive before bound: snowflake.getMinimum(beforeTimestamp). */
   minId?: Snowflake;
   /** Exclusive after bound: snowflake.getMaximum(afterTimestamp). */
   maxId?: Snowflake;
   repliedToUserId?: Snowflake;
   repliedToMessageId?: Snowflake;
   types?: MessageType[];
};

export type APIPostChannelSearchResult = APIMessage[];

export type APIMessagePin = {
   pinnedAt: Date | string;
   message: APIMessage;
};

export type APIGetChannelPinsResult = APIMessagePin[];
export type APIPutChannelPinResult = APIMessagePin;
export type APIRelease = {
   version: string;
   date: string;
   url: string;
   description?: string;
   windowsDownloadUrl?: string;
   macosDownloadUrl?: string;
   linuxDownloadUrl?: string;
   androidDownloadUrl?: string;
};
export type APIGetLatestReleaseResult = APIRelease | undefined;
export type APIGetAllReleasesResult = APIRelease[];

export type APICheckUpdateResult = {
   version: string;
   pub_date: string;
   url: string;
   signature: string;
   notes: string;
};

export enum MessageType {
   DEFAULT = 0,
   RECIPIENT_ADD = 1,
   RECIPIENT_REMOVE = 2,
   CALL = 3,
   CHANNEL_NAME_CHANGED = 4,
   CHANNEL_ICON_CHANGED = 5,
   CHANNEL_PINNED_MESSAGE = 6,
   CHANNEL_OWNER_CHANGED = 7,
   // USER_JOIN = 8,
   REPLY = 9,
}
//#endregion

export type ClientStatusKey = "desktop" | "mobile" | "web";
export type ClientStatus = Partial<Record<ClientStatusKey, PresenceStatus>>;
export type PresenceStatus = "offline" | "online" | "dnd" | "idle" | "invisible";
export type UserPresence = {
   user: PresenceUser;
   status: PresenceStatus;
   clientStatus: ClientStatus;
   activities: Activity[];
};

export type PresenceUser<U extends APIBaseUser = APIPublicUser> = Partial<U> & { id: Snowflake };

/** Provider IDs are Klipy slugs; uploaded IDs are immutable Snowflakes. */
export enum ExpressionType {
   KLIPY = 0,
   UPLOADED = 1,
}
export { ExpressionType as GifType, ExpressionType as StickerType };
export type ExpressionKind = "gifs" | "stickers";
export type APIExpressionReference = { id: string; type: ExpressionType; ex?: number; hm?: string };
export type APIExpression = APIExpressionReference & {
   title: string;
   url: string;
   src: string;
   width: number;
   height: number;
   contentType: string;
   preview?: string;
   usageCount?: number;
   lastUsedAt?: string | null;
   sourceKey?: string;
};
export type GifMedia = Pick<APIExpression, "url" | "src" | "width" | "height"> & { contentType?: string };
export type APIPostExpressionAddJSONBody = APIExpressionReference;
export type APIPostExpressionAddResult = APIExpression;
export type APIDeleteExpressionJSONBody = Pick<APIExpressionReference, "type" | "id">;
export type APIPostExpressionUploadBody = { sourceKey?: string };
export type APIPostExpressionUploadResult = APIExpression;
export type APIGetUserExpressionsResult = APIExpression[];

export type VoicePreference = {
   userId: Snowflake;
   microphoneVolume: number;
   streamVolume: number;
   isMicrophoneMuted: boolean;
   isStreamMuted: boolean;
};

export type BackgroundStyle = {
   color?: string;
   image?: string;
   imageDisplay?: "cover" | "contain";
   blur?: number;
   dimming?: number;
   portraitImage?: string;
   portraitImageDisplay?: "cover" | "contain";
   portraitBlur?: number;
   portraitDimming?: number;
};

export type ChannelBackground = BackgroundStyle & { channelId: Snowflake };

export type UserSettings = {
   theme?: "plum" | "cerulean" | "pine-green" | "coffee" | "violet" | "rose";
   status: PresenceStatus;
   pinnedChannels?: Snowflake[];
   voicePreferences?: VoicePreference[];
   channelBackgrounds: ChannelBackground[];
   globalChannelBackground?: BackgroundStyle | null;
};

export enum ActivityType {
   PLAYING = 0,
   LISTENING = 1,
}

export type Activity = {
   name: string;
   type: ActivityType;
   createdAt: number;
   startedAt?: number;
   applicationId?: number;
   iconUrl?: string;
   sessionId?: Snowflake;
};

// export type ActivityWithoutSessionId = Omit<Activity, "sessionId">;

export type OAuthProvider = "google" | "github";
export type OAuthFlow = "browser" | "desktop";
export type OAuthResult = {
   flow: OAuthFlow;
   handoff_code?: string;
   oauth_token?: string;
   connected?: OAuthProvider;
   error?: string;
};

export type APIReadState = {
   userId: Snowflake;
   channelId: Snowflake;
   lastReadMessageId: Snowflake | null;
   unreadCount: number;
};

export type APIReadStateWithoutUser = Omit<APIReadState, "userId">;

export type APIPatchUserSettingsJSONBody = Partial<UserSettings>;
export type APIPatchUserSettingsResult = UserSettings;

export type ApplicationMatcherStatus = "pending" | "verified" | "rejected";
export type ApplicationVerificationMethod = "exact_title" | "fuzzy_title" | "subtitle" | "external_id" | "manual" | "legacy";

export type APIKnownGame = {
   id: number;
   igdbId: number;
   canonicalName: string;
   aliases: string[];
   createdAt: Date | string;
   updatedAt: Date | string | null;
};

export type APIApplicationMatcher = {
   id: number;
   knownGameId: number;
   iconHash: string | null;
   exeNames: string[];
   windowTitles: string[];
   platform: string;
   status: ApplicationMatcherStatus;
   verificationMethod: ApplicationVerificationMethod;
   commandLinePatterns: string[];
   createdAt: Date | string;
   updatedAt: Date | string | null;
   contributorId?: Snowflake;
};

export type APIGetApplicationCatalogResult = {
   cursor: string;
   full: boolean;
   games: APIKnownGame[];
   matchers: APIApplicationMatcher[];
   deletedGameIds: number[];
   deletedMatcherIds: number[];
};

export type APIPostApplicationIconJSONBody = {
   icon: string;
};

export type APIPostApplicationCatalogJSONBody = {
   windowTitle: string;
   exePath: string;
   commandLine?: string;
   platform?: string;
   icon?: string;
};

export type APIPostApplicationIconResult = string;

export type APIPostApplicationCatalogResult = {
   contributionId: number;
};

export type APIStaffGameContribution = {
   id: number;
   windowTitle: string;
   cleanedWindowTitle: string;
   exePath: string;
   exeName: string;
   commandLine: string | null;
   platform: string;
   iconUrl: string | null;
   contributor: Pick<APIPublicUser, "id" | "username" | "displayName" | "avatar"> | null;
   createdAt: Date | string;
};

export type APIGetStaffGameContributionsResult = {
   contributions: APIStaffGameContribution[];
};

export type APIStaffKnownGame = APIKnownGame & {
   matchers: APIApplicationMatcher[];
};

export type APIGetStaffKnownGamesResult = {
   games: APIStaffKnownGame[];
};

export type APIPatchStaffKnownGameJSONBody = { igdbId: number };
export type APIPatchStaffKnownGameResult = APIStaffKnownGame;

export type APIPatchStaffApplicationMatcherJSONBody = Pick<APIApplicationMatcher, "exeNames" | "windowTitles" | "commandLinePatterns" | "platform"> & {
   icon?: string;
};
export type APIPatchStaffApplicationMatcherResult = APIApplicationMatcher;

export type APIIGDBGameCandidate = {
   id: number;
   name: string;
   coverUrl: string | null;
   summary: string | null;
   firstReleaseDate: number | null;
   rating: number | null;
   url: string | null;
   genres: string[];
   platforms: string[];
   developers: string[];
};

export type APIGetStaffIGDBGamesResult = {
   games: APIIGDBGameCandidate[];
};

export type APIPostAcceptGameContributionJSONBody = {
   igdbId: number;
   exeNames: string[];
   windowTitles: string[];
   commandLinePatterns: string[];
};

export type APIPostAcceptGameContributionResult = {
   game: APIKnownGame;
   matcher: APIApplicationMatcher;
};

// export type APIEmailVerification =

export type APIPostVerifyEmailJSONBody = {
   code: string;
   email: string;
};
export type APIPostVerifyEmailResult = APIUser & Partial<Tokens>;

export type BadgeType = "staff" | "bug_hunter" | "early_supporter";
export type APIBadge = {
   id: BadgeType;
   color: string;
   description: string;
   icon: string;
};

export type APIUserProfile = {
   user: APIPublicUser;
   badges: APIBadge[];
};

export type APIGetProfileResult = APIUserProfile;

export type APIGetChangelogResult = Array<{ title: string; version: string; content: string; date: string; platforms: string[] }>;

export type APIPostNotificationTokenJSONBody = {
   token: string;
   deviceId: string;
};

export type APIEmoji = {
   id: Snowflake | null;
   name: string;
};

export type APIReaction = {
   count: number;
   emoji: APIEmoji;
   me: boolean;
};

export type APIGetGifCategoriesResult = {
   categories: Array<{ name: string; src: string }>;
   trendingGif: APIExpression;
};

export type APIGetTrendingGifsResult = APIExpression[];
export type APIGetSearchGifsResult = APIExpression[];

export type APIGetStickerCategoriesResult = {
   categories: Array<{ name: string; src: string }>;
   trendingSticker?: APIExpression;
};
export type APIGetTrendingStickersResult = APIExpression[];
export type APIGetSearchStickersResult = APIExpression[];
export type APIGetUserStickersResult = APIExpression[];
export type APIPostStickerResult = APIExpression;

export type APIContribution = {
   id: number;
   contributorId: Snowflake;
   knownGameId: number | null;
   applicationMatcherId: number | null;
   windowTitle: string;
   cleanedWindowTitle: string;
   exePath: string;
   commandLine: string | null;
   platform: string;
   iconHash: string | null;
   createdAt: Date | string;
   status: "pending" | "accepted" | "rejected";
};

export type APIGetUserContributionsResult = APIContribution[];

export enum InviteType {
   GUILD = 0,
}

export type APIRole = {
   id: Snowflake;
   name: string;
   color?: string | null;
   icon?: string | null;
   position: number;
   permissions: string;
   hoist: boolean;
   mentionable: boolean;
};

export type APIGetGuildRolesResult = APIRole[];
export type APIGetGuildRoleResult = APIRole;
export type APIPostGuildRoleJSONBody = {
   name?: string;
   color?: string | null;
   icon?: string | null;
   hoist?: boolean;
   mentionable?: boolean;
   permissions?: string;
};
export type APIPostGuildRoleResult = APIRole;
export type APIPatchGuildRoleJSONBody = APIPostGuildRoleJSONBody;
export type APIPatchGuildRoleResult = APIRole;
export type APIPatchGuildRolePositionJSONBody = Array<{ id: Snowflake; position: number }>;
export type APIPatchGuildRolePositionResult = APIRole[];
