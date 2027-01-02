import type { APIGuildTextChannel, APIRole, Snowflake } from "@huginnjs/shared";

import ChannelUserDetails from "@components/ChannelUserDetails";
import Tooltip from "@components/tooltip/Tooltip";
import { useMaybeGuildMember } from "@hooks/api-hooks/userHooks";
import { useChannelMemberList } from "@hooks/useChannelMemberList";
import { useGuildRoleList } from "@hooks/useGuildRoles";
import { getChannelMemberListId } from "@huginnjs/shared";
import { getChannelOverwrites } from "@lib/guild-permissions";
import { getGuildMemberRoles, getRoleColor } from "@lib/guild-roles";
import { getGuildsOptions, getUserOptions } from "@lib/queries";
import { useContextMenu } from "@stores/contextMenuStore";
import { useModals } from "@stores/modalsStore";
import { useQuery } from "@tanstack/react-query";
import { useIsPresent } from "motion/react";
import { useState } from "react";

export default function GuildMembersPanel(props: { channel: APIGuildTextChannel }) {
   const isPresent = useIsPresent();
   const roles = useGuildRoleList(props.channel.guildId);

   if (!isPresent || !roles) return null;

   const everyone = roles.find((role) => role.id === props.channel.guildId);
   if (!everyone) return null;

   const listId = getChannelMemberListId(BigInt(everyone.permissions), getChannelOverwrites(props.channel));

   return <MemberList key={`${props.channel.id}:${listId}`} channel={props.channel} listId={listId} roles={roles} />;
}

function MemberList(props: { channel: APIGuildTextChannel; listId: string; roles: APIRole[] }) {
   const { data: ownerId } = useQuery({
      ...getGuildsOptions(),
      enabled: false,
      select: (guilds) => guilds.find((guild) => guild.id === props.channel.guildId)?.ownerId,
   });
   const { parentRef, totalSize, items, list, headers } = useChannelMemberList(props.channel.guildId, props.channel.id, props.listId);

   return (
      <div ref={parentRef} className="scroll-surface scroll-super-thin h-full overflow-x-hidden overflow-y-scroll pl-2">
         <div style={{ height: totalSize }} className="relative w-full">
            {items.map((item) => {
               const group = headers.get(item.index);
               const row = list?.rows.get(item.index);

               return (
                  <div
                     key={item.key}
                     className="absolute top-0 left-0 w-full"
                     style={{ height: item.size, transform: `translateY(${item.start}px)` }}
                  >
                     {group ? (
                        <div className="text-text/70 truncate px-2 pt-4 pb-1 text-xs font-medium uppercase">
                           {props.roles.find((role) => role.id === group.id)?.name ?? group.id} - {group.count}
                        </div>
                     ) : !row || "group" in row ? (
                        <div className="flex h-full animate-pulse items-center gap-3 px-1.5">
                           <div className="size-9 rounded-full bg-white/5" />
                           <div className="h-3 w-1/2 rounded bg-white/5" />
                        </div>
                     ) : (
                        <MemberRow
                           key={row.userId}
                           guildId={props.channel.guildId}
                           roles={props.roles}
                           userId={row.userId}
                           isOwner={row.userId === ownerId}
                        />
                     )}
                  </div>
               );
            })}
         </div>
      </div>
   );
}

function MemberRow(props: { guildId: Snowflake; roles: APIRole[]; userId: Snowflake; isOwner: boolean }) {
   const { open, context, data } = useContextMenu("guild_member");
   const { updateModals } = useModals();
   const [hovered, setHovered] = useState(false);
   const member = useMaybeGuildMember(props.guildId, props.userId);
   const { data: user } = useQuery(getUserOptions(props.userId));

   if (!member || !user) return null;

   return (
      <button
         type="button"
         onContextMenu={(event) => open({ guildId: props.guildId, userId: user.id }, event)}
         data-context={context?.isOpen && data?.guildId === props.guildId && data.userId === user.id ? true : undefined}
         onClick={() => updateModals({ userProfile: { isOpen: true, userId: user.id } })}
         onMouseEnter={() => setHovered(true)}
         onMouseLeave={() => setHovered(false)}
         className="group/channel-user hover:bg-surface active:bg-surface data-context:bg-surface flex h-full w-full cursor-pointer items-center gap-x-3 rounded-md p-1.5 text-left"
      >
         <ChannelUserDetails
            userId={user.id}
            avatarHash={user.avatar}
            displayName={member.nick || user.displayName || user.username || user.id}
            nameColor={getRoleColor(getGuildMemberRoles(props.guildId, props.roles, member))}
            hovered={hovered}
            insideButton
         />
         {props.isOwner && (
            <Tooltip>
               <Tooltip.Trigger render={<span />} className="text-positive-300 mr-2 ml-auto">
                  <IconMingcuteChessKingFill />
               </Tooltip.Trigger>
               <Tooltip.Content>Guild Owner</Tooltip.Content>
            </Tooltip>
         )}
      </button>
   );
}

// MingCute core-filled/chess-king (Apache-2.0), unavailable in the installed @iconify/json.
function IconMingcuteChessKingFill() {
   return (
      <svg viewBox="0 0 24 24" className="size-5" role="img" aria-label="Guild Owner">
         <path
            fill="currentColor"
            d="M13 4h1c.233.013.441.071.625.22.637.51.401 1.568-.396 1.754L14 6h-1v1.942c.86-.529 1.778-.914 2.798-.982 2.7-.179 5.154 1.959 5.255 4.679.063 1.676-.7 3.324-1.814 4.543-.373.409-.511.507-.928.868.415.185.664.484.689.95v3c-.026.46-.305.865-.771.974L18 22H6a1 1 0 0 1-.44-.102c-.354-.173-.538-.515-.56-.898v-3c.025-.466.274-.764.687-.95-.416-.361-.554-.459-.927-.868-1.113-1.219-1.876-2.867-1.813-4.543.101-2.72 2.555-4.857 5.255-4.679 1.02.068 1.938.453 2.798.982V6h-1a1.05 1.05 0 0 1-.625-.22c-.637-.51-.401-1.568.396-1.754L10 4h1V3l.026-.229c.186-.797 1.244-1.033 1.754-.396.149.184.207.392.22.625ZM7 19v1h10v-1Z"
         />
      </svg>
   );
}
