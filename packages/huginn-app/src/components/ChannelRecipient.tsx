import type { Snowflake } from "@huginnjs/shared";

import { useIsMobile } from "@hooks/useIsMobile";
import { useMutationLatestState } from "@hooks/useLatestMutationStatus";
import { HuginnLoadingIcon } from "@huginn/frontend-shared";
import { useContextMenu } from "@stores/contextMenuStore";
import { useModals } from "@stores/modalsStore";
import { type MouseEvent, useState } from "react";

import type { AppUser } from "@/types";

import ChannelUserDetails from "./ChannelUserDetails";
import Tooltip from "./tooltip/Tooltip";

export default function ChannelRecipient(props: { channelId: Snowflake; isOwner: boolean; recipient: AppUser }) {
   const { open: openContextMenu, data, context } = useContextMenu("dm_channel_recipient");
   const state = useMutationLatestState("create-dm-channel_recipient");
   const isMobile = useIsMobile();
   const { updateModals } = useModals();
   const [isHovered, setIsHovered] = useState(false);

   function handleClick(e: MouseEvent<HTMLDivElement>) {
      if (isMobile) {
         open(e);
      } else {
         updateModals({ userProfile: { isOpen: true, userId: props.recipient.id } });
      }
   }

   function open(e: MouseEvent<HTMLDivElement>) {
      openContextMenu({ channelId: props.channelId, recipient: props.recipient }, e);
   }

   return (
      <div
         onContextMenu={open}
         onClick={handleClick}
         onMouseEnter={() => setIsHovered(true)}
         onMouseLeave={() => setIsHovered(false)}
         className="group/channel-user hover:bg-surface active:bg-surface data-context:bg-surface relative flex cursor-pointer items-center gap-x-3 rounded-md p-1.5"
         data-context={context?.isOpen && data?.recipient.id === props.recipient.id ? true : undefined}
      >
         <ChannelUserDetails
            userId={props.recipient.id}
            avatarHash={props.recipient.avatar}
            displayName={props.recipient.displayName}
            hovered={isHovered}
         />
         {state?.status === "pending" && state?.variables?.recipients.some((x) => x === props.recipient.id) ? (
            <div className="absolute top-3.5 right-2 bottom-3.5 flex shrink-0 items-center justify-center">
               <HuginnLoadingIcon className="size-7" />
            </div>
         ) : (
            props.isOwner && (
               <Tooltip>
                  <Tooltip.Trigger className="text-positive-300 mr-2 ml-auto">
                     <IconSolarSledgehammerBold className="size-5" />
                  </Tooltip.Trigger>
                  <Tooltip.Content>Channel Owner</Tooltip.Content>
               </Tooltip>
            )
         )}
      </div>
   );
}
