// Guild invite codes are eight random bytes encoded as unpadded base64url.
export function isGuildInviteCode(code: string): boolean {
   return /^[A-Za-z0-9_-]{11}$/.test(code);
}

export function createGuildInviteUrl(webOrigin: string, code: string): string {
   return new URL(`/${encodeURIComponent(code)}`, webOrigin).href;
}

export function parseGuildInviteUrl(value: string, webOrigin: string): string | undefined {
   const url = URL.parse(value);
   if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) return;

   if (url.origin !== webOrigin) return;

   const code = url.pathname.slice(1);
   if (isGuildInviteCode(code)) return code;
}

export function createInviteDeepLink(code: string): string {
   return `huginn://invite/${encodeURIComponent(code)}`;
}
