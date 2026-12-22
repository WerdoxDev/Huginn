import type { ExpressionKind, ExpressionType, OAuthProvider } from "./api-types";
import type { Snowflake } from "./snowflake";

export type RouteLike = `/${string}`;

export const Routes = {
   /**
    * Route for:
    * - POST '/auth/login'
    */
   login() {
      return "/auth/login" as const;
   },

   passwordResetRequest() {
      return "/auth/password-reset/request" as const;
   },

   passwordResetConfirm() {
      return "/auth/password-reset/confirm" as const;
   },

   /**
    * Route for:
    * - POST '/auth/register'
    */
   register() {
      return "/auth/register" as const;
   },

   /**
    * Route for:
    * - POST '/auth/logout'
    */
   logout() {
      return "/auth/logout" as const;
   },

   /**
    * Route for:
    * - POST '/auth/confirm-oauth'
    */
   confirmOAuth() {
      return "/auth/oauth-confirm" as const;
   },

   oauthHandoff() {
      return "/auth/oauth-handoff" as const;
   },

   /**
    * Route for:
    * - POST '/auth/refresh-token'
    */
   refreshToken() {
      return "/auth/refresh-token" as const;
   },

   /**
    * Route for:
    * - POST '/auth/notification-token'
    */
   notificationToken() {
      return "/auth/notification-token" as const;
   },

   /**
    * ROute for:
    * - POST '/unique-username'
    */
   uniqueUsername() {
      return "/unique-username" as const;
   },

   /**
    * Route for:
    * - GET   '/users/@me'
    * - GET   '/users/{user.id}'
    * - PATCH '/users/@me'
    */
   user(id: Snowflake): `/users/${string}` {
      return `/users/${id}` as const;
   },

   roamingHuginnClick() {
      return "/users/@me/fun/roaming-huginn-click" as const;
   },

   authMethods() {
      return "/users/@me/auth-methods" as const;
   },

   authMethod(provider: OAuthProvider): `/users/@me/auth-methods/${OAuthProvider}` {
      return `/users/@me/auth-methods/${provider}`;
   },

   connectAuthMethod(provider: OAuthProvider): `/users/@me/auth-methods/${OAuthProvider}/connect` {
      return `/users/@me/auth-methods/${provider}/connect`;
   },

   devices() {
      return "/users/@me/devices" as const;
   },

   device(id: Snowflake): `/users/@me/devices/${string}` {
      return `/users/@me/devices/${id}` as const;
   },

   /**
    * Route for:
    * - POST '/users/@me/channels'
    * - GET  '/users/@me/channels'
    */
   userChannels() {
      return "/users/@me/channels" as const;
   },

   /**
    * Route for:
    * - GET    '/users/@me/relationships'
    * - POST   '/users/@me/relationships'
    */
   userRelationships() {
      return "/users/@me/relationships" as const;
   },

   /**
    * Route for:
    * - GET    '/users/@me/relationships/{user.id}'
    * - DELETE '/users/@me/relationships/{user.id}'
    * - PUT    '/users/@me/relationships/{user.id}'
    */
   userRelationship(id: string): `/users/@me/relationships/${string}` {
      return `/users/@me/relationships/${id}` as const;
   },

   /**
    * Route for:
    * - GET '/users/{user.id}/profile'
    */
   userProfile(id: Snowflake): `/users/${string}/profile` {
      return `/users/${id}/profile` as const;
   },

   /**
    * Route for:
    * - PATCH '/users/@me/settings'
    */
   userSettings() {
      return `/users/@me/settings` as const;
   },

   userGuilds() {
      return "/users/@me/guilds" as const;
   },

   userGuild(guildId: Snowflake): `/users/@me/guilds/${string}` {
      return `/users/@me/guilds/${guildId}`;
   },

   guilds() {
      return "/guilds" as const;
   },

   guild(guildId: Snowflake): `/guilds/${string}` {
      return `/guilds/${guildId}`;
   },

   guildChannels(guildId: Snowflake): `/guilds/${string}/channels` {
      return `/guilds/${guildId}/channels`;
   },

   guildMembers(guildId: Snowflake): `/guilds/${string}/members` {
      return `/guilds/${guildId}/members`;
   },

   guildMember(guildId: Snowflake, userId: Snowflake): `/guilds/${string}/members/${string}` {
      return `/guilds/${guildId}/members/${userId}`;
   },

   guildMemberRole(guildId: Snowflake, userId: Snowflake, roleId: Snowflake): `/guilds/${string}/members/${string}/roles/${string}` {
      return `/guilds/${guildId}/members/${userId}/roles/${roleId}`;
   },

   guildBans(guildId: Snowflake): `/guilds/${string}/bans` {
      return `/guilds/${guildId}/bans`;
   },

   guildBan(guildId: Snowflake, userId: Snowflake): `/guilds/${string}/bans/${string}` {
      return `/guilds/${guildId}/bans/${userId}`;
   },

   guildRoles(guildId: Snowflake): `/guilds/${string}/roles` {
      return `/guilds/${guildId}/roles`;
   },

   guildRole(guildId: Snowflake, roleId: Snowflake): `/guilds/${string}/roles/${string}` {
      return `/guilds/${guildId}/roles/${roleId}`;
   },

   guildInvites(guildId: Snowflake): `/guilds/${string}/invites` {
      return `/guilds/${guildId}/invites`;
   },

   guildInvite(guildId: Snowflake, code: string): `/guilds/${string}/invites/${string}` {
      return `/guilds/${guildId}/invites/${encodeURIComponent(code)}`;
   },

   invite(code: string): `/invites/${string}` {
      return `/invites/${encodeURIComponent(code)}`;
   },

   /**
    * Route for:
    * - GET '/channels/{channel.id}'
    * - PATCH '/channels/{channel.id}'
    * - DELETE '/channels/{channel.id}'
    */
   channel(id: Snowflake): `/channels/${string}` {
      return `/channels/${id}` as const;
   },

   /** Route for POST '/channels/@me/search'. */
   channelSearch() {
      return `/channels/@me/search` as const;
   },

   channelMemberPermissions(channelId: Snowflake, userId: Snowflake) {
      return `/channels/${channelId}/permissions/member/${userId}` as const;
   },

   channelRolePermissions(channelId: Snowflake, roleId: Snowflake) {
      return `/channels/${channelId}/permissions/role/${roleId}` as const;
   },

   channelInvites(channelId: Snowflake): `/channels/${string}/invites` {
      return `/channels/${channelId}/invites`;
   },

   /**
    * Route for:
    * - GET '/channels/{channel.id}/messages/{message.id}'
    */
   channelMessage(channelId: Snowflake, messageId: Snowflake): `/channels/${string}/messages/${string}` {
      return `/channels/${channelId}/messages/${messageId}` as const;
   },

   /**
    * Route for:
    * - GET '/channels/{channel.id}/messages'
    */
   channelMessages(channelId: Snowflake): `/channels/${string}/messages` {
      return `/channels/${channelId}/messages` as const;
   },

   /**
    * Route for:
    * - GET '/channels/{channel.id}/messages/pins'
    */
   channelMessagePins(channelId: Snowflake): `/channels/${string}/messages/pins` {
      return `/channels/${channelId}/messages/pins` as const;
   },

   /**
    * Route for:
    * - PUT '/channels/{channel.id}/messages/pins/{message.id}'
    */
   channelMessagePin(channelId: Snowflake, messageId: Snowflake): `/channels/${string}/messages/pins/${string}` {
      return `/channels/${channelId}/messages/pins/${messageId}` as const;
   },

   /**
    * Route for:
    * - PUT '/channels/{channel.id}/messages/{message.id}/reactions/{emoji.key}/${userId}'
    * - DELETE '/channels/{channel.id}/messages/{message.id}/reactions/{emoji.key}/${userId}'
    */
   channelMessageReaction(
      channelId: Snowflake,
      messageId: Snowflake,
      emojiKey: string,
      userId?: Snowflake,
   ): `/channels/${string}/messages/${string}/reactions/${string}/@me` | `/channels/${string}/messages/${string}/reactions/${string}/users/${string}` {
      return userId
         ? (`/channels/${channelId}/messages/${messageId}/reactions/${emojiKey}/users/${userId}` as const)
         : (`/channels/${channelId}/messages/${messageId}/reactions/${emojiKey}/@me` as const);
   },

   /**
    * Route for:
    * - PUT    '/channels/{channel.id}/recipients/{recipient.id}'
    * - DELETE '/channels/{channel.id}/recipients/{recipient.id}'
    */
   channelRecipient(channelId: Snowflake, recipientId: Snowflake): `/channels/${string}/recipients/${string}` {
      return `/channels/${channelId}/recipients/${recipientId}` as const;
   },

   /**
    * Route for:
    * - POST '/channels/{channel.id}/typing'
    */
   channelTyping(channelId: Snowflake): `/channels/${string}/typing` {
      return `/channels/${channelId}/typing` as const;
   },

   /**
    * Route for:
    * - POST '/channels/{channel.id}/messages/{message.id}/ack'
    */
   channelMessageAck(channelId: Snowflake, messageId: Snowflake): `/channels/${string}/messages/${string}/ack` {
      return `/channels/${channelId}/messages/${messageId}/ack`;
   },

   /**
    * Route for:
    * - POST '/channels/{channel.id}/call/ring'
    */
   channelRing(channelId: Snowflake): `/channels/${string}/call/ring` {
      return `/channels/${channelId}/call/ring`;
   },

   /**
    * Route for:
    * - GET  '/users/@me/gifs'
    * - POST '/users/@me/gifs'
    * - GET  '/users/@me/stickers'
    * - POST '/users/@me/stickers'
    */
   userExpressions(kind: ExpressionKind): `/users/@me/${ExpressionKind}` {
      return `/users/@me/${kind}` as const;
   },

   /**
    * Route for:
    * - POST '/users/@me/{expression.kind}/upload'
    */
   uploadExpression(kind: ExpressionKind): `/users/@me/${ExpressionKind}/upload` {
      return `/users/@me/${kind}/upload` as const;
   },

   /**
    * Route for:
    * - DELETE '/users/@me/{expression.kind}/{type}/{id}'
    */
   deleteExpression(kind: ExpressionKind, type: ExpressionType, id: string): `/users/@me/${ExpressionKind}/${ExpressionType}/${string}` {
      return `/users/@me/${kind}/${type}/${id}` as const;
   },

   /**
    * Route for
    * - POST '/log'
    */
   log() {
      return "/log" as const;
   },

   /**
    * Route for
    * - GET  "/applications/catalog"
    * - POST "/applications/catalog"
    */
   applicationCatalog() {
      return "/applications/catalog" as const;
   },

   /**
    * Route for:
    * - GET "/applications/contributions/@me"
    */
   applicationContributions() {
      return "/applications/contributions/@me" as const;
   },

   /**
    * Route for
    * - POST "/applications/icon"
    */
   applicationIcon() {
      return "/applications/icon" as const;
   },

   /**
    * Route for:
    * - GET "/staff/@me"
    */
   staffMe() {
      return "/staff/@me" as const;
   },

   /**
    * Route for:
    * - GET "/staff/game-contributions"
    */
   staffGameContributions() {
      return "/staff/game-contributions" as const;
   },

   /**
    * Route for:
    * - POST "/staff/game-contributions/{contribution.id}/accept"
    */
   staffAcceptGameContribution(contributionId: number): `/staff/game-contributions/${number}/accept` {
      return `/staff/game-contributions/${contributionId}/accept`;
   },

   /**
    * Route for:
    * - POST "/staff/game-contributions/{contribution.id}/reject"
    */
   staffRejectGameContribution(contributionId: number): `/staff/game-contributions/${number}/reject` {
      return `/staff/game-contributions/${contributionId}/reject`;
   },

   /**
    * Route for:
    * - GET "/staff/igdb-games"
    */
   staffIGDBGames() {
      return "/staff/igdb-games" as const;
   },

   /**
    * Route for:
    * - POST '/users/@me/verify-email'
    */
   verifyEmail() {
      return `/users/@me/verify-email` as const;
   },

   /**
    * Route for:
    * - POST `/users/@me/resend-verification-email`
    */
   resendVerificationEmail() {
      return `/users/@me/resend-verification-email` as const;
   },

   /**
    * Route for:
    * - GET '/changelog'
    */
   changelog() {
      return "/changelog" as const;
   },

   /**
    * Route for:
    * - GET '/gifs/categories'
    */
   gifCategories() {
      return "/gifs/categories" as const;
   },

   /**
    * Route for:
    * - GET '/gifs/trending'
    */
   trendingGifs() {
      return "/gifs/trending" as const;
   },

   /**
    * Route for:
    * - GET '/gifs/search'
    */
   searchGifs() {
      return "/gifs/search" as const;
   },

   /**
    * Route for:
    * - GET '/stickers/categories'
    */
   stickerCategories() {
      return "/stickers/categories" as const;
   },

   /**
    * Route for:
    * - GET '/stickers/trending'
    */
   trendingStickers() {
      return "/stickers/trending" as const;
   },

   /**
    * Route for:
    * - GET '/stickers/search'
    */
   searchStickers() {
      return "/stickers/search" as const;
   },
};

export const CDNRoutes = {
   /**
    * Route for:
    * - POST '/gifs/{gif.id}'
    */
   uploadGif(id: string): `/gifs/${string}` {
      return `/gifs/${id}` as const;
   },

   /**
    * Route for:
    * - POST '/stickers/{sticker.id}'
    */
   uploadSticker(id: string): `/stickers/${string}` {
      return `/stickers/${id}` as const;
   },

   /**
    * Route for:
    * - POST '/avatars/{user.id}'
    */
   uploadAvatar(userId: Snowflake): `/avatars/${string}` {
      return `/avatars/${userId}` as const;
   },

   /**
    * Route for:
    * - POST '/banners/{user.id}'
    * - POST '/banners/{guild.id}'
    */
   uploadBanner(id: Snowflake): `/banners/${string}` {
      return `/banners/${id}` as const;
   },

   /**
    * Route for:
    * - POST '/icons/{guild.id}'
    */
   uploadGuildIcon(guildId: Snowflake): `/icons/${string}` {
      return `/icons/${guildId}` as const;
   },

   /**
    * Route for:
    * - POST '/channel-icons/{channel.id}'
    */
   uploadChannelIcon(channelId: Snowflake): `/channel-icons/${string}` {
      return `/channel-icons/${channelId}` as const;
   },

   /**
    * Route for:
    * - POST '/attachments/{channel.id}/{message.id}'
    */
   uploadAttachment(channelId: Snowflake, messageId: Snowflake): `/attachments/${string}/${string}` {
      return `/attachments/${channelId}/${messageId}`;
   },

   uploadApplicationIcon(id: number | string): `/application-icons/${string}` {
      return `/application-icons/${id}`;
   },

   applicationIcon(id: number | string, iconHash: string): `/application-icons/${string}/${string}.webp` {
      return `/application-icons/${id}/${iconHash}.webp`;
   },

   uploadChannelBackground(scope: Snowflake | "global", userId: Snowflake): `/channel-backgrounds/${string}/${string}` {
      return `/channel-backgrounds/${scope}/${userId}`;
   },

   /**
    * Route for:
    * - GET '/external/{url}'
    */
   getExternal(url: string): `/external/${string}` {
      return `/external/${encodeURIComponent(url)}`;
   },
};
