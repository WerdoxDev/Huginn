import { savePendingInvite, type PendingInvite } from "@lib/pending-invite";
import { useNavigate } from "@tanstack/react-router";

export function useAcceptGuildInvite() {
   const navigate = useNavigate();

   return (invite: PendingInvite, options?: { replace: boolean }) => {
      savePendingInvite(invite);
      void navigate({ to: "/invite/$code/accept", params: { code: invite.code }, replace: options?.replace });
   };
}
