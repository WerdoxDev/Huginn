import type { Snowflake } from "@huginnjs/shared";

import { VoiceClient } from "@lib/voice/voice-client";
import { getVoiceConnectionErrorMessage } from "@lib/voice/voice-errors";
import { modalsStore } from "@stores/modalsStore";
import { voiceStore } from "@stores/voiceStore";
import { useIsMutating, useMutation } from "@tanstack/react-query";
import { useStore } from "zustand";

export function useJoinVoice(guildId: Snowflake | null, channelId: Snowflake) {
   const isJoined = useStore(voiceStore, (state) => state.voiceState.channelId === channelId && (state.voiceState.guildId ?? null) === guildId);
   const mutationKey = ["join-voice", guildId, channelId];
   const isJoining = useIsMutating({ mutationKey }) > 0;
   const mutation = useMutation({
      mutationKey,
      networkMode: "always",
      mutationFn: () => VoiceClient.sendMessage("connect_voice", { guildId, channelId }),
      onError(error) {
         modalsStore.getState().updateModals({
            info: {
               isOpen: true,
               status: "error",
               title: "Connecting To Voice Failed",
               text: getVoiceConnectionErrorMessage(error),
            },
         });
      },
   });

   function join() {
      if (!isJoined && !isJoining) mutation.mutate();
   }

   return { isJoined, isJoining, join };
}
