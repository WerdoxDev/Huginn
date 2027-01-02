import { signCdnPath } from "@huginn/backend-shared/cdn-signature";
import { type InvitePayload, prisma, type Prisma } from "@huginn/backend-shared/database";
import {
   selectApplicationMatcher,
   selectChannelDefaults,
   type selectGuildChannel,
   type selectGuildMember,
   selectInviteDefaults,
   type selectGuildDefaults,
   selectContribution,
   selectKnownGame,
   selectAllMessage,
   type ApplicationMatcherPayload,
   type ChannelPayload,
   type ContributionPayload,
   type GuildPayload,
   type KnownGamePayload,
   type MessagePayload,
} from "@huginn/backend-shared/database/common";
import { logger } from "@huginn/backend-shared/logger";
import {
   analytics,
   getMessageSummary,
   type APIContribution,
   type APIGuild,
   type APIGuildBan,
   type APIGuildChannel,
   type APIGuildMember,
   type BigIntToString,
   type APIInvite,
   type APIMessage,
   type APIExpressionReference,
   type APIMessageCall,
   type APIMessageReference,
   type APIReaction,
   type APIRole,
   ChannelType,
   decodeEmojiKey,
   type DirectChannel,
   type GatewayWebsocketEvents,
   MessageReferenceType,
   MessageType,
   nullToUndefined,
   omit,
   pick,
   recordSpanError,
   type Snowflake,
   type APIPermissionOverwrite,
   PermissionOverwriteType,
} from "@huginnjs/shared";

import { gateway } from "#server";
import { env } from "#setup";

import { expressionEmbeds } from "./expressions";
import { dispatchToTopic } from "./gateway-utils";
import { sendPushNotification } from "./route-utils";

export async function dispatchMessage(options: {
   authorId: Snowflake;
   channelId: Snowflake;
   guildId?: Snowflake;
   type: MessageType;
   content?: string;
   mentions?: Snowflake[];
   messageReferenceId?: string;
   flags?: number;
}) {
   const message = await prisma.message.createOne(
      {
         authorId: options.authorId,
         channelId: options.channelId,
         type: options.type,
         content: options.content,
         mentions: options.mentions,
         messageReference: options.messageReferenceId
            ? { channelId: options.channelId, messageId: options.messageReferenceId, type: MessageReferenceType.DEFAULT }
            : undefined,
         flags: options.flags,
      },
      { select: selectAllMessage },
   );

   dispatchToTopic(options.channelId, "message_create", { ...(await filterMessage(message)), guildId: options.guildId });

   await sendAddMessagePushNotification(options.channelId, message);

   return message;
}

export async function dispatchCallMessage(options: { authorId: Snowflake; channelId: Snowflake }) {
   const message = await prisma.message.createOne(
      {
         authorId: options.authorId,
         channelId: options.channelId,
         type: MessageType.CALL,
         call: { participants: [options.authorId] },
      },
      { select: selectAllMessage },
   );

   dispatchToTopic(options.channelId, "message_create", await filterMessage(message));

   return message;
}

export function channelWithoutRecipient(channel: DirectChannel, recipientId: Snowflake) {
   return { ...channel, recipients: channel.recipients.filter((x) => x.id !== recipientId) };
}

export function dispatchChannel(
   channel: DirectChannel,
   topic: keyof Pick<GatewayWebsocketEvents, "channel_create" | "channel_update" | "channel_delete">,
   userId: Snowflake,
) {
   dispatchToTopic(userId, topic, channelWithoutRecipient(channel, userId));
}

type MessageToFilter = Omit<MessagePayload<{ select: typeof selectAllMessage }>, "messageReference"> & {
   messageReference:
      | (Pick<NonNullable<MessagePayload<{ select: typeof selectAllMessage }>["messageReference"]>, "type" | "messageId" | "channelId"> & {
           message?: MessageToFilter | null;
        })
      | null;
};

export async function filterMessage(message: MessageToFilter, options?: { receiverId?: Snowflake }): Promise<APIMessage> {
   const signedAttachments = message.attachments.map(signAttachment);
   const content = message.content;
   const embeds = [
      ...message.embeds.map(({ providerName, providerUrl, author, footer, ...embed }) => ({
         ...embed,
         timestamp: embed.timestamp?.toISOString(),
         provider: providerName || providerUrl ? { name: providerName ?? undefined, url: providerUrl ?? undefined } : undefined,
         author: author ? { name: author.name, url: author.url ?? undefined, iconUrl: author.iconUrl ?? undefined } : undefined,
         footer: footer ? { text: footer.text, url: footer.iconUrl ?? undefined } : undefined,
      })),
      ...(await expressionEmbeds("gifs", (message.gifs ?? []) as APIExpressionReference[])),
      ...(await expressionEmbeds("stickers", (message.stickers ?? []) as APIExpressionReference[])),
   ];

   const reactions: APIReaction[] = [];
   if (message.reactionAggregates && message.reactionAggregates.length > 0 && options?.receiverId) {
      const meMap = Object.assign(
         {},
         ...(await Promise.all(
            message.reactionAggregates.map(async (reaction) => ({
               [reaction.emojiKey]: await prisma.reaction.hasUserReacted({
                  channelId: message.channelId,
                  messageId: message.id,
                  userId: options.receiverId!,
                  emojiKey: reaction.emojiKey,
               }),
            })),
         )),
      );

      for (const reaction of message.reactionAggregates) {
         const emoji = decodeEmojiKey(reaction.emojiKey);
         if (!emoji) {
            logger.warn({ emojiKey: reaction.emojiKey }, "failed to decode emoji key");
            continue;
         }

         reactions.push({
            emoji,
            me: meMap[reaction.emojiKey] ?? false,
            count: reaction.count,
         });
      }
   }

   return {
      ...omit(message, ["call", "messageReference", "reactionAggregates"]),
      ...(message.call !== null && {
         call: {
            endedTimestamp: message.call.endedTimestamp,
            participants: message.call.participants.map((x) => x.id),
         } as APIMessageCall,
      }),
      ...(message.messageReference !== null && {
         messageReference: omit(message.messageReference, ["message"]) as APIMessageReference,
      }),
      ...(message.messageReference?.message !== undefined && {
         referencedMessage: !message.messageReference.message ? null : await filterMessage(message.messageReference.message, options),
      }),
      ...(reactions.length > 0 && { reactions }),
      content,
      embeds: nullToUndefined(embeds),
      gifs: (message.gifs ?? []) as APIExpressionReference[],
      stickers: (message.stickers ?? []) as APIExpressionReference[],
      attachments: nullToUndefined(signedAttachments),
   };
}

export function filterChannel<T extends ChannelPayload<{ select: typeof selectChannelDefaults }>>(channel: T) {
   if (channel.type === ChannelType.DM) {
      return pick(channel, ["id", "lastMessageId", "recipients", "type"]);
   }

   if (channel.type === ChannelType.GROUP_DM) {
      return pick(channel, ["id", "icon", "name", "lastMessageId", "recipients", "type", "ownerId"]);
   }

   return channel;
}

export function filterGuild(guild: GuildPayload<{ select: typeof selectGuildDefaults }>): APIGuild {
   return {
      id: guild.id,
      name: guild.name,
      ownerId: guild.ownerId,
      description: guild.description,
      icon: guild.icon,
      banner: guild.banner,
      roles: guild.roles,
   };
}

export function filterGuildMember(member: BigIntToString<Prisma.GuildMemberGetPayload<{ select: typeof selectGuildMember }>>): APIGuildMember {
   return {
      user: member.user,
      joinedAt: member.joinedAt.toISOString(),
      nick: member.nick,
      timedOutUntil: member.timedOutUntil?.toISOString() ?? null,
      roles: member.roles.map(({ roleId }) => roleId),
   };
}

export function filterGuildBan(ban: BigIntToString<Prisma.GuildBanGetPayload<{}>>): APIGuildBan {
   return {
      guildId: ban.guildId,
      userId: ban.userId,
      bannedBy: ban.bannedBy,
      reason: ban.reason,
      createdAt: ban.createdAt.toISOString(),
   };
}

export function filterGuildChannel(channel: ChannelPayload<{ select: typeof selectGuildChannel }>): APIGuildChannel {
   if (channel.guildId === null || channel.name === null) {
      throw new Error("Guild channels must have a guild and a name");
   }

   const permissionOverwrites: APIPermissionOverwrite[] = channel.permissionOverwrites.map((x) => ({
      type: x.roleId ? PermissionOverwriteType.ROLE : PermissionOverwriteType.MEMBER,
      allow: x.allow,
      deny: x.deny,
      id: (x.roleId ?? x.userId)!,
   }));

   const base = {
      id: channel.id,
      guildId: channel.guildId,
      name: channel.name,
      topic: channel.topic,
      position: channel.position,
      permissionOverwrites,
   };

   if (channel.type === ChannelType.GUILD_CATEGORY) {
      return { ...base, type: ChannelType.GUILD_CATEGORY };
   }

   if (channel.type === ChannelType.GUILD_VOICE) {
      return { ...base, type: ChannelType.GUILD_VOICE, parentId: channel.parentId };
   }

   return {
      ...base,
      type: ChannelType.GUILD_TEXT,
      parentId: channel.parentId,
      lastMessageId: channel.lastMessageId,
   };
}

export function filterInvite(invite: InvitePayload<{ select: typeof selectInviteDefaults }>): APIInvite {
   if (invite.channel.type === ChannelType.GUILD_TEXT && !invite.channel.name) {
      throw new Error("Guild text channels must have a name");
   }

   const baseChannel = { id: invite.channel.id, name: invite.channel.name };

   return {
      type: invite.type,
      code: invite.code,
      guild: { ...invite.guild, id: invite.guild.id },
      channel:
         invite.channel.type === ChannelType.GROUP_DM
            ? { ...baseChannel, icon: invite.channel.icon, type: ChannelType.GROUP_DM, recipients: invite.channel.recipients }
            : { id: invite.channel.id, name: invite.channel.name!, type: ChannelType.GUILD_TEXT },
      inviter: { ...invite.inviter, id: invite.inviter.id },
      expiresAt: invite.expiresAt.toISOString(),
   };
}

export function filterKnownGame<T extends KnownGamePayload<{ select: typeof selectKnownGame }>>(knownGame: T) {
   return pick(knownGame, ["id", "igdbId", "canonicalName", "aliases", "createdAt", "updatedAt"]);
}

export function filterApplicationMatcher<T extends ApplicationMatcherPayload<{ select: typeof selectApplicationMatcher }>>(matcher: T) {
   return {
      ...pick(matcher, [
         "id",
         "knownGameId",
         "iconHash",
         "exeNames",
         "windowTitles",
         "platform",
         "status",
         "verificationMethod",
         "commandLinePatterns",
         "createdAt",
         "updatedAt",
      ]),
      ...(matcher.contributorId !== null && {
         contributorId: String(matcher.contributorId),
      }),
   };
}

export function filterContribution<T extends ContributionPayload<{ select: typeof selectContribution }>>(contribution: T): APIContribution | null {
   if (contribution.contributorId === null) return null;

   return {
      ...pick(contribution, [
         "id",
         "knownGameId",
         "applicationMatcherId",
         "windowTitle",
         "cleanedWindowTitle",
         "exePath",
         "commandLine",
         "platform",
         "iconHash",
         "createdAt",
         "status",
      ]),
      contributorId: String(contribution.contributorId),
   };
}

export function signAttachment<A extends { url: string }>(attachment: A): A {
   return { ...attachment, url: signCdnPath(attachment.url, env.CDN_HMAC_SECRET) };
}

type PushRecipient = { id: Snowflake; tokens?: string[]; onlineOnly?: boolean };

async function guildPushRecipients(guildId: Snowflake, message: MessagePayload<{ select: typeof selectAllMessage }>, onlineOnly = false) {
   if (!message.mentionEveryone && !message.mentionRoles.length && !message.mentions.length) return [];

   return prisma.guild.getChannelMentionTokens(guildId, message.channelId, {
      everyone: message.mentionEveryone && !onlineOnly,
      onlineIds: onlineOnly ? gateway.presenceManager.getOnlineGuildMemberIds(guildId) : [],
      userIds: message.mentions.map((user) => user.id),
      roleIds: message.mentionRoles,
   });
}

export async function sendAddMessagePushNotification(
   channelId: Snowflake,
   message: MessagePayload<{ select: typeof selectAllMessage }>,
   options?: { onlineOnly: boolean; roles: Pick<APIRole, "id" | "name">[] },
) {
   if (process.env.TEST) return;

   return analytics.startActiveSpan("sendMessagePushNotification", async (span) => {
      try {
         span.setAttributes({
            "params.channel.id": channelId,
            "params.message.id": message.id,
            "message.author.id": message.author.id,
            "message.content_length": message.content.length,
         });

         const channel = await prisma.channel.getById(channelId, { select: { name: true, type: true, icon: true, id: true, guildId: true } });
         const direct = channel.guildId ? [] : await prisma.channel.getRecipients(channelId);
         const recipients: PushRecipient[] = channel.guildId ? await guildPushRecipients(channel.guildId, message, options?.onlineOnly) : direct;
         if (!recipients.length) return;

         const username = message.author.displayName ?? message.author.username;
         const content = getMessageSummary(message, options?.roles);

         span.setAttributes({
            "channel.type": channel.type,
            "recipients.count": recipients.length,
         });

         const channelName =
            channel.type === ChannelType.GROUP_DM ? (channel.name ?? direct.map((r) => r.displayName ?? r.username).join(", ")) : (channel.name ?? username);

         const timestamp = message.timestamp.getTime();
         const authorIconUrl = message.author.avatar ? `/avatars/${message.author.id}/${message.author.avatar}.webp` : undefined;
         const channelIconUrl = channel.icon ? `/channel-icons/${channel.id}/${channel.icon}.webp` : undefined;

         span.setAttributes({
            "notification.body": message.content,
            "notification.author_icon_url": authorIconUrl ?? "null",
            "notification.channel_icon_url": channelIconUrl ?? "null",
            "notification.channel_name": channelName,
         });

         logger.debug(`sending push notification for message in channel ${channelId} for ${recipients.map((r) => r.id).join(", ")}`);

         await Promise.allSettled(
            recipients
               .filter((x) => x.id !== message.author.id)
               .map((user) =>
                  sendPushNotification(user.id, "add_message", {
                     tokens: user.tokens,
                     onlineOnly: user.onlineOnly,
                     data: {
                        guildId: channel.guildId,
                        content,
                        channelId,
                        messageId: message.id,
                        authorId: message.author.id,
                        timestamp,
                        username,
                        authorIconUrl,
                        channelIconUrl,
                        channelName,
                        channelType: channel.type,
                     },
                     notificationChannelId: "messages",
                  }),
               ),
         );
      } catch (e) {
         recordSpanError(e);
      } finally {
         span.end();
      }
   });
}

export function sendAckedMessagePushNotification(userId: Snowflake, channelId: Snowflake, messageId: Snowflake) {
   if (process.env.TEST) return;

   analytics.startActiveSpan("sendAckMessagePushNotification", async (span) => {
      try {
         span.setAttributes({
            "params.channel.id": channelId,
            "params.message.id": messageId,
         });

         sendPushNotification(userId, "ack_message", {
            data: {
               channelId,
               messageId,
            },
            notificationChannelId: "messages",
         });
      } catch (e) {
         recordSpanError(e);
      } finally {
         span.end();
      }
   });
}
