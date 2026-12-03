import type { PluginListenerHandle } from "@capacitor/core";

import { ForegroundService, Importance } from "@capawesome-team/capacitor-android-foreground-service";
import { analytics } from "@huginnjs/shared";
import { presenceStore } from "@stores/presenceStore";
import { storageStore } from "@stores/storageStore";
import { windowStore } from "@stores/windowStore";

import { router } from "@/router";

import { PushNotifications } from "./capacitor/push-notification-plugin";

type NotificationCallbacks = {
   onToken: (token: string) => Promise<void>;
   onError: (error: unknown) => void;
};

type NotificationRegistration = {
   register: () => Promise<void>;
   dispose: () => void;
};

export function initNotifications(callbacks: NotificationCallbacks): NotificationRegistration {
   const store = windowStore.getState();

   if (store.environment === "android") {
      return initMobileNotifications(callbacks);
   } else if (store.environment === "desktop") {
      return { register: async () => {}, dispose: initElectronNotifications() };
   }

   return { register: async () => {}, dispose: () => {} };
}

function initMobileNotifications({ onToken, onError }: NotificationCallbacks): NotificationRegistration {
   const listeners: PluginListenerHandle[] = [];
   let disposed = false;
   let ready: Promise<void> | undefined;
   let pending: { resolve: () => void; reject: (error: unknown) => void } | undefined;
   let timeout: ReturnType<typeof setTimeout> | undefined;

   function clearRegistrationTimeout() {
      clearTimeout(timeout);
      timeout = undefined;
   }

   function failRegistration(error: unknown) {
      clearRegistrationTimeout();
      pending?.reject(error);
      pending = undefined;
   }

   function removeListener(listener: PluginListenerHandle) {
      void listener.remove().catch((error) => {
         analytics.log({ body: "notification listener cleanup failed", level: "error", exception: error });
      });
   }

   async function trackListener(listener: Promise<PluginListenerHandle>) {
      const handle = await listener;
      if (disposed) removeListener(handle);
      else listeners.push(handle);
   }

   async function listen() {
      await trackListener(
         PushNotifications.addListener("registration", (token) => {
            if (disposed) return;
            clearRegistrationTimeout();
            const attempt = pending;
            pending = undefined;
            analytics.log({ body: "push notification registered", attributes: { tokenLength: token.value.length }, level: "info" });
            onToken(token.value).then(
               () => attempt?.resolve(),
               (error) => {
                  if (attempt) attempt.reject(error);
                  else if (!disposed) onError(error);
               },
            );
         }),
      );
      if (disposed) return;
      await trackListener(
         PushNotifications.addListener("registrationError", (error) => {
            if (disposed) return;
            analytics.log({ body: "push notification registration error", attributes: { error: error.error }, level: "error" });
            failRegistration(new Error(error.error));
         }),
      );
      if (disposed) return;
      await trackListener(
         PushNotifications.addListener("pushNotificationReceived", (notification) => {
            if (disposed) return;
            analytics.log({ body: "push notification received", attributes: { notification }, level: "info" });
         }),
      );
      if (disposed) return;
      await trackListener(
         PushNotifications.addListener("pushNotificationActionPerformed", async (notification) => {
            if (disposed) return;
            analytics.log({ body: "push notification action performed", attributes: { notification }, level: "info" });
            await router.navigate({ to: "/channels/@me/$channelId", params: { channelId: notification.notification.data.channelId } });
         }),
      );
   }

   return {
      async register() {
         if (!ready) {
            ready = listen().catch((error) => {
               for (const listener of listeners.splice(0)) removeListener(listener);
               ready = undefined;
               throw error;
            });
         }
         await ready;
         if (disposed) return;

         let status = await PushNotifications.checkPermissions();
         if (disposed) return;
         if (status.receive === "prompt") {
            status = await PushNotifications.requestPermissions();
         }
         if (disposed) return;

         await ForegroundService.requestPermissions();
         if (disposed) return;

         if (status.receive !== "granted") {
            analytics.log({ body: "push notification permission not granted", level: "warn" });
            return;
         }

         await PushNotifications.createChannel({
            id: "messages",
            name: "Messages",
            visibility: 1,
            lights: true,
            importance: Importance.High,
            description: "Instant messages",
            vibration: true,
         });
         if (disposed) return;
         await ForegroundService.createNotificationChannel({
            id: "background",
            name: "Background",
            description: "Background Service",
            importance: Importance.High,
         });
         if (disposed) return;

         await new Promise<void>((resolve, reject) => {
            pending = { resolve, reject };
            timeout = setTimeout(() => failRegistration(new Error("Push notification registration timed out")), 15_000);
            // The native call resolves before FCM completes; wait for its registration event instead.
            void PushNotifications.register().catch(failRegistration);
         });
      },
      dispose() {
         disposed = true;
         failRegistration(new Error("Notification setup disposed"));
         for (const listener of listeners.splice(0)) removeListener(listener);
      },
   };
}

function initElectronNotifications() {
   return window.electronAPI.onNotificationClicked(async (_, payload) => {
      analytics.log({ body: "desktop notification clicked", attributes: { payload }, level: "info" });

      window.electronAPI.showMain();
      window.electronAPI.focusMain();

      await router.navigate({ to: `/channels/@me/$channelId`, params: { channelId: payload } });
   });
}

let canSend = true;

export function sendNotification(payload: string, title: string, text: string, icon?: string) {
   const thisPresence = presenceStore.getState().session;
   const settings = storageStore.getState().getCachedValue("settings");

   if (!canSend || thisPresence.status === "dnd" || !settings.isNotificationsEnabled) {
      return;
   }

   window.electronAPI.sendNotification(title, text, payload, icon);
   canSend = false;
   setTimeout(() => {
      canSend = true;
   }, 3000);
}
