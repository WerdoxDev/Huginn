export const P = {
   CREATE_INVITE: (1n << 0n) as bigint,
   KICK_MEMBERS: (1n << 1n) as bigint,
   BAN_MEMBERS: (1n << 2n) as bigint,
   ADMINISTRATOR: (1n << 3n) as bigint,
   MANAGE_CHANNELS: (1n << 4n) as bigint,
   MANAGE_GUILD: (1n << 5n) as bigint,
   VIEW_CHANNEL: (1n << 10n) as bigint,
   SEND_MESSAGES: (1n << 11n) as bigint,
   MANAGE_MESSAGES: (1n << 13n) as bigint,
   MANAGE_NICKNAMES: (1n << 27n) as bigint,
   MANAGE_ROLES: (1n << 28n) as bigint,
   MODERATE_MEMBERS: (1n << 40n) as bigint,
   READ_MESSAGE_HISTORY: (1n << 16n) as bigint,
   ATTACH_FILES: (1n << 15n) as bigint,
} as const;

export type PermissionName = keyof typeof P;
export const ALL: bigint = Object.values(P).reduce((a, b) => a | b, 0n);

export const hasPermission = (perms: bigint, need: bigint): boolean => (perms & need) === need;

export function canListGuildMembers(permissions: bigint): boolean {
   return (permissions & (P.MANAGE_ROLES | P.KICK_MEMBERS | P.BAN_MEMBERS)) !== 0n;
}

export type Overwrite = { targetType: "role" | "member"; targetId: string; allow: bigint; deny: bigint };
export type PermissionContext = {
   userId: string;
   guildId: string;
   ownerId: string;
   everyone: bigint;
   roles: { id: string; permissions: bigint }[]; // excludes @everyone
   permissionOverwrites: Overwrite[]; // empty for server-level checks
   timedOutUntil: Date | null;
};

type RolePermissionContext = Pick<PermissionContext, "guildId" | "everyone" | "roles" | "permissionOverwrites"> & { userId?: never };

export function computePermissions(c: PermissionContext | RolePermissionContext, now: Date = new Date()): bigint {
   if (c.userId !== undefined && c.userId === c.ownerId) return ALL;
   let perms = c.roles.reduce((acc, r) => acc | r.permissions, c.everyone);
   if (hasPermission(perms, P.ADMINISTRATOR)) return ALL;

   const find = (type: Overwrite["targetType"], id: string) => c.permissionOverwrites.find((o) => o.targetType === type && o.targetId === id);
   const apply = (allow = 0n, deny = 0n) => {
      perms = (perms & ~deny) | allow;
   };

   const everyone = find("role", c.guildId);
   apply(everyone?.allow, everyone?.deny);

   let allow = 0n,
      deny = 0n;
   for (const role of c.roles) {
      const o = find("role", role.id);
      if (o) {
         allow |= o.allow;
         deny |= o.deny;
      }
   }
   apply(allow, deny);

   if (c.userId === undefined) return perms;

   const own = find("member", c.userId);
   apply(own?.allow, own?.deny);

   if (c.timedOutUntil && c.timedOutUntil > now) perms &= P.VIEW_CHANNEL | P.READ_MESSAGE_HISTORY;
   return perms;
}

export type ChannelContext = ({ kind: "guild" } & PermissionContext) | { kind: "dm"; userId: string; blocked: boolean };
export type GuildContext = PermissionContext & { topPosition: number };

// Keep guild management permissions available for operations such as bulk channel reordering.
const REQUIRES_VIEW_CHANNEL = P.CREATE_INVITE | P.READ_MESSAGE_HISTORY | P.SEND_MESSAGES | P.MANAGE_MESSAGES;

// DMs have no roles or permission overwrites: every participant gets the same fixed set
const DM_PERMISSIONS = P.VIEW_CHANNEL | P.READ_MESSAGE_HISTORY | P.SEND_MESSAGES | P.ATTACH_FILES;

export function computeChannelPermissions(c: ChannelContext | ({ kind: "guild" } & RolePermissionContext)): bigint {
   let perms = c.kind === "dm" ? DM_PERMISSIONS : computePermissions(c);
   if (c.kind === "dm" && c.blocked) perms &= ~P.SEND_MESSAGES;

   if (!hasPermission(perms, P.VIEW_CHANNEL)) perms &= ~REQUIRES_VIEW_CHANNEL;
   if (!hasPermission(perms, P.SEND_MESSAGES)) perms &= ~P.ATTACH_FILES;
   return perms;
}
