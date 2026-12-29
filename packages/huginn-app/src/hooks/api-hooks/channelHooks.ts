import { useDeleteDMChannel } from "@hooks/mutations/useDeleteDMChannel";
import { useGuildRoleList } from "@hooks/useGuildRoles";
import { ChannelType, type DirectChannel, type Snowflake } from "@huginnjs/shared";
import { getChannelsOptions, getGuildsOptions } from "@lib/queries";
import { findChannel, findVisibleGuildChannel } from "@lib/query-utils";
import { modalsStore, useModals } from "@stores/modalsStore";
import { useThisUser } from "@stores/userStore";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "@tanstack/react-router";
import { useMemo } from "react";

import type { AppUser } from "@/types";

import { useMaybeGuildMember, useUsers } from "./userHooks";

export function useChannel(channelId?: Snowflake, guildId = "@me") {
   const { data } = useQuery(getChannelsOptions(guildId));

   return useMemo(() => findChannel(data, channelId), [data, channelId]);
}

export function useChannelNamePlaceholder(recipients: AppUser[]) {
   return useMemo(() => recipients.map((x) => x.displayName).join(", "), [recipients]);
}

export function useChannelRecipients(channelId?: Snowflake, _guildId?: Snowflake, withThisUser?: boolean) {
   const { user } = useThisUser();
   const channel = useChannel(channelId);
   const recipients = useUsers(withThisUser && user && channel?.recipientIds ? [...channel.recipientIds, user?.id] : channel?.recipientIds);

   return { recipients, ownerId: channel?.type === ChannelType.GROUP_DM ? channel?.ownerId : undefined };
}

export function useGuildChannel(guildId?: Snowflake, channelId?: Snowflake) {
   const { user } = useThisUser();
   const member = useMaybeGuildMember(guildId, user?.id);
   const { data: guild } = useQuery({
      ...getGuildsOptions(),
      enabled: !!guildId && !!channelId,
      select: (guilds) => guilds.find((item) => item.id === guildId),
   });
   const roles = useGuildRoleList(guild?.id);

   return guild && channelId ? findVisibleGuildChannel(guild, channelId, roles, member) : undefined;
}

export function useGuildTextChannel(guildId?: Snowflake, channelId?: Snowflake) {
   const channel = useGuildChannel(guildId, channelId);
   if (channel?.type === ChannelType.GUILD_TEXT) return channel;
}

export function useCurrentChannel() {
   const { channelId, guildId } = useParams({ strict: false });
   const directChannel = useChannel(channelId);
   const guildChannel = useGuildTextChannel(guildId, channelId);

   return guildId ? guildChannel : directChannel;
}

export function useSafeDeleteDMChannel(channelId?: Snowflake, channelType?: DirectChannel["type"], channelName?: string) {
   const mutation = useDeleteDMChannel();
   const currentChannel = useCurrentChannel();
   const navigate = useNavigate();
   const { updateModals } = useModals();

   async function tryMutate() {
      if (!channelId) return;
      if (channelType === ChannelType.GROUP_DM) {
         updateModals({
            info: {
               isOpen: true,
               isClosable: true,
               title: `Leaving "${channelName}"`,
               status: "info",
               text: `Are you sure you want to leave ${channelName}? You cannot enter the group unless you are invited again.`,
               action: {
                  confirm: {
                     text: "Leave Group",
                     callback: async function confirmLeave() {
                        if (currentChannel?.id === channelId) {
                           await navigate({ to: "/channels/@me", replace: true });
                        }

                        try {
                           await mutation.mutateAsync(channelId);
                        } catch {
                           return;
                        }

                        if (modalsStore.getState().info.action?.confirm?.callback === confirmLeave) {
                           updateModals({ info: { isOpen: false } });
                        }
                     },
                  },
                  cancel: {
                     text: "Cancel",
                     callback: () => {
                        updateModals({ info: { isOpen: false } });
                     },
                  },
               },
            },
         });
      } else {
         if (currentChannel?.id === channelId) {
            await navigate({ to: "/channels/@me", replace: true });
         }

         mutation.mutate(channelId);
      }
   }
   return { tryMutate };
}
