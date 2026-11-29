import type { GatewayIdentifyProperties } from "@huginnjs/shared";

import { Capacitor } from "@capacitor/core";
import { Device } from "@capacitor/device";
import { windowStore } from "@stores/windowStore";

import type { Environment } from "@/types";

const ENV_TO_CLIENT_MAP: Record<Environment, string> = {
   desktop: "Huginn Client",
   android: "Huginn Mobile",
   browser: "Huginn Web",
};

const NODE_PLATFORM_TO_OS: Record<string, string> = {
   win32: "windows",
   darwin: "macos",
   linux: "linux",
};

function getBrowserOs(): string {
   const userAgent = navigator.userAgent;
   const platform = navigator.platform;

   if (/Android/i.test(userAgent)) return "android";
   if (/iPad|iPhone|iPod/i.test(userAgent) || (platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "ios";
   if (/CrOS/i.test(userAgent)) return "chromeos";
   if (/Windows|Win32/i.test(`${userAgent} ${platform}`)) return "windows";
   if (/Macintosh|Mac OS X|MacIntel/i.test(`${userAgent} ${platform}`)) return "macos";
   if (/Linux/i.test(`${userAgent} ${platform}`)) return "linux";

   return "unknown";
}

export async function getClientProperties(): Promise<GatewayIdentifyProperties> {
   const { environment, version } = windowStore.getState();
   const osInfo = environment === "desktop" ? await window.electronAPI.getOsInfo() : undefined;
   const deviceInfo = Capacitor.getPlatform() === "android" ? await Device.getInfo() : undefined;
   const chromeVersion = navigator.userAgent.match(/Chrom(e|ium)\/([0-9]+)\./)?.[2];

   return {
      os: osInfo?.platform ? NODE_PLATFORM_TO_OS[osInfo.platform] : getBrowserOs(),
      osVersion: osInfo?.version ?? deviceInfo?.osVersion,
      osArch: osInfo?.arch,
      device: osInfo?.hostname ?? deviceInfo?.model,
      client: ENV_TO_CLIENT_MAP[environment],
      browserUserAgent: navigator.userAgent,
      browserVersion: osInfo?.chromeVersion ?? chromeVersion,
      electronVersion: osInfo?.electronVersion,
      clientVersion: version,
   };
}
