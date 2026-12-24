import type { APIGuild } from "@huginnjs/shared";

import Tooltip from "@components/tooltip/Tooltip";
import { useAnimatedImage } from "@hooks/useAnimatedImage";
import { useClient } from "@stores/clientStore";
import { useState } from "react";

export default function GuildButton({ guild }: { guild: APIGuild }) {
   const client = useClient();
   const [failedSrc, setFailedSrc] = useState<string>();
   const { id, name, icon } = guild;

   const { src, hoverHandlers } = useAnimatedImage({
      id,
      hash: icon,
      normalUrl: icon ? client?.cdn.guildIcon(id, icon) : undefined,
      staticUrl: icon ? client?.cdn.guildIcon(id, icon, { format: "webp", size: 64, forceStatic: true }) : undefined,
   });

   return (
      <Tooltip>
         <Tooltip.Trigger asChild>
            <button
               type="button"
               aria-label={name}
               className="group bg-surface-alt text-text flex size-12 cursor-pointer items-center justify-center overflow-hidden rounded-3xl transition-all hover:scale-105 hover:rounded-2xl active:translate-y-0.5"
               {...hoverHandlers}
            >
               {src && src !== failedSrc ? (
                  <img
                     src={src}
                     alt=""
                     onError={() => setFailedSrc(src)}
                     className="size-full object-cover transition-all group-hover:scale-125 group-hover:-rotate-12 group-active:rotate-6"
                  />
               ) : (
                  <span className="font-semibold transition-all group-hover:-rotate-12 group-active:rotate-6">
                     {Array.from(name.trim())[0]?.toUpperCase()}
                  </span>
               )}
            </button>
         </Tooltip.Trigger>
         <Tooltip.Content side="right">{name}</Tooltip.Content>
      </Tooltip>
   );
}
