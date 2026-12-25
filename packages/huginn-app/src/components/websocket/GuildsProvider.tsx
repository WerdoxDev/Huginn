import type {
   GatewayChannelCreateData,
   GatewayGuildRoleCreateData,
   GatewayGuildCreateData,
   GatewayGuildDeleteData,
   GatewayGuildUpdateData,
} from "@huginnjs/shared";

import { getGuildsOptions } from "@lib/queries";
import { convertToAppGuild } from "@lib/utils";
import { useClient } from "@stores/clientStore";
import { useQueryClient } from "@tanstack/react-query";
import { produce } from "immer";
import { type ReactNode, useEffect } from "react";

import type { AppGuild } from "@/types";

export default function GuildsProvider(props: { children?: ReactNode }) {
   const client = useClient();
   const queryClient = useQueryClient();
   const { queryKey } = getGuildsOptions();

   function onGuildCreated(data: GatewayGuildCreateData) {
      const guild = convertToAppGuild(data);
      queryClient.setQueryData<AppGuild[]>(queryKey, (current = []) => {
         if (current.some((item) => item.id === guild.id)) {
            return current.map((item) => (item.id === guild.id ? guild : item));
         }

         return [guild, ...current];
      });
   }

   function onGuildUpdated(guild: GatewayGuildUpdateData) {
      queryClient.setQueryData<AppGuild[]>(queryKey, (current) =>
         current?.map((item) => (item.id === guild.id ? convertToAppGuild(guild, item) : item)),
      );
   }

   function onGuildDeleted(guild: GatewayGuildDeleteData) {
      queryClient.setQueryData<AppGuild[]>(queryKey, (current) => current?.filter((item) => item.id !== guild.id));
   }

   function updateGuild(guildId: string, update: (guild: AppGuild) => void) {
      queryClient.setQueryData<AppGuild[]>(
         queryKey,
         produce((guilds: AppGuild[] | undefined) => {
            const guild = guilds?.find((item) => item.id === guildId);
            if (guild) update(guild);
         }),
      );
   }

   function onChannelChanged(channel: GatewayChannelCreateData) {
      if (!("guildId" in channel)) return;

      updateGuild(channel.guildId, (guild) => {
         const channels = (guild.channels ??= []);
         const index = channels.findIndex((item) => item.id === channel.id);
         if (index === -1) channels.push(channel);
         else channels[index] = channel;
      });
   }

   function onRoleChanged(data: GatewayGuildRoleCreateData) {
      updateGuild(data.guildId, (guild) => {
         const index = guild.roles.findIndex((role) => role.id === data.role.id);
         if (index === -1) guild.roles.push(data.role);
         else guild.roles[index] = data.role;
      });
   }

   useEffect(() => {
      if (!client) return;

      const unlisteners = [
         client.gateway.listen("guild_create", onGuildCreated),
         client.gateway.listen("guild_update", onGuildUpdated),
         client.gateway.listen("guild_delete", onGuildDeleted),
         client.gateway.listen("channel_create", onChannelChanged),
         client.gateway.listen("channel_update", onChannelChanged),
         client.gateway.listen("channel_delete", (channel) => {
            if (!("guildId" in channel)) return;

            updateGuild(channel.guildId, (guild) => {
               guild.channels = guild.channels?.filter((item) => item.id !== channel.id);
            });
         }),
         client.gateway.listen("guild_role_create", onRoleChanged),
         client.gateway.listen("guild_role_update", onRoleChanged),
         client.gateway.listen("guild_role_delete", (data) => {
            updateGuild(data.guildId, (guild) => {
               guild.roles = guild.roles.filter((role) => role.id !== data.roleId);
            });
         }),
      ];

      return () => {
         for (const unlisten of unlisteners) unlisten();
      };
   }, [client, queryClient]);

   return props.children;
}
