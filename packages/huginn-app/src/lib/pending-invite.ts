import type { Snowflake } from "@huginnjs/shared";

export type PendingInvite = {
   code: string;
   guildId: Snowflake;
};

const key = "pending-invite";

export function savePendingInvite(invite: PendingInvite) {
   sessionStorage.setItem(key, JSON.stringify(invite));
}

export function getPendingInvite(): PendingInvite | null {
   const invite = sessionStorage.getItem(key);
   return invite ? JSON.parse(invite) : null;
}

export function clearPendingInvite() {
   sessionStorage.removeItem(key);
}
