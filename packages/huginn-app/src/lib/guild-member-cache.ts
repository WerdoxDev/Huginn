import type { HuginnClient } from "@huginnjs/api";
import type { APIGuildMember, ResolvedGatewayReadyData, Snowflake } from "@huginnjs/shared";

import { clientStore, isAwaitingSupplemental } from "@stores/clientStoreState";

import { getUpdatedMembers } from "./channel-member-list";
import { getGuildMemberOptions, queryClient } from "./queries";
import { getGuildMember, updateUser } from "./query-utils";
import { convertToAppGuildMember } from "./utils";

export function initializeGuildMemberCache(client: HuginnClient) {
   const removedMembers = new Set<string>();
   const replacedGuilds = new Set<Snowflake>();

   function resetStartup() {
      removedMembers.clear();
      replacedGuilds.clear();
   }

   function seed(guilds: ResolvedGatewayReadyData["guilds"]) {
      resetStartup();
      clearMembers();
      for (const guild of guilds) {
         for (const member of guild.members) cacheMember(guild.id, member);
      }
   }

   function mergeSupplemental(guilds: ResolvedGatewayReadyData["guilds"]) {
      // Supplemental data fills gaps without undoing live edits or removals.
      for (const guild of guilds) {
         if (replacedGuilds.has(guild.id)) continue;

         for (const member of guild.members) {
            const id = member.user.id;
            if (removedMembers.has(`${guild.id}:${id}`) || getGuildMember(guild.id, id)) continue;

            cacheMember(guild.id, member);
         }
      }

      resetStartup();
   }

   function clearMembers(guildId?: Snowflake, userIds?: Snowflake[]) {
      if (userIds?.length === 0) return;
      if (userIds && isAwaitingSupplemental()) {
         for (const id of userIds) removedMembers.add(`${guildId}:${id}`);
      }

      const cache = queryClient.getQueryCache();
      const queryKey = guildId ? ["guild-member", guildId] : ["guild-member"];
      const ids = userIds && new Set(userIds);
      for (const query of cache.findAll({ queryKey })) {
         if (ids && !ids.has(query.queryKey[2] as Snowflake)) continue;

         // Keep mounted observers attached so they receive the next gateway update.
         if (query.getObserversCount()) query.reset();
         else cache.remove(query);
      }
   }

   function cacheMember(guildId: Snowflake, member: APIGuildMember) {
      queryClient.setQueryData(getGuildMemberOptions(guildId, member.user.id).queryKey, convertToAppGuildMember(member));
   }

   function mergeMembers(guildId: Snowflake, updates: APIGuildMember[]) {
      if (clientStore.getState().client !== client) return;

      for (const member of updates) {
         updateUser(member.user);
         cacheMember(guildId, member);
      }
   }

   const unlisteners = [
      client.gateway.listen("guild_member_update", ({ guildId, member }) => mergeMembers(guildId, [member])),
      client.gateway.listen("guild_members_chunk", ({ guildId, members, notFound = [] }) => {
         if (clientStore.getState().client !== client) return;

         mergeMembers(guildId, members);
         clearMembers(guildId, notFound);
      }),
      client.gateway.listen("guild_member_list_update", (data) => {
         mergeMembers(data.guildId, getUpdatedMembers(data));
      }),
      client.gateway.listen("guild_create", ({ id, members }) => {
         if (clientStore.getState().client !== client) return;
         if (isAwaitingSupplemental()) replacedGuilds.add(id);

         clearMembers(id);
         mergeMembers(id, members);
      }),
      client.gateway.listen("guild_delete", ({ id }) => {
         if (clientStore.getState().client !== client) return;
         if (isAwaitingSupplemental()) replacedGuilds.add(id);

         clearMembers(id);
      }),
      client.gateway.listen("guild_members_remove", ({ guildId, userId }) => {
         if (clientStore.getState().client !== client) return;

         clearMembers(guildId, [userId]);
      }),
   ];

   function dispose() {
      for (const unlisten of unlisteners) unlisten();
   }

   return { seed, mergeSupplemental, resetStartup, dispose };
}
