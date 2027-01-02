import type { APIMessage, MarkedToken, Snowflake } from "@huginnjs/shared";

import type { MentionElement } from "@/index";

export function createMentionElement(mention: NonNullable<MarkedToken["internalMention"]>): MentionElement {
   const children = [{ text: "" }];
   switch (mention.type) {
      case "channel":
         return { type: "mention", mentionType: "channel", channelId: mention.text, children };
      case "user":
         return { type: "mention", mentionType: "user", userId: mention.text, children };
      case "role":
         return { type: "mention", mentionType: "role", roleId: mention.text, children };
      default:
         return { type: "mention", mentionType: mention.type, usedText: mention.text, children };
   }
}

export function isAudienceMention(message: Pick<APIMessage, "mentionEveryone" | "mentionRoles">, roles?: Snowflake[]) {
   return message.mentionEveryone || !!message.mentionRoles?.some((id) => roles?.includes(id));
}
