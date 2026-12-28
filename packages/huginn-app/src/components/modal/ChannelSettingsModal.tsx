import { useMaybeGuildMember } from "@hooks/api-hooks/userHooks";
import { useErrorHandler } from "@hooks/useErrorHandler";
import { HuginnInput } from "@huginn/frontend-shared";
import { type APIGuildChannel, ChannelType } from "@huginnjs/shared";
import { getGuildMenuPermissions } from "@lib/guild-permissions";
import { getGuildsOptions } from "@lib/queries";
import { useClient } from "@stores/clientStore";
import { useModals } from "@stores/modalsStore";
import { useThisUser } from "@stores/userStore";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import type { SettingsTabType } from "@/types";

import UnsavedChangesBar from "./settings/UnsavedChangesBar";
import SettingsModalLayout from "./SettingsModalLayout";

const tabs: SettingsTabType[] = [
   {
      name: "general",
      text: "General",
      children: [{ name: "overview", text: "Overview", icon: <IconMingcuteSettings5Fill />, panelClassName: "relative min-h-0" }],
   },
];

export default function ChannelSettingsModal() {
   const { channelSettings: modal, updateModals } = useModals();
   const { user } = useThisUser();
   const member = useMaybeGuildMember(modal.guildId, user?.id);
   const { data: guild } = useQuery({
      ...getGuildsOptions(),
      enabled: false,
      select: (guilds) => guilds.find((item) => item.id === modal.guildId),
   });
   const channel = guild?.channels?.find((item) => item.id === modal.channelId);
   const canManage = guild && channel && getGuildMenuPermissions(guild, user?.id, member).canManageChannel(channel);

   useEffect(() => {
      if (modal.isOpen && !canManage) updateModals({ channelSettings: { isOpen: false } });
   }, [modal.isOpen, canManage, updateModals]);

   if (!channel || !canManage) return null;

   const label = channel.type === ChannelType.GUILD_CATEGORY ? "Category" : "Channel";

   return (
      <SettingsModalLayout
         isOpen={modal.isOpen}
         title={`${label} Settings`}
         tabs={tabs}
         renderPanel={() => <ChannelOverviewTab key={channel.id} channel={channel} label={label} />}
         onClose={() => updateModals({ channelSettings: { isOpen: false } })}
      />
   );
}

function ChannelOverviewTab(props: { channel: APIGuildChannel; label: string }) {
   const client = useClient();
   const handleError = useErrorHandler();
   const [draft, setDraft] = useState<string>();
   const name = draft ?? props.channel.name;

   const updateChannel = useMutation({
      mutationKey: ["update-guild-channel", props.channel.id],
      mutationFn: (name: string) => client!.channels.editGuildChannel(props.channel.id, { name }),
      onSuccess: () => setDraft(undefined),
      onError: handleError,
   });

   return (
      <>
         <div className="scroll-thin h-full overflow-y-auto px-3 pb-24 lg:px-5">
            <div className="mx-auto w-full max-w-xl">
               <HuginnInput value={name} onChange={(event) => setDraft(event.target.value)} disabled={updateChannel.isPending} hideMessage>
                  <HuginnInput.Label>{props.label} Name</HuginnInput.Label>
                  <HuginnInput.Wrapper>
                     <HuginnInput.Input />
                  </HuginnInput.Wrapper>
               </HuginnInput>
            </div>
         </div>
         <UnsavedChangesBar
            hasChanges={name.trim() !== props.channel.name}
            isSaving={updateChannel.isPending}
            disabled={!name.trim()}
            onReset={() => setDraft(undefined)}
            onSave={() => updateChannel.mutate(name.trim())}
         />
      </>
   );
}
