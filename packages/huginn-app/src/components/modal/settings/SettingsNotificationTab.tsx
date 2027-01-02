import { useErrorHandler } from "@hooks/useErrorHandler";
import { HuginnCheckbox } from "@huginn/frontend-shared";
import { useStorage } from "@stores/storageStore";
import { useHuginnWindow } from "@stores/windowStore";
import { useState } from "react";

import type { SettingsTabProps } from "@/types";

export default function SettingsNotificationTab(props: SettingsTabProps) {
   const settings = useStorage("settings");
   const { environment } = useHuginnWindow();
   const handleError = useErrorHandler();
   const [permission, setPermission] = useState(() => (environment === "browser" ? window.Notification?.permission : "granted"));

   async function handleChangeNotifications(checked: boolean) {
      if (checked && permission === "default") {
         try {
            const result = await Notification.requestPermission();
            setPermission(result);
            if (result !== "granted") return;
         } catch (error) {
            handleError(error);
            return;
         }
      }

      props.onChange?.({ isNotificationsEnabled: checked });
   }

   return (
      <div className="flex w-full flex-col items-center">
         <div className="flex w-full max-w-md flex-col items-center gap-8">
            <HuginnCheckbox
               checked={settings.isNotificationsEnabled && permission === "granted"}
               disabled={!permission || permission === "denied"}
               onChange={handleChangeNotifications}
               className="w-full"
            >
               <HuginnCheckbox.Input>Enable Notifications</HuginnCheckbox.Input>
            </HuginnCheckbox>
            {permission === "denied" && <div className="text-text/70 text-sm">Allow notifications for this site in your browser settings.</div>}
            {!permission && <div className="text-text/70 text-sm">Browser notifications are unavailable on this page.</div>}
         </div>
      </div>
   );
}
