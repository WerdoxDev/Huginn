import type { APIGuild } from "@huginnjs/shared";

import Tooltip from "@components/tooltip/Tooltip";
import { useAnimatedImage } from "@hooks/useAnimatedImage";
import { useClient } from "@stores/clientStore";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

export default function GuildButton(props: { guild: APIGuild }) {
   const client = useClient();
   const [failedSrc, setFailedSrc] = useState<string>();
   const { id, name, icon } = props.guild;

   const { src, hoverHandlers } = useAnimatedImage({
      id,
      hash: icon,
      normalUrl: icon ? client?.cdn.guildIcon(id, icon) : undefined,
      staticUrl: icon ? client?.cdn.guildIcon(id, icon, { format: "webp", size: 64, forceStatic: true }) : undefined,
   });

   return (
      <Tooltip>
         <Tooltip.Trigger asChild>
            <Link
               to="/channels/$guildId"
               params={{ guildId: id }}
               className="group relative flex size-12 cursor-pointer items-center rounded-3xl outline-none"
               {...hoverHandlers}
            >
               <div className="bg-primary-600 pointer-events-none absolute -left-2 h-4 w-1 -translate-x-full rounded-r transition-[translate,height] delay-[0ms,200ms] duration-200 ease-out group-hover:translate-x-0 group-hover:delay-0 group-data-[status=active]:h-9 group-data-[status=active]:translate-x-0 group-data-[status=active]:delay-0 motion-reduce:transition-none" />
               <div className="bg-surface-alt text-text size-full overflow-hidden rounded-3xl transition-all group-hover:scale-105 group-hover:rounded-2xl group-active:translate-y-0.5 group-data-[status=active]:rounded-2xl">
                  <div className="flex size-full items-center justify-center font-semibold transition-all group-hover:scale-110 group-hover:-rotate-12 group-active:rotate-6">
                     {src && src !== failedSrc ? (
                        <img src={src} alt="" onError={() => setFailedSrc(src)} className="size-full object-cover" />
                     ) : (
                        Array.from(name.trim())[0]?.toUpperCase()
                     )}
                  </div>
               </div>
            </Link>
         </Tooltip.Trigger>
         <Tooltip.Content side="right">{name}</Tooltip.Content>
      </Tooltip>
   );
}
