import { hasFlag, MessageFlags, type APIRole } from ".";

/** Text for notifications and reply previews when an expression has no caption. */
export function getMessageSummary(
   message: { content: string; flags?: MessageFlags | null; gifs?: unknown; stickers?: unknown },
   roles?: Pick<APIRole, "id" | "name">[],
): string {
   if (hasFlag(message.flags ?? 0, MessageFlags.VOICE_MESSAGE)) return "Voice message";
   if (message.content) {
      if (!roles?.length) return message.content;
      return message.content.replace(/<@&(\d+)>/g, (raw, id) => {
         const role = roles.find((item) => item.id === id);
         return role ? "@" + role.name : raw;
      });
   }
   return [Array.isArray(message.gifs) && message.gifs.length ? "GIF" : "", Array.isArray(message.stickers) && message.stickers.length ? "Sticker" : ""]
      .filter(Boolean)
      .join(", ");
}
