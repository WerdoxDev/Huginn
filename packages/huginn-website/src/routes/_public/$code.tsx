import { isGuildInviteCode } from "@huginnjs/shared";
import { createFileRoute, notFound, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_public/$code")({
   beforeLoad: ({ params }) => {
      if (!isGuildInviteCode(params.code)) throw notFound();

      throw redirect({ href: `/app/invite/${params.code}`, reloadDocument: true, replace: true });
   },
});
