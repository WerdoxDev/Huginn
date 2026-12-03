const MESSAGE_PATH = /^\/app\/channels\/@me\/([1-9]\d{0,19})\/([1-9]\d{0,19})\/?$/;

export function createMessageLink(origin: string, channelId: string, messageId: string): string {
   return new URL(`/app/channels/@me/${encodeURIComponent(channelId)}/${encodeURIComponent(messageId)}`, origin).href;
}

export function parseMessageLink(value: string, webOrigin: string): { channelId: string; messageId: string } | undefined {
   try {
      const url = new URL(value);
      if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return;
      if (url.origin !== webOrigin) return;

      const match = MESSAGE_PATH.exec(url.pathname);
      if (!match) return;

      return { channelId: match[1], messageId: match[2] };
   } catch {
      return;
   }
}
