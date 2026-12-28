import type { APIGuildTextChannel, Snowflake } from "@huginnjs/shared";

import ChannelUserDetails from "@components/ChannelUserDetails";
import { useMaybeGuildMember } from "@hooks/api-hooks/userHooks";
import { useChannelMemberList } from "@hooks/useChannelMemberList";
import { getChannelMemberListId } from "@huginnjs/shared";
import { getChannelOverwrites } from "@lib/guild-permissions";
import { getGuildMemberRoles, getRoleColor } from "@lib/guild-roles";
import { getGuildsOptions, getUserOptions } from "@lib/queries";
import { useContextMenu } from "@stores/contextMenuStore";
import { useModals } from "@stores/modalsStore";
import { useQuery } from "@tanstack/react-query";
import { useIsPresent } from "motion/react";
import { useState } from "react";

import type { AppGuild } from "@/types";

export default function GuildMembersPanel(props: { channel: APIGuildTextChannel }) {
   const isPresent = useIsPresent();
   const { data: guild } = useQuery({
      ...getGuildsOptions(),
      select: (guilds) => guilds.find((item) => item.id === props.channel.guildId),
   });

   if (!isPresent || !guild) return null;

   const everyone = guild.roles.find((role) => role.id === guild.id);
   if (!everyone) return null;

   const listId = getChannelMemberListId(BigInt(everyone.permissions), getChannelOverwrites(props.channel));

   return <MemberList key={`${props.channel.id}:${listId}`} channel={props.channel} listId={listId} guild={guild} />;
}

function MemberList(props: { channel: APIGuildTextChannel; listId: string; guild: AppGuild }) {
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
                           {props.guild.roles.find((role) => role.id === group.id)?.name ?? group.id} - {group.count}
                        </div>
                     ) : !row || "group" in row ? (
                        <div className="flex h-full animate-pulse items-center gap-3 px-1.5">
                           <div className="size-9 rounded-full bg-white/5" />
                           <div className="h-3 w-1/2 rounded bg-white/5" />
                        </div>
                     ) : (
                        <MemberRow key={row.userId} guild={props.guild} userId={row.userId} />
                     )}
                  </div>
               );
            })}
         </div>
      </div>
   );
}

function MemberRow(props: { guild: AppGuild; userId: Snowflake }) {
   const { open, context, data } = useContextMenu("guild_member");
   const { updateModals } = useModals();
   const [hovered, setHovered] = useState(false);
   const member = useMaybeGuildMember(props.guild.id, props.userId);
   const { data: user } = useQuery(getUserOptions(props.userId));

   if (!member || !user) return null;

   return (
      <button
         type="button"
         onContextMenu={(event) => open({ guildId: props.guild.id, userId: user.id }, event)}
         data-context={context?.isOpen && data?.guildId === props.guild.id && data.userId === user.id ? true : undefined}
         onClick={() => updateModals({ userProfile: { isOpen: true, userId: user.id } })}
         onMouseEnter={() => setHovered(true)}
         onMouseLeave={() => setHovered(false)}
         className="group/channel-user hover:bg-surface active:bg-surface data-context:bg-surface flex h-full w-full cursor-pointer items-center gap-x-3 rounded-md p-1.5 text-left"
      >
         <ChannelUserDetails
            userId={user.id}
            avatarHash={user.avatar}
            displayName={member.nick || user.displayName || user.username || user.id}
            nameColor={getRoleColor(getGuildMemberRoles(props.guild, member))}
            hovered={hovered}
            insideButton
         />
      </button>
   );
}
