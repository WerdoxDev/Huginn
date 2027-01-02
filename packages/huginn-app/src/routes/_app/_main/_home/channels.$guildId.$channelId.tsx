import ChannelCall from "@components/channels/ChannelCall";
import ChannelTopBar from "@components/channels/ChannelTopBar";
import ChannelView from "@components/channels/ChannelView";
import { useGuildChannel } from "@hooks/api-hooks/channelHooks";
import { useIsMobile } from "@hooks/useIsMobile";
import { ChannelType } from "@huginnjs/shared";
import { getGuildRolesOptions, getGuildsOptions, loadChannelMessages, queryClient } from "@lib/queries";
import { findGuildChannel } from "@lib/query-utils";
import { useSidebarStore } from "@stores/sidebarStore";
import { createFileRoute, Navigate, redirect } from "@tanstack/react-router";
import { useEffect } from "react";

export const Route = createFileRoute("/_app/_main/_home/channels/$guildId/$channelId")({
   component: GuildChannelView,
   wrapInSuspense: true,
   loader: async ({ params }) => {
      const guilds = await queryClient.ensureQueryData(getGuildsOptions());
      if (guilds.some((guild) => guild.id === params.guildId)) {
         await queryClient.ensureQueryData(getGuildRolesOptions(params.guildId));
      }

      const channel = findGuildChannel(guilds, params.channelId, params.guildId);

      if (!channel) throw redirect({ to: "/channels/$guildId", params: { guildId: params.guildId }, replace: true });

      if (channel.type === ChannelType.GUILD_TEXT) return loadChannelMessages(channel.id);
   },
});

function GuildChannelView() {
   const { guildId, channelId } = Route.useParams();
   const channel = useGuildChannel(guildId, channelId);
   const isMobile = useIsMobile();
   const resetToCenter = useSidebarStore((state) => state.resetToCenter);

   useEffect(() => {
      if (isMobile && channel?.type === ChannelType.GUILD_VOICE) resetToCenter();
   }, [channelId, channel?.type, isMobile, resetToCenter]);

   if (!channel) return <Navigate to="/channels/$guildId" params={{ guildId }} replace />;
   if (channel.type === ChannelType.GUILD_TEXT) return <ChannelView />;

   return (
      <div className="flex h-full flex-col">
         <ChannelTopBar channel={channel} />
         <ChannelCall key={channelId} guildId={guildId} channelId={channelId} />
      </div>
   );
}
