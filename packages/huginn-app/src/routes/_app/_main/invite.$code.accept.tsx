import { useJoinGuild } from "@hooks/mutations/useJoinGuild";
import { GuildInviteCard, HuginnButton } from "@huginn/frontend-shared";
import { clearPendingInvite, getPendingInvite } from "@lib/pending-invite";
import { useClientStore } from "@stores/clientStore";
import { useTheme } from "@stores/themeStore";
import { createFileRoute, Navigate, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

export const Route = createFileRoute("/_app/_main/invite/$code/accept")({
   remountDeps: ({ params }) => params.code,
   component: AcceptInvitePage,
});

function AcceptInvitePage() {
   const { code } = Route.useParams();
   const { urls } = useClientStore();
   const { themeType } = useTheme();
   const navigate = useNavigate();
   const [pending] = useState(getPendingInvite);
   const started = useRef(false);

   const { join, isMember, destination } = useJoinGuild(code, pending?.guildId);
   const hasConsent = pending?.code === code;

   useEffect(() => {
      if (!hasConsent || started.current) return;

      started.current = true;
      clearPendingInvite();

      if (isMember) {
         void navigate({ to: "/channels/$guildId", params: { guildId: pending.guildId }, replace: true });
         return;
      }

      join.mutate();
   }, [hasConsent, pending, isMember, navigate, join.mutate]);

   if (!hasConsent) return <Navigate to="/channels/@me" replace />;

   if (destination) return <Navigate to="/channels/$guildId/$channelId" params={destination} replace />;

   const message = join.isError
      ? "Couldn’t accept the invitation."
      : join.isSuccess
        ? "You’re in! Waiting for your channels…"
        : "Accepting invitation…";

   return (
      <GuildInviteCard cdn={urls!.cdn} themeType={themeType} message={message}>
         {(join.isError || join.isSuccess) && (
            <>
               <HuginnButton type="button" className="h-10 w-full" color="surface" onClick={() => navigate({ to: "/channels/@me", replace: true })}>
                  Go home
               </HuginnButton>
               {join.isError && (
                  <HuginnButton type="button" className="h-10 w-full" color="primary" onClick={() => join.mutate()}>
                     Try again
                  </HuginnButton>
               )}
            </>
         )}
      </GuildInviteCard>
   );
}
