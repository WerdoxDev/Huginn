# Channel member list implementation plan

The server maintains an ordered list for each active guild text channel. The app subscribes to rows around the viewport. The first rows come from that subscription, independently of the initial guild snapshot.

Keep [opcode 8](../../packages/huginn-api/src/gateway.ts) (`REQUEST_GUILD_MEMBERS`) for one-time searches and lookups. Its existing bulk lookup permissions stay in place.

## 1. Build the channel list

### 1.1 — Filter members by channel access

Verify the viewer can access the guild text channel before returning any rows or counts. Batch-load roles and overwrites. Evaluate [computeChannelPermissions](../../packages/huginn-shared/src/permissions.ts) for each candidate, including individual overwrites.

**Proposed visibility rule** — Anyone with `VIEW_CHANNEL` can browse everyone with that permission in the channel. In a public channel, scrolling may reveal the entire guild roster.

### 1.2 — Give each member one position

Use [PresenceManager](../../packages/huginn-server/src/gateway/presence-manager.ts) to group offline and invisible members under Offline. Place everyone else under their highest hoisted role or Online. Show role groups in hierarchy order, then Online and Offline. Skip empty groups.

Sort by nickname, falling back to display name and username. Break ties by user ID.

### 1.3 — Make the list addressable by row

Index headers and members together. Two online members and one offline member without hoisted roles produce five rows. Load full public member records only for requested rows.

## 2. Add a Gateway subscription

These are compact forms of the unofficial Discord user-client schemas compiled on 2026-12-24. The examples preserve Discord’s wire format. [Huginn’s Gateway](../../packages/huginn-shared/src/gateway-types.ts) uses opcode 0 for `HELLO` and 4 for `DISPATCH`. Map the dispatch envelope and field names at the Gateway boundary.

### 2.1 — Subscribe to channel ranges

Use `op37_guild_subscriptions_bulk`. This request subscribes to rows 0 through 2 of channel `456` in guild `123`.

```json
{
   "op": 37,
   "d": {
      "subscriptions": {
         "123": { "typing": true, "channels": { "456": [[0, 2]] } }
      }
   }
}
```

```ts
type Snowflake = string; // 1–20 decimal digits
type RowRange = [start: number, end: number]; // inclusive, nonnegative integers

type GuildSubscription = {
   typing?: boolean;
   threads?: boolean;
   activities?: boolean;
   member_updates?: boolean;
   members?: Snowflake[];
   channels?: Record<Snowflake, RowRange[]>;
   thread_member_lists?: Snowflake[];
};

type GuildSubscriptionsBulk = {
   op: 37;
   d: { subscriptions: Record<Snowflake, GuildSubscription> };
};
```

Set `typing: true` to subscribe to the guild. Omitted keys keep their previous values. Send the desired channel map when the viewport changes. For Huginn, use `channels: {}` to clear the guild’s channel windows. Preserve other views’ entries. Validate range order and cap the number of ranges and requested rows in the [server handler](../../packages/huginn-server/src/gateway/server-gateway.ts).

### 2.2 — Receive the ordered list

```ts
type Dispatch<Event, Data> = { op: 0; t: Event; s: number; d: Data };
type GroupId = "online" | "offline" | Snowflake;
type ListGroup = { id: GroupId; count: number };
type ListMember = Member & { presence?: Presence | null };
type ListItem =
   | { group: { id: GroupId; count?: number } }
   | { member: ListMember };

type ListOp =
   | { op: "SYNC"; range: RowRange; items: ListItem[] }
   | { op: "INVALIDATE"; range: RowRange; items?: ListItem[] }
   | { op: "INSERT"; index: number; item: ListItem }
   | { op: "UPDATE"; index: number; item: ListItem }
   | { op: "DELETE"; index: number };

type GuildMemberListUpdate = Dispatch<"GUILD_MEMBER_LIST_UPDATE", {
   guild_id: Snowflake;
   id: string; // "everyone" or 1–10 decimal digits
   member_count: number;
   online_count: number;
   groups: ListGroup[];
   ops: ListOp[];
}>;
```

The app and server compute the `id` in `GUILD_MEMBER_LIST_UPDATE` from the requested channel’s permissions.

1. If `@everyone` has `VIEW_CHANNEL` at the guild level and no channel overwrite denies `VIEW_CHANNEL`, return `"everyone"`.
2. Otherwise, iterate over the channel’s permission overwrites. For each overwrite, use its target ID as `<id>`. Append `allow:<id>` if it allows `VIEW_CHANNEL` and `deny:<id>` if it denies `VIEW_CHANNEL`. Ignore unrelated permissions.
3. Sort the strings lexicographically.
4. Join them with commas (`,`) without spaces.
5. Hash the resulting string with MurmurHash3 x86 32-bit using seed `0`.
6. Return the unsigned 32-bit result as a decimal string.

Group IDs identify hoisted roles or the Online and Offline groups. Counts and indexes are nonnegative integers.

For the five rows in §1.3, the first three rows arrive together with counts for the full list.

```json
{
   "op": 0,
   "t": "GUILD_MEMBER_LIST_UPDATE",
   "s": 42,
   "d": {
      "guild_id": "123",
      "id": "everyone",
      "member_count": 3,
      "online_count": 2,
      "groups": [{ "id": "online", "count": 2 }, { "id": "offline", "count": 1 }],
      "ops": [
         {
            "op": "SYNC",
            "range": [0, 2],
            "items": [
               { "group": { "id": "online" } },
               { "member": { "user": { "id": "11", "username": "Ada" }, "roles": [] } },
               { "member": { "user": { "id": "12", "username": "Bo" }, "roles": [] } }
            ]
         }
      ]
   }
}
```

### 2.3 — Reuse member and presence schemas

These excerpts show the fields used by the sidebar. Only `user.id` is guaranteed within a user object.

```ts
type User = { id: Snowflake; username?: string; global_name?: string | null; avatar?: string | null };
type Member = { user: User; roles: Snowflake[]; nick?: string | null; avatar?: string | null };
type Presence = {
   user: User;
   guild_id?: Snowflake;
   status?: "online" | "idle" | "dnd" | "offline";
   activities?: object[];
   client_status?: Record<string, string>;
};

type PresenceUpdate = Dispatch<"PRESENCE_UPDATE", Presence>;
type GuildMemberAdd = Dispatch<"GUILD_MEMBER_ADD", Member & { guild_id: Snowflake; presence?: Presence }>;
type GuildMemberUpdate = Dispatch<"GUILD_MEMBER_UPDATE", Member & { guild_id: Snowflake }>;
type GuildMemberRemove = Dispatch<"GUILD_MEMBER_REMOVE", { guild_id: Snowflake; user: User }>;
```

### 2.4 — Keep one-time requests separate

Opcode 14 is the deprecated single-guild subscription. Opcode 8 returns member chunks for lookups. Opcode 39 requests counts alone. The sidebar already receives counts in `GUILD_MEMBER_LIST_UPDATE`.

```ts
type GuildSubscribeDeprecated = { op: 14; d: GuildSubscription & { guild_id: Snowflake } };
type RequestGuildMembers = {
   op: 8;
   d: {
      guild_id: Snowflake | Snowflake[];
      query?: string;
      limit?: number;
      presences?: boolean;
      user_ids?: Snowflake | Snowflake[]; // up to 100 IDs
      nonce?: string; // up to 32 characters
   };
};
type GuildMembersChunk = Dispatch<"GUILD_MEMBERS_CHUNK", {
   guild_id: Snowflake;
   members: Member[];
   chunk_index: number;
   chunk_count: number;
   not_found?: unknown[];
   presences?: Presence[];
   nonce?: string;
}>;

type RequestChannelMemberCount = { op: 39; d: { guild_id: Snowflake; channel_id: Snowflake } };
type ChannelMemberCountUpdate = Dispatch<"CHANNEL_MEMBER_COUNT_UPDATE", {
   guild_id: Snowflake;
   channel_id: Snowflake;
   member_count: number;
   presence_count: number;
}>;
```

## 3. Render the sidebar

### 3.1 — Open the selected channel

Connect [GuildSidebar](../../packages/huginn-app/src/components/GuildSidebar.tsx) to the [guild route](../../packages/huginn-app/src/routes/_app/_main/_home/channels.$guildId.tsx). Subscribe only while the panel is open for a guild text channel.

### 3.2 — Load rows as the user scrolls

Follow [EmojiPickerPanel](../../packages/huginn-app/src/components/popover/EmojiPickerPanel.tsx) for virtualization. Size the list from `member_count + groups.length`. Cache rows by index, prefetch nearby rows and evict distant ones. Render placeholders while waiting.

### 3.3 — Recover from interrupted updates

Apply `ops` in order for the active `(guild_id, id)`. Replace a range on `SYNC`, drop cached rows on `INVALIDATE` and replace one row on `UPDATE`. Shift later indexes on `INSERT` and `DELETE`. Request a fresh window if visible rows are missing.

Track `s` across all Gateway dispatches. Other events can occur between list updates. Resubscribe after reconnect if the session cannot resume. Clear rows immediately on channel change, panel closure or access loss.

## 4. Keep presence and ordering live

### 4.1 — Subscribe only to needed users

Replace guild-wide presence subscriptions at sign-in and join with [ClientSession.setPresenceSource](../../packages/huginn-server/src/gateway/client-session.ts) for users entering or leaving the window. Preserve independent sources for friends, direct channels and other live views.

### 4.2 — Update status without moving rows

Merge embedded presence and `PRESENCE_UPDATE` through [presenceStore](../../packages/huginn-app/src/stores/presenceStore.ts). Treat missing or null presence as unknown. Preserve self-session handling. Explicitly clear stale activity for offline or invisible users. Online → idle changes the badge in place.

### 4.3 — Refresh rows when positions change

Observe aggregate presence changes server-side, including offscreen members. Recalculate affected windows on offline transitions, joins, departures, renames and role changes. Send `UPDATE` for a changed row in place or `SYNC` when positions shift.

### 4.4 — Apply permission changes immediately

Pause delivery during permission refresh. Recheck viewers and candidates, discard stale snapshots and rebuild affected lists. Recheck access and the current subscription before sending. Release revoked or disconnected subscriptions. A revoked viewer receives no further rows or counts.

## 5. Verify behavior and cost

### 5.1 — Check correctness

Switch rapidly between public and restricted channels. Move an offscreen member offline and verify row positions and counts. Revoke access mid-fetch. Close the panel and confirm presence updates still arrive for a friend who appeared in the list.

### 5.2 — Check scaling

Measure first-window latency, database reads, bytes per scroll and active presence subscriptions. Confirm session memory and subscriptions track the loaded window. Consider incremental inserts, deletes or shared channel lists only where measurements justify them.
