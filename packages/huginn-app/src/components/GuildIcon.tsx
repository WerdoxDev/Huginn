import type { APIGuild, ImageSize } from "@huginnjs/shared";

import { useAnimatedImage } from "@hooks/useAnimatedImage";
import { GuildIconImage } from "@huginn/frontend-shared";
import { useClient } from "@stores/clientStore";
import clsx from "clsx";

import type { AnimatedMode } from "@/types";

export default function GuildIcon(props: {
   guild: Pick<APIGuild, "id" | "name" | "icon">;
   size?: number;
   cdnSize?: ImageSize;
   className?: string;
   innerClassName?: string;
   animatedMode?: AnimatedMode;
   hovered?: boolean;
   imageSrc?: string | null;
}) {
   const client = useClient();
   const { id, name, icon } = props.guild;
   const size = props.size ?? 3;

   const { src, hoverHandlers } = useAnimatedImage({
      id,
      hash: icon,
      imageSrc: props.imageSrc,
      cdnSize: props.cdnSize,
      animatedMode: props.animatedMode,
      hovered: props.hovered,
      normalUrl: icon ? client?.cdn.guildIcon(id, icon) : undefined,
      staticUrl: icon ? client?.cdn.guildIcon(id, icon, { format: "webp", size: props.cdnSize ?? 64, forceStatic: true }) : undefined,
   });

   return (
      <div
         className={clsx("shrink-0 overflow-hidden", props.className ?? "bg-surface-alt text-text rounded-xl")}
         style={{ width: `${size}rem`, height: `${size}rem` }}
         {...hoverHandlers}
      >
         <div className={clsx("flex size-full items-center justify-center font-semibold", props.innerClassName)}>
            <GuildIconImage src={src} className="size-full object-cover" fallback={Array.from(name.trim())[0]?.toUpperCase()} />
         </div>
      </div>
   );
}
