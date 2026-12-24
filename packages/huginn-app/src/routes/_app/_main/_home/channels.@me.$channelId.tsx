import ChannelView from "@components/channels/ChannelView";
import { loadChannelMessages } from "@lib/queries";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/_main/_home/channels/@me/$channelId")({
   component: ChannelView,
   loader: ({ params }) => loadChannelMessages(params.channelId),
});
