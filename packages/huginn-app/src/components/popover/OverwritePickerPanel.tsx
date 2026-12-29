import { SearchInput } from "@components/modal/settings/PermissionList";
import UserAvatar from "@components/UserAvatar";
import { useMaybeGuildMember, useMaybeUser } from "@hooks/api-hooks/userHooks";
import { HuginnLoadingIcon } from "@huginn/frontend-shared";
import { type APIRole, CONSTANTS, type Overwrite, type Snowflake, snowflake, WorkerID } from "@huginnjs/shared";
import { useClient } from "@stores/clientStore";
import { usePopover } from "@stores/popoverStore";
import { useEffect, useState } from "react";

import HuginnPopover from "./HuginnPopover";

export function RoleLabel(props: { role?: APIRole; id: Snowflake }) {
   return (
      <>
         <div className="size-3 shrink-0 rounded-full bg-white/50" style={{ backgroundColor: props.role?.color ?? undefined }} />
         <div className="truncate">{props.role?.name ?? props.id}</div>
      </>
   );
}

export function MemberLabel(props: { guildId: Snowflake; id: Snowflake }) {
   const member = useMaybeGuildMember(props.guildId, props.id);
   const user = useMaybeUser(props.id);
   const name = member?.nick || user?.displayName || user?.username || props.id;

   return (
      <>
         <UserAvatar userId={props.id} avatarHash={user?.avatar} size={1.25} hideStatus />
         <div className="truncate" title={user?.username}>
            {name}
         </div>
         {user?.username && name !== user.username && <div className="truncate text-xs text-white/50">{user.username}</div>}
      </>
   );
}

const rowClassName = "flex w-full cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-medium text-white hover:bg-white/5";
const headingClassName = "px-3 pt-3 pb-1 text-xs font-medium text-white/60 uppercase";

export default function OverwritePickerPanel() {
   const { popover, close } = usePopover("overwrite_picker");
   const [search, setSearch] = useState("");
   const data = popover?.data;
   if (!data) return null;

   function add(target: Overwrite) {
      data?.onAdd(target);
      close();
   }

   const query = search.trim().toLowerCase();
   const existing = { role: new Set<Snowflake>(), member: new Set<Snowflake>() };
   for (const target of data.targets) existing[target.targetType].add(target.targetId);

   const roles = data.roles
      .filter((role) => !existing.role.has(role.id) && role.name.toLowerCase().includes(query))
      .sort((a, b) => b.position - a.position);

   return (
      <HuginnPopover.Panel className="text-text w-full p-3 lg:w-80">
         <SearchInput autoFocus placeholder="Search roles and members" value={search} onChange={setSearch} />
         <div className="scroll-thin mt-1 max-h-[min(20rem,45dvh)] overflow-y-auto">
            {roles.length > 0 && <div className={headingClassName}>Roles</div>}
            {roles.map((role) => (
               <button
                  type="button"
                  className={rowClassName}
                  key={role.id}
                  onClick={() => add({ targetType: "role", targetId: role.id, allow: 0n, deny: 0n })}
               >
                  <RoleLabel role={role} id={role.id} />
               </button>
            ))}
            <div className={headingClassName}>Members</div>
            {query ? (
               <MemberResults key={query} guildId={data.guildId} query={query} existing={existing.member} onAdd={add} />
            ) : (
               <div className="px-3 py-2 text-sm text-white/60">Type a name to find a member.</div>
            )}
         </div>
      </HuginnPopover.Panel>
   );
}

function MemberResults(props: { guildId: Snowflake; query: string; existing: Set<string>; onAdd: (target: Overwrite) => void }) {
   const client = useClient();
   const [ids, setIds] = useState<Snowflake[] | null>();

   useEffect(() => {
      if (!client) return;

      const nonce = snowflake.generateString(WorkerID.APP);
      const matches: Snowflake[] = [];
      const timeout = window.setTimeout(() => setIds(null), 8000);
      const unlisten = client.gateway.listen("guild_members_chunk", (chunk) => {
         if (chunk.guildId !== props.guildId || chunk.nonce !== nonce) return;

         matches.push(...chunk.members.map((member) => member.user.id));
         if (chunk.chunkIndex + 1 === chunk.chunkCount) {
            window.clearTimeout(timeout);
            setIds(matches);
         }
      });
      const debounce = window.setTimeout(() => {
         client.gateway.requestGuildMembers({
            guildId: props.guildId,
            query: props.query,
            limit: CONSTANTS.GATEWAY_GUILD_MEMBER_LOOKUP_LIMIT,
            nonce,
         });
      }, 250);

      return () => {
         window.clearTimeout(debounce);
         window.clearTimeout(timeout);
         unlisten();
      };
   }, [client, props.guildId, props.query]);

   if (!client || ids === null) return <div className="px-3 py-2 text-sm text-white/60">Could not load members. Try searching again.</div>;
   if (!ids) return <HuginnLoadingIcon className="mx-auto my-2 size-5" />;

   const available = ids.filter((id) => !props.existing.has(id));
   if (!available.length) return <div className="px-3 py-2 text-sm text-white/60">No matching members to add</div>;

   return available.map((id) => (
      <button
         type="button"
         key={id}
         className={rowClassName}
         onClick={() => props.onAdd({ targetType: "member", targetId: id, allow: 0n, deny: 0n })}
      >
         <MemberLabel guildId={props.guildId} id={id} />
      </button>
   ));
}
