import { HuginnClient } from "@huginnjs/api";
import { analytics, GatewayOperations, resolveGatewayReady } from "@huginnjs/shared";
import { isChildWindow } from "@lib/child-window";
import { getClientProperties } from "@lib/client-properties";
import { initializeGuildMemberCache } from "@lib/guild-member-cache";
import { fetchInstanceUrls, probeInstanceUrls, tryAccessAddresses } from "@lib/instances";
import { getGuildsOptions, getInitialChannels, getInitialGuilds, getInitialRelationships, queryClient } from "@lib/queries";
import { seedGuildRoles, trackUserUpdates, updateUser } from "@lib/query-utils";
import { VoiceBridge } from "@lib/voice/voice-bridge";
import { WebSocketBridge } from "@lib/websocket-bridge";
import { useStore } from "zustand";

import { clientStore } from "./clientStoreState";
import { storageStore } from "./storageStore";
import { clearUserStore } from "./userStore";
import { windowStore } from "./windowStore";

const store = clientStore;

async function handleRevokedSession(): Promise<void> {
   // An explicit logout owns navigation so it can capture the outgoing view.
   if (store.getState().isLoggingOut) return;

   localStorage.removeItem("refresh-token");
   localStorage.removeItem("access-token");
   store.getState().client?.clearSessionLocally();
   clearUserStore();
   analytics.reset();
   const { router } = await import("@/router");
   await router.navigate({ to: "/login", replace: true });
}

export function setHostnamesFromSettings() {
   store.setState({ urls: storageStore.getState().getCachedValue("settings").currentUrls });
}

export async function selectStartupInstanceAddress(): Promise<void> {
   const storage = storageStore.getState();
   const settings = storage.getCachedValue("settings");
   const instances = storage.getCachedValue("instances");
   const instance = instances.find((item) => item.id === settings.currentInstanceId);
   if (!instance) throw new Error("Selected instance was not found");

   if (!store.getState().client) {
      store.setState({ gatewayStatus: "connecting", accessAddress: undefined, gatewayLatency: undefined, isAuthenticating: false });
   }

   const { address, value } = await tryAccessAddresses(instance, settings.currentAccessAddress, async (address) => {
      const discovery = await fetchInstanceUrls(address, instance);
      await probeInstanceUrls(discovery.urls);
      store.setState({ urls: discovery.urls, accessAddress: address });
      await initializeClient();
      return discovery;
   }).catch((error) => {
      if (!store.getState().client) store.setState({ gatewayStatus: "disconnected", accessAddress: undefined });
      throw error;
   });

   await storage.setValue("settings", { ...settings, currentAccessAddress: address, currentUrls: value.urls });
   if (value.serverId && instance.serverId !== value.serverId) {
      await storage.setValue(
         "instances",
         instances.map((item) => (item.id === instance.id ? { ...item, serverId: value.serverId } : item)),
      );
   }
}

const NODE_PLATFORM_TO_UPDATE_ROUTE: Record<string, string | undefined> = {
   win32: "windows",
   linux: "linux",
};

export async function initializeClient() {
   const huginnWindowStore = windowStore.getState();
   let thisStore = store.getState();

   if (thisStore.client !== undefined) return;

   const properties = await getClientProperties();

   const client = new HuginnClient({
      rest: { api: thisStore.urls!.api },
      cdn: { url: thisStore.urls!.cdn },
      gateway: {
         url: thisStore.urls!.gateway,
         intents: 0,
         heartbeatOnHello: true,
         properties,
         createSocket(url) {
            if (typeof window.electronAPI !== "undefined") {
               return new WebSocketBridge("gateway", url);
            }
            return new WebSocket(url);
         },
      },
      voice: {
         class: VoiceBridge,
         url: thisStore.urls!.voice,
         api: thisStore.urls!.voiceApi,
         createSocket(url) {
            if (typeof window.electronAPI !== "undefined") {
               return new WebSocketBridge("voice", url);
            }
            return new WebSocket(url);
         },
      },
   });

   client.tokenHandler.onChange((token, refreshToken) => {
      if (token) localStorage.setItem("access-token", token);
      else localStorage.removeItem("access-token");
      if (refreshToken) localStorage.setItem("refresh-token", refreshToken);
      else localStorage.removeItem("refresh-token");
   });

   store.setState({ client });

   if (isChildWindow()) return;

   let connected = false;
   try {
      connected = await client.connect();
   } catch {
      // A failed handshake is another startup address failure.
   }
   if (!connected) {
      client.gateway.close();
      store.setState({ client: undefined });
      throw new Error("Gateway connection failed");
   }

   thisStore = store.getState();

   const updateRoute = huginnWindowStore.platform ? NODE_PLATFORM_TO_UPDATE_ROUTE[huginnWindowStore.platform] : undefined;
   if (window.electronAPI && thisStore.urls?.api && updateRoute) {
      const url = `${thisStore.urls!.api}/update/${updateRoute}`;
      window.electronAPI.setUpdateUrl(url);
   }

   if (huginnWindowStore.environment === "android" && thisStore.urls?.api) {
      const url = `${thisStore.urls!.api}/update/android`;
      console.log(url, import.meta.env.VITE_PUBLIC_DEV_UPDATE_PUBLISHER_URL);
      if (import.meta.env.VITE_PUBLIC_DEV_UPDATE_PUBLISHER_URL) {
         store.setState({ androidUpdateUrl: import.meta.env.VITE_PUBLIC_DEV_UPDATE_PUBLISHER_URL });
      } else {
         store.setState({ androidUpdateUrl: url });
      }
   }

   const unlisteners: Array<(() => void) | undefined> = [];

   const memberCache = initializeGuildMemberCache(client);
   let pending: (ReturnType<typeof resolveGatewayReady> & { profileUpdates: ReturnType<typeof trackUserUpdates> }) | undefined;

   function clearStartup() {
      pending?.profileUpdates.stop();
      pending = undefined;
   }

   unlisteners.push(
      memberCache.dispose,
      client.gateway.listen("reset", () => {
         clearStartup();
         memberCache.resetStartup();
         if (store.getState().client === client) store.setState({ readyData: undefined, hasSupplemental: false });
      }),
      client.gateway.listen("ready", async (data) => {
         if (store.getState().client !== client) return;

         clearStartup();
         const { ready, resolveSupplemental } = resolveGatewayReady(data);
         for (const profile of ready.profiles.values()) updateUser(profile);

         memberCache.seed(ready.guilds);
         seedGuildRoles(queryClient, ready.guilds);

         pending = { ready, resolveSupplemental, profileUpdates: trackUserUpdates() };
         store.setState({ readyData: ready, hasSupplemental: false, userSettings: ready.userSettings });
         queryClient.setQueryData(["relationships"], getInitialRelationships());
         queryClient.setQueryData(["channels", "@me"], getInitialChannels());
         queryClient.setQueryData(getGuildsOptions().queryKey, getInitialGuilds());

         store.setState((state) => ({ readyCount: state.readyCount + 1 }));
         if (store.getState().readyCount === 1) return;

         // Refresh account queries only for a fresh identification, never on resume or supplemental hydration.
         await Promise.all([
            queryClient.invalidateQueries({ queryKey: ["messages"] }),
            queryClient.invalidateQueries({ queryKey: ["expressions", data.user.id] }),
            queryClient.invalidateQueries({ queryKey: ["application-contributions", "@me"], exact: true, refetchType: "all" }),
            queryClient.invalidateQueries({ queryKey: ["auth-methods"] }),
            queryClient.invalidateQueries({ queryKey: ["devices"] }),
         ]);
      }),
      client.gateway.listen("ready_supplemental", (data) => {
         if (!pending || store.getState().client !== client) return;

         const snapshot = pending.resolveSupplemental(data);
         const { ready, profileUpdates } = pending;
         clearStartup();

         for (const profile of snapshot.profiles.values()) {
            if (!ready.profiles.has(profile.id)) updateUser({ ...profile, ...profileUpdates.updates.get(profile.id) });
         }

         memberCache.mergeSupplemental(snapshot.guilds);
         store.setState({ readyData: snapshot, hasSupplemental: true });
      }),
   );

   unlisteners.push(
      thisStore.client?.gateway.listen("presence_update", (d) => {
         updateUser(d.user);
      }),
   );

   unlisteners.push(
      thisStore.client?.gateway.listen("user_update", (d) => {
         updateUser(d);
      }),
   );

   unlisteners.push(
      thisStore.client?.gateway.listen("channel_recipient_add", (d) => {
         updateUser(d.user);
      }),
   );

   unlisteners.push(
      thisStore.client?.gateway.listen("relationship_add", (d) => {
         updateUser(d.user);
      }),
   );

   unlisteners.push(
      thisStore.client?.gateway.listen("channel_create", (d) => {
         if ("guildId" in d) return;

         for (const user of d.recipients) {
            updateUser(user);
         }
      }),
   );

   unlisteners.push(
      thisStore.client?.gateway.listen("settings_update", (d) => {
         thisStore.setUserSettings(d);
      }),
   );

   unlisteners.push(
      client.gateway.listen("status_changed", (gatewayStatus) => {
         if (store.getState().client === client) store.setState({ gatewayStatus, isAuthenticating: false });
      }),
      client.gateway.listen("send", ({ op }) => {
         if (op === GatewayOperations.IDENTIFY && store.getState().client === client) store.setState({ isAuthenticating: true });
      }),
      client.gateway.listen("latency_changed", (gatewayLatency) => {
         if (store.getState().client === client) store.setState({ gatewayLatency });
      }),
   );
   unlisteners.push(thisStore.client?.gateway.listen("session_revoked", handleRevokedSession));
   unlisteners.push(thisStore.client?.voice.listen("status_changed", (status) => store.setState({ voiceStatus: status })));
   store.setState({
      gatewayStatus: client.gateway.status,
      gatewayLatency: client.gateway.latency,
      voiceStatus: client.voice.status,
      isInitialized: true,
   });

   return () => {
      clearStartup();
      for (const unlisten of unlisteners) {
         unlisten?.();
      }
   };
}

export function useClient() {
   // biome-ignore lint/style/noNonNullAssertion: This cannot be null
   return useStore(store, (selector) => selector.client);
}

export function useClientStore() {
   return useStore(store);
}

export { clientStore };
