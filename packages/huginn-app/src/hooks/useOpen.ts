import { parseGuildInviteUrl, parseMessageLink } from "@huginnjs/shared";
import { clientStore } from "@stores/clientStoreState";
import { useHuginnWindow } from "@stores/windowStore";
import { useNavigate } from "@tanstack/react-router";

export function useOpen() {
   const huginnWindow = useHuginnWindow();
   const navigate = useNavigate();

   function openUrl(url: string) {
      const webOrigin = clientStore.getState().urls?.webOrigin;
      const target = webOrigin ? parseMessageLink(url, webOrigin) : undefined;
      if (target) {
         void navigate({ to: "/channels/@me/$channelId/$messageId", params: target });
         return;
      }

      const code = webOrigin ? parseGuildInviteUrl(url, webOrigin) : undefined;
      if (code) {
         void navigate({ to: "/invite/$code", params: { code } });
         return;
      }

      if (huginnWindow.environment === "desktop") {
         window.electronAPI.openExternal(url);
      } else {
         window.open(url);
      }
   }

   return { openUrl };
}
