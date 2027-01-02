import type { InfiniteData, QueryClient } from "@tanstack/react-query";

import {
   type APIGuild,
   type APIRole,
   ChannelType,
   MessageFlags,
   MessageType,
   omit,
   snowflake,
   WorkerID,
   type PresenceUser,
   type Snowflake,
} from "@huginnjs/shared";
import { clientStore } from "@stores/clientStoreState";
import { produce } from "immer";

import type { AppAttachment, AppDirectChannel, AppGuild, AppGuildMember, AppMessageChannel, AppMessage, AppUser } from "@/types";

import { queryClient as client, getGuildMemberOptions, getGuildRolesOptions, getGuildsOptions, persister } from "@/lib/queries";

import { canViewGuildChannel } from "./guild-permissions";
import { convertToAppUser } from "./utils";

// Retain only fields supplied during startup. The cached AppUser can also contain
// older fields and a display name derived from a previous username.
const userUpdateTrackers = new Set<Map<Snowflake, PresenceUser>>();

export function trackUserUpdates() {
   const updates = new Map<Snowflake, PresenceUser>();
   userUpdateTrackers.add(updates);

   return { updates, stop: () => userUpdateTrackers.delete(updates) };
}

export function updateUser(user: PresenceUser, queryClient = client) {
   if (queryClient === client) {
      for (const updates of userUpdateTrackers) updates.set(user.id, { ...updates.get(user.id), ...user });
   }

   queryClient.setQueryData<AppUser>(["user", user.id], (old) => (old ? convertToAppUser({ ...old, ...user }) : convertToAppUser(user)));
   persister.persistQueryByKey(["user", user.id], queryClient);
}

function resolveReplyReference(updatedMessage: AppMessage) {
   if (!updatedMessage.isPreview && updatedMessage.type === MessageType.REPLY) {
      return omit(updatedMessage, ["referencedMessage"]);
   }

   return updatedMessage;
}

function updateMessageInPages<T>(
   options: {
      pages: T[][];
      getMessage: (item: T) => AppMessage;
      setMessage: (page: T[], index: number, message: AppMessage) => void;
      targetMessageId: Snowflake;
      updater: (old: AppMessage) => AppMessage;
   },
   // updatedMessage: AppMessage,
) {
   let found = false;

   for (const page of options.pages) {
      for (let i = 0; i < page.length; i++) {
         const item = page[i];
         const message = options.getMessage(item);

         if (message.id === options.targetMessageId) {
            found = true;
            options.setMessage(page, i, options.updater(message));
         }

         if (!message.isPreview && message.type === MessageType.REPLY && message.referencedMessage?.id === options.targetMessageId) {
            const resolvedReference = resolveReplyReference(options.updater(message.referencedMessage));
            message.referencedMessage = resolvedReference;
         }
      }
   }

   return found;
}

export function getUser(userId: Snowflake, queryClient = client) {
   return queryClient.getQueryData<AppUser>(["user", userId]);
}

export function getUsers(userIds: Snowflake[], queryClient = client) {
   return queryClient
      .getQueriesData<AppUser>({ queryKey: ["user"] })
      .map(([_, data]) => data)
      .filter((user): user is AppUser => !!user && userIds.includes(user.id));
}

export function getChannels(guildId = "@me", queryClient = client) {
   const channels = queryClient.getQueryData<AppDirectChannel[]>(["channels", guildId]);
   return channels;
}

export function getGroupChannelName(channel: AppDirectChannel, queryClient = client) {
   const recipients = getUsers(channel.recipientIds, queryClient);

   return recipients.map((x) => x.displayName).join(", ");
}

export function getChannelComputedName(channel: AppDirectChannel, recipientIds: Snowflake[], queryClient = client) {
   const groupName = getGroupChannelName(channel, queryClient);

   return channel.originalName === undefined ? channel.name : channel.originalName === null ? groupName : channel.originalName;
}

export function findChannel(channels: AppDirectChannel[] | undefined, channelId: Snowflake | undefined) {
   return channels?.find((x) => x.id === channelId);
}

export function updateGuild(queryClient: QueryClient, guildId: Snowflake, update: (guild: AppGuild) => void) {
   queryClient.setQueryData<AppGuild[]>(getGuildsOptions().queryKey, (current) => {
      const next = produce(current, (guilds) => {
         const guild = guilds?.find((item) => item.id === guildId);
         if (guild) update(guild);
      });

      // Avoid broadcasting the entire guild list for a role edit that leaves its IDs unchanged.
      return next === current ? undefined : next;
   });
}

export function seedGuildRoles(queryClient: QueryClient, guilds: APIGuild[]) {
   const guildIds = new Set(guilds.map((guild) => guild.id));
   queryClient.removeQueries({ queryKey: ["guild-roles"], predicate: (query) => !guildIds.has(query.queryKey[1] as Snowflake) });

   for (const guild of guilds) cacheGuildRoles(queryClient, guild.id, guild.roles);
}

export function cacheGuildRoles(queryClient: QueryClient, guildId: Snowflake, roles: APIRole[]) {
   const { queryKey } = getGuildRolesOptions(guildId);
   const state = queryClient.getQueryState(queryKey);
   if (state && state.fetchStatus !== "idle") void queryClient.cancelQueries({ queryKey });

   queryClient.setQueryData(queryKey, roles);
}

export function getGuildRoles(guildId: Snowflake, queryClient = client) {
   return queryClient.getQueryData<APIRole[]>(getGuildRolesOptions(guildId).queryKey);
}

export function updateGuildRoles(queryClient: QueryClient, guildId: Snowflake, update: (roles: APIRole[]) => void) {
   const roles = getGuildRoles(guildId, queryClient);

   // A single role event cannot populate a missing list. Restart any pending fallback fetch.
   if (!roles) {
      void queryClient.resetQueries({ queryKey: getGuildRolesOptions(guildId).queryKey });
      return;
   }

   cacheGuildRoles(queryClient, guildId, produce(roles, update));
}

export function getGuildMember(guildId: Snowflake, userId: Snowflake, queryClient = client) {
   return queryClient.getQueryData<AppGuildMember>(getGuildMemberOptions(guildId, userId).queryKey);
}

export function findVisibleGuildChannel(guild: AppGuild, channelId: Snowflake, roles: APIRole[] | undefined, member?: AppGuildMember) {
   const channel = guild.channels?.find((item) => item.id === channelId);
   if (channel && channel.type !== ChannelType.GUILD_CATEGORY && canViewGuildChannel(guild, roles, channel, member)) return channel;
}

export function findGuildChannel(guilds: AppGuild[] | undefined, channelId: Snowflake, guildId?: Snowflake, queryClient = client) {
   const userId = clientStore.getState().readyData?.user.id;
   for (const guild of guilds ?? []) {
      if (guildId && guild.id !== guildId) continue;

      const member = userId ? getGuildMember(guild.id, userId, queryClient) : undefined;
      const roles = getGuildRoles(guild.id, queryClient);
      const channel = findVisibleGuildChannel(guild, channelId, roles, member);
      if (channel) return channel;
   }
}

function findGuildTextChannel(guilds: AppGuild[] | undefined, channelId: Snowflake, guildId?: Snowflake, queryClient = client) {
   const channel = findGuildChannel(guilds, channelId, guildId, queryClient);
   if (channel?.type === ChannelType.GUILD_TEXT) return channel;
}

export function getMessageChannel(channelId: Snowflake, queryClient = client) {
   return (
      findChannel(getChannels("@me", queryClient), channelId) ??
      findGuildTextChannel(queryClient.getQueryData<AppGuild[]>(getGuildsOptions().queryKey), channelId, undefined, queryClient)
   );
}

export function getChannelRecipients(channelId: Snowflake, queryClient = client) {
   const channel = findChannel(getChannels("@me", queryClient), channelId);
   const recipients = getUsers(channel?.recipientIds ?? [], queryClient);

   return recipients ?? [];
}

export function updateChannelLastMessageId(
   channelId: Snowflake,
   messageId: Snowflake,
   queryClient = client,
   options?: { allowLower?: boolean; guildId?: Snowflake },
) {
   if (options?.guildId) {
      queryClient.setQueryData<AppGuild[]>(
         getGuildsOptions().queryKey,
         produce((guilds: AppGuild[] | undefined) => {
            const channel = findGuildTextChannel(guilds, channelId, options.guildId, queryClient);
            if (channel && (options.allowLower || !channel.lastMessageId || BigInt(channel.lastMessageId) < BigInt(messageId))) {
               channel.lastMessageId = messageId;
            }
         }),
      );
      return;
   }

   queryClient.setQueryData<AppDirectChannel[]>(["channels", "@me"], (data) => {
      if (!data) return undefined;

      const channelIndex = data.findIndex((x) => x.id === channelId);
      if (channelIndex === -1) return data;

      const channel = data[channelIndex];
      const isNewer = !channel.lastMessageId || BigInt(channel.lastMessageId) < BigInt(messageId);

      if (!isNewer && !options?.allowLower) {
         return data;
      }

      const updatedChannel = { ...channel, lastMessageId: messageId };

      if (isNewer) {
         return [updatedChannel, ...data.filter((x) => x.id !== channelId)];
      }

      return data.map((x) => (x.id === channelId ? updatedChannel : x));
   });
}

export function getCurrentPageMessages(channelId: Snowflake, queryClient = client) {
   const messages = queryClient.getQueryData<InfiniteData<AppMessage[], { before: string; after: string }>>(["messages", channelId]);
   return messages?.pages.flat();
}

export function getMessage(channelId: Snowflake, messageId?: Snowflake, queryClient = client) {
   const messages = queryClient.getQueryData<InfiniteData<AppMessage>>(["messages", channelId]);
   return messages?.pages.flatMap((x) => x).find((x) => x.id === messageId);
}

// export function appendAppMessage(
//    queryClient: QueryClient,
//    channelId: Snowflake,
//    previewMessage: AppMessage,
//    getTargetChannel: (id: Snowflake) => AppDirectChannel | undefined,
// ) {
//    const targetChannel = getTargetChannel(channelId);

//    queryClient.setQueryData<InfiniteData<AppMessage[], { before: string; after: string }>>(["messages", channelId], (old) => {
//       if (!old) return old;

//       const lastPageIndex = old.pages.length - 1;
//       const lastPage = old.pages[lastPageIndex];
//       const lastParams = old.pageParams[old.pageParams.length - 1];

//       const isAtLiveEnd = !lastParams.before && (!lastParams.after || lastPage.some((x) => x.id === targetChannel?.lastMessageId));

//       if (!isAtLiveEnd) return old;

//       return {
//          ...old,
//          pages: old.pages.toSpliced(lastPageIndex, 1, [...lastPage, previewMessage]),
//       };
//    });
// }

export function appendAppMessage(
   queryClient: QueryClient,
   channelId: Snowflake,
   message: AppMessage,
   targetChannel?: AppMessageChannel,
   currentChannel?: AppMessageChannel,
) {
   let inLoadedQueryPage = false;
   let inVisibleQueryPage = false;

   queryClient.setQueryData<InfiniteData<AppMessage[], { before: string; after: string }>>(
      ["messages", channelId],
      produce((draft) => {
         if (!draft) return;

         const lastPage = draft.pages[draft.pages.length - 1];
         const lastParams = draft.pageParams[draft.pageParams.length - 1];

         // See if the message can be appended to the current page
         // Shouldn't have before and either no after or the last page contains the last message in the channel
         if (!lastParams.before && (!lastParams.after || lastPage.some((x) => x.id === targetChannel?.lastMessageId))) {
            inLoadedQueryPage = true;
            if (targetChannel?.id === currentChannel?.id) {
               inVisibleQueryPage = true;
            }

            // Filter out messages with matching nonce and add the new message (In order to remove preview messages)
            const lastPageIndex = draft.pages.length - 1;
            draft.pages[lastPageIndex] = lastPage.filter((x) => !x.nonce || x.nonce !== message.nonce);
            draft.pages[lastPageIndex].push(message);
         }
      }),
   );

   return { inLoadedQueryPage, inVisibleQueryPage };
}

type UpdateAppMessageOptions = {
   channelId: Snowflake;
   messageId: Snowflake;
   targetChannel?: AppMessageChannel;
   currentChannel?: AppMessageChannel;
} & ({ message: AppMessage; patch?: never } | { patch: Partial<AppMessage>; message?: never });

export function updateAppMessage(queryClient: QueryClient, options: UpdateAppMessageOptions) {
   let inLoadedQueryPage = false;
   let inVisibleQueryPage = options.targetChannel?.id === options.currentChannel?.id;
   // let updatedMessage: AppMessage | undefined;

   const applyUpdate = (message: AppMessage): AppMessage => {
      if (options.message) {
         return options.message;
      }

      return { ...message, ...options.patch } as AppMessage;
   };

   queryClient.setQueryData<InfiniteData<AppMessage[]>>(
      ["messages", options.channelId],
      produce((draft) => {
         if (!draft) return;

         inLoadedQueryPage = updateMessageInPages({
            pages: draft.pages,
            getMessage: (item) => item,
            setMessage: (page, index, message) => {
               page[index] = message;
            },
            targetMessageId: options.messageId,
            updater: applyUpdate,
         });
      }),
   );

   queryClient.setQueryData<InfiniteData<Array<{ message: AppMessage; pinnedAt: string | Date }>>>(
      ["pinned-messages", options.channelId],
      produce((draft) => {
         if (!draft) return;

         // let updatedPinnedMessage: AppMessage | undefined;

         const found = updateMessageInPages({
            pages: draft.pages,
            getMessage: (pin) => pin.message,
            setMessage: (page, index, next) => {
               page[index].message = next;
            },
            targetMessageId: options.messageId,
            updater: applyUpdate,
         });

         if (options.patch || options.message.isPreview) return;

         // Message is pinned and not added to pins
         if (options.message.pinned && !found) {
            const newPin = { pinnedAt: new Date().toISOString(), message: options.message };
            draft.pages[0].unshift(newPin);
         }
         // Message is unpinned and still in pins
         else if (options.message.pinned === false && found) {
            draft.pages = draft.pages.map((page) => page.filter((pin) => pin.message.id !== options.messageId));
         }
      }),
   );

   return { inLoadedQueryPage, inVisibleQueryPage };
}

export function deleteAppMessage(queryClient: QueryClient, channelId: Snowflake, messageId: Snowflake) {
   queryClient.setQueryData<InfiniteData<AppMessage[], { before: string; after: string }>>(
      ["messages", channelId],
      produce((draft) => {
         if (!draft) return;

         for (const page of draft.pages) {
            for (const message of page) {
               if (!message.isPreview && message.type === MessageType.REPLY && message.referencedMessage?.id === messageId) {
                  message.referencedMessage = null;
               }
            }
         }

         draft.pages = draft.pages.map((page) => page.filter((message) => message.id !== messageId));
      }),
   );
}

export function createPreviewMessage(
   queryClient: QueryClient,
   data: {
      content: string;
      channelId: Snowflake;
      authorId: Snowflake;
      nonce: Snowflake;
      flags?: MessageFlags;
      attachments?: AppAttachment[];
      replyTarget?: AppMessage;
   },
) {
   // The original message may have left the loaded pages while the draft was inactive.
   const referencedMessage = data.replyTarget ? getMessage(data.channelId, data.replyTarget.id, queryClient) ?? data.replyTarget : undefined;

   const previewMessage: AppMessage = {
      isPreview: true,
      id: snowflake.generateString(WorkerID.APP),
      timestamp: new Date().toISOString(),
      content: data.content,
      channelId: data.channelId,
      authorId: data.authorId,
      nonce: data.nonce,
      flags: data.flags,
      attachments: data.attachments,
      referencedMessage: referencedMessage,
   };

   return previewMessage;
}
