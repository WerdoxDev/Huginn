import type { ReactNode } from "react";

import UserProfilePreview from "@components/profile/UserProfilePreview";
import { useCreateDMChannel } from "@hooks/mutations/useCreateDMChannel";
import { useCreateRelationship } from "@hooks/mutations/useCreateRelationship";
import { useErrorHandler } from "@hooks/useErrorHandler";
import { RelationshipType, type Snowflake } from "@huginnjs/shared";
import { getRelationshipsOptions } from "@lib/queries";
import { useClient } from "@stores/clientStore";
import { useModals } from "@stores/modalsStore";
import { useThisUser } from "@stores/userStore";
import { useQuery } from "@tanstack/react-query";

import ContextMenu from "./ContextMenu";

export default function UserContextMenu(props: { userId: Snowflake; isRecipient?: boolean; children?: ReactNode }) {
   const { user } = useThisUser();
   const { updateModals } = useModals();
   const client = useClient();
   const handleError = useErrorHandler();
   const createDM = useCreateDMChannel(props.isRecipient ? "create-dm-channel_recipient" : "create-dm-channel_other");
   const createRelationship = useCreateRelationship();
   const { data: relationships } = useQuery({ ...getRelationshipsOptions(client!), enabled: !!client });

   const isFriend = relationships?.some((relationship) => relationship.userId === props.userId && relationship.type === RelationshipType.FRIEND);

   return (
      <>
         <UserProfilePreview userId={props.userId} />
         <ContextMenu.Divider />
         <ContextMenu.Item label="View Profile" onClick={() => updateModals({ userProfile: { isOpen: true, userId: props.userId } })} />
         {user && props.userId !== user.id && (
            <>
               <ContextMenu.Item label="Message" onClick={() => createDM.mutate({ recipients: [props.userId] })} />
               {!isFriend && (
                  <ContextMenu.Item
                     label="Add Friend"
                     onClick={() => createRelationship.mutate({ userId: props.userId })}
                     disabled={createRelationship.isPending}
                  />
               )}
            </>
         )}
         {props.children}
         <ContextMenu.Divider />
         <ContextMenu.Item label="Copy User ID" onClick={() => navigator.clipboard.writeText(props.userId).catch(handleError)} skipLoading>
            <IconMingcuteIdcardFill />
         </ContextMenu.Item>
      </>
   );
}
