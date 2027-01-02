import type { APIUser, PresenceUser, UserTokenPayload } from "@huginnjs/shared";

import { syncZustandStore } from "@lib/sync-zustand";
import { convertToAppUser } from "@lib/utils";
import * as jose from "jose";
import { createStore, useStore } from "zustand";
import { combine } from "zustand/middleware";

import type { AppUser } from "@/types";

import { clearMessageDrafts } from "./messageDraftStore";
import { clientStore } from "./clientStoreState";

const store = createStore(
   combine(
      {
         user: undefined as AppUser<PresenceUser<APIUser>> | undefined,
         tokenPayload: undefined as UserTokenPayload | undefined,
      },
      (set) => ({
         setUser: (user?: AppUser<PresenceUser<APIUser>>) => set({ user: user ? convertToAppUser<PresenceUser<APIUser>>(user) : undefined }),
      }),
   ),
);

export function clearUserStore() {
   clearMessageDrafts();
   store.setState({ user: undefined, tokenPayload: undefined });
}

function updateUserStore(user: APIUser, token?: string) {
   store.getState().setUser(user);
   store.setState({
      tokenPayload: token ? (jose.decodeJwt(token) as UserTokenPayload) : undefined,
   });
}

export function initUserStore() {
   const client = clientStore.getState().client;
   if (!client) {
      return;
   }

   if (client.currentUser) updateUserStore(client.currentUser, client.tokenHandler.token);

   const unlisten = client.gateway.listen("ready", (data) => {
      updateUserStore(data.user, client.tokenHandler.token);
   });

   const unlisten2 = client.gateway.listen("user_update", (d) => {
      updateUserStore(d, client.tokenHandler.token);
   });

   return () => {
      unlisten?.();
      unlisten2?.();
   };
}

export function useThisUser() {
   return useStore(store);
}

syncZustandStore(store, { name: "userStore", partialize: (state) => ({ user: state.user, tokenPayload: state.tokenPayload }) });
export const userStore = store;
