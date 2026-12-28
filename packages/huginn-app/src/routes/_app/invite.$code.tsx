import { useAcceptGuildInvite } from "@hooks/useAcceptGuildInvite";
import { GuildInviteCard, HuginnButton } from "@huginn/frontend-shared";
import { createInviteDeepLink } from "@huginnjs/shared";
import { clearPendingInvite } from "@lib/pending-invite";
import { getInvitePreviewOptions } from "@lib/queries";
import { useClientStore } from "@stores/clientStore";
import { useStorage } from "@stores/storageStore";
import { useTheme } from "@stores/themeStore";
import { useHuginnWindow } from "@stores/windowStore";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

export const Route = createFileRoute("/_app/invite/$code")({
   component: InvitePage,
});

function InvitePage() {
   const { code } = Route.useParams();
   const { environment } = useHuginnWindow();
   const { gatewayStatus, urls } = useClientStore();
   const settings = useStorage("settings");
   const { themeType } = useTheme();
   const navigate = useNavigate();
   const acceptInvite = useAcceptGuildInvite();

   const instanceUrls = urls ?? settings.currentUrls;
   const invite = useQuery({
      ...getInvitePreviewOptions(instanceUrls.api, code),
      refetchOnMount: "always",
      gcTime: 0,
   });

   useEffect(() => {
      clearPendingInvite();
   }, [code]);

   useEffect(() => {
      if (environment === "desktop") window.electronAPI.showMain();
   }, [environment]);

   function cancelInvite() {
      if (gatewayStatus === "authenticated") {
         void navigate({ to: "/channels/@me", replace: true });
      } else if (environment === "desktop") {
         window.electronAPI.hideMain();
      } else if (environment === "browser") {
         window.location.replace("/");
      } else {
         void navigate({ to: "/", replace: true });
      }
   }

   const guild = invite.data?.guild;
   const message = !invite.isEnabled
      ? "This invite is invalid."
      : invite.isPending
        ? "Loading invitation…"
        : invite.isError
          ? "Couldn’t load the invitation."
          : undefined;

   return (
      <div className="absolute inset-0">
         <GuildInviteCard
            invite={invite.data}
            cdn={instanceUrls.cdn}
            themeType={themeType}
            message={message}
            footer={
               environment === "browser" &&
               guild && (
                  <a className="text-primary-500 self-center text-sm hover:underline" href={createInviteDeepLink(code)}>
                     Open in desktop app
                  </a>
               )
            }
         >
            <HuginnButton type="button" className="h-10 w-full" color="surface" onClick={cancelInvite}>
               Cancel
            </HuginnButton>
            {guild && (
               <HuginnButton
                  type="button"
                  className="h-10 w-full"
                  color="primary"
                  onClick={() => acceptInvite({ code, guildId: guild.id }, { replace: true })}
               >
                  Accept invite
               </HuginnButton>
            )}
            {invite.isError && (
               <HuginnButton type="button" className="h-10 w-full" color="primary" onClick={() => invite.refetch()}>
                  Try again
               </HuginnButton>
            )}
         </GuildInviteCard>
      </div>
   );
}
