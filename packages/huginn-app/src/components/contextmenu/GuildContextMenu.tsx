import type { Snowflake } from "@huginnjs/shared";

import { useMaybeGuildMember } from "@hooks/api-hooks/userHooks";
import { useErrorHandler } from "@hooks/useErrorHandler";
import { useGuildRoleList } from "@hooks/useGuildRoles";
import { getGuildMenuPermissions } from "@lib/guild-permissions";
import { getGuildsOptions } from "@lib/queries";
import { useClient } from "@stores/clientStore";
import { useContextMenu } from "@stores/contextMenuStore";
import { useModals } from "@stores/modalsStore";
import { useThisUser } from "@stores/userStore";
import { useIsMutating, useMutation, useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { useEffect } from "react";

import ContextMenu from "./ContextMenu";

export default function GuildContextMenu() {
   const { data, context, close } = useContextMenu("guild");
   const { user } = useThisUser();
   const client = useClient();
   const { updateModals } = useModals();
   const handleError = useErrorHandler();
   const { channelId } = useParams({ strict: false });

   const { data: guild } = useQuery({
      ...getGuildsOptions(),
      enabled: false,
      select: (guilds) => guilds.find((item) => item.id === data?.guildId),
   });
   const member = useMaybeGuildMember(data?.guildId, user?.id);
   const roles = useGuildRoleList(guild?.id);

   useEffect(() => {
      if (!guild && context?.isOpen) close();
   }, [guild, context?.isOpen, close]);

   const mutationKey = ["leave-guild", data?.guildId];
   const isLeaving = useIsMutating({ mutationKey }) > 0;
   const leave = useMutation({
      mutationKey,
      mutationFn: (guildId: Snowflake) => client!.guilds.leave(guildId),
      onError: handleError,
   });

   if (!guild || !user) return null;

   const { id, name } = guild;
   const { isOwner, canOpenSettings, canInvite } = getGuildMenuPermissions(guild, roles, user.id, member);
   const channel = guild.channels?.find((item) => item.id === channelId && canInvite(item)) ?? guild.channels?.find(canInvite);

   function confirmLeave() {
      updateModals({
         info: {
            isOpen: true,
            status: "info",
            title: "Leave Guild?",
            text: `Are you sure you want to leave “${name}”? You’ll need an invite to rejoin.`,
            action: {
               confirm: {
                  text: "Leave Guild",
                  callback: () => {
                     updateModals({ info: { isOpen: false } });
                     leave.mutate(id);
                  },
               },
               cancel: { text: "Cancel", callback: () => updateModals({ info: { isOpen: false } }) },
            },
         },
      });
   }

   return (
      <>
         {channel && (
            <ContextMenu.Item
               label="Invite People"
               onClick={() => updateModals({ guildInvite: { isOpen: true, guildId: id, channelId: channel.id } })}
            >
               <IconMingcuteUserAdd2Fill />
            </ContextMenu.Item>
         )}
         {canOpenSettings && (
            <ContextMenu.Item label="Guild Settings" onClick={() => updateModals({ guildSettings: { isOpen: true, guildId: id } })}>
               <IconMingcuteSettings5Fill />
            </ContextMenu.Item>
         )}
         {!isOwner && (
            <ContextMenu.Item label="Leave Guild" color="negative" disabled={isLeaving} onClick={confirmLeave}>
               <IconMingcuteExitFill />
            </ContextMenu.Item>
         )}
         <ContextMenu.Divider />
         <ContextMenu.Item label="Copy Guild ID" onClick={() => navigator.clipboard.writeText(id).catch(handleError)}>
            <IconMingcuteIdcardFill />
         </ContextMenu.Item>
      </>
   );
}
