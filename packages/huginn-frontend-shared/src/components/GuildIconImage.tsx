import { type ReactNode, useState } from "react";

export default function GuildIconImage(props: { src?: string; className?: string; fallback: ReactNode }) {
   const [failedSrc, setFailedSrc] = useState<string>();

   if (!props.src || props.src === failedSrc) return props.fallback;

   return <img draggable={false} src={props.src} alt="" onError={() => setFailedSrc(props.src)} className={props.className} />;
}
