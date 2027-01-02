import type { RenderElementProps } from "slate-react";

import { useMaybeUser } from "@hooks/api-hooks/userHooks";

import type { MentionElement } from "@/index";

import { ChannelMentionLabel, RoleMentionLabel } from "./MessageMentionElement";

export default function PreviewMentionElement(props: RenderElementProps & { guildId?: string }) {
   const element = props.element as MentionElement;

   const user = useMaybeUser(element.mentionType === "user" ? element.userId : undefined);

   return (
      <span
         {...props.attributes}
         contentEditable={false}
         className="ring-primary-500 inline-block rounded px-1 align-baseline text-white ring-1 [&>span[data-slate-spacer]]:hidden"
      >
         {element.mentionType === "user" && "@" + (user?.displayName ?? "unknown-user")}
         {element.mentionType === "channel" && <ChannelMentionLabel channelId={element.channelId} preview />}
         {element.mentionType === "role" && props.guildId && <RoleMentionLabel guildId={props.guildId} roleId={element.roleId} />}
         {"usedText" in element && "@" + element.usedText}
         {props.children}
      </span>
   );
}
