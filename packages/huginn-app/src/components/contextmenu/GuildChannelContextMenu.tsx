import { useMaybeGuildMember } from "@hooks/api-hooks/userHooks";
import { useErrorHandler } from "@hooks/useErrorHandler";
import { useGuildRoleList } from "@hooks/useGuildRoles";
import { ChannelType, type Snowflake } from "@huginnjs/shared";
import { getGuildMenuPermissions } from "@lib/guild-permissions";
import { getGuildsOptions } from "@lib/queries";
import { useClient } from "@stores/clientStore";
import { useContextMenu } from "@stores/contextMenuStore";
import { useModals } from "@stores/modalsStore";
import { useThisUser } from "@stores/userStore";
import { useIsMutating, useMutation, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import ContextMenu from "./ContextMenu";

export default function GuildChannelContextMenu() {
   const { data, context, close } = useContextMenu("guild_channel");
   const { user } = useThisUser();
   const client = useClient();
   const { updateModals } = useModals();
   const handleError = useErrorHandler();

   const { data: guild } = useQuery({
      ...getGuildsOptions(),
      enabled: false,
      select: (guilds) => guilds.find((item) => item.id === data?.guildId),
   });
   const channel = guild?.channels?.find((item) => item.id === data?.channelId);
   const member = useMaybeGuildMember(data?.guildId, user?.id);
   const roles = useGuildRoleList(guild?.id);

   const isChannelList = data?.channelId === null;
   const permissions = guild && user && getGuildMenuPermissions(guild, roles, user.id, member);
   const canOpen = isChannelList ? permissions?.canCreateChannel : !!channel;

   useEffect(() => {
      if (!canOpen && context?.isOpen) close();
   }, [canOpen, context?.isOpen, close]);

   const mutationKey = ["delete-guild-channel", data?.channelId];
   const isDeleting = useIsMutating({ mutationKey }) > 0;
   const deleteChannel = useMutation({
      mutationKey,
      mutationFn: (id: Snowflake) => client!.channels.deleteGuildChannel(id),
      onError: handleError,
   });

   if (!guild || !permissions || !canOpen) return null;

   if (isChannelList) {
      return (
         <>
            <ContextMenu.Item
               label="Create Channel"
               onClick={() => updateModals({ createChannel: { isOpen: true, guildId: guild.id, parentId: null } })}
            >
               <IconMingcuteAddFill />
            </ContextMenu.Item>
            <ContextMenu.Item
               label="Create Category"
               onClick={() => updateModals({ createChannel: { isOpen: true, guildId: guild.id, parentId: null, isCategory: true } })}
            >
               <IconMingcuteFolderOpenFill />
            </ContextMenu.Item>
         </>
      );
   }

   if (!channel) return null;

   const { id, name, type } = channel;
   const { canManageChannel, canCreateChannel, canInvite } = permissions;
   const canManage = canManageChannel(channel);
   const showInvite = canInvite(channel);
   const label = type === ChannelType.GUILD_CATEGORY ? "Category" : "Channel";

   function confirmDelete() {
      updateModals({
         info: {
            isOpen: true,
            status: "info",
            title: `Delete ${label}?`,
            text:
               type === ChannelType.GUILD_CATEGORY
                  ? `Delete “${name}”? Its channels will remain in the guild without a category.`
                  : `Are you sure you want to delete “${name}”? This cannot be undone.`,
            action: {
               confirm: {
                  text: `Delete ${label}`,
                  callback: () => {
                     updateModals({ info: { isOpen: false } });
                     deleteChannel.mutate(id);
                  },
               },
               cancel: { text: "Cancel", callback: () => updateModals({ info: { isOpen: false } }) },
            },
         },
      });
   }

   return (
      <>
         {showInvite && (
            <ContextMenu.Item label="Invite People" onClick={() => updateModals({ guildInvite: { isOpen: true, guildId: guild.id, channelId: id } })}>
               <IconMingcuteUserAdd2Fill />
            </ContextMenu.Item>
         )}
         {canManage && (
            <>
               {type === ChannelType.GUILD_CATEGORY && canCreateChannel && (
                  <ContextMenu.Item
                     label="Create Channel"
                     onClick={() => updateModals({ createChannel: { isOpen: true, guildId: guild.id, parentId: id } })}
                  >
                     <IconMingcuteAddFill />
                  </ContextMenu.Item>
               )}
               <ContextMenu.Item
                  label={`Edit ${label}`}
                  onClick={() => updateModals({ channelSettings: { isOpen: true, guildId: guild.id, channelId: id } })}
               >
                  <IconMingcuteSettings5Fill />
               </ContextMenu.Item>
               <ContextMenu.Item label={`Delete ${label}`} color="negative" disabled={isDeleting} onClick={confirmDelete}>
                  <IconMingcuteDelete3Fill />
               </ContextMenu.Item>
            </>
         )}
         {(showInvite || canManage) && <ContextMenu.Divider />}
         <ContextMenu.Item label={`Copy ${label} ID`} onClick={() => navigator.clipboard.writeText(id).catch(handleError)}>
            <IconMingcuteIdcardFill />
         </ContextMenu.Item>
      </>
   );
}
