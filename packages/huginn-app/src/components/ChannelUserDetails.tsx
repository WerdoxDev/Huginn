import type { Snowflake } from "@huginnjs/shared";

import { usePresence } from "@stores/presenceStore";
import clsx from "clsx";

import ActivityPreview from "./ActivityPreview";
import UserAvatar from "./UserAvatar";

export default function ChannelUserDetails(props: {
   userId: Snowflake;
   avatarHash?: string | null;
   displayName: string | null;
   nameColor?: string;
   hovered: boolean;
   insideButton?: boolean;
}) {
   const presence = usePresence(props.userId);
   const offline = !presence || presence.status === "offline";
   const activeOpacity =
      "group-hover/channel-user:opacity-100 group-active/channel-user:opacity-100 group-focus-visible/channel-user:opacity-100 group-data-context/channel-user:opacity-100";

   return (
      <>
         <UserAvatar
            userId={props.userId}
            avatarHash={props.avatarHash}
            animatedMode="hover"
            hovered={props.hovered}
            className={clsx(offline && "opacity-30", activeOpacity)}
         />
         <div className="flex flex-col overflow-hidden">
            <div
               style={{ color: props.nameColor }}
               className={clsx(
                  props.nameColor && offline && ["opacity-30", activeOpacity],
                  offline ? "text-text/30" : "text-text/70",
                  "group-hover/channel-user:text-text group-active/channel-user:text-text group-focus-visible/channel-user:text-text group-data-context/channel-user:text-text truncate text-sm",
               )}
            >
               {props.displayName}
            </div>
            <ActivityPreview presence={presence} className={clsx("opacity-50", activeOpacity)} insideButton={props.insideButton} />
         </div>
      </>
   );
}
