import MobileMenuButton from "@components/button/MobileMenuButton";
import TopBar from "@components/TopBar";
import { useMaybeGuildMember } from "@hooks/api-hooks/userHooks";
import { useGuildRoleList } from "@hooks/useGuildRoles";
import { useIsMobile } from "@hooks/useIsMobile";
import { ChannelType } from "@huginnjs/shared";
import { canViewGuildChannel } from "@lib/guild-permissions";
import { getGuildsOptions, queryClient } from "@lib/queries";
import { findVisibleGuildTextChannel } from "@lib/query-utils";
import { useThisUser } from "@stores/userStore";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Navigate, Outlet, useParams } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/_main/_home/channels/$guildId")({
   component: GuildLayoutComponent,
   loader: () => queryClient.ensureQueryData(getGuildsOptions()),
});

function GuildLayoutComponent() {
   const isMobile = useIsMobile();
   const { guildId } = Route.useParams();
   const { channelId } = useParams({ strict: false });
   const { user } = useThisUser();
   const member = useMaybeGuildMember(guildId, user?.id);
   const { data: guilds } = useSuspenseQuery(getGuildsOptions());
   const guild = guilds.find((item) => item.id === guildId);
   const roles = useGuildRoleList(guild?.id);

   if (!guild || !roles) return null;
   if (channelId) {
      if (findVisibleGuildTextChannel(guild, channelId, roles, member)) return <Outlet />;

      return <Navigate to="/channels/$guildId" params={{ guildId }} replace />;
   }

   const hasTextChannel = guild.channels?.some(
      (channel) => channel.type === ChannelType.GUILD_TEXT && canViewGuildChannel(guild, roles, channel, member),
   );

   return (
      <div className="flex h-full flex-col">
         {isMobile && (
            <TopBar>
               <MobileMenuButton />
            </TopBar>
         )}
         {!hasTextChannel && (
            <div className="text-text/70 flex flex-1 items-center justify-center p-4 text-center">There are no text channels to view.</div>
         )}
      </div>
   );
}
