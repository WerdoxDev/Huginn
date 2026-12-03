import { useChannelStore } from "@stores/channelStore";
import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/_main/_home/channels/@me/$channelId_/$messageId")({
   beforeLoad: ({ params, preload }) => {
      if (!/^[1-9]\d{0,19}$/.test(params.channelId) || !/^[1-9]\d{0,19}$/.test(params.messageId)) {
         throw new Error("Invalid message link");
      }

      if (!preload) useChannelStore.getState().requestJumpToMessage(params.channelId, params.messageId);
      throw redirect({ to: "/channels/@me/$channelId", params: { channelId: params.channelId }, replace: true });
   },
});
