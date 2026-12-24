import type { GatewayGuildCreateData, GatewayGuildDeleteData, GatewayGuildUpdateData } from "@huginnjs/shared";

import { getGuildsOptions } from "@lib/queries";
import { convertToAppGuild } from "@lib/utils";
import { useClient } from "@stores/clientStore";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect } from "react";

import type { AppGuild } from "@/types";

export default function GuildsProvider(props: { children?: ReactNode }) {
   const client = useClient();
   const queryClient = useQueryClient();
   const { queryKey } = getGuildsOptions();

   function onGuildCreated(guild: GatewayGuildCreateData) {
      queryClient.setQueryData<AppGuild[]>(queryKey, (current = []) => {
         if (current.some((item) => item.id === guild.id)) {
            return current.map((item) => (item.id === guild.id ? guild : item));
         }

         return [guild, ...current];
      });
   }

   function onGuildUpdated(guild: GatewayGuildUpdateData) {
      queryClient.setQueryData<AppGuild[]>(queryKey, (current) => current?.map((item) => (item.id === guild.id ? convertToAppGuild(guild, item) : item)));
   }

   function onGuildDeleted(guild: GatewayGuildDeleteData) {
      queryClient.setQueryData<AppGuild[]>(queryKey, (current) => current?.filter((item) => item.id !== guild.id));
   }

   useEffect(() => {
      const unlistenCreate = client?.gateway.listen("guild_create", onGuildCreated);
      const unlistenUpdate = client?.gateway.listen("guild_update", onGuildUpdated);
      const unlistenDelete = client?.gateway.listen("guild_delete", onGuildDeleted);

      return () => {
         unlistenCreate?.();
         unlistenUpdate?.();
         unlistenDelete?.();
      };
   }, [client, queryClient]);

   return props.children;
}
