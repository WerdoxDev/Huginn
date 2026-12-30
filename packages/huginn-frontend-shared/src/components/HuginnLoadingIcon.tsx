import type { ComponentPropsWithRef } from "react";

import clsx from "clsx";
import LoadingIcon from "~icons/mingcute/loading-3-fill.jsx";

export type HuginnLoadingIconProps = ComponentPropsWithRef<"svg">;

export default function HuginnLoadingIcon(props: HuginnLoadingIconProps) {
   return <LoadingIcon {...props} className={clsx("animate-spin text-white", props.className)} />;
}
