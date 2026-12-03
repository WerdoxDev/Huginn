import { isChildWindow } from "@lib/child-window";
import { useSyncExternalStore } from "react";

// Match the lg breakpoint used by the app's Tailwind layout.
const desktopViewport = window.matchMedia?.("(min-width: 64rem)");

function subscribe(onChange: () => void) {
   if (desktopViewport) {
      desktopViewport.addEventListener("change", onChange);
      return () => desktopViewport.removeEventListener("change", onChange);
   }

   window.addEventListener("resize", onChange);
   return () => window.removeEventListener("resize", onChange);
}

function checkMobile() {
   const isDesktopViewport = desktopViewport?.matches ?? window.innerWidth >= 1024;
   return !isDesktopViewport && !isChildWindow();
}

export function useIsMobile() {
   return useSyncExternalStore(subscribe, checkMobile);
}
