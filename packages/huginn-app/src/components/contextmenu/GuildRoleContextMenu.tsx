import { useErrorHandler } from "@hooks/useErrorHandler";
import { useGuildRoles } from "@hooks/useGuildRoles";
import { type APIRole, canEditRole, type Snowflake } from "@huginnjs/shared";
import { useClient } from "@stores/clientStore";
import { useContextMenu } from "@stores/contextMenuStore";
import { useModals } from "@stores/modalsStore";
import { useIsMutating, useMutation } from "@tanstack/react-query";
import { useEffect } from "react";

import type { ContextMenuGuildRole } from "@/types";

import ContextMenu from "./ContextMenu";

export default function GuildRoleContextMenu() {
   const { data } = useContextMenu("guild_role");
   if (!data) return null;

   return <GuildRoleActions guildId={data.guildId} roleId={data.roleId} />;
}

function GuildRoleActions(props: ContextMenuGuildRole) {
   const client = useClient();
   const { updateModals } = useModals();
   const { context, close } = useContextMenu("guild_role");
   const handleError = useErrorHandler();
   const { roles, actor } = useGuildRoles(props.guildId, { refetchOnMount: false });
   const role = roles?.find((item) => item.id === props.roleId);

   useEffect(() => {
      if (!role && context?.isOpen) close();
   }, [role, context?.isOpen, close]);

   const mutationKey = ["delete-guild-role", props.guildId];
   const isDeleting = useIsMutating({ mutationKey }) > 0;
   const deleteRole = useMutation({
      mutationKey,
      mutationFn: (id: Snowflake) => client!.guilds.deleteRole(props.guildId, id),
      onError: handleError,
   });

   function confirmDelete(role: APIRole) {
      updateModals({
         info: {
            isOpen: true,
            status: "info",
            title: "Delete role?",
            text: `Deleting “${role.name}” will remove it from all members. This cannot be undone.`,
            action: {
               confirm: {
                  text: "Delete Role",
                  callback: () => {
                     updateModals({ info: { isOpen: false } });
                     deleteRole.mutate(role.id);
                  },
               },
               cancel: { text: "Cancel", callback: () => updateModals({ info: { isOpen: false } }) },
            },
         },
      });
   }

   if (!role) return null;

   const canDelete = role.id !== props.guildId && actor && canEditRole(actor, { position: role.position, permissions: BigInt(role.permissions) });

   return (
      <>
         <ContextMenu.Item label="Copy Role ID" onClick={() => navigator.clipboard.writeText(role.id).catch(handleError)}>
            <IconMingcuteIdcardFill />
         </ContextMenu.Item>
         {canDelete && (
            <ContextMenu.Item label="Delete Role" color="negative" disabled={isDeleting} onClick={() => confirmDelete(role)}>
               <IconMingcuteDelete3Fill />
            </ContextMenu.Item>
         )}
      </>
   );
}
