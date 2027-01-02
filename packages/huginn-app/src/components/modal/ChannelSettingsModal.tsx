import { useMaybeGuildMember } from "@hooks/api-hooks/userHooks";
import { useErrorHandler } from "@hooks/useErrorHandler";
import { useGuildRoleList } from "@hooks/useGuildRoles";
import { HuginnInput, HuginnTextArea } from "@huginn/frontend-shared";
import { ALL, type APIGuildChannel, type APIPatchGuildChannelJSONBody, ChannelType } from "@huginnjs/shared";
import { getGuildMenuPermissions, getGuildPermissions } from "@lib/guild-permissions";
import { getGuildsOptions } from "@lib/queries";
import { useClient } from "@stores/clientStore";
import { useModals } from "@stores/modalsStore";
import { useThisUser } from "@stores/userStore";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import type { SettingsTabType } from "@/types";

import ChannelPermissionsTab from "./settings/ChannelPermissionsTab";
import UnsavedChangesBar from "./settings/UnsavedChangesBar";
import SettingsModalLayout from "./SettingsModalLayout";

const tabs: SettingsTabType[] = [
   {
      name: "general",
      text: "General",
      children: [
         { name: "overview", text: "Overview", icon: <IconMingcuteSettings5Fill />, panelClassName: "relative min-h-0" },
         { name: "permissions", text: "Permissions", icon: <IconMingcuteLockFill />, panelClassName: "relative min-h-0 overflow-hidden" },
      ],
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
   const roles = useGuildRoleList(guild?.id);
   const channel = guild?.channels?.find((item) => item.id === modal.channelId);
   const canManage = guild && channel && getGuildMenuPermissions(guild, roles, user?.id, member).canManageChannel(channel);

   useEffect(() => {
      if (modal.isOpen && (!guild || !channel || (roles && !canManage))) updateModals({ channelSettings: { isOpen: false } });
   }, [modal.isOpen, guild, channel, roles, canManage, updateModals]);

   if (!guild || !channel || !roles || !canManage) return null;

   const label = channel.type === ChannelType.GUILD_CATEGORY ? "Category" : "Channel";
   const permissions = guild.ownerId === user?.id ? ALL : (getGuildPermissions(guild, roles, member, channel) ?? 0n);

   return (
      <SettingsModalLayout
         title={`${label} Settings`}
         tabs={tabs}
         renderPanel={(tab) =>
            tab.name === "permissions" ? (
               <ChannelPermissionsTab key={channel.id} guild={guild} roles={roles} channel={channel} permissions={permissions} />
            ) : (
               <ChannelOverviewTab key={channel.id} channel={channel} label={label} />
            )
         }
         onClose={() => updateModals({ channelSettings: { isOpen: false } })}
      />
   );
}

function ChannelOverviewTab(props: { channel: APIGuildChannel; label: string }) {
   const client = useClient();
   const handleError = useErrorHandler();
   const [draft, setDraft] = useState<APIPatchGuildChannelJSONBody>({});

   const name = draft.name ?? props.channel.name;
   const topic = draft.topic ?? props.channel.topic ?? "";

   const changes: APIPatchGuildChannelJSONBody = {};
   if (name.trim() !== props.channel.name) changes.name = name.trim();
   if (topic.trim() !== (props.channel.topic ?? "")) changes.topic = topic.trim() || null;

   const updateChannel = useMutation({
      mutationKey: ["update-guild-channel", props.channel.id],
      mutationFn: (body: APIPatchGuildChannelJSONBody) => client!.channels.editGuildChannel(props.channel.id, body),
      onSuccess: () => setDraft({}),
      onError: handleError,
   });

   return (
      <>
         <div className="scroll-thin h-full overflow-y-auto px-3 pb-24 lg:px-5">
            <fieldset disabled={updateChannel.isPending} className="mx-auto flex w-full max-w-xl min-w-0 flex-col gap-5">
               <HuginnInput value={name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} hideMessage>
                  <HuginnInput.Label>{props.label} Name</HuginnInput.Label>
                  <HuginnInput.Wrapper>
                     <HuginnInput.Input />
                  </HuginnInput.Wrapper>
               </HuginnInput>
               <HuginnTextArea value={topic} onChange={(event) => setDraft({ ...draft, topic: event.target.value })} hideMessage>
                  <HuginnTextArea.Label>{props.label} Topic</HuginnTextArea.Label>
                  <HuginnTextArea.Wrapper>
                     <HuginnTextArea.TextArea rows={3} />
                  </HuginnTextArea.Wrapper>
               </HuginnTextArea>
            </fieldset>
         </div>
         <UnsavedChangesBar
            hasChanges={Object.keys(changes).length > 0}
            isSaving={updateChannel.isPending}
            disabled={!name.trim()}
            onReset={() => setDraft({})}
            onSave={() => updateChannel.mutate(changes)}
         />
      </>
   );
}
