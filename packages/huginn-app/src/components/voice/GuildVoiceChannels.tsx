import type { APIGuildVoiceChannel } from "@huginnjs/shared";

import { HuginnButton } from "@huginn/frontend-shared";
import { getVoiceConnectionErrorMessage } from "@lib/voice/voice-errors";
import { useClient } from "@stores/clientStore";
import { useModals } from "@stores/modalsStore";
import { useVoiceStore } from "@stores/voiceStore";

export default function GuildVoiceChannels() {
   const client = useClient();
   const { updateModals } = useModals();
   const { voiceGuilds, voiceState, voiceStates } = useVoiceStore();

   async function join(channel: APIGuildVoiceChannel) {
      try {
         await client?.voiceManager.connectVoice(channel.guildId, channel.id);
      } catch (error) {
         updateModals({
            info: { isOpen: true, status: "error", title: "Connecting To Voice Failed", text: getVoiceConnectionErrorMessage(error) },
         });
      }
   }

   return voiceGuilds
      .filter((guild) => guild.channels.length)
      .map((guild) => (
         <li key={guild.id} className="px-2 pb-2">
            <div className="text-text/70 truncate px-2 py-2 text-xs uppercase">{guild.name} · Voice</div>
            {guild.channels
               .toSorted((a, b) => a.position - b.position)
               .map((channel) => (
                  <HuginnButton
                     key={channel.id}
                     disabled={voiceState.channelId === channel.id}
                     onClick={() => join(channel)}
                     className="text-text hover:bg-primary-800 flex w-full items-center gap-2 px-2 py-1.5 text-sm"
                  >
                     <IconMingcuteVolumeFill className="size-4 shrink-0" />
                     <span className="truncate">{channel.name}</span>
                     <span className="text-text/70 ml-auto">{voiceStates.filter((state) => state.channelId === channel.id).length}</span>
                  </HuginnButton>
               ))}
         </li>
      ));
}
