import type { APIGuildMember, APIGuildTextChannel, APIRole } from "@huginnjs/shared";

import UserAvatar from "@components/UserAvatar";
import { useChannelMemberList } from "@hooks/useChannelMemberList";
import { getChannelMemberListId, PermissionOverwriteType } from "@huginnjs/shared";
import { getGuildsOptions } from "@lib/queries";
import { useModals } from "@stores/modalsStore";
import { usePresence } from "@stores/presenceStore";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { useIsPresent } from "motion/react";
import { useState } from "react";

export default function GuildMembersPanel(props: { channel: APIGuildTextChannel }) {
   const isPresent = useIsPresent();
   const { channel } = props;
   const { data: guild } = useQuery({
      ...getGuildsOptions(),
      select: (guilds) => guilds.find((item) => item.id === channel.guildId),
   });

   if (!isPresent || !guild) return null;

   const everyone = guild.roles.find((role) => role.id === guild.id);
   if (!everyone) return null;

   const listId = getChannelMemberListId(
      BigInt(everyone.permissions),
      channel.permissionOverwrites.map((overwrite) => ({
         targetType: overwrite.type === PermissionOverwriteType.ROLE ? "role" : "member",
         targetId: overwrite.id ?? guild.id,
         allow: BigInt(overwrite.allow ?? 0),
         deny: BigInt(overwrite.deny ?? 0),
      })),
   );

   return <MemberList key={`${channel.id}:${listId}`} channel={channel} listId={listId} roles={guild.roles} />;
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
                        <MemberRow key={row.member.user.id} member={row.member} />
                     )}
                  </div>
               );
            })}
         </div>
      </div>
   );
}

function MemberRow(props: { member: APIGuildMember }) {
   const { updateModals } = useModals();
   const [hovered, setHovered] = useState(false);
   const { user, nick } = props.member;
   const presence = usePresence(user.id);
   const offline = !presence || presence.status === "offline";

   return (
      <button
         type="button"
         onClick={() => updateModals({ userProfile: { isOpen: true, userId: user.id } })}
         onMouseEnter={() => setHovered(true)}
         onMouseLeave={() => setHovered(false)}
         className={clsx(
            "group/member hover:bg-surface active:bg-surface hover:text-text active:text-text flex h-full w-full cursor-pointer items-center gap-x-3 rounded-md p-1.5 text-left text-sm",
            offline ? "text-text/30" : "text-text/70",
         )}
      >
         <UserAvatar
            userId={user.id}
            avatarHash={user.avatar}
            animatedMode="hover"
            hovered={hovered}
            className={clsx(offline && "opacity-30", "group-hover/member:opacity-100 group-active/member:opacity-100")}
         />
         <div className="truncate">{nick || user.displayName || user.username || user.id}</div>
      </button>
   );
}
