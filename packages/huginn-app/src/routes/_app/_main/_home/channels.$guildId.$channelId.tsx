import ChannelView from "@components/channels/ChannelView";
import { getGuildsOptions, loadChannelMessages, queryClient } from "@lib/queries";
import { findGuildTextChannel } from "@lib/query-utils";
import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/_main/_home/channels/$guildId/$channelId")({
   component: ChannelView,
   loader: async ({ params }) => {
      const guilds = await queryClient.ensureQueryData(getGuildsOptions());
      const channel = findGuildTextChannel(guilds, params.channelId, params.guildId);

      if (!channel) throw redirect({ to: "/channels/$guildId", params: { guildId: params.guildId }, replace: true });

      return loadChannelMessages(channel.id);
   },
});
