import { useMaybeGuildMember } from "@hooks/api-hooks/userHooks";
import { useChannelReorder } from "@hooks/useChannelReorder";
import { useElapsedTime } from "@hooks/useElapsedTime";
import { useGuildRoleList } from "@hooks/useGuildRoles";
import { useJoinVoice } from "@hooks/voice/useJoinVoice";
import {
   type APIGuildChannel,
   type APIGuildTextChannel,
   type APIGuildVoiceChannel,
   type APIRole,
   ChannelType,
   type GatewayVoiceState,
} from "@huginnjs/shared";
import { canViewGuildChannel, getGuildMenuPermissions } from "@lib/guild-permissions";
import { getGuildMemberOptions, getUserOptions } from "@lib/queries";
import { clientStore } from "@stores/clientStore";
import { useContextMenu } from "@stores/contextMenuStore";
import { modalsStore, useModals } from "@stores/modalsStore";
import { useChannelReadState } from "@stores/readStateStore";
import { useSidebarStore } from "@stores/sidebarStore";
import { useStorage } from "@stores/storageStore";
import { useThisUser } from "@stores/userStore";
import { voiceStore } from "@stores/voiceStore";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import clsx from "clsx";
import { type ReactNode, useEffect, useMemo } from "react";
import { useStore } from "zustand";

import type { AppGuild, AppGuildMember } from "@/types";

import { HuginnMenu } from "./dropdown/HuginnMenu";
import HuginnAccordion from "./HuginnAccordion";
import Tooltip from "./tooltip/Tooltip";
import UserAvatar from "./UserAvatar";
import VoiceStatus from "./voice/VoiceStatus";

function groupChannels(guild: AppGuild, roles: APIRole[] | undefined, member?: AppGuildMember) {
   const sorted = (guild.channels ?? []).toSorted((a, b) => a.position - b.position);
   const categories = sorted.filter((channel) => channel.type === ChannelType.GUILD_CATEGORY);
   const categoryIds = new Set(categories.map((category) => category.id));

   const children = sorted
      .filter((channel) => channel.type !== ChannelType.GUILD_CATEGORY)
      .filter((channel) => canViewGuildChannel(guild, roles, channel, member));
   const groups = Map.groupBy(children, ({ parentId }) => (parentId && categoryIds.has(parentId) ? parentId : null));

   const accessible = new Set(categories.filter((category) => canViewGuildChannel(guild, roles, category, member)).map((category) => category.id));
   const visibleCategories = categories.filter((category) => groups.has(category.id) || accessible.has(category.id));

   return { categories: visibleCategories, groups, accessible };
}

export default function GuildSidebar(props: { guild: AppGuild }) {
   const { guild } = props;
   const client = useStore(clientStore, (state) => state.client);
   const { user } = useThisUser();
   const { updateModals } = useModals();
   const { open } = useContextMenu("guild_channel");
   const { currentInstanceId } = useStorage("settings");
   const { channelId } = useParams({ strict: false });
   const navigate = useNavigate();

   const member = useMaybeGuildMember(guild.id, user?.id);
   const roles = useGuildRoleList(guild.id);
   const channelGroups = useMemo(() => groupChannels(guild, roles, member), [guild, roles, member]);

   const { categories, groups } = channelGroups;

   const { canOpenSettings, canCreateChannel, canInvite, canManageChannel } = getGuildMenuPermissions(guild, roles, user?.id, member);
   const reorder = useChannelReorder(guild.id, channelGroups, canManageChannel);
   const channel = guild.channels?.find((item) => item.id === channelId && canInvite(item));

   const banner = guild.banner && client?.cdn.guildBanner(guild.id, guild.banner);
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

      const channels = [null, ...categories.map((category) => category.id)].flatMap((id) => groups.get(id) ?? []);
      const target =
         channels.find((channel) => channel.id === savedId) ?? channels.find((channel) => channel.type === ChannelType.GUILD_TEXT) ?? channels[0];

      if (target) {
         void navigate({ to: "/channels/$guildId/$channelId", params: { guildId: guild.id, channelId: target.id }, replace: true });
      }
   }, [categories, channelId, groups, guild.id, navigate, storageKey]);

   function handleInvite() {
      if (!channel) return;

      updateModals({ guildInvite: { isOpen: true, guildId: guild.id, channelId: channel.id } });
   }

   return (
      <nav className="bg-surface-alt relative flex h-full flex-col overflow-hidden rounded-l-xl">
         {banner && (
            <div className="relative h-36 w-full shrink-0">
               <img src={banner} alt="" className="size-full object-cover" />
               <div className="absolute inset-0 bg-linear-to-b from-black/70 to-transparent to-75%" />
            </div>
         )}
         <div
            className={clsx(
               "h-topbar flex shrink-0 items-center justify-between gap-2 px-4",
               banner && "absolute inset-x-0 top-0 transition hover:bg-black/25 hover:backdrop-blur-md focus-within:bg-black/25 focus-within:backdrop-blur-md",
            )}
         >
            <HuginnMenu>
               <HuginnMenu.Trigger
                  className={clsx(
                     "group flex min-w-0 items-center gap-x-2 rounded-md px-2 py-1 transition-colors hover:bg-white/5",
                     banner ? "text-white" : "text-text",
                  )}
               >
                  <div className="truncate text-xl font-bold">{guild.name}</div>
                  <IconMingcuteDownFill className="size-5 shrink-0 transition-transform group-data-popup-open:rotate-180" />
               </HuginnMenu.Trigger>
               <HuginnMenu.Content align="start" className="lg:w-max" side="bottom" sideOffset={8}>
                  {channel && (
                     <>
                        <HuginnMenu.Item label="Invite People" endSlot={<IconMingcuteUserAdd2Fill className="size-5" />} onClick={handleInvite} />
                        <HuginnMenu.Separator />
                     </>
                  )}
                  {canOpenSettings && (
                     <HuginnMenu.Item
                        label="Guild Settings"
                        endSlot={<IconMingcuteSettings5Fill className="size-5" />}
                        onClick={() => updateModals({ guildSettings: { isOpen: true, guildId: guild.id } })}
                     />
                  )}
                  <HuginnMenu.Item
                     disabled={!canCreateChannel}
                     label="Create Channel"
                     endSlot={<IconMingcuteAddFill className="size-5" />}
                     onClick={() => updateModals({ createChannel: { isOpen: true, guildId: guild.id, parentId: null } })}
                  />
                  <HuginnMenu.Item
                     disabled={!canCreateChannel}
                     label="Create Category"
                     endSlot={<IconMingcuteFolderOpenFill className="size-5" />}
                     onClick={() => updateModals({ createChannel: { isOpen: true, guildId: guild.id, parentId: null, isCategory: true } })}
                  />
               </HuginnMenu.Content>
            </HuginnMenu>
            {channel && (
               <Tooltip>
                  <Tooltip.Trigger
                     type="button"
                     aria-label="Invite People"
                     className="hover:bg-surface active:bg-surface shrink-0 rounded-lg p-1.5 text-white/80 transition-colors hover:text-white active:text-white"
                     onClick={handleInvite}
                  >
                     <IconMingcuteUserAdd2Fill className="size-5" />
                  </Tooltip.Trigger>
                  <Tooltip.Content>Invite People</Tooltip.Content>
               </Tooltip>
            )}
         </div>
         <div className="bg-surface h-0.5 shrink-0" />
         <div
            ref={reorder.listRef}
            className="scroll-super-thin border-surface relative h-full overflow-x-hidden overflow-y-scroll border-r-2 py-2"
            onContextMenu={(event) => {
               if (canCreateChannel) open({ guildId: guild.id, channelId: null }, event);
            }}
         >
            {reorder.drag?.target && (
               <div
                  className="bg-primary-400 pointer-events-none absolute inset-x-2 z-10 h-0.5 rounded-full"
                  style={{ top: reorder.drag.target.line }}
               />
            )}
            <ChannelList reorder={reorder} canManageChannel={canManageChannel} channels={groups.get(null)} />
            <HuginnAccordion multiple defaultValue={categories.map((category) => category.id)}>
               {categories.map((category) => (
                  <HuginnAccordion.Item
                     data-category={category.id}
                     className={clsx(reorder.drag?.id === category.id && "opacity-50")}
                     key={category.id}
                     value={category.id}
                  >
                     <HuginnAccordion.Header data-heading={category.id} className="pl-2">
                        <ChannelRow reorder={reorder} channel={category} canManage={canManageChannel(category)} canCreateChannel={canCreateChannel}>
                           <HuginnAccordion.Trigger className="group text-text/70 group-hover:text-text flex w-full cursor-pointer items-center gap-1 py-2 pl-1 text-xs font-semibold uppercase">
                              <div className="truncate">{category.name}</div>
                              <IconMingcuteDownFill className="size-3 shrink-0 -rotate-90 transition-transform group-data-panel-open:rotate-0" />
                           </HuginnAccordion.Trigger>
                        </ChannelRow>
                     </HuginnAccordion.Header>
                     <HuginnAccordion.Panel>
                        <ChannelList reorder={reorder} canManageChannel={canManageChannel} channels={groups.get(category.id)} />
                     </HuginnAccordion.Panel>
                  </HuginnAccordion.Item>
               ))}
            </HuginnAccordion>
         </div>
         <VoiceStatus />
      </nav>
   );
}

type ChannelReorder = ReturnType<typeof useChannelReorder>;

function ChannelRow(props: {
   reorder: ChannelReorder;
   channel: APIGuildChannel;
   canManage: boolean;
   canCreateChannel?: boolean;
   children: ReactNode;
}) {
   const { open } = useContextMenu("guild_channel");
   const updateModals = useStore(modalsStore, (state) => state.updateModals);
   const { guildId, id, type } = props.channel;
   const canEditVoiceChannel = type === ChannelType.GUILD_VOICE && props.canManage;
   const editLabel = type === ChannelType.GUILD_CATEGORY ? "Edit Category" : "Edit Channel";
   const selected = useParams({ strict: false, select: (params) => params.channelId === id });

   return (
      <div
         className={clsx(
            "group",
            props.canManage && "relative select-none",
            props.canManage && (props.canCreateChannel ? "lg:*:first:pr-14" : "lg:*:first:pr-8"),
            canEditVoiceChannel && "group/voice lg:not-hover:not-focus-within:*:first:pr-2",
         )}
         {...(props.canManage && props.reorder.rowProps(props.channel))}
         onContextMenu={(event) => open({ guildId, channelId: id }, event)}
      >
         {props.children}
         {props.canManage && (
            <div
               className={clsx(
                  "absolute top-1/2 right-2 hidden -translate-y-1/2 gap-1 text-white lg:flex",
                  canEditVoiceChannel
                     ? "lg:pointer-events-none lg:opacity-0 lg:group-focus-within/voice:pointer-events-auto lg:group-focus-within/voice:opacity-100 lg:group-hover/voice:pointer-events-auto lg:group-hover/voice:opacity-100"
                     : !selected && "lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100",
               )}
            >
               <Tooltip>
                  <Tooltip.Trigger
                     type="button"
                     aria-label={editLabel}
                     onClick={() => updateModals({ channelSettings: { isOpen: true, guildId, channelId: id } })}
                  >
                     <IconMingcuteSettings5Fill className="size-5" />
                  </Tooltip.Trigger>
                  <Tooltip.Content>{editLabel}</Tooltip.Content>
               </Tooltip>
               {props.canCreateChannel && (
                  <Tooltip>
                     <Tooltip.Trigger
                        type="button"
                        aria-label="Create Channel"
                        onClick={() => updateModals({ createChannel: { isOpen: true, guildId, parentId: id } })}
                     >
                        <IconMingcuteAddFill className="size-5" />
                     </Tooltip.Trigger>
                     <Tooltip.Content>Create Channel</Tooltip.Content>
                  </Tooltip>
               )}
            </div>
         )}
      </div>
   );
}

function ChannelList(props: {
   reorder: ChannelReorder;
   channels?: (APIGuildTextChannel | APIGuildVoiceChannel)[];
   canManageChannel: (channel: APIGuildChannel) => boolean;
}) {
   const { channels } = props;
   if (!channels?.length) return null;

   return (
      <ul className="text-text/50 flex flex-col gap-0.5 pb-2 pl-2">
         {channels.map((channel) => (
            <li
               key={channel.id}
               data-channel={channel.id}
               className={clsx("text-sm font-medium", props.reorder.drag?.id === channel.id && "opacity-50")}
            >
               <ChannelRow reorder={props.reorder} channel={channel} canManage={props.canManageChannel(channel)}>
                  {channel.type === ChannelType.GUILD_TEXT ? <TextChannelLink channel={channel} /> : <VoiceChannelButton channel={channel} />}
               </ChannelRow>
               {channel.type === ChannelType.GUILD_VOICE && <VoiceParticipants channel={channel} />}
            </li>
         ))}
      </ul>
   );
}

function TextChannelLink(props: { channel: APIGuildTextChannel }) {
   const { guildId, id, name } = props.channel;
   const readState = useChannelReadState(id);
   const unread = (readState?.unreadCount ?? 0) > 0;

   return (
      <Link
         preload="intent"
         draggable={false}
         to="/channels/$guildId/$channelId"
         params={{ guildId, channelId: id }}
         className="group-hover:bg-surface relative flex items-center gap-2 rounded-md px-2 py-1.5"
         activeProps={{ className: "bg-white/10 text-text group-hover:bg-white/10!" }}
      >
         {unread && (
            <div className="bg-text absolute -left-2 h-2 w-1 rounded-r-full">
               <div className="sr-only">Unread messages</div>
            </div>
         )}
         <IconMingcuteHashtagFill className="size-5 shrink-0" />
         <div className={clsx("group-hover:text-text truncate", unread && "text-text")}>{name}</div>
      </Link>
   );
}

function VoiceChannelButton(props: { channel: APIGuildVoiceChannel }) {
   const { guildId, id, name } = props.channel;
   const { isJoined, isJoining, join } = useJoinVoice(guildId, id);
   const selected = useParams({ strict: false, select: (params) => params.channelId === id });
   const navigate = useNavigate();

   function handleClick() {
      if (selected) useSidebarStore.getState().closeLeft();
      else void navigate({ to: "/channels/$guildId/$channelId", params: { guildId, channelId: id } });

      join();
   }

   return (
      <button
         type="button"
         aria-label={isJoining ? `Joining ${name}` : isJoined ? `Connected to ${name}` : `Join ${name}`}
         aria-busy={isJoining}
         aria-current={selected ? "page" : undefined}
         onClick={handleClick}
         className={clsx(
            "group-hover:bg-surface flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left active:bg-white/10",
            selected && "text-text bg-white/10 group-hover:bg-white/10!",
         )}
      >
         <IconMingcuteVolumeFill className={clsx("size-5 shrink-0", isJoined && "text-positive-300")} />
         <div className={clsx("group-hover:text-text truncate", isJoined && "text-text")}>{name}</div>
         {isJoined && <VoiceChannelTimer />}
      </button>
   );
}

function VoiceChannelTimer() {
   const joinedAt = useStore(voiceStore, (state) => state.voiceJoinedAt);
   const { getFormattedDuration } = useElapsedTime(joinedAt);

   return (
      <div className="text-positive-300 ml-auto shrink-0 text-xs tabular-nums lg:group-focus-within/voice:hidden lg:group-hover/voice:hidden">
         {getFormattedDuration("compact")}
      </div>
   );
}

function VoiceParticipants(props: { channel: APIGuildVoiceChannel }) {
   const voices = useStore(voiceStore, (state) => state.voiceStates);
   const participants = voices.filter((voice) => voice.guildId === props.channel.guildId && voice.channelId === props.channel.id);
   if (!participants.length) return null;

   return (
      <ul className="text-text/70 mt-1 pl-8">
         {participants.map((voice) => (
            <VoiceParticipant key={voice.userId} guildId={props.channel.guildId} voice={voice} />
         ))}
      </ul>
   );
}

function VoiceParticipant(props: { guildId: string; voice: GatewayVoiceState }) {
   const { voice } = props;
   const { open, context, data } = useContextMenu("guild_member");
   const { updateModals } = useModals();
   const { data: member, isPending } = useQuery(getGuildMemberOptions(props.guildId, voice.userId));
   // Fetching a member also fills the user cache.
   const { data: user } = useQuery({ ...getUserOptions(voice.userId), enabled: !isPending });

   const locallyMuted = useStore(
      clientStore,
      (state) => state.userSettings?.voicePreferences?.find((item) => item.userId === voice.userId)?.isMicrophoneMuted,
   );

   const menuOpen = context?.isOpen && data?.isVoiceParticipant && data.guildId === props.guildId && data.userId === voice.userId;
   const name = member?.nick || user?.displayName || user?.username || voice.userId;

   return (
      <li>
         <button
            type="button"
            onClick={() => updateModals({ userProfile: { isOpen: true, userId: voice.userId } })}
            onContextMenu={(event) => open({ guildId: props.guildId, userId: voice.userId, isVoiceParticipant: true }, event)}
            data-context={menuOpen || undefined}
            className="hover:bg-surface hover:text-text data-context:bg-surface flex w-full cursor-pointer items-center gap-2 rounded-md p-1 text-left font-normal"
         >
            <UserAvatar userId={voice.userId} avatarHash={user?.avatar} size={1.5} hideStatus animatedMode="never" />
            <div className="flex-1 truncate">{name}</div>
            <div className="flex shrink-0 items-center gap-1">
               {(voice.isAudioMuted || locallyMuted) && (
                  <IconMingcuteMicOffFill aria-label={locallyMuted ? "Muted by you" : "Muted"} className="text-negative-300 size-4" />
               )}
               {voice.isAudioDeafened && <IconMingcuteVolumeOffFill aria-label="Deafened" className="text-negative-300 size-4" />}
               {voice.isCameraOn && <IconMingcuteCamera2Fill aria-label="Camera on" className="text-positive-300 size-4" />}
               {(voice.isScreenSharing || voice.isAudioStreaming) && (
                  <div className="bg-negative-500 text-tiny rounded px-1 font-bold text-white">LIVE</div>
               )}
            </div>
         </button>
      </li>
   );
}
