import { cors } from "@elysia/cors";
import { opentelemetry } from "@elysia/opentelemetry";
import { staticPlugin } from "@elysia/static";
import { globalPlugin, invalidBody, notFound, serverError, serverOnError } from "@huginn/backend-shared";
import { logger } from "@huginn/backend-shared/logger";
import { Client, LogLevel } from "@notionhq/client";
import Elysia from "elysia";
import * as firebase from "firebase-admin/app";
import { NotionConverter } from "notion-to-md";
import { Octokit } from "octokit";
import { Resend } from "resend";

import { getAllReleases } from "#routes/all-releases.get";
import { getKnownApplications } from "#routes/applications/catalog.get";
import { postKnownApplication } from "#routes/applications/catalog.post";
import { getMeContribution } from "#routes/applications/contributions/@me.get";
import { postApplicationIcon } from "#routes/applications/icon.post";
import { getGitHubCallback } from "#routes/auth/callback/github.get";
import { getGoogleCallback } from "#routes/auth/callback/google.get";
import { getGitHub } from "#routes/auth/github.get";
import { getGoogle } from "#routes/auth/google.get";
import { postLogin } from "#routes/auth/login.post";
import { postLogout } from "#routes/auth/logout.post";
import { postNotificationToken } from "#routes/auth/notification-token.post";
import { postOauthConfirm } from "#routes/auth/oauth-confirm.post";
import { postOAuthHandoff } from "#routes/auth/oauth-handoff.post";
import { confirmPasswordReset } from "#routes/auth/password-reset/confirm.post";
import { requestPasswordReset } from "#routes/auth/password-reset/request.post";
import { postRefreshToken } from "#routes/auth/refresh-token.post";
import { postRegister } from "#routes/auth/register.post";
import { getChangelog } from "#routes/changelog.get";
import { postChannelSearch } from "#routes/channels/@me/search.post";
import { deleteChannel } from "#routes/channels/[channelId].delete";
import { getChannel } from "#routes/channels/[channelId].get";
import { patchChannel } from "#routes/channels/[channelId].patch";
import { postCallRing } from "#routes/channels/[channelId]/call/ring.post";
import { getChannelInvites } from "#routes/channels/[channelId]/invites.get";
import { postChannelInvite } from "#routes/channels/[channelId]/invites.post";
import { getChannelMessages } from "#routes/channels/[channelId]/messages.get";
import { postChannelMessage } from "#routes/channels/[channelId]/messages.post";
import { deleteMessage } from "#routes/channels/[channelId]/messages/[messageId].delete";
import { getMessage } from "#routes/channels/[channelId]/messages/[messageId].get";
import { patchMessage } from "#routes/channels/[channelId]/messages/[messageId].patch";
import { postAckMessage } from "#routes/channels/[channelId]/messages/[messageId]/ack.post";
import { deleteMeReaction } from "#routes/channels/[channelId]/messages/[messageId]/reactions/[emojiKey]/@me.delete";
import { putMeReaction } from "#routes/channels/[channelId]/messages/[messageId]/reactions/[emojiKey]/@me.put";
import { getChannelMessagePins } from "#routes/channels/[channelId]/messages/pins.get";
import { deleteChannelMessagePin } from "#routes/channels/[channelId]/messages/pins/[messageId].delete";
import { putChannelMessagePin } from "#routes/channels/[channelId]/messages/pins/[messageId].put";
import { deleteChannelPermission } from "#routes/channels/[channelId]/permissions/[overwriteId].delete";
import { getChannelMemberPermissions } from "#routes/channels/[channelId]/permissions/member/[userId].get";
import { getChannelRolePermissions } from "#routes/channels/[channelId]/permissions/role/[roleId].get";
import { putChannelPermission } from "#routes/channels/[channelId]/permissions/[overwriteId].put";
import { deleteChannelRecipient } from "#routes/channels/[channelId]/recipients/[recipientId].delete";
import { putChannelRecipient } from "#routes/channels/[channelId]/recipients/[recipientId].put";
import { postTyping } from "#routes/channels/[channelId]/typing.post";
import { expressionRoutes } from "#routes/expressions/expression";
import { ws } from "#routes/gateway";
import { getGifCategories } from "#routes/gifs/categories.get";
import { getSearchGifs } from "#routes/gifs/search.get";
import { getTrendingGifs } from "#routes/gifs/trending.get";
import { deleteGuild } from "#routes/guilds/[guildId].delete";
import { getGuild } from "#routes/guilds/[guildId].get";
import { patchGuild } from "#routes/guilds/[guildId].patch";
import { getGuildBans } from "#routes/guilds/[guildId]/bans.get";
import { deleteGuildBan } from "#routes/guilds/[guildId]/bans/[userId].delete";
import { getGuildBan } from "#routes/guilds/[guildId]/bans/[userId].get";
import { putGuildBan } from "#routes/guilds/[guildId]/bans/[userId].put";
import { getGuildChannels } from "#routes/guilds/[guildId]/channels.get";
import { patchGuildChannelPosition } from "#routes/guilds/[guildId]/channels.patch";
import { postGuildChannel } from "#routes/guilds/[guildId]/channels.post";
import { getGuildInvites } from "#routes/guilds/[guildId]/invites.get";
import { deleteGuildInvite } from "#routes/guilds/[guildId]/invites/[code].delete";
import { getGuildMembers } from "#routes/guilds/[guildId]/members.get";
import { deleteGuildMember } from "#routes/guilds/[guildId]/members/[userId].delete";
import { getGuildMember } from "#routes/guilds/[guildId]/members/[userId].get";
import { patchGuildMember } from "#routes/guilds/[guildId]/members/[userId].patch";
import { deleteGuildMemberRole } from "#routes/guilds/[guildId]/members/[userId]/roles/[roleId].delete";
import { putGuildMemberRole } from "#routes/guilds/[guildId]/members/[userId]/roles/[roleId].put";
import { getGuildRoles } from "#routes/guilds/[guildId]/roles.get";
import { patchGuildRolePosition } from "#routes/guilds/[guildId]/roles.patch";
import { postGuildRole } from "#routes/guilds/[guildId]/roles.post";
import { deleteGuildRole } from "#routes/guilds/[guildId]/roles/[roleId].delete";
import { getGuildRole } from "#routes/guilds/[guildId]/roles/[roleId].get";
import { patchGuildRole } from "#routes/guilds/[guildId]/roles/[roleId].patch";
import { postGuild } from "#routes/guilds/guilds.post";
import { getInstance } from "#routes/instance.get";
import { getInvite } from "#routes/invites/[code].get";
import { postInvite } from "#routes/invites/[code].post";
import { getLatestRelease } from "#routes/latest-release.get";
import { postLog } from "#routes/log.post";
import { getOnlineUsers } from "#routes/online-users.get";
import { getStaffGameContributions } from "#routes/staff/game-contributions.get";
import { postStaffAcceptGameContribution } from "#routes/staff/game-contributions/[contributionId]/accept.post";
import { postStaffRejectGameContribution } from "#routes/staff/game-contributions/[contributionId]/reject.post";
import { getStaffIGDBGames } from "#routes/staff/igdb-games.get";
import { getStaffKnownGames } from "#routes/staff/known-games.get";
import { deleteStaffKnownGame } from "#routes/staff/known-games/[gameId].delete";
import { patchStaffKnownGame } from "#routes/staff/known-games/[gameId].patch";
import { patchStaffApplicationMatcher } from "#routes/staff/known-games/[gameId]/matchers/[matcherId].patch";
import { getStaffMe } from "#routes/staff/me.get";
import { getStickerCategories } from "#routes/stickers/categories.get";
import { getSearchStickers } from "#routes/stickers/search.get";
import { getTrendingStickers } from "#routes/stickers/trending.get";
import { postUniqueUsername } from "#routes/unique-username.post";
import { getAndroidUpdate } from "#routes/update/android.get";
import { getDesktopUpdate } from "#routes/update/desktop";
import { getMe } from "#routes/users/@me.get";
import { patchMe } from "#routes/users/@me.patch";
import { getAuthMethods } from "#routes/users/@me/auth-methods.get";
import { deleteAuthMethod } from "#routes/users/@me/auth-methods/[provider].delete";
import { postConnectAuthMethod } from "#routes/users/@me/auth-methods/[provider]/connect.post";
import { getUserChannels } from "#routes/users/@me/channels.get";
import { postUserChannel } from "#routes/users/@me/channels.post";
import { getUserDevices } from "#routes/users/@me/devices.get";
import { deleteUserDevice } from "#routes/users/@me/devices/[sessionId]].delete";
import { postRoamingHuginnClick } from "#routes/users/@me/fun/roaming-huginn-click.post";
import { getGuilds } from "#routes/users/@me/guilds.get";
import { deleteGuildMembership } from "#routes/users/@me/guilds/[guildId].delete";
import { getUserRelationships } from "#routes/users/@me/relationships.get";
import { postUserRelationship } from "#routes/users/@me/relationships.post";
import { deleteUserRelationship } from "#routes/users/@me/relationships/[userId].delete";
import { getUserRelationship } from "#routes/users/@me/relationships/[userId].get";
import { putUserRelationship } from "#routes/users/@me/relationships/[userId].put";
import { postResendVerificationEmail } from "#routes/users/@me/resend-verification-email";
import { patchUserSettings } from "#routes/users/@me/settings.patch";
import { postVerifyEmail } from "#routes/users/@me/verify-email.post";
import { getUser } from "#routes/users/[userId].get";
import { getUserProfile } from "#routes/users/[userId]/profile.get";
import { env } from "#setup";

import { ServerGateway } from "./gateway/server-gateway";
import { getIndex } from "./routes";

export const gateway = new ServerGateway();
export const octokit: Octokit = new Octokit({ auth: env.GITHUB_TOKEN });

export const s3 = new Bun.S3Client({
   region: env.AWS_REGION,
   accessKeyId: env.AWS_KEY_ID,
   secretAccessKey: env.AWS_SECRET_KEY,
});

export const resend = new Resend(env.RESEND_API_KEY);

export const notion = new Client({ auth: env.NOTION_TOKEN, notionVersion: "2026-03-11", logLevel: LogLevel.ERROR });

export const n2m = new NotionConverter(notion);

firebase.initializeApp({
   credential: firebase.cert({
      projectId: env.FIREBASE_PROJECT_ID,
      clientEmail: env.FIREBASE_CLIENT_EMAIL,
      privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
   }),
});

// Keep the full application route type within TypeScript’s instantiation limit.
const guildBanRoutes = new Elysia();
guildBanRoutes.use(getGuildBans).use(getGuildBan).use(putGuildBan).use(deleteGuildBan);

const channelRoutes = new Elysia();
channelRoutes.use(deleteChannel).use(getChannel).use(patchChannel);
channelRoutes.use(getChannelMemberPermissions).use(getChannelRolePermissions);
channelRoutes.use(putChannelPermission).use(deleteChannelPermission);

const guildChannelRoutes = new Elysia();
guildChannelRoutes.use(getGuildChannels).use(patchGuildChannelPosition).use(postGuildChannel);

export const app = new Elysia({
   cookie: {
      secrets: env.SESSION_PASSWORD,
      sign: ["oauth"],
      httpOnly: true,
      secure: true,
      path: "/",
      maxAge: 60 * 5,
   },
   normalize: "typebox",
})
   .use(cors())
   .use(staticPlugin({ prefix: "", assets: "public", alwaysStatic: true }))
   .use(globalPlugin)
   .use(
      opentelemetry({
         serviceName: env.OTEL_SERVICE_NAME,
      }),
   )
   .onError(function onError({ error, code, status, path, request }) {
      if (code === "UNKNOWN") {
         const returnedError = serverOnError(error, status);
         if (returnedError) {
            return returnedError;
         }
      } else if (code === "VALIDATION" || code === "PARSE") {
         return invalidBody(status);
      } else if (code === "INTERNAL_SERVER_ERROR") {
         return serverError(status);
      } else if (code === "NOT_FOUND") {
         return notFound(status);
      }

      logger.error(error, "Request error");
      logger.debug({ error, code, path, method: request.method }, "Request error");
      return serverError(status);
   })
   .onAfterResponse(async function onAfterResponse({ global }) {
      if (global?.waitUntilPromises) {
         await Promise.allSettled(global.waitUntilPromises.map((x) => x()) ?? []);
      }
   })
   .ws("/gateway", {
      upgrade({ request, server }) {
         return ws.handleUpgrade(request, server!);
      },
   })
   // user
   .use(getUserChannels)
   .use(postUserChannel)
   .use(getUserRelationships)
   .use(postUserRelationship)
   .use(getUser)
   .use(getMe)
   .use(getAuthMethods)
   .use(postConnectAuthMethod)
   .use(deleteAuthMethod)
   .use(patchMe)
   .use(patchUserSettings)
   .use(deleteUserRelationship)
   .use(getUserRelationship)
   .use(putUserRelationship)
   .use(postVerifyEmail)
   .use(postResendVerificationEmail)
   .use(getUserProfile)
   .use(getUserDevices)
   .use(deleteUserDevice)
   .use(postRoamingHuginnClick)

   // guild
   .use(
      new Elysia()
         .use(getGuilds)
         .use(getGuild)
         .use(postGuild)
         .use(patchGuild)
         .use(deleteGuild)
         .use(deleteGuildMembership)
         .use(getGuildInvites)
         .use(deleteGuildInvite)
         .use(getInvite)
         .use(postInvite)
         .use(guildBanRoutes)
         .use(getGuildMembers)
         .use(getGuildMember)
         .use(patchGuildMember)
         .use(deleteGuildMember)
         .use(putGuildMemberRole)
         .use(deleteGuildMemberRole)
         .use(guildChannelRoutes)
         .use(getGuildRoles)
         .use(patchGuildRolePosition)
         .use(postGuildRole)
         .use(deleteGuildRole)
         .use(getGuildRole)
         .use(patchGuildRole),
   )

   // channel
   .use(postChannelSearch)
   .use(getChannelInvites)
   .use(postChannelInvite)
   .use(postChannelMessage)
   .use(getChannelMessages)
   .use(channelRoutes)
   .use(deleteChannelRecipient)
   .use(putChannelRecipient)
   .use(getChannelMessagePins)
   .use(putChannelMessagePin)
   .use(deleteChannelMessagePin)

   // message
   .use(patchMessage)
   .use(postAckMessage)
   .use(deleteMessage)
   .use(getMessage)
   .use(postTyping)
   .use(putMeReaction)
   .use(deleteMeReaction)

   // call
   .use(postCallRing)

   // auth
   .use(postLogin)
   .use(requestPasswordReset)
   .use(confirmPasswordReset)
   .use(postRegister)
   .use(postLogout)
   .use(postOauthConfirm)
   .use(postOAuthHandoff)
   .use(postRefreshToken)
   .use(getGoogle)
   .use(getGoogleCallback)
   .use(new Elysia().use(getGitHub).use(getGitHubCallback))
   .use(postNotificationToken)

   // applications
   .use(postApplicationIcon)
   .use(postKnownApplication)
   .use(getKnownApplications)
   .use(getMeContribution)

   // staff
   .use(getStaffMe)
   .use(getStaffGameContributions)
   .use(getStaffIGDBGames)
   .use(getStaffKnownGames)
   .use(deleteStaffKnownGame)
   .use(patchStaffKnownGame)
   .use(patchStaffApplicationMatcher)
   .use(postStaffAcceptGameContribution)
   .use(postStaffRejectGameContribution)

   // misc
   .use(getAllReleases)
   .use(getLatestRelease)
   .use(getInstance)
   .use(getOnlineUsers)
   .use(postUniqueUsername)
   .use(getDesktopUpdate)
   .use(getAndroidUpdate)
   .use(postLog)
   .use(getIndex)
   .use(getChangelog)

   // expression
   .use(expressionRoutes)

   // gifs
   .use(getGifCategories)
   .use(getTrendingGifs)
   .use(getSearchGifs)

   // stickers
   .use(getTrendingStickers)
   .use(getSearchStickers)
   .use(getStickerCategories);
