import type { HuginnClient, VoiceStatus } from "@huginnjs/api";
import type { ResolvedGatewayReadyData, GatewayStatus, UserSettings } from "@huginnjs/shared";
import type { VoiceBridge } from "@lib/voice/voice-bridge";

import { syncZustandStore } from "@lib/sync-zustand";
import { createStore } from "zustand";
import { combine, subscribeWithSelector } from "zustand/middleware";

const initialStore = () => ({
   urls: undefined as import("@/types").InstanceUrls | undefined,
   voiceStatus: undefined as VoiceStatus | undefined,
   accessAddress: undefined as string | undefined,
   gatewayLatency: undefined as number | undefined,
   isAuthenticating: false,
   gatewayStatus: undefined as GatewayStatus | undefined,
   readyData: undefined as ResolvedGatewayReadyData | undefined,
   isInitialized: false,
   isLoggingOut: false,
   userSettings: undefined as UserSettings | undefined,
   client: undefined as HuginnClient<VoiceBridge> | undefined,
   readyCount: 0,
   hasSupplemental: false,
   androidUpdateUrl: undefined as string | undefined,
});

export const clientStore = createStore(
   subscribeWithSelector(
      combine(initialStore(), (set) => ({
         setUserSettings: (settings: Partial<UserSettings>) =>
            set((state) => ({ userSettings: state.userSettings ? { ...state.userSettings, ...settings } : undefined })),
      })),
   ),
);

export function isAwaitingSupplemental() {
   const { readyData, hasSupplemental } = clientStore.getState();
   return !!readyData && !hasSupplemental;
}

export function subscribeToSupplemental(client: HuginnClient<VoiceBridge>, apply: (snapshot: ResolvedGatewayReadyData) => void) {
   return clientStore.subscribe(
      (state) => (state.client === client && state.hasSupplemental ? state.readyData : undefined),
      (snapshot) => {
         if (snapshot) apply(snapshot);
      },
      { fireImmediately: true },
   );
}

syncZustandStore(clientStore, {
   name: "clientStore",
   partialize: (state) => ({
      urls: state.urls,
      voiceStatus: state.voiceStatus,
      gatewayStatus: state.gatewayStatus,
      readyData: state.readyData,
      hasSupplemental: state.hasSupplemental,
      isInitialized: state.isInitialized,
      userSettings: state.userSettings,
      readyCount: state.readyCount,
      androidUpdateUrl: state.androidUpdateUrl,
   }),
});
