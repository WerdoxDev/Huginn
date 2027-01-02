import { useChannel, useGuildChannel } from "@hooks/api-hooks/channelHooks";
import { useMaybeUser } from "@hooks/api-hooks/userHooks";
import { useGuildRoleList } from "@hooks/useGuildRoles";
import { ChannelType, type Snowflake } from "@huginnjs/shared";
import { getGuildsOptions } from "@lib/queries";
import { getMessageChannel } from "@lib/query-utils";
import { useModals } from "@stores/modalsStore";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { clsx } from "clsx";

import type { MentionElement } from "@/index";

const mentionClass = "ring-primary-500 inline-block rounded px-1 align-baseline text-white ring-1";

export function ChannelMentionLabel(props: { channelId: Snowflake; preview?: boolean }) {
   const { data: guildId } = useQuery({
      ...getGuildsOptions(),
      enabled: false,
      select: (guilds) => guilds.find((guild) => guild.channels?.some((channel) => channel.id === props.channelId))?.id,
   });
   const channel = useGuildChannel(guildId, props.channelId);

   // if (!channel) {
   //    const label = "unknown channel";
   //    return props.preview ? label : <span className={mentionClass}>{label}</span>;
   // }

   const ChannelIcon = !channel
      ? IconMingcuteHashtagFill
      : channel.type === ChannelType.GUILD_VOICE
        ? IconMingcuteVolumeFill
        : IconMingcuteHashtagFill;
   const label = (
      <>
         <ChannelIcon className="mr-1 inline-block size-4 align-middle" />
         {channel?.name ?? "unknown channel"}
      </>
   );

   if (props.preview) return label;
   else if (!channel) return <span className={mentionClass}>{label}</span>;

   return (
      <Link
         to="/channels/$guildId/$channelId"
         params={{ guildId: channel.guildId, channelId: channel.id }}
         onClick={(event) => event.stopPropagation()}
         className={clsx(mentionClass, "hover:bg-primary-700")}
      >
         {label}
      </Link>
   );
}

export function RoleMentionLabel(props: { guildId: Snowflake; roleId: Snowflake }) {
   const roles = useGuildRoleList(props.guildId);
   const role = roles?.find((item) => item.id === props.roleId);

   return <span style={{ color: role?.color ?? undefined }}>@{role?.name ?? "unknown role"}</span>;
}

function RoleMention(props: { channelId: Snowflake; roleId: Snowflake }) {
   const channel = getMessageChannel(props.channelId);
   if (channel?.type !== ChannelType.GUILD_TEXT) return `<@&${props.roleId}>`;

   return (
      <span className={mentionClass}>
         <RoleMentionLabel guildId={channel.guildId} roleId={props.roleId} />
      </span>
   );
}

function UserMention(props: { userId?: Snowflake; label?: string }) {
   const user = useMaybeUser(props.userId);
   const { updateModals } = useModals();

   function handleClick() {
      if (user) updateModals({ userProfile: { isOpen: true, userId: user.id } });
   }

   return (
      <button className={clsx(mentionClass, "hover:bg-primary-700 cursor-pointer")} type="button" onClick={handleClick}>
         @{props.label ?? user?.displayName ?? "unknown-user"}
      </button>
   );
}

function OwnerMention(props: { channelId: Snowflake; usedText: string }) {
   const channel = useChannel(props.channelId);
   const ownerId = channel?.type === ChannelType.GROUP_DM ? channel.ownerId : undefined;

   return <UserMention userId={ownerId} label={props.usedText} />;
}

export default function MessageMentionElement(props: { element: MentionElement; channelId: Snowflake }) {
   const element = props.element;

   switch (element.mentionType) {
      case "channel":
         return <ChannelMentionLabel channelId={element.channelId} />;
      case "user":
         return <UserMention userId={element.userId} />;
      case "owner":
         return <OwnerMention channelId={props.channelId} usedText={element.usedText} />;
      case "role":
         return <RoleMention channelId={props.channelId} roleId={element.roleId} />;
      case "here":
      case "everyone":
         if (element.mentionType === "here" && getMessageChannel(props.channelId)?.type !== ChannelType.GUILD_TEXT) return `@${element.usedText}`;

         return <span className={mentionClass}>@{element.usedText}</span>;
   }
}
