import { useMaybeGuildMember, useMaybeUser } from "@hooks/api-hooks/userHooks";
import { type APIGuildChannel, ChannelType } from "@huginnjs/shared";
import { canViewGuildChannel } from "@lib/guild-permissions";
import { findVisibleGuildTextChannel } from "@lib/query-utils";
import { useModals } from "@stores/modalsStore";
import { useStorage } from "@stores/storageStore";
import { useThisUser } from "@stores/userStore";
import { voiceStore } from "@stores/voiceStore";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useEffect, useMemo } from "react";
import { useStore } from "zustand";

import type { AppGuild, AppGuildMember } from "@/types";

import { HuginnMenu } from "./dropdown/HuginnMenu";
import HuginnAccordion from "./HuginnAccordion";
import VoiceStatus from "./voice/VoiceStatus";

function groupChannels(guild: AppGuild, member?: AppGuildMember) {
   const sorted = (guild.channels ?? []).toSorted((a, b) => a.position - b.position);
   const categories = sorted.filter((channel) => channel.type === ChannelType.GUILD_CATEGORY);
   const categoryIds = new Set(categories.map((category) => category.id));

   const children = sorted
      .filter((channel) => channel.type !== ChannelType.GUILD_CATEGORY)
      .filter((channel) => canViewGuildChannel(guild, channel, member));
   const groups = Map.groupBy(children, ({ parentId }) => (parentId && categoryIds.has(parentId) ? parentId : null));

   const visibleCategories = categories.filter((category) => groups.has(category.id) || canViewGuildChannel(guild, category, member));

   return { categories: visibleCategories, groups };
}

export default function GuildSidebar(props: { guild: AppGuild }) {
   const { guild } = props;
   const { user } = useThisUser();
   const { updateModals } = useModals();
   const { currentInstanceId } = useStorage("settings");
   const { channelId } = useParams({ strict: false });
   const navigate = useNavigate();

   const member = useMaybeGuildMember(guild.id, user?.id);
   const { categories, groups } = useMemo(() => groupChannels(guild, member), [guild, member]);

   const channel = channelId && findVisibleGuildTextChannel(guild, channelId, member);

   const storageKey = user && `last-guild-channel:${currentInstanceId}:${user.id}:${guild.id}`;

   useEffect(() => {
      if (!storageKey || !channelId) return;

      try {
         localStorage.setItem(storageKey, channelId);
      } catch {
         // Channel history is optional when storage is unavailable.
      }
   }, [channelId, storageKey]);

   useEffect(() => {
      if (!storageKey || channelId) return;

      let savedId: string | null = null;
      try {
         savedId = localStorage.getItem(storageKey);
      } catch {
         // Fall back to the first visible text channel.
      }

      const textChannels = [null, ...categories.map((category) => category.id)]
         .flatMap((id) => groups.get(id) ?? [])
         .filter((channel) => channel.type === ChannelType.GUILD_TEXT);
      const target = textChannels.find((channel) => channel.id === savedId) ?? textChannels[0];

      if (target) {
         void navigate({ to: "/channels/$guildId/$channelId", params: { guildId: guild.id, channelId: target.id }, replace: true });
      }
   }, [categories, channelId, groups, guild.id, navigate, storageKey]);

   return (
      <nav className="bg-surface-alt flex h-full flex-col overflow-hidden rounded-l-xl">
         <div className="h-topbar flex shrink-0 items-center px-4">
            <HuginnMenu>
               <HuginnMenu.Trigger className="group text-text flex min-w-0 items-center gap-x-2 rounded-md px-2 py-1 transition-colors hover:bg-white/5 aria-expanded:bg-white/5">
                  <div className="truncate text-xl font-bold">{guild.name}</div>
                  <IconMingcuteDownFill className="size-5 shrink-0 transition-transform group-data-popup-open:rotate-180" />
               </HuginnMenu.Trigger>
               <HuginnMenu.Content align="start" className="lg:w-max" side="bottom" sideOffset={8}>
                  <HuginnMenu.Item
                     label="Invite People"
                     endSlot={<IconMingcuteUserAdd2Fill className="size-5" />}
                     disabled={!channel}
                     onClick={() => channel && updateModals({ guildInvite: { isOpen: true, guildId: guild.id, channelId: channel.id } })}
                  />
                  <HuginnMenu.Separator />
                  <HuginnMenu.Item
                     label="Guild Settings"
                     endSlot={<IconMingcuteSettings5Fill className="size-5" />}
                     onClick={() => updateModals({ guildSettings: { isOpen: true, guildId: guild.id } })}
                  />
                  <HuginnMenu.Item disabled label="Create Channel" endSlot={<IconMingcuteAddFill className="size-5" />} />
               </HuginnMenu.Content>
            </HuginnMenu>
         </div>
         <div className="bg-surface h-0.5 shrink-0" />
         <div className="scroll-super-thin border-surface h-full overflow-x-hidden overflow-y-scroll border-r-2 py-2 pl-2">
            <ChannelList guild={guild} channels={groups.get(null)} />
            <HuginnAccordion multiple defaultValue={categories.map((category) => category.id)}>
               {categories.map((category) => (
                  <HuginnAccordion.Item key={category.id} value={category.id}>
                     <HuginnAccordion.Header>
                        <HuginnAccordion.Trigger className="group text-text/70 hover:text-text flex w-full cursor-pointer items-center gap-1 py-2 pl-1 text-xs font-semibold uppercase">
                           <div className="truncate">{category.name}</div>
                           <IconMingcuteDownFill className="size-3 shrink-0 -rotate-90 transition-transform group-data-panel-open:rotate-0" />
                        </HuginnAccordion.Trigger>
                     </HuginnAccordion.Header>
                     <HuginnAccordion.Panel>
                        <ChannelList guild={guild} channels={groups.get(category.id)} />
                     </HuginnAccordion.Panel>
                  </HuginnAccordion.Item>
               ))}
            </HuginnAccordion>
         </div>
         <VoiceStatus />
      </nav>
   );
}

function ChannelList(props: { guild: AppGuild; channels?: APIGuildChannel[] }) {
   const { channels } = props;
   if (!channels?.length) return null;

   return (
      <ul className="text-text/70 flex flex-col gap-0.5 pb-2">
         {channels.map((channel) => (
            <li key={channel.id} className="text-sm font-medium">
               {channel.type === ChannelType.GUILD_TEXT ? (
                  <Link
                     preload="intent"
                     draggable={false}
                     to="/channels/$guildId/$channelId"
                     params={{ guildId: channel.guildId, channelId: channel.id }}
                     className="hover:bg-surface hover:text-text flex items-center gap-2 rounded-md px-2 py-1.5"
                     activeProps={{ className: "bg-white/10 text-text" }}
                  >
                     <div className="size-5 shrink-0 text-center text-xl leading-5">#</div>
                     <div className="truncate">{channel.name}</div>
                  </Link>
               ) : (
                  <GuildVoiceChannel guild={props.guild} channel={channel} />
               )}
            </li>
         ))}
      </ul>
   );
}

function GuildVoiceChannel(props: { guild: AppGuild; channel: APIGuildChannel }) {
   const voices = useStore(voiceStore, (state) => state.voiceStates);
   const participants = voices.filter((voice) => voice.guildId === props.guild.id && voice.channelId === props.channel.id);

   return (
      <>
         <div className="flex items-center gap-2 px-2 py-1.5">
            <IconMingcuteVolumeFill aria-label="Voice channel" className="size-5 shrink-0" />
            <div className="truncate">{props.channel.name}</div>
         </div>
         {participants.length > 0 && (
            <ul className="pl-9">
               {participants.map(({ userId }) => (
                  <VoiceParticipant key={userId} guild={props.guild} userId={userId} />
               ))}
            </ul>
         )}
      </>
   );
}

function VoiceParticipant(props: { guild: AppGuild; userId: string }) {
   const member = useMaybeGuildMember(props.guild.id, props.userId);
   const user = useMaybeUser(props.userId);

   return <li className="truncate py-1">{member?.nick || user?.displayName || user?.username || props.userId}</li>;
}
