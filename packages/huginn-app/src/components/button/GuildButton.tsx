import type { APIGuild } from "@huginnjs/shared";

import GuildIcon from "@components/GuildIcon";
import Tooltip from "@components/tooltip/Tooltip";
import { useContextMenu } from "@stores/contextMenuStore";
import { Link } from "@tanstack/react-router";

export default function GuildButton(props: { guild: APIGuild }) {
   const { open } = useContextMenu("guild");
   const { id, name } = props.guild;

   return (
      <Tooltip>
         <Tooltip.Trigger asChild>
            <Link
               to="/channels/$guildId"
               params={{ guildId: id }}
               className="group relative flex size-12 cursor-pointer items-center rounded-3xl outline-none"
               onContextMenu={(event) => open({ guildId: id }, event)}
            >
               <div className="bg-primary-600 pointer-events-none absolute -left-2 h-4 w-1 -translate-x-full rounded-r transition-[translate,height] delay-[0ms,200ms] duration-200 ease-out group-hover:translate-x-0 group-hover:delay-0 group-data-[status=active]:h-9 group-data-[status=active]:translate-x-0 group-data-[status=active]:delay-0 motion-reduce:transition-none" />
               <GuildIcon
                  guild={props.guild}
                  className="bg-surface-alt text-text rounded-3xl transition-all group-hover:scale-105 group-hover:rounded-2xl group-active:translate-y-0.5 group-data-[status=active]:rounded-2xl"
                  innerClassName="transition-all group-hover:scale-110 group-hover:-rotate-12 group-active:rotate-6"
               />
            </Link>
         </Tooltip.Trigger>
         <Tooltip.Content side="right">{name}</Tooltip.Content>
      </Tooltip>
   );
}
