import { ActivityType } from "@huginnjs/shared";
import clsx from "clsx";

import type { AppPresence } from "@/types";

import Tooltip from "./tooltip/Tooltip";

export default function ActivityPreview(props: { presence?: AppPresence; className?: string; insideButton?: boolean }) {
   const activity = props.presence?.activities?.[0];
   if (!activity) return;

   const listening = activity.type === ActivityType.LISTENING;
   const icon = activity.iconUrl ? (
      <img src={activity.iconUrl} alt="" className="size-4 shrink-0" />
   ) : listening ? (
      <IconMingcuteFileMusicFill className="text-positive-300 size-4 shrink-0" />
   ) : (
      <IconMingcuteGame2Fill className="text-positive-300 size-4 shrink-0" />
   );
   const label = (
      <span className="truncate">
         {listening ? "Listening to" : "Playing"} <span className="font-semibold">{activity.name}</span>
      </span>
   );

   return (
      <div className={clsx("text-xs text-white", props.className)}>
         <Tooltip>
            <Tooltip.Trigger render={props.insideButton ? <span /> : undefined} className="flex w-full items-center gap-x-1">
               {icon}
               {label}
            </Tooltip.Trigger>
            <Tooltip.Content className="flex items-center justify-center gap-x-2">
               {icon}
               {label}
            </Tooltip.Content>
         </Tooltip>
      </div>
   );
}
