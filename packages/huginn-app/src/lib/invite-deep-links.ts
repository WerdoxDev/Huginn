import { isGuildInviteCode } from "@huginnjs/shared";
import { windowStore } from "@stores/windowStore";

import { router } from "@/router";

import { listenEvent } from "./event-handler";

function parseInviteDeepLink(value: string) {
   const url = URL.parse(value);
   if (url?.protocol !== "huginn:" || url.host !== "invite") return;

   const code = url.pathname.slice(1);
   if (!isGuildInviteCode(code)) return;

   return { to: "/invite/$code" as const, params: { code } };
}

export function initInviteDeepLinks() {
   const initial = windowStore.getState().args?.find((arg) => arg.startsWith("huginn://invite/"));
   const target = initial ? parseInviteDeepLink(initial) : undefined;
   if (target) {
      router.history.replace(router.buildLocation(target).publicHref);
   }

   listenEvent("deep_link", (value) => {
      const invite = parseInviteDeepLink(value);
      if (invite) void router.navigate(invite);
   });
}
