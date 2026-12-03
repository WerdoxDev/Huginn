import { analytics } from "@huginnjs/shared";
import { isChildWindow } from "@lib/child-window";
import { initNotifications } from "@lib/notification";
import { useClient } from "@stores/clientStore";
import { modalsStore } from "@stores/modalsStore";
import { useThisUser } from "@stores/userStore";
import { useHuginnWindow } from "@stores/windowStore";
import { useEffect } from "react";

export function useNotifications() {
   const client = useClient();
   const { user } = useThisUser();
   const { environment, deviceId } = useHuginnWindow();
   const userId = user?.id;

   useEffect(() => {
      if (!client || !userId || isChildWindow()) return;

      let disposed = false;
      let registering = false;
      let lastUploadedToken: string | undefined;
      let uploads = Promise.resolve();

      function closeError() {
         const { info, updateModals } = modalsStore.getState();
         if (info.action?.confirm?.callback === retry) {
            updateModals({ info: { isOpen: false } });
         }
      }

      function showError(error: unknown) {
         if (disposed) return;

         analytics.log({ body: "notification setup failed", level: "error", exception: error });
         modalsStore.getState().updateModals({
            info: {
               isOpen: true,
               status: "error",
               title: "Couldn't enable push notifications",
               text: "Push notifications may be unavailable. You can retry now or cancel and keep using Huginn.",
               action: {
                  cancel: { text: "Cancel", callback: closeError },
                  confirm: { text: "Retry", callback: retry },
               },
            },
         });
      }

      const notifications = initNotifications({
         onToken(token) {
            const upload = uploads.then(async () => {
               if (disposed || !deviceId || token === lastUploadedToken) return;

               await client.auth.sendNotificationToken({ token, deviceId });
               lastUploadedToken = token;
               analytics.log({ body: "notification token sent", attributes: { tokenLength: token.length, deviceId }, level: "info" });
            });
            // Keep later token changes retryable after an upload failure.
            uploads = upload.catch(() => {});
            return upload;
         },
         onError: showError,
      });

      async function register() {
         if (disposed || registering) return;
         registering = true;
         try {
            await notifications.register();
         } catch (error) {
            showError(error);
         } finally {
            registering = false;
         }
      }

      function retry() {
         closeError();
         void register();
      }

      void register();

      return () => {
         disposed = true;
         notifications.dispose();
         closeError();
      };
   }, [client, userId, environment, deviceId]);
}
