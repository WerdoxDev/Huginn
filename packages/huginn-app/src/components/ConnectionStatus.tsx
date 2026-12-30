import { useClientStore } from "@stores/clientStore";
import { useStorage } from "@stores/storageStore";
import clsx from "clsx";

import Tooltip from "./tooltip/Tooltip";

export default function ConnectionStatus() {
   const { gatewayStatus, gatewayLatency, accessAddress, isInitialized, isAuthenticating: isSigningIn, readyData } = useClientStore();
   const settings = useStorage("settings");
   const instances = useStorage("instances");
   const name = instances?.find((instance) => instance.id === settings?.currentInstanceId)?.name;

   const connecting = isInitialized ? "Reconnecting" : "Connecting";
   const status = {
      idle: "Starting",
      connecting,
      connected: connecting,
      helloed: isSigningIn ? "Authenticating" : readyData ? "Reconnecting" : "Connected",
      authenticated: "Connected",
      disconnected: "Disconnected",
   }[gatewayStatus ?? "idle"];

   let label = `${status}…`;
   if (status === "Connected") label = name || status;
   else if (status === "Disconnected") label = name ? `${name} · ${status}` : status;
   else if (name && (status === "Connecting" || status === "Reconnecting")) label = `${status} to ${name}…`;

   return (
      <Tooltip>
         <Tooltip.Trigger className="no-drag-region ml-2 flex max-w-[50%] min-w-0 cursor-default items-center gap-x-2 text-xs font-medium">
            <span
               className={clsx("size-2 shrink-0 rounded-full", {
                  "bg-positive-300": status === "Connected",
                  "bg-negative-300": status === "Disconnected",
                  "bg-text/50": status === "Starting",
                  "bg-caution-300 motion-safe:animate-pulse": status === "Connecting" || status === "Reconnecting" || status === "Signing in",
               })}
            />
            <span className={clsx("truncate", status === "Disconnected" ? "text-negative-300" : "text-text/80")}>{label}</span>
         </Tooltip.Trigger>
         <Tooltip.Content side="bottom" align="start">
            <div className="max-w-[min(22rem,80vw)] py-1 text-sm wrap-anywhere whitespace-normal">
               <div className="font-medium text-white">{status}</div>
               <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-5 gap-y-1 text-xs">
                  <dt className="text-text/60">Instance</dt>
                  <dd className="text-right">{name || "—"}</dd>
                  <dt className="text-text/60">Access address</dt>
                  <dd className="text-right">{accessAddress || "—"}</dd>
                  <dt className="text-text/60">Gateway ping</dt>
                  <dd className="text-right tabular-nums">{gatewayLatency === undefined ? "—" : `${gatewayLatency} ms`}</dd>
               </dl>
            </div>
         </Tooltip.Content>
      </Tooltip>
   );
}
