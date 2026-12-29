import ChannelCall from "@components/channels/ChannelCall";
import { useVoicePopoutBootstrap } from "@hooks/voice/useVoicePopoutBootstrap";
import { useVoiceStore } from "@stores/voiceStore";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/popout")({
   component: RouteComponent,
});

function RouteComponent() {
   const { isReady, error } = useVoicePopoutBootstrap();
   const { voiceState } = useVoiceStore();

   if (error) return <div className="text-text flex h-full items-center justify-center p-5 text-center">{error}</div>;
   if (!isReady || !voiceState.channelId) return null;

   return <ChannelCall key={voiceState.channelId} guildId={voiceState.guildId} channelId={voiceState.channelId} />;
}
