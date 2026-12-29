import type { HuginnClient } from "@huginnjs/api";

import {
   type APIGetInviteResult,
   type APIMessage,
   type APIPostChannelSearchJSONBody,
   type APIPatchUserSettingsJSONBody,
   type ImageSize,
   isGuildInviteCode,
   resolveImage,
   Routes,
   type Snowflake,
   MessageType,
} from "@huginnjs/shared";
import { clientStore } from "@stores/clientStoreState";
import { experimental_createQueryPersister } from "@tanstack/query-persist-client-core";
import { infiniteQueryOptions, QueryClient, queryOptions } from "@tanstack/react-query";

import type { AppGuild } from "@/types";

import { broadcastQueryClient } from "./broadcast-query-client";
import { BroadcastStorage } from "./broadcast-storage";
import { Gallery } from "./capacitor/gallery-plugin";
import { getHostId, isChildWindow } from "./child-window";
import { defineMutation, defineQuery } from "./query-bridge";
import { getMessageChannel, seedGuildRoles, updateGuild, updateUser } from "./query-utils";
import { convertToAppDirectChannel, convertToAppGuild, convertToAppGuildMember, convertToAppMessage, convertToAppRelationship, convertToAppUser, convertToAppUserProfile } from "./utils";

const hostId = getHostId();
const storage = new BroadcastStorage(`huginn-query-storage:${hostId}`);

if (isChildWindow()) {
   await storage.ready;
}

export const persister = experimental_createQueryPersister({
   storage: storage,
});

export const queryClient = new QueryClient({
   defaultOptions: {
      queries: {
         refetchOnReconnect: false,
         refetchOnWindowFocus: false,
         refetchOnMount: false,
         staleTime: 60000,
         persister: persister.persisterFn,
      },
   },
});

// Keep gateway-updated session lists in memory while their screens are unmounted.
// Their query data is cleared when returning to the unauthenticated start route.
queryClient.setQueryDefaults(["relationships"], { gcTime: Infinity });
queryClient.setQueryDefaults(["channels", "@me"], { gcTime: Infinity });
queryClient.setQueryDefaults(["guilds", "@me"], { gcTime: Infinity });
queryClient.setQueryDefaults(["guild-roles"], { gcTime: Infinity, persister: undefined });
queryClient.setQueryDefaults(["guild-member"], { gcTime: Infinity });
queryClient.setQueryDefaults(["application-contributions", "@me"], { gcTime: Infinity });

const stopBroadcast = broadcastQueryClient({
   queryClient,
   broadcastChannel: `tanstack-query:${hostId}`,
});

if (import.meta.hot) {
   import.meta.hot.dispose(() => {
      stopBroadcast?.();
   });
}

function getClient() {
   return clientStore.getState().client!;
}

export function getInitialChannels() {
   return clientStore.getState().readyData?.privateChannels.map((x) => convertToAppDirectChannel(x));
}

export function getInitialGuilds() {
   return clientStore.getState().readyData?.guilds.map((guild) => convertToAppGuild(guild));
}

export function getInitialRelationships() {
   return clientStore.getState().readyData?.relationships.map((x) => convertToAppRelationship(x));
}

export const getUserOptions = defineQuery(
   "user",
   (userId: Snowflake) => [userId],
   async (userId: Snowflake) => convertToAppUser(await getClient().users.get(userId)),
);

export const getUserProfileOptions = defineQuery(
   "user-profile",
   (userId: Snowflake) => [userId],
   async (userId: Snowflake) => convertToAppUserProfile(await getClient().users.getProfile(userId)),
);

// export function getUserProfileOptions(client: HuginnClient, userId: Snowflake) {
//    return ;
//    // return queryOptions({
//    //    queryKey: ["user-profile", userId],
//    //    queryFn: async () => convertToAppUserProfile(await client.users.getProfile(userId)),
//    // });
// }

export const getChannelsOptions = defineQuery(
   "channels",
   (guildId: Snowflake) => [guildId],
   async (_guildId: Snowflake) => (await getClient().channels.getAll()).map((x) => convertToAppDirectChannel(x)),
   { initialData: () => getInitialChannels() },
);

export function getInvitePreviewOptions(api: string | undefined, code: string) {
   return queryOptions({
      queryKey: ["invite-preview", api, code],
      async queryFn({ signal }): Promise<APIGetInviteResult | null> {
         const response = await fetch(`${api}${Routes.invite(code)}`, { credentials: "omit", signal });
         if (response.status === 403 || response.status === 404) return null;
         if (!response.ok) throw new Error("Could not load invite");
         return response.json();
      },
      enabled: !!api && isGuildInviteCode(code),
      persister: undefined,
      retry: false,
      refetchOnMount: true,
   });
}

export const getGuildsOptions = defineQuery(
   "guilds",
   () => ["@me"],
   async () => {
      const guilds = await getClient().guilds.getAll();
      const current = queryClient.getQueryData<AppGuild[]>(["guilds", "@me"]);
      const byId = new Map(current?.map((guild) => [guild.id, guild]));

      seedGuildRoles(queryClient, guilds);
      return guilds.map((guild) => convertToAppGuild(guild, byId.get(guild.id)));
   },
   { initialData: () => getInitialGuilds() },
);

export const getGuildRolesOptions = defineQuery(
   "guild-roles",
   (guildId: Snowflake) => [guildId],
   async (guildId: Snowflake) => {
      const queryKey = ["guild-roles", guildId];
      const state = queryClient.getQueryState(queryKey);
      const roles = await getClient().guilds.getRoles(guildId);

      // A gateway update can cancel the query while the REST request is still in flight.
      if (queryClient.getQueryState(queryKey) !== state) return roles;

      updateGuild(queryClient, guildId, (guild) => {
         guild.roleIds = roles.map((role) => role.id);
      });

      return roles;
   },
);

export const getGuildMemberOptions = defineQuery(
   "guild-member",
   (guildId: Snowflake, userId: Snowflake) => [guildId, userId],
   async (guildId: Snowflake, userId: Snowflake) => {
      const member = await getClient().guilds.getMember(guildId, userId);
      updateUser(member.user);
      return convertToAppGuildMember(member);
   },
);

export const getApplicationContributionsOptions = defineQuery(
   "application-contributions",
   () => ["@me"],
   async () => await getClient().applications.getContributions(),
);

export function loadChannelMessages(channelId: Snowflake) {
   const client = clientStore.getState().client;
   if (!client) return;

   return queryClient.ensureInfiniteQueryData(getMessagesOptions(queryClient, client, channelId));
}

export function getMessagesOptions(queryClient: QueryClient, client: HuginnClient, channelId: Snowflake, isEnabled = true) {
   return infiniteQueryOptions({
      queryKey: ["messages", channelId],
      initialPageParam: { before: "", after: "" },
      queryFn: async ({ pageParam }) => {
         const messages = await client.channels.getMessages(
            channelId,
            20,
            pageParam.before.toString() || undefined,
            pageParam.after.toString() || undefined,
         );

         for (const message of messages) {
            updateUser(message.author, queryClient);
            for (const mention of message.mentions) {
               updateUser(mention, queryClient);
            }
         }

         return messages.map((x) => convertToAppMessage(x, "fetch"));
      },
      getPreviousPageParam(first) {
         const earliestMessage = first[0];
         return earliestMessage && first.length >= 20 ? { before: earliestMessage.id, after: "" } : undefined;
      },
      getNextPageParam(last) {
         const targetChannel = getMessageChannel(channelId, queryClient);

         const latestMessage = last.at(-1);

         return !latestMessage?.isPreview && latestMessage && !last.some((message) => message.id === targetChannel?.lastMessageId)
            ? { before: "", after: latestMessage.id }
            : undefined;
      },
      maxPages: 4,
      retry: false,
      enabled: isEnabled,
   });
}

export function getPinnedMessagesOptions(client: HuginnClient, channelId: Snowflake, limit = 10) {
   return infiniteQueryOptions({
      queryKey: ["pinned-messages", channelId],
      queryFn: async ({ pageParam }) => {
         const pins = await client.channels.getPinnedMessages(channelId, limit, pageParam || undefined);
         return pins.map((pin) => ({
            ...pin,
            message: convertToAppMessage(pin.message, "fetch"),
         }));
      },
      initialPageParam: "",
      getNextPageParam: (lastPage) => {
         if (lastPage.length < limit) return undefined;
         return lastPage[lastPage.length - 1].message.id;
      },
   });
}

export function getMessageSearchOptions(client: HuginnClient | undefined, body: APIPostChannelSearchJSONBody | null) {
   return queryOptions({
      queryKey: ["message-search", body],
      enabled: !!client && !!body,
      retry: false,
      staleTime: 0,
      queryFn: async () => {
         if (!client || !body) throw new Error("Search is unavailable.");
         const messages = await client.channels.searchMessages({ ...body, types: [MessageType.DEFAULT, MessageType.REPLY] });
         function cacheUsers(message: APIMessage) {
            updateUser(message.author);
            for (const mention of message.mentions) updateUser(mention);
            if ("referencedMessage" in message && message.referencedMessage) cacheUsers(message.referencedMessage);
         }
         for (const message of messages) cacheUsers(message);
         return messages.map((message) => convertToAppMessage(message, "fetch"));
      },
   });
}

export function getRelationshipsOptions(client: HuginnClient) {
   return queryOptions({
      queryKey: ["relationships"],
      queryFn: async () => (await client.relationships.getAll()).map((x) => convertToAppRelationship(x)),
      initialData: () => getInitialRelationships(),
   });
}

export function getUserAvatarOptions(
   userId: Snowflake | undefined,
   avatarHash: string | null | undefined,
   cdnSize?: ImageSize,
   client?: HuginnClient,
) {
   return queryOptions({
      queryKey: ["avatar", userId, avatarHash],
      async queryFn() {
         if (!userId || !avatarHash || !client) {
            return null;
         }

         const data = await resolveImage(client.cdn.avatar(userId, avatarHash, { size: cdnSize }));
         return data ? data : null;
      },
   });
}

export function getUserBannerOptions(userId: Snowflake | undefined, bannerHash: string | null | undefined, client?: HuginnClient) {
   return queryOptions({
      queryKey: ["banner", userId, bannerHash],
      async queryFn() {
         if (!userId || !bannerHash || !client) {
            return null;
         }

         const data = await resolveImage(client.cdn.banner(userId, bannerHash));
         return data ? data : null;
      },
   });
}

export function getChannelIconOptions(
   channelId: Snowflake | undefined,
   iconHash: string | null | undefined,
   cdnSize?: ImageSize,
   client?: HuginnClient,
) {
   return queryOptions({
      queryKey: ["channel-icon", channelId, iconHash],
      async queryFn() {
         if (!channelId || !iconHash || !client) {
            return null;
         }

         const data = await resolveImage(client.cdn.channelIcon(channelId, iconHash, { size: cdnSize }));
         return data ? data : null;
      },
   });
}

export function getChangelogOptions(client: HuginnClient, version: string, since?: string) {
   return queryOptions({
      queryKey: ["changelog", version, since],
      queryFn: async () => await client.common.changelog(version, since),
   });
}

export function getMobileFilesOptions(limit: number) {
   return infiniteQueryOptions({
      queryKey: ["mobile-files"],
      queryFn: async ({ pageParam }) => {
         console.log("Fetching media with cursor", pageParam);
         const result = await Gallery.getMedia({ types: "all", after: pageParam, limit });
         if ("error" in result) {
            throw new Error(result.error);
         }

         return result;
      },

      initialPageParam: "0",
      getNextPageParam: (lastPage) => {
         if (lastPage.media.length < limit) return undefined;
         return lastPage.cursor.toString();
      },
   });
}

export function getGifCategoriesOptions(client: HuginnClient) {
   return queryOptions({
      queryKey: ["gif-categories"],
      queryFn: async () => await client.gifs.getCategories(),
   });
}

export function getTrendingGifsOptions(client: HuginnClient, limit = 25) {
   return infiniteQueryOptions({
      queryKey: ["trending-gifs"],
      queryFn: async ({ pageParam }) => await client.gifs.getTrending(limit, pageParam),
      initialPageParam: 1,
      getNextPageParam: (lastPage, _allPages, lastParams) => {
         if (lastPage.length < limit) return undefined;
         return lastParams + 1;
      },
   });
}

export function getSearchGifsOptions(client: HuginnClient, query: string, limit = 25) {
   return infiniteQueryOptions({
      queryKey: ["search-gifs", query],
      queryFn: async ({ pageParam }) => await client.gifs.search(query, limit, pageParam),
      initialPageParam: 1,
      getNextPageParam: (lastPage, _allPages, lastParams) => {
         if (lastPage.length < limit) return undefined;
         return lastParams + 1;
      },
   });
}

export const editSettingsOptions = defineMutation("edit-settings", async (settings: APIPatchUserSettingsJSONBody) =>
   getClient().users.editSettings(settings),
);

export function getAuthMethodsOptions(client: HuginnClient, isEnabled = true) {
   return queryOptions({
      queryKey: ["auth-methods"],
      queryFn: () => client!.users.getAuthMethods(),
      enabled: isEnabled,
      staleTime: 5 * 60 * 1000,
      refetchOnMount: true,
   });
}
export function getDevicesOptions(client: HuginnClient, isEnabled = true) {
   return queryOptions({
      queryKey: ["devices"],
      queryFn: () => client!.users.getDevices(),
      enabled: isEnabled,
      staleTime: 5 * 60 * 1000,
      refetchOnMount: true,
      retry: false,
   });
}
