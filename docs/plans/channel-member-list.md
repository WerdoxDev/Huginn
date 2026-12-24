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

### 2.1 — Request a window

Add `UPDATE_GUILD_MEMBER_LIST` to the [Gateway types](../../packages/huginn-shared/src/gateway-types.ts), SDK and [server handler](../../packages/huginn-server/src/gateway/server-gateway.ts). Send `guildId`, `channelId`, a fresh `requestId` and inclusive row ranges. Validate and cap the ranges. Each request replaces the session’s previous window. Empty ranges unsubscribe.

### 2.2 — Return a consistent snapshot

Send `guild_member_list_update` with the request and channel IDs, revision, ordered groups, member count, online count and total row count. Start each request with a `SYNC` containing the requested headers and members with public presence.

### 2.3 — Prevent stale responses

Recheck access and request identity before sending. Discard superseded work. On access loss, send `guild_member_list_closed` and release the subscription. Clean up on disconnect.

## 3. Render the sidebar

### 3.1 — Open the selected channel

Connect [GuildSidebar](../../packages/huginn-app/src/components/GuildSidebar.tsx) to the [guild route](../../packages/huginn-app/src/routes/_app/_main/_home/channels.$guildId.tsx). Subscribe only while the panel is open for a guild text channel.

### 3.2 — Load rows as the user scrolls

Follow [EmojiPickerPanel](../../packages/huginn-app/src/components/popover/EmojiPickerPanel.tsx) for virtualization. Size the list from the row count. Cache rows by index, prefetch nearby rows and evict distant ones. Render placeholders while waiting.

### 3.3 — Recover from interrupted updates

Ignore old request IDs and duplicate revisions. Request a fresh snapshot after a revision gap or reconnect. Clear rows immediately on channel change, closure or access loss.

## 4. Keep presence and ordering live

### 4.1 — Subscribe only to needed users

Replace guild-wide presence subscriptions at sign-in and join with [ClientSession.setPresenceSource](../../packages/huginn-server/src/gateway/client-session.ts) for users entering or leaving the window. Preserve independent sources for friends, direct channels and other live views.

### 4.2 — Update status without moving rows

Merge snapshots and `presence_update` through [presenceStore](../../packages/huginn-app/src/stores/presenceStore.ts). Preserve self-session handling. Explicitly clear stale activity for offline or invisible users. Online → idle changes the badge in place.

### 4.3 — Refresh rows when positions change

Observe aggregate presence changes server-side, including offscreen members. Recalculate affected windows on offline transitions, joins, departures, renames and role changes. Send `UPDATE` for a changed row in place or `SYNC` when positions shift.

### 4.4 — Apply permission changes immediately

Pause delivery during permission refresh. Recheck viewers and candidates, discard stale snapshots and rebuild affected lists. A revoked viewer receives no further rows or counts.

## 5. Verify behavior and cost

### 5.1 — Check correctness

Switch rapidly between public and restricted channels. Move an offscreen member offline and verify row positions and counts. Revoke access mid-fetch. Close the panel and confirm presence updates still arrive for a friend who appeared in the list.

### 5.2 — Check scaling

Measure first-window latency, database reads, bytes per scroll and active presence subscriptions. Confirm session memory and subscriptions track the loaded window. Consider incremental inserts, deletes or shared channel lists only where measurements justify them.
