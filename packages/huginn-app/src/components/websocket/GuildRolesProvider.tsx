import type { GatewayGuildRoleCreateData, GatewayGuildRoleDeleteData } from "@huginnjs/shared";

import { updateGuild, updateGuildRoles } from "@lib/query-utils";
import { useClient } from "@stores/clientStore";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect } from "react";

export default function GuildRolesProvider(props: { children?: ReactNode }) {
   const client = useClient();
   const queryClient = useQueryClient();

   function onRoleChanged(data: GatewayGuildRoleCreateData) {
      updateGuildRoles(queryClient, data.guildId, (roles) => {
         const index = roles.findIndex((role) => role.id === data.role.id);
         if (index === -1) roles.push(data.role);
         else roles[index] = data.role;
      });
      updateGuild(queryClient, data.guildId, (guild) => {
         if (!guild.roleIds.includes(data.role.id)) guild.roleIds.push(data.role.id);
      });
   }

   function onRoleDeleted(data: GatewayGuildRoleDeleteData) {
      updateGuildRoles(queryClient, data.guildId, (roles) => {
         const index = roles.findIndex((role) => role.id === data.roleId);
         if (index !== -1) roles.splice(index, 1);
      });
      updateGuild(queryClient, data.guildId, (guild) => {
         guild.roleIds = guild.roleIds.filter((id) => id !== data.roleId);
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
