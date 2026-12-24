import MobileMenuButton from "@components/button/MobileMenuButton";
import TopBar from "@components/TopBar";
import { useIsMobile } from "@hooks/useIsMobile";
import { getGuildsOptions, queryClient } from "@lib/queries";
import { createFileRoute, Outlet, useParams } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/_main/_home/channels/$guildId")({
   component: GuildLayoutComponent,
   loader: () => queryClient.ensureQueryData(getGuildsOptions()),
});

function GuildLayoutComponent() {
   const isMobile = useIsMobile();

   const { channelId } = useParams({ strict: false });

   if (channelId) return <Outlet />;
   if (!isMobile) return null;

   return (
      <TopBar>
         <MobileMenuButton />
      </TopBar>
   );
}
