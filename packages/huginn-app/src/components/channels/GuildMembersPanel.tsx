import type { APIGuildTextChannel, APIRole, Snowflake } from "@huginnjs/shared";

import ChannelUserDetails from "@components/ChannelUserDetails";
import { useMaybeGuildMember } from "@hooks/api-hooks/userHooks";
import { useChannelMemberList } from "@hooks/useChannelMemberList";
import { useGuildRoleList } from "@hooks/useGuildRoles";
import { getChannelMemberListId } from "@huginnjs/shared";
import { getChannelOverwrites } from "@lib/guild-permissions";
import { getGuildMemberRoles, getRoleColor } from "@lib/guild-roles";
import { getUserOptions } from "@lib/queries";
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
                        <MemberRow key={row.userId} guildId={props.channel.guildId} roles={props.roles} userId={row.userId} />
                     )}
                  </div>
               );
            })}
         </div>
      </div>
   );
}

function MemberRow(props: { guildId: Snowflake; roles: APIRole[]; userId: Snowflake }) {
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
      </button>
   );
}
