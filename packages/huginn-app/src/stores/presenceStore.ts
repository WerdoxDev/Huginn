import {
   ActivityType,
   CDNRoutes,
   cleanApplicationTitle,
   error,
   type APIApplicationMatcher,
   type APIGetApplicationCatalogResult,
   type APIKnownGame,
   type GatewayReadyData,
   type GatewaySession,
   type Snowflake,
   type UserPresence,
} from "@huginnjs/shared";
import { getUpdatedMembers } from "@lib/channel-member-list";
import { getHostId } from "@lib/child-window";
import { convertToAppPresence, convertToAppSession } from "@lib/utils";
import { createStore, useStore } from "zustand";
import { combine } from "zustand/middleware";
import { useShallow } from "zustand/react/shallow";

import type { ApplicationInfo, ApplicationPreferenceKey, AppPresence, CustomApplication } from "@/types";

import { clientStore, subscribeToSupplemental } from "./clientStoreState";
import { storageStore } from "./storageStore";
import { windowStore } from "./windowStore";

const initialStore = () => ({
   presences: [] as AppPresence[],
   session: {} as GatewaySession,
   activeApplication: undefined as { key: ApplicationPreferenceKey; hwnd?: number; hyprlandAddress?: string } | undefined,
});

// Slots stay stable until READY. Move the index to each new snapshot so older snapshots remain independent.
const presenceIndexes = new WeakMap<AppPresence[], Map<Snowflake, number>>();

function getIndex(presences: AppPresence[]) {
   let index = presenceIndexes.get(presences);
   if (!index) {
      index = new Map(presences.map((presence, i) => [presence.userId, i]));
      presenceIndexes.set(presences, index);
   }
   return index;
}

function upsertPresences(current: AppPresence[], updates: AppPresence[], onlyMissing = false) {
   const index = getIndex(current);
   let next = current;
   for (const presence of updates) {
      const slot = index.get(presence.userId);
      if (onlyMissing && slot !== undefined) continue;

      if (next === current) next = current.slice();
      if (slot === undefined) {
         index.set(presence.userId, next.length);
         next.push(presence);
      } else {
         next[slot] = presence;
      }
   }

   if (next !== current) {
      presenceIndexes.delete(current);
      presenceIndexes.set(next, index);
   }
   return next;
}

const store = createStore(
   combine(initialStore(), (set) => ({
      updatePresence: (userId: Snowflake, options: Partial<AppPresence>) =>
         set(({ presences }) => {
            const slot = getIndex(presences).get(userId);
            const previous = slot === undefined ? undefined : presences[slot];
            return { presences: upsertPresences(presences, [{ ...previous, ...options, userId } as AppPresence]) };
         }),
   })),
);

export function initPresenceStore() {
   const client = clientStore.getState().client;
   if (!client) return;

   function mergePresences(presences: UserPresence[], selfId?: Snowflake, onlyMissing = false) {
      const current = store.getState().presences;
      const updates = presences.filter((presence) => presence.user.id !== selfId).map(convertToAppPresence);
      const next = upsertPresences(current, updates, onlyMissing);
      if (next !== current) store.setState({ presences: next });
   }

   const initialize = (d: Pick<GatewayReadyData, "user" | "sessions">) => {
      store.setState({ presences: [], session: {} as GatewaySession });

      const session = d.sessions.find((x) => x.sessionId === client.gateway.sessionId);
      if (!session) return;

      // Display activities from every owned session, but keep the local session separate for outgoing updates.
      const presence = convertToAppPresence({
         user: { id: d.user.id },
         activities: d.sessions.flatMap((s) => s.activities),
         status: session.status,
         clientStatus: {},
      });

      store.setState({ session: convertToAppSession(session) });
      store.getState().updatePresence(d.user.id, presence);

      startCheckingForActivity();
   };

   const ready = clientStore.getState().readyData;
   if (ready) initialize(ready);

   function mergeGuildPresences({ presences }: { presences: UserPresence[] }) {
      if (presences.length) mergePresences(presences, client?.currentUser?.id);
   }

   const unlisten = client.gateway.listen("ready", initialize);
   const unlistenSupplemental = subscribeToSupplemental(client, (snapshot) => {
      mergePresences([...snapshot.presences, ...snapshot.guilds.flatMap((guild) => guild.presences)], snapshot.user.id, true);
   });
   const unlistenGuildCreate = client.gateway.listen("guild_create", mergeGuildPresences);
   const unlistenGuildMembersChunk = client.gateway.listen("guild_members_chunk", mergeGuildPresences);

   const unlistenGuildMemberList = client.gateway.listen("guild_member_list_update", (data) => {
      mergeGuildPresences({ presences: getUpdatedMembers(data).flatMap((member) => member.presence ?? []) });
   });

   const unlisten2 = client.gateway.listen("presence_update", (d) => {
      store.getState().updatePresence(d.user.id, convertToAppPresence(d));
   });

   const unlisten3 = client.gateway.listen("session_update", (d) => {
      const session = d.find((x) => x.sessionId === client.gateway.sessionId);

      if (!client.currentUser || !session) return;

      const presence = convertToAppPresence({
         user: { id: client.currentUser.id },
         activities: d.flatMap((s) => s.activities),
         status: session.status,
         clientStatus: {},
      });

      store.setState({ session: convertToAppSession(session) });
      store.getState().updatePresence(client.currentUser.id, presence);
   });

   const unlistenPreferences = storageStore.subscribe(
      (state) => state.cache["application-preferences"],
      () => syncOverlay(),
   );
   const unlistenOverlaySettings = storageStore.subscribe(
      (state) => state.cache.settings?.overlayEnabled,
      () => syncOverlay(),
   );

   const unlisten4 = client.gateway.listen("disconnected", stopCheckingForActivity);
   const unlisten5 = client.gateway.listen("resumed", startCheckingForActivity);
   const unlisten6 = client.gateway.listen("reset", stopCheckingForActivity);

   return () => {
      unlisten();
      unlistenSupplemental();
      unlistenGuildCreate();
      unlistenGuildMembersChunk();
      unlistenGuildMemberList();
      unlisten2();
      unlisten3();
      unlisten4();
      unlisten5();
      unlisten6();
      unlistenPreferences();
      unlistenOverlaySettings();
      stopCheckingForActivity();
   };
}

let overlayTarget: number | string | undefined;

function syncOverlay() {
   const active = store.getState().activeApplication;
   const preferences = storageStore.getState().getCachedValue("application-preferences");
   const enabled = storageStore.getState().getCachedValue("settings")?.overlayEnabled ?? true;
   const target = enabled && active && (preferences?.[active.key]?.overlayEnabled ?? true) ? (active.hwnd ?? active.hyprlandAddress) : undefined;

   if (target === overlayTarget) return;
   if (target) window.electronAPI.openOverlay(target, getHostId());
   else window.electronAPI.closeOverlay();
   overlayTarget = target;
}

function setActiveApplication(activeApplication: ReturnType<typeof initialStore>["activeApplication"]) {
   const previous = store.getState().activeApplication;
   if (
      previous?.key !== activeApplication?.key ||
      previous?.hwnd !== activeApplication?.hwnd ||
      previous?.hyprlandAddress !== activeApplication?.hyprlandAddress
   ) {
      store.setState({ activeApplication });
   }
   syncOverlay();
}

let activityInterval: number | undefined;
let activityGeneration = 0;
function startCheckingForActivity() {
   if (windowStore.getState().environment !== "desktop") {
      return;
   }

   stopCheckingForActivity();

   const generation = activityGeneration;
   activityInterval = window.setInterval(async () => {
      try {
         const session = store.getState().session;
         const client = clientStore.getState().client;

         if (!client?.gateway.isAuthenticated || !client.gateway.sessionId) return;

         const knownApplications = storageStore.getState().getCachedValue("application-catalog");
         const customApplications = storageStore.getState().getCachedValue("custom-applications");
         const openApplications = await window.electronAPI.getOpenApplications();
         if (generation !== activityGeneration) return;

         const knownMatch = detectKnownApplication(openApplications, knownApplications, windowStore.getState().platform);
         const customMatch = detectCustomApplication(openApplications, customApplications);

         const ourActivities = session.activities.filter((x) => x.sessionId === client.gateway.sessionId);

         if (!knownMatch && !customMatch) {
            setActiveApplication(undefined);
            // Nothing detected -> clear presence if it was set before
            if (ourActivities.length !== 0) {
               client.gateway.updatePresence({
                  activities: [],
                  status: session.status,
               });
            }
            return;
         }

         const match: {
            detected: ApplicationInfo;
            custom?: CustomApplication;
            known?: { matcher: APIApplicationMatcher; game: APIKnownGame };
         } = knownMatch ?? customMatch;

         setActiveApplication({
            key: match.known ? `known:${match.known.game.id}` : `custom:${match.custom!.exePath}`,
            hwnd: match.detected.hwnd,
            ...(match.detected.hyprlandAddress ? { hyprlandAddress: match.detected.hyprlandAddress } : {}),
         });

         const knownIconUrl = match.known?.matcher.iconHash
            ? CDNRoutes.applicationIcon(match.known.game.id, match.known.matcher.iconHash)
            : undefined;

         // Skip if we already have the activity
         if (ourActivities[0]) {
            if (match.known) {
               if (
                  match.known.matcher.id === ourActivities[0].applicationId &&
                  (knownIconUrl ? ourActivities[0].iconUrl?.endsWith(knownIconUrl) : !ourActivities[0].iconUrl)
               ) {
                  return;
               }
            } else if (match.custom) {
               if (match.custom.title === ourActivities[0].name) {
                  return;
               }
            }
         }

         let iconUrl = knownIconUrl;
         if (match.custom && match.detected.icon && client.currentUser) {
            const iconHash = await client.applications.uploadIcon({ icon: match.detected.icon });
            iconUrl = CDNRoutes.applicationIcon(client.currentUser.id, iconHash);
         }

         client.gateway.updatePresence({
            activities: [
               {
                  name: match.known?.game.canonicalName ?? match.custom?.title ?? "Unknown",
                  type: ActivityType.PLAYING,
                  createdAt: new Date().getTime(),
                  startedAt: new Date().getTime(),
                  iconUrl,
                  applicationId: match.known?.matcher.id,
               },
            ],
            status: session.status,
         });
      } catch (e) {
         error("app:presence-store", "Error when checking activity:", e);
      }
   }, 5000);
}

function stopCheckingForActivity() {
   activityGeneration++;
   setActiveApplication(undefined);
   if (activityInterval) {
      clearInterval(activityInterval);
      activityInterval = undefined;
   }
}

export function detectKnownApplication(applications: ApplicationInfo[], catalog: APIGetApplicationCatalogResult, platform?: string) {
   const games = new Map(catalog.games.map((game) => [game.id, game]));
   let bestMatch:
      | {
           detected: ApplicationInfo;
           known: { matcher: APIApplicationMatcher; game: APIKnownGame };
           score: number;
           matcherTitleMatches: boolean;
        }
      | undefined;

   for (const application of applications) {
      const exePathParts = application.exePath?.split(/[/\\]+/).filter(Boolean);
      const exeNames = exePathParts ? [exePathParts.at(-1), exePathParts.length > 1 ? exePathParts.slice(-2).join("/") : undefined] : [];
      const windowTitle = cleanApplicationTitle(application.windowTitle);

      for (const matcher of catalog.matchers) {
         if (matcher.platform !== "unknown" && platform && matcher.platform !== platform) continue;

         const game = games.get(matcher.knownGameId);
         if (!game) continue;

         const exeMatchScore = matcher.exeNames.reduce((score, matcherExeName) => {
            const normalizedMatcherExeName = matcherExeName.replaceAll("\\", "/");
            const candidateIndex = exeNames.indexOf(normalizedMatcherExeName);
            return Math.max(score, candidateIndex === 1 ? 2 : candidateIndex === 0 ? 1 : 0);
         }, 0);
         const exeMatches = exeMatchScore > 0;
         const matcherTitleMatches = matcher.windowTitles.some((title) => cleanApplicationTitle(title) === windowTitle);
         const knownTitles = [game.canonicalName, ...game.aliases].map(cleanApplicationTitle);
         const titleMatches = matcherTitleMatches || knownTitles.includes(windowTitle);
         const commandLineMatches = matcher.commandLinePatterns.every((pattern) => application.cmdLine?.includes(pattern) === true);

         if ((exeMatches || titleMatches) && commandLineMatches) {
            const score = matcher.commandLinePatterns.length + exeMatchScore + Number(titleMatches) + Number(matcher.platform === platform);

            // Prefer a variant's own title over shared game aliases when evidence is otherwise equal.
            if (!bestMatch || score > bestMatch.score || (score === bestMatch.score && matcherTitleMatches && !bestMatch.matcherTitleMatches)) {
               bestMatch = { detected: application, known: { matcher, game }, score, matcherTitleMatches };
            }
         }
      }
   }

   if (bestMatch) {
      return { detected: bestMatch.detected, known: bestMatch.known };
   }
}

function detectCustomApplication(applications: ApplicationInfo[], customApplications: CustomApplication[]) {
   const match = applications.flatMap((x) => {
      const found = customApplications?.find((y) => y.exePath === x.exePath);
      return found ? [{ detected: x, custom: found }] : [];
   })[0];

   return match;
}

export function usePresence(userId?: Snowflake) {
   return useStore(store, ({ presences }) => {
      if (!userId) return;
      const slot = getIndex(presences).get(userId);
      return slot === undefined ? undefined : presences[slot];
   });
}

export function usePresences(userIds: Snowflake[]) {
   const presences = useStore(
      store,
      useShallow((state) => {
         const index = getIndex(state.presences);
         const selected: AppPresence[] = [];
         for (const id of new Set(userIds)) {
            const slot = index.get(id);
            if (slot !== undefined) selected.push(state.presences[slot]);
         }
         return selected;
      }),
   );

   function getPresence(userId: Snowflake) {
      return presences.find((x) => x.userId === userId);
   }

   return { presences, getPresence };
}

export const presenceStore = store;

export function usePresenceStore() {
   return useStore(store);
}
