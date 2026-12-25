# Channel member list implementation plan

This document describes the current Huginn implementation. The sidebar loads its first rows through a Gateway subscription independently of the initial guild snapshot. [Opcode 8](../../packages/huginn-api/src/gateway.ts) handles one-time searches and lookups under its existing bulk lookup permissions.

## 1. Build the channel list

### 1.1 — Filter members by channel access

[ChannelMemberListManager.acquire](../../packages/huginn-server/src/gateway/channel-member-list-manager.ts) batches viewer checks by channel, up to 256 distinct viewers per batch. It verifies guild and channel type and checks `VIEW_CHANNEL` with [computeChannelPermissions](../../packages/huginn-shared/src/permissions.ts) before granting a reference.

For candidates, [channelViewers](../../packages/huginn-backend-shared/src/database/guild.ts) evaluates the same permission in PostgreSQL. Guild owners and administrators bypass overwrites. Individual overwrites take precedence over combined role overwrites, then the everyone overwrite and base permissions. An allow wins across conflicting roles.

### 1.2 — Determine which members appear

[ChannelMemberList](../../packages/huginn-server/src/gateway/channel-member-list.ts) reads online IDs from [PresenceManager](../../packages/huginn-server/src/gateway/presence-manager.ts). On a full rebuild, the database checks the **whole guild size** in the same snapshot as the online query. The [limit](../../packages/huginn-shared/src/constants.ts) applies even to a small restricted channel.

| Guild size | Listed members with channel access | `memberCount` |
| --- | --- | --- |
| Up to 1,000 | All, including offline and invisible members | All members with access |
| 1,001 or more | Online, idle and do not disturb | Same as `onlineCount` |

Presence transitions preserve the mode until the next full rebuild. In a public channel in a smaller guild, scrolling can reveal the whole guild roster.

### 1.3 — Order and load rows

Online members appear under their highest hoisted role, excluding the everyone role, or under Online. Role groups sort by descending position and then ascending role ID. Offline and invisible members go under Offline when included. Empty groups are omitted. Within each group, PostgreSQL sorts by lowercased nickname, falling back to display name and username, then by user ID.

Headers and members share one index space. Two online members and one offline member without hoisted roles produce five rows when Offline is included. The server keeps online IDs, positions and headers in memory, pages offline IDs from PostgreSQL, and loads full public records for requested rows.

Within a guild, the manager shares lists by the ID in §2.2. Identical ranges with the same permission to shift indexes share a window. The last reference releases the corresponding window or list.

## 2. Gateway subscription

The examples below preserve the unofficial Discord user-client schemas compiled on 2026-12-24 for comparison. [Huginn’s Gateway types](../../packages/huginn-shared/src/gateway-types.ts) define the implemented contract. Huginn uses opcode 0 for `HELLO`, opcode 4 for `DISPATCH`, lowercase event names such as `guild_member_list_update` and camelCase fields such as `guildId`, `memberCount` and `onlineCount`.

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

Huginn implements `typing` and `channels`. The app sends `typing: true` to enable guild typing events. The session must already be subscribed to the guild. Omitted fields retain their values. A supplied channel map replaces all windows for that guild, so the [app](../../packages/huginn-app/src/lib/channel-member-list.ts) combines open views before sending. An empty map clears all windows and an empty range array removes that channel.

[ChannelMemberListSubscriptions.update](../../packages/huginn-server/src/gateway/channel-member-list-subscriptions.ts) validates the replacement before applying it. Endpoints are inclusive, ordered, nonnegative safe integers. The [limits](../../packages/huginn-shared/src/constants.ts) are 10 guilds per request, 10 active channels per session, 3 ranges per channel, 100 rows per range and 500 requested rows across the session. Invalid replacements leave the prior subscriptions intact without a rejection dispatch.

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

The app and server use [getChannelMemberListId](../../packages/huginn-shared/src/channel-member-list.ts) to compute the `id` in `GUILD_MEMBER_LIST_UPDATE` from the requested channel’s permissions.

1. If `@everyone` has `VIEW_CHANNEL` at the guild level and no channel overwrite denies `VIEW_CHANNEL`, return `"everyone"`.
2. Otherwise, iterate over the channel’s permission overwrites. For each overwrite, use its target ID as `<id>`. Append `allow:<id>` if it allows `VIEW_CHANNEL` and `deny:<id>` if it denies `VIEW_CHANNEL`. Ignore unrelated permissions.
3. Sort the strings lexicographically.
4. Join them with commas (`,`) without spaces.
5. Hash the resulting string with MurmurHash3 x86 32-bit using seed `0`.
6. Return the unsigned 32-bit result as a decimal string.

**Known limitation.** The server shares lists and the app routes updates by guild and list ID. Neither compares the full visibility rules when two different configurations yield the same 32-bit ID. A collision could cause members or counts from one channel to appear in another.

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

These Discord excerpts allow partial users. Huginn sends `APIGuildMember` with optional `UserPresence` on member rows.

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

Discord opcodes 14 and 39 are included for reference. Huginn uses opcode 8 for lookups and receives sidebar counts with list updates.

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

[ChannelSidebar](../../packages/huginn-app/src/components/channels/ChannelSidebar.tsx) hosts [GuildMembersPanel](../../packages/huginn-app/src/components/channels/GuildMembersPanel.tsx) for guild text channels. The list mounts with a key combining channel ID and list ID. Changing either resets the view. Closing the panel unsubscribes that view and preserves the others.

### 3.2 — Load rows as the user scrolls

[useChannelMemberList](../../packages/huginn-app/src/hooks/useChannelMemberList.ts) starts with rows 0–99. The virtualizer uses `memberCount + groups.length`, derives header positions from group counts and estimates 36 px per header and 48 px per member. It overscans five rows and waits for scrolling to settle before sending aligned 100-row ranges, up to three per view. Missing rows render as placeholders.

[applyMemberListUpdate](../../packages/huginn-app/src/lib/channel-member-list.ts) applies operations in order for the matching guild and list ID. `SYNC` replaces a range, `INVALIDATE` drops rows without shifting, `UPDATE` replaces one row and `INSERT` or `DELETE` shifts later indexes. It discards indexes outside the requested window or new list length. The row map stores headers and user IDs. [Member and user records](../../packages/huginn-app/src/lib/guild-member-cache.ts) and [presence](../../packages/huginn-app/src/stores/presenceStore.ts) have separate caches.

### 3.3 — Recover from interrupted updates

The app tracks sequence numbers across all Gateway dispatches while subscribed. A gap or fresh `ready` clears cached rows, preserves the scroll height and resends active windows. During disconnect the server releases shared references and retains requested ranges. After [resume](../../packages/huginn-server/src/gateway/server-gateway.ts) it reauthorizes retained windows and sends fresh snapshots. The app also sends changes made while disconnected.

If the server closes a resume attempt with `INVALID_SEQ` or `INVALID_SESSION`, the [Gateway client](../../packages/huginn-api/src/gateway.ts) clears its session ID and sequence. The next connection identifies again and the resulting `ready` restores active windows.

When scrolling has stopped and virtual rows are missing, the hook retries the current window every 3 seconds, up to three times. Filling the rows, scrolling or closing the panel cancels the interval. A new window gets its own retry budget. A received zero-row list is complete. There is no separate error state for a silent rejection or failed load.

[ChannelMemberListWindow](../../packages/huginn-server/src/gateway/channel-member-list-window.ts) retries a snapshot once if rows or groups change during loading. It defers inconsistent presence until another refresh. A failed send marks the subscriber for a full snapshot on the next broadcast. A failed list rebuild marks the list for rebuilding on the next refresh.

## 4. Keep presence and ordering live

### 4.1 — Track visible users

The manager indexes loaded users by the windows showing them. A badge or activity change updates those windows with `UPDATE`. Friends and direct channels retain independent [session presence sources](../../packages/huginn-server/src/gateway/client-session.ts). The app merges embedded presence and `presence_update` into the presence store, skipping absent embedded presence and preserving separate self-session handling.

### 4.2 — Refresh ordering and counts

The manager batches aggregate online and offline transitions, including offscreen changes. It removes offline IDs from the online rows in memory and queries PostgreSQL for ordering when users come online. Profile changes and full guild refreshes rebuild the list. Windows entirely before the first changed row can reuse their records. Counts and groups can change with an empty `ops` array.

New subscribers receive `SYNC` for each range. [diffMemberListRange](../../packages/huginn-server/src/gateway/channel-member-list-ops.ts) can use `INSERT` and `DELETE` when the session requests one channel in that guild with one range. Otherwise it sends indexed `UPDATE` operations and invalidates any trailing rows that disappeared.

### 4.3 — Refresh permissions

[ClientSession](../../packages/huginn-server/src/gateway/client-session.ts) suspends windows during guild permission refresh. The server releases references, rechecks access and reacquires authorized windows. Before sending, it checks that the window is still current, guild delivery is enabled and the session still subscribes to the channel. Losing channel or guild access removes the corresponding subscriptions.

## 5. Verify behavior and cost

These checks describe verification work. They do not report measured results.

### 5.1 — Check correctness

- Compare SQL visibility with `computeChannelPermissions` for owners, administrators, conflicting roles and individual overwrites. Revoke access mid-fetch and switch rapidly between public and restricted channels.
- Cross 1,000 members in both directions. Check Offline, counts and scroll height in public and restricted channels.
- Change hoisting, role order, names and offscreen presence. Check group counts, row positions and the final window when the list shrinks.
- Open overlapping views, then close one. Check the remaining ranges and independent friend presence.
- Exercise sequence gaps, resume, fresh sign-in and changes while disconnected. Compare a confirmed empty list with a rejected subscription, unanswered refresh and failed database read.

### 5.2 — Check scaling

Use the [member list simulator](../../packages/huginn-server/README.md) to compare shared first-window subscriptions with the presence-only baseline. It excludes WebSocket transport and rendering. Measure first-window latency, database reads, bytes per scroll and memory separately with a real client. Compare identical and distinct ranges, then check retained member, user and presence records after scrolling and closing the panel.
