import type { APIRole, GatewayGuildRoleCreateData, GatewayGuildRoleDeleteData, Snowflake } from "@huginnjs/shared";

import { getGuildRolesOptions } from "@lib/queries";
import { updateGuild } from "@lib/query-utils";
import { useClient } from "@stores/clientStore";
import { useQueryClient } from "@tanstack/react-query";
import { produce } from "immer";
import { type ReactNode, useEffect } from "react";

export default function GuildRolesProvider(props: { children?: ReactNode }) {
   const client = useClient();
   const queryClient = useQueryClient();

   function updateRoles(guildId: Snowflake, update: (roles: APIRole[]) => void) {
      updateGuild(queryClient, guildId, (guild) => update(guild.roles));
      queryClient.setQueryData<APIRole[]>(getGuildRolesOptions(guildId).queryKey, (roles) => roles && produce(roles, update));
   }

   function onRoleChanged(data: GatewayGuildRoleCreateData) {
      updateRoles(data.guildId, (roles) => {
         const index = roles.findIndex((role) => role.id === data.role.id);
         if (index === -1) roles.push(data.role);
         else roles[index] = data.role;
      });
   }

   function onRoleDeleted(data: GatewayGuildRoleDeleteData) {
      updateRoles(data.guildId, (roles) => {
         const index = roles.findIndex((role) => role.id === data.roleId);
         if (index !== -1) roles.splice(index, 1);
      });
   }

   useEffect(() => {
      if (!client) return;

      const unlisteners = [
         client.gateway.listen("guild_role_create", onRoleChanged),
         client.gateway.listen("guild_role_update", onRoleChanged),
         client.gateway.listen("guild_role_delete", onRoleDeleted),
      ];

      return () => {
         for (const unlisten of unlisteners) unlisten();
      };
   }, [client, queryClient]);

   return props.children;
}
