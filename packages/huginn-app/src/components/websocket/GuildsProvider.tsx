import type {
   GatewayChannelCreateData,
   GatewayGuildCreateData,
   GatewayGuildDeleteData,
   GatewayGuildUpdateData,
} from "@huginnjs/shared";

import { getGuildsOptions } from "@lib/queries";
import { updateGuild } from "@lib/query-utils";
import { convertToAppGuild } from "@lib/utils";
import { useClient } from "@stores/clientStore";
import { useQueryClient } from "@tanstack/react-query";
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

   function onChannelChanged(channel: GatewayChannelCreateData) {
      if (!("guildId" in channel)) return;

      updateGuild(queryClient, channel.guildId, (guild) => {
         const channels = (guild.channels ??= []);
         const index = channels.findIndex((item) => item.id === channel.id);
         if (index === -1) channels.push(channel);
         else channels[index] = channel;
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

            updateGuild(queryClient, channel.guildId, (guild) => {
               guild.channels = guild.channels?.filter((item) => item.id !== channel.id);
            });
         }),
      ];

      return () => {
         for (const unlisten of unlisteners) unlisten();
      };
   }, [client, queryClient]);

   return props.children;
}
