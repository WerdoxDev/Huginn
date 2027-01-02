import { CONSTANTS, type BigIntToString, type Snowflake } from "@huginnjs/shared";

import type { Prisma } from "#database";

export type UserArgs = Prisma.UserDefaultArgs;
export type UserPayload<Args extends UserArgs | undefined> = BigIntToString<Prisma.UserGetPayload<Args>>;

export type AttachmentArgs = Prisma.AttachmentDefaultArgs;
export type AttachmentPayload<Args extends AttachmentArgs | undefined> = BigIntToString<Prisma.AttachmentGetPayload<Args>>;

export type ChannelArgs = Prisma.ChannelDefaultArgs;
export type ChannelPayload<Args extends ChannelArgs | undefined> = BigIntToString<Prisma.ChannelGetPayload<Args>>;

export type GuildArgs = Prisma.GuildDefaultArgs;
export type GuildPayload<Args extends GuildArgs | undefined> = BigIntToString<Prisma.GuildGetPayload<Args>>;

export type GuildRoleArgs = Prisma.GuildRoleDefaultArgs;
export type GuildRolePayload<Args extends GuildRoleArgs | undefined> = BigIntToString<Prisma.GuildRoleGetPayload<Args>>;

export type GuildMemberArgs = Prisma.GuildMemberDefaultArgs;
export type GuildMemberPayload<Args extends GuildMemberArgs | undefined> = BigIntToString<Prisma.GuildMemberGetPayload<Args>>;

export type MessageArgs = Prisma.MessageDefaultArgs;
export type MessagePayload<Args extends MessageArgs | undefined> = BigIntToString<Prisma.MessageGetPayload<Args>>;

export type MessagePinArgs = Prisma.MessagePinDefaultArgs;
export type MessagePinPayload<Args extends MessagePinArgs | undefined> = BigIntToString<Prisma.MessagePinGetPayload<Args>>;

export type EmbedArgs = Prisma.EmbedDefaultArgs;
export type EmbedPayload<Args extends EmbedArgs | undefined> = BigIntToString<Prisma.EmbedGetPayload<Args>>;

export type RelationshipArgs = Prisma.RelationshipDefaultArgs;
export type RelationshipPayload<Args extends RelationshipArgs | undefined> = BigIntToString<Prisma.RelationshipGetPayload<Args>>;

export type ReadStateArgs = Prisma.ReadStateDefaultArgs;
export type ReadStatePayload<Args extends ReadStateArgs | undefined> = BigIntToString<Prisma.ReadStateGetPayload<Args>>;

export type KnownGameArgs = Prisma.KnownGameDefaultArgs;
export type KnownGamePayload<Args extends KnownGameArgs | undefined> = Prisma.KnownGameGetPayload<Args>;

export type ApplicationMatcherArgs = Prisma.ApplicationMatcherDefaultArgs;
export type ApplicationMatcherPayload<Args extends ApplicationMatcherArgs | undefined> = Prisma.ApplicationMatcherGetPayload<Args>;

export type ContributionArgs = Prisma.ContributionDefaultArgs;
export type ContributionPayload<Args extends ContributionArgs | undefined> = Prisma.ContributionGetPayload<Args>;

export type ReactionArgs = Prisma.ReactionDefaultArgs;
export type ReactionPayload<Args extends ReactionArgs | undefined> = BigIntToString<Prisma.ReactionGetPayload<Args>>;

export type InviteArgs = Prisma.InviteDefaultArgs;
export type InvitePayload<Args extends InviteArgs | undefined> = BigIntToString<Prisma.InviteGetPayload<Args>>;

export const selectPublicUser = {
   id: true,
   avatar: true,
   banner: true,
   bannerColor: true,
   accentColor: true,
   bio: true,
   displayName: true,
   flags: true,
   username: true,
} satisfies Prisma.UserSelect;

export const selectPrivateUser = {
   id: true,
   avatar: true,
   banner: true,
   bannerColor: true,
   accentColor: true,
   bio: true,
   displayName: true,
   flags: true,
   username: true,
   email: true,
} satisfies Prisma.UserSelect;

export const selectChannelRecipients = {
   recipients: {
      select: {
         id: true,
         avatar: true,
         displayName: true,
         flags: true,
         username: true,
         banner: true,
         bannerColor: true,
         accentColor: true,
         bio: true,
      },
   },
} satisfies Prisma.ChannelSelect;

export const omitChannelRecipient = (id: Snowflake) => ({ recipients: { where: { id: { not: BigInt(id) } } } }) satisfies Prisma.ChannelSelect;

export const selectChannelDefaults = {
   ...selectChannelRecipients,
   id: true,
   type: true,
   icon: true,
   name: true,
   ownerId: true,
   lastMessageId: true,
} satisfies Prisma.ChannelSelect;

export const selectGuildChannel = {
   position: true,
   id: true,
   guildId: true,
   type: true,
   name: true,
   topic: true,
   lastMessageId: true,
   parentId: true,
   permissionOverwrites: { select: { roleId: true, userId: true, allow: true, deny: true } },
} satisfies Prisma.ChannelSelect;

export const selectRoleDefault = {
   id: true,
   name: true,
   permissions: true,
   position: true,
   color: true,
   icon: true,
   mentionable: true,
   hoist: true,
} satisfies Prisma.GuildRoleSelect;

export const selectGuildDefaults = {
   id: true,
   name: true,
   ownerId: true,
   icon: true,
   banner: true,
   description: true,
   roles: { orderBy: [{ position: "asc" }, { id: "asc" }], select: selectRoleDefault },
} satisfies Prisma.GuildSelect;

export const selectGuildMember = {
   user: { select: selectPublicUser },
   joinedAt: true,
   nick: true,
   timedOutUntil: true,
   roles: { orderBy: { roleId: "asc" }, select: { roleId: true } },
} satisfies Prisma.GuildMemberSelect;

export const selectGatewayGuild = {
   ...selectGuildDefaults,
   _count: { select: { members: true } },
   members: {
      orderBy: { userId: "asc" },
      take: CONSTANTS.GATEWAY_GUILD_CREATE_MEMBER_LIMIT,
      select: selectGuildMember,
   },
} satisfies Prisma.GuildSelect;

export const selectInviteDefaults = {
   code: true,
   type: true,
   expiresAt: true,
   guild: { select: { id: true, name: true, description: true, icon: true, banner: true } },
   channel: { select: { id: true, name: true, type: true, icon: true, ...selectChannelRecipients } },
   inviter: { select: selectPublicUser },
} satisfies Prisma.InviteSelect;

export const selectMessageAuthor = {
   author: { select: selectPublicUser },
} satisfies Prisma.MessageSelect;

export const selectMessageMentions = {
   mentions: { select: selectPublicUser },
} satisfies Prisma.MessageSelect;

export const selectMessageEmbeds = {
   embeds: {
      select: {
         description: true,
         providerName: true,
         providerUrl: true,
         author: { select: { name: true, url: true, iconUrl: true } },
         title: true,
         timestamp: true,
         type: true,
         url: true,
         footer: { select: { text: true, iconUrl: true } },
         thumbnail: { select: { height: true, url: true, width: true } },
         video: { select: { url: true, height: true, width: true } },
      },
   },
} satisfies Prisma.MessageSelect;

export const selectMessageAttachments = {
   attachments: {
      select: {
         id: true,
         contentType: true,
         description: true,
         filename: true,
         flags: true,
         height: true,
         size: true,
         url: true,
         width: true,
         duration: true,
         waveform: true,
      },
   },
} satisfies Prisma.MessageSelect;

export const selectMessageCall = {
   call: { select: { participants: { select: { id: true } }, endedTimestamp: true } },
} satisfies Prisma.MessageSelect;

export const selectMessageDefaults = {
   gifs: true,
   stickers: true,
   channelId: true,
   content: true,
   timestamp: true,
   editedTimestamp: true,
   type: true,
   pinned: true,
   id: true,
   flags: true,
   mentionRoles: true,
   mentionEveryone: true,
   mentionOwner: true,
} satisfies Prisma.MessageSelect;

export const selectMessageReactions = {
   reactionAggregates: { select: { messageId: true, emojiKey: true, count: true } },
} satisfies Prisma.MessageSelect;

export const selectMessageReference = {
   messageReference: {
      select: {
         channelId: true,
         messageId: true,
         type: true,
         message: {
            select: {
               ...selectMessageAuthor,
               ...selectMessageMentions,
               ...selectMessageEmbeds,
               ...selectMessageAttachments,
               ...selectMessageCall,
               ...selectMessageDefaults,
               ...selectMessageReactions,
               messageReference: { select: { channelId: true, messageId: true, type: true } },
            },
         },
      },
   },
} satisfies Prisma.MessageSelect;

export const selectAllMessage = {
   ...selectMessageAuthor,
   ...selectMessageMentions,
   ...selectMessageEmbeds,
   ...selectMessageAttachments,
   ...selectMessageCall,
   ...selectMessageReference,
   ...selectMessageDefaults,
   ...selectMessageReactions,
} satisfies Prisma.MessageSelect;

// export const selectAllMessage = { ...selectMessageDefaults, ...selectMessageCall };

export const selectRelationshipUser = {
   user: { select: selectPublicUser },
} satisfies Prisma.RelationshipSelect;

export const selectRelationshipDefaults = {
   ...selectRelationshipUser,
   id: true,
   nickname: true,
   type: true,
   since: true,
} satisfies Prisma.RelationshipSelect;

export const selectMessagePin = {
   pinnedAt: true,
   message: { select: selectAllMessage },
} satisfies Prisma.MessagePinSelect;

export const omitMessageAuthorId = { authorId: true } satisfies Prisma.MessageOmit;
export const omitRelationshipUserIds = {
   userId: true,
   ownerId: true,
} satisfies Prisma.RelationshipOmit;

export const selectKnownGame = {
   id: true,
   igdbId: true,
   canonicalName: true,
   aliases: true,
   createdAt: true,
   updatedAt: true,
} satisfies Prisma.KnownGameSelect;

export const selectApplicationMatcher = {
   id: true,
   knownGameId: true,
   iconHash: true,
   exeNames: true,
   windowTitles: true,
   platform: true,
   status: true,
   verificationMethod: true,
   contributorId: true,
   commandLinePatterns: true,
   createdAt: true,
   updatedAt: true,
} satisfies Prisma.ApplicationMatcherSelect;

export const selectMatcherWithGame = {
   ...selectApplicationMatcher,
   knownGame: { select: { ...selectKnownGame, deletedAt: true } },
} satisfies Prisma.ApplicationMatcherSelect;

export const selectContribution = {
   id: true,
   contributorId: true,
   knownGameId: true,
   applicationMatcherId: true,
   platform: true,
   status: true,
   exePath: true,
   commandLine: true,
   cleanedWindowTitle: true,
   iconHash: true,
   windowTitle: true,
   createdAt: true,
} satisfies Prisma.ContributionSelect;

export const selectAuthSession = {
   id: true,
   userAgent: true,
   deviceName: true,
   clientName: true,
   clientOs: true,
   ipAddress: true,
   authType: true,
   authProvider: true,
   createdAt: true,
   lastSeenAt: true,
} satisfies Prisma.AuthSessionSelect;
