import { useGuildChannel } from "@hooks/api-hooks/channelHooks";
import { DialogBody, HuginnDialogPanel, HuginnDialogTitle, ModalCloseButton } from "@huginn/frontend-shared";
import { ChannelType } from "@huginnjs/shared";
import { useModals } from "@stores/modalsStore";
import { useEffect } from "react";

export default function ChannelTopicModal() {
   const { channelTopic: modal, updateModals } = useModals();
   const channel = useGuildChannel(modal.guildId, modal.channelId);

   useEffect(() => {
      if (modal.isOpen && !channel?.topic) updateModals({ channelTopic: { isOpen: false } });
   }, [modal.isOpen, channel?.topic, updateModals]);

   if (!channel?.topic) return null;

   const GuildIcon = channel.type === ChannelType.GUILD_VOICE ? IconMingcuteVolumeFill : IconMingcuteHashtagFill;

   return (
      <HuginnDialogPanel className="flex max-h-full flex-col lg:max-w-lg">
         <DialogBody className="min-h-0 wrap-anywhere">
            <HuginnDialogTitle
               className="pr-6"
               title="Channel Topic"
               description={
                  <>
                     <GuildIcon className="mr-2 inline-block size-5 align-middle" />
                     {channel.name}
                  </>
               }
            />
            <div className="overflow-y-auto whitespace-pre-wrap text-white select-text">{channel.topic}</div>
         </DialogBody>
         <ModalCloseButton aria-label="Close" onClick={() => updateModals({ channelTopic: { isOpen: false } })} />
      </HuginnDialogPanel>
   );
}
