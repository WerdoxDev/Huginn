import { useMaybeGuildMember } from "@hooks/api-hooks/userHooks";
import { useErrorHandler } from "@hooks/useErrorHandler";
import { useGuildRoles } from "@hooks/useGuildRoles";
import { canAssignRole, canEditGuildMember, canEditRole, type Snowflake } from "@huginnjs/shared";
import { useClient } from "@stores/clientStore";
import { useContextMenu } from "@stores/contextMenuStore";
import { useThisUser } from "@stores/userStore";
import { useMutation } from "@tanstack/react-query";

import type { ContextMenuGuildMember } from "@/types";

import ContextMenu from "./ContextMenu";
import UserContextMenu from "./UserContextMenu";
import VoiceVolumeControls from "./VoiceVolumeControls";

export default function GuildMemberContextMenu() {
   const { data } = useContextMenu("guild_member");
   const { user } = useThisUser();
   if (!data) return null;

   return (
      <UserContextMenu userId={data.userId}>
         {data.isVoiceParticipant && user && user.id !== data.userId && <VoiceVolumeControls key={data.userId} userId={data.userId} />}
         <MemberRoles guildId={data.guildId} userId={data.userId} />
      </UserContextMenu>
   );
}

function MemberRoles(props: ContextMenuGuildMember) {
   const client = useClient();
   const { user } = useThisUser();
   const handleError = useErrorHandler();
   const member = useMaybeGuildMember(props.guildId, props.userId);
   const { roles, actor, ownerId } = useGuildRoles(props.guildId);

   const changeRole = useMutation({
      mutationKey: ["change-member-role", props.guildId, props.userId],
      mutationFn: (change: { roleId: Snowflake; checked: boolean }) =>
         change.checked
            ? client!.guilds.addMemberRole(props.guildId, props.userId, change.roleId)
            : client!.guilds.removeMemberRole(props.guildId, props.userId, change.roleId),
      onError: handleError,
   });

   if (!member || !roles || !actor) return null;

   const visibleRoles = roles.filter((role) => role.id !== props.guildId).sort((a, b) => b.position - a.position);
   const assigned = new Set(member.roles);
   const canEdit = canEditGuildMember(actor, {
      isSelf: props.userId === user?.id,
      isOwner: props.userId === ownerId,
      topPosition: visibleRoles.find((role) => assigned.has(role.id))?.position ?? 0,
   });

   if (!canEdit) return null;

   const roleItems = visibleRoles.map((role) => {
      const checked = assigned.has(role.id);
      const allowed = checked ? canEditRole : canAssignRole;
      const editable = allowed(actor, { position: role.position, permissions: BigInt(role.permissions) });

      return { role, checked, editable };
   });

   if (!roleItems.some((item) => item.editable)) return null;

   return (
      <ContextMenu.Submenu label="Roles">
         <div className="scroll-surface scroll-super-thin flex max-h-[60dvh] max-w-[min(20rem,80vw)] min-w-44 flex-col overflow-y-auto">
            {roleItems.map(({ role, checked, editable }) => (
               <ContextMenu.CheckboxItem
                  key={role.id}
                  label={role.name}
                  checked={checked}
                  disabled={!editable}
                  onCheckedChange={(checked) => {
                     if (changeRole.isPending) return;

                     changeRole.mutate({ roleId: role.id, checked });
                  }}
               />
            ))}
         </div>
      </ContextMenu.Submenu>
   );
}
