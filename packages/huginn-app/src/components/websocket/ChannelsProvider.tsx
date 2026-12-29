import type {
   GatewayChannelCreateData,
   GatewayChannelDeleteData,
   GatewayChannelUpdateData,
   GatewayDMCannelRecipientRemoveData,
   GatewayDMChannelRecipientAddData,
} from "@huginnjs/shared";

import { useCurrentChannel } from "@hooks/api-hooks/channelHooks";
import { ChannelType } from "@huginnjs/shared";
import { persister } from "@lib/queries";
import { getChannelComputedName } from "@lib/query-utils";
import { convertToAppDirectChannel } from "@lib/utils";
import { useClient } from "@stores/clientStore";
import { useReadStates } from "@stores/readStateStore";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { type ReactNode, useEffect } from "react";

import type { AppDirectChannel } from "@/types";

export default function ChannelsProvider(props: { children?: ReactNode }) {
   const client = useClient();
   const queryClient = useQueryClient();
   const currentChannel = useCurrentChannel();
   const navigate = useNavigate();
   const location = useLocation();
   const { addChannelToReadStates, removeChannelFromReadStates } = useReadStates();

   function onChannelCreated(d: GatewayChannelCreateData) {
      if ("guildId" in d) {
         if (d.type === ChannelType.GUILD_TEXT) addChannelToReadStates(d.id);
         return;
      }

      queryClient.setQueryData<AppDirectChannel[]>(["channels", "@me"], (old) =>
         old && !old.some((x) => x.id === d.id) ? [convertToAppDirectChannel(d), ...old] : old,
      );
      persister.persistQueryByKey(["channels", "@me"], queryClient);
      addChannelToReadStates(d.id);
   }

   async function onChannelDeleted(d: GatewayChannelDeleteData) {
      if (!("guildId" in d)) {
         queryClient.setQueryData<AppDirectChannel[]>(["channels", "@me"], (old) => old?.filter((x) => x.id !== d.id));

         if (currentChannel?.id === d.id) {
            await navigate({ to: "/channels/@me", replace: true });
         }
      }

      removeChannelFromReadStates(d.id);

      // The guild route may still be rendering the deleted channel. Let active queries expire after unmount.
      queryClient.removeQueries({ queryKey: ["messages", d.id], type: "guildId" in d ? "inactive" : "all" });
   }

   function onChannelUpdated(d: GatewayChannelUpdateData) {
      if ("guildId" in d) return;

      queryClient.setQueryData<AppDirectChannel[]>(["channels", "@me"], (old) =>
         old?.map((channel) => (channel.id === d.id ? convertToAppDirectChannel(d) : channel)),
      );
      persister.persistQueryByKey(["channels", "@me"], queryClient);
   }

   function onChannelRecipientAdded(d: GatewayDMChannelRecipientAddData) {
      queryClient.setQueryData<AppDirectChannel[]>(["channels", "@me"], (old) =>
         old?.map((channel) => {
            if (channel.id !== d.channelId) {
               return channel;
            }

            const recipientIds = [...channel.recipientIds, d.user.id];
            return {
               ...channel,
               recipientIds,
               // This may not always work due to the new user "possibly" not being added to the list just yet
               name: getChannelComputedName(channel, recipientIds) ?? "unknown",
            };
         }),
      );
      persister.persistQueryByKey(["channels", "@me"], queryClient);
   }

   function onChannelRecipientRemoved(d: GatewayDMCannelRecipientRemoveData) {
      queryClient.setQueryData<AppDirectChannel[]>(["channels", "@me"], (old) =>
         old?.map((channel) => {
            if (channel.id !== d.channelId) {
               return channel;
            }

            const recipientIds = channel.recipientIds.filter((x) => x !== d.user.id);
            return {
               ...channel,
               recipientIds,
               name: getChannelComputedName(channel, recipientIds) ?? "unknown",
            };
         }),
      );
   }

   useEffect(() => {
      const unlisteners: Array<(() => void) | undefined> = [];

      unlisteners.push(client?.gateway.listen("channel_create", onChannelCreated));
      unlisteners.push(client?.gateway.listen("channel_update", onChannelUpdated));
      unlisteners.push(client?.gateway.listen("channel_delete", onChannelDeleted));
      unlisteners.push(client?.gateway.listen("channel_recipient_add", onChannelRecipientAdded));
      unlisteners.push(client?.gateway.listen("channel_recipient_remove", onChannelRecipientRemoved));

      return () => {
         for (const unlisten of unlisteners) {
            unlisten?.();
         }
      };
   }, [location.href]);

   return props.children;
}
