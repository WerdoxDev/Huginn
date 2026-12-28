import WebsocketProviders from "@components/websocket/WebsocketProviders";
import { useNotifications } from "@hooks/useNotifications";
import { saveAuthenticatedRedirect } from "@lib/session-redirect";
import { clientStore } from "@stores/clientStore";
import { useModals } from "@stores/modalsStore";
import { useStorage, useStorageStore } from "@stores/storageStore";
import { useHuginnWindow } from "@stores/windowStore";
import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect } from "react";

export const Route = createFileRoute("/_app/_main")({
   component: MainLayoutComponent,
   beforeLoad: ({ location }) => {
      const client = clientStore.getState().client;
      if (!client || client?.gateway.status !== "authenticated") {
         saveAuthenticatedRedirect(location.pathname);
         throw redirect({ to: "/", replace: true });
      }
   },
});

function MainLayoutComponent() {
   useNotifications();
   const { updateModals } = useModals();
   const huginnWindow = useHuginnWindow();
   const clientInfo = useStorage("client-info");
   const { setValue } = useStorageStore();

   useEffect(() => {
      const lastVersion = clientInfo?.lastVersion ?? undefined;
      if (huginnWindow.version !== lastVersion) {
         setTimeout(() => {
            updateModals({ news: { isOpen: true, lastVersion } });
         }, 1000);
         setValue("client-info", { ...clientInfo, lastVersion: huginnWindow.version });
      }
   }, []);

   return (
      <div className="bg-surface-alt absolute inset-0 overflow-hidden" style={{ viewTransitionName: "main" }}>
         <WebsocketProviders>
            <Outlet />
         </WebsocketProviders>
      </div>
   );
}
