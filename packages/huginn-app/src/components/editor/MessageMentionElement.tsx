import { useChannel } from "@hooks/api-hooks/channelHooks";
import { useMaybeUser } from "@hooks/api-hooks/userHooks";
import { useGuildRoleList } from "@hooks/useGuildRoles";
import { ChannelType, type Snowflake } from "@huginnjs/shared";
import { getMessageChannel } from "@lib/query-utils";
import { useModals } from "@stores/modalsStore";
import { clsx } from "clsx";

import type { MentionElement } from "@/index";

const mentionClass = "ring-primary-500 inline-block rounded px-1 align-baseline text-white ring-1";

export function RoleMentionLabel(props: { guildId: Snowflake; roleId: Snowflake }) {
   const roles = useGuildRoleList(props.guildId);
   const role = roles?.find((item) => item.id === props.roleId);

   return <span style={{ color: role?.color ?? undefined }}>@{role?.name ?? "unknown-role"}</span>;
}

export default function MessageMentionElement(props: { element: MentionElement; channelId: Snowflake }) {
   const element = props.element;
   const channel = useChannel(element.mentionType === "owner" ? props.channelId : undefined);
   const user = useMaybeUser(
      element.mentionType === "user" ? element.userId : channel?.type === ChannelType.GROUP_DM ? channel.ownerId : undefined,
   );
   const { updateModals } = useModals();

   if (element.mentionType === "role" || element.mentionType === "here") {
      const target = getMessageChannel(props.channelId);
      if (target?.type !== ChannelType.GUILD_TEXT) return element.mentionType === "role" ? `<@&${element.roleId}>` : `@${element.usedText}`;

      if (element.mentionType === "role") {
         return (
            <span className={mentionClass}>
               <RoleMentionLabel guildId={target.guildId} roleId={element.roleId} />
            </span>
         );
      }
   }

   if (element.mentionType !== "user" && element.mentionType !== "owner") return <span className={mentionClass}>@{element.usedText}</span>;

   function handleClick() {
      if (user) updateModals({ userProfile: { isOpen: true, userId: user.id } });
   }

   return (
      <button className={clsx(mentionClass, "hover:bg-primary-700 cursor-pointer")} type="button" onClick={handleClick}>
         @{element.mentionType === "user" ? (user?.displayName ?? "unknown-user") : element.usedText}
      </button>
   );
}
