import { useChannelRecipients } from "@hooks/api-hooks/channelHooks";
import { usePatchDMChannel } from "@hooks/mutations/usePatchDMChannel";
import { useRemoveChannelRecipient } from "@hooks/mutations/useRemoveChannelRecipient";
import { useContextMenu } from "@stores/contextMenuStore";
import { useThisUser } from "@stores/userStore";

import ContextMenu from "./ContextMenu";
import UserContextMenu from "./UserContextMenu";

export default function ChannelRecipientContextMenu() {
   const { data } = useContextMenu("dm_channel_recipient");
   const { user } = useThisUser();
   const deleteMutation = useRemoveChannelRecipient();
   const editMutation = usePatchDMChannel();
   const { ownerId } = useChannelRecipients(data?.channelId, "@me");

   function handlePromote() {
      if (!data) return;

      editMutation.mutate({
         channelId: data.channelId,
         owner: data.recipient.id,
      });
   }

   function handleRemove() {
      if (!data) return;
      deleteMutation.mutate({
         channelId: data.channelId,
         recipientId: data.recipient.id,
      });
   }

   if (!data || !user) return null;

   return (
      <UserContextMenu userId={data.recipient.id} isRecipient>
         {user.id === ownerId && user.id !== data.recipient.id && (
            <>
               <ContextMenu.Item label="Promote to Owner" onClick={handlePromote} />
               <ContextMenu.Item label="Remove Member" onClick={handleRemove} color="negative" />
            </>
         )}
      </UserContextMenu>
   );
}
