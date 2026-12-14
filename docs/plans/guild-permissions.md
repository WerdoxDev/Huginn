# Implement guild permissions on the server and API

Implement Discord-style permissions for Huginn guild text channels and categories. A guild owner must be able to configure a private staff category, a read-only announcements channel with a Publisher exception, and a moderator role restricted by hierarchy. Deliver the database migration, server and CDN enforcement, REST and Gateway contracts, and typed Huginn API methods. The product clients consume these interfaces in a later task. Guild voice, threads, apps, role mentions, and other new product features are outside this task.

## 1. Read the existing paths and establish the baseline

- Read [ADR 0002](../adr/0002-guild-membership-grants-channel-access.md) and [the glossary](../../GLOSSARY.md). Record the replacement decision in a new ADR and update the guild definitions when implementing.
- Read [guild persistence](../../packages/huginn-backend-shared/src/database/guild.ts), especially `lockOwnedGuild`, `createGuild`, `leaveGuild`, and the channel mutations. Reuse its Prisma transaction and row-locking conventions. Replace `lockOwnedGuild` as the shared mutation gate using the write-ordering rules below. Follow [user.hasChannel](../../packages/huginn-backend-shared/src/database/user.ts) and its callers. Replace the guild branch with permission-based access and preserve direct-channel semantics.
- Read [server route registration](../../packages/huginn-server/src/server.ts), [the guild SDK](../../packages/huginn-api/src/rest-apis/guild.ts), and [shared API types](../../packages/huginn-shared/src/api-types.ts). The inspected checkout has stale guild imports in `server.ts` and the SDK lists guilds at `/guilds` while the handler declares `/api/users/@me/guilds`. Reproduce these mismatches before correcting them. Search for any additional guild or invite handlers before adding routes.
- Before backfilling, verify the existing guild defaults against message post/edit/delete, history, reactions, pins, typing, uploads, embeds, and mass mentions. The migration must preserve those member actions and keep the existing owner as the only initial administrator. Guild creation should use the same explicit baseline.

**Done when** every current guild entry point has an owner in the implementation checklist below and the migration baseline reflects current behavior.

## 2. Schema and migration

Use [Prisma schema and migrations](../../packages/huginn-backend-shared/prisma/schema.prisma) as the persistence reference. Use PostgreSQL `BIGINT` for current masks (bits 0–62), TypeScript `bigint` for operations, and canonical nonnegative decimal strings on the wire. Validate length and range before parsing. Reject unsupported input bits and bits invalid for an overwrite. Mask unsupported persisted bits during evaluation. Future catalog additions need explicit defaults.

| Table or model | Required fields and invariants |
| --- | --- |
| `Guild` | Add monotonic `permissionVersion BigInt`, default 0. Keep `ownerId`. Ownership transfer must target a current member, and the owner may leave only after transfer. |
| `GuildRole` | `guildId, id, name, permissions, position, color?, hoist`. Composite primary key `(guildId,id)`, unique `(guildId,position)`. The `@everyone` row has `id = guildId`, position 0, and fixed name. All custom roles have positive positions and generated snowflake IDs. Role name, optional RGB color, and hoist are metadata. |
| `GuildMemberRole` | `guildId, userId, roleId`, composite primary key. Composite foreign keys to membership and role with cascades. Index `(guildId,roleId)` for fanout. Enforce implicit `@everyone` by excluding it from assignments. |
| `GuildMember` | Add nullable `nick` and `communicationDisabledUntil`. Use the server clock. Expired timeouts are inactive even if the stored timestamp has never been cleared. |
| `Channel` | Add `permissionsSynced Boolean` default false. Sync requires a same-guild category parent. Only guild text channels can be synced children. Use the existing parent relation and enforce same guild and category type in mutations and database constraints where expressible. |
| Role and member overwrite tables | Use separate relations so each target has a real foreign key. Columns `guildId, channelId, roleId/userId, allow, deny`. Unique per channel and target. Composite foreign keys to channel and role/membership. Cascade on target or channel deletion. Enforce nonnegative disjoint masks. Normalize a zero/zero overwrite to deletion. A synced child has no local rows. |
| `GuildBan` | Primary key `(guildId,userId)`, target is a user independent of membership. Store actor ID, creation time, and optional reason. A ban removes current membership in the same transaction. |
| `GuildAuditEntry` | Snowflake ID, guild ID, actor ID, action, target type and ID, timestamp, optional reason, and minimal before/after JSON. Store IDs and masks as strings inside JSON. Index `(guildId,id)` for descending cursor reads. Keep target identifiers after target deletion. |

Use handwritten migration constraints where Prisma cannot express the checks. Backfill exactly one `@everyone` row per existing guild before enforcement. Add the row to guild creation in the same transaction as the guild and owner membership. Existing children start independent, with empty local overwrites. Existing memberships, read states, channel IDs, and invites carry forward. Validate migration on a database with existing guilds and on a fresh database. Use the current Prisma generator workflow.

**Done when** the database rejects cross-guild role assignments and overwrite targets, and existing guilds retain their effective access after backfill.

## 3. Permission module and rules

Put the shared catalog and wire types in `huginn-shared`. Put server-owned evaluation and persistence queries in `huginn-backend-shared` so REST, Gateway, and CDN can reuse them. Provide action checks with an optional transaction client, effective guild/channel mask resolution, and batch resolution for visible channel sets and channel audiences. Keep bit math, parent lookup, and hierarchy checks inside this module.

Use the following bit positions. Any omitted bit is unsupported in this release. The channel-scoped bits can appear in channel and category overwrites. Guild-scoped bits can only come from role grants. `MANAGE_ROLES` governs guild role operations at guild scope and overwrite operations at channel scope. [Discord permission flags and precedence](https://docs.discord.com/developers/topics/permissions)

| Scope | Bits |
| --- | --- |
| Guild | 1 `KICK_MEMBERS`, 2 `BAN_MEMBERS`, 3 `ADMINISTRATOR`, 5 `MANAGE_GUILD`, 7 `VIEW_AUDIT_LOG`, 26 `CHANGE_NICKNAME`, 27 `MANAGE_NICKNAMES`, 40 `MODERATE_MEMBERS` |
| Channel | 0 `CREATE_INSTANT_INVITE`, 4 `MANAGE_CHANNELS`, 6 `ADD_REACTIONS`, 10 `VIEW_CHANNEL`, 11 `SEND_MESSAGES`, 13 `MANAGE_MESSAGES`, 14 `EMBED_LINKS`, 15 `ATTACH_FILES`, 16 `READ_MESSAGE_HISTORY`, 17 `MENTION_EVERYONE`, 51 `PIN_MESSAGES` |
| Both | 28 `MANAGE_ROLES` |

1. Require current membership. Resolve the owner or an `ADMINISTRATOR` role to every supported bit. The owner bypasses hierarchy, administrators remain subject to hierarchy and owner-only guards, and both are exempt from timeout.
2. Union `@everyone` and assigned role grants. For channels, apply the effective overwrite set in this order: everyone, aggregated custom roles, then member. For each tier use `(mask & ~deny) | allow`. Union all applicable role denies and all applicable role allows before applying the role tier. Role positions never affect overwrite precedence.
3. Without `VIEW_CHANNEL`, deny all channel actions. Without `SEND_MESSAGES`, suppress posting-related capabilities for attachments, embeds, and mass mentions. Treat reactions, pins, and history as separate actions. Timeouts retain at most existing view/history rights and block all other guild actions.
4. For guild role CRUD and assignment, require guild `MANAGE_ROLES`. For non-owners, require affected roles below their highest role before and after the operation. For direct assignment or removal, require the target member below the actor. On assignment, check the full role mask against the actor's guild grants. On role edits, check added bits against that ceiling. Check every moved role, including roles shifted by a reorder. Edits to `@everyone` and edits to lower roles can affect all members carrying them and use the same grant ceiling. For role deletion, also validate permission changes from affected overwrites. Prevent all non-owner changes that put a role at or above the actor's existing highest position.
5. For kick, timeout, and managing another member's nickname, require the matching guild permission and a strictly lower target. For bans, apply the same check to a current member. A guild moderator with `BAN_MEMBERS` can ban a known instance user who is outside the guild. Protect the owner and reject self-moderation. Reject timeout on administrators. Enforce a maximum timeout of 28 days, and use null to clear it.
6. For overwrite operations, require effective `MANAGE_ROLES` in the affected scope. For non-owners, require each changed allow **or deny** bit to be within the actor's guild grants and within their pre-mutation effective grants in that scope. Apply hierarchy to role and member targets, with `@everyone` as the baseline target. Check mask deltas before and after, including removal of denies, copying or dropping overwrites, affected synced children, and the net new grants from role changes. Allow removal of a restriction only when the actor may delegate the affected capability. Creation, move, resync, role deletion, and category operations use the same validation. This is intentionally stricter than Discord's documented channel-specific delegation exception. [Discord overwrite editing rules](https://docs.discord.com/developers/resources/channel#edit-channel-permissions)

**Category sync.** A synced child resolves exactly its category's overwrites. An independent child resolves exactly its own. On the first local edit to a synced child, copy the category set before applying that edit, then set sync false. Creating a categorized child defaults to syncing when no explicit overwrites are supplied. Moving with sync false preserves the source's effective overwrite set. Moving with sync true replaces that set with the destination category's. Detaching or deleting the parent copies effective overwrites to previously synced children and clears sync. Validate and apply each operation atomically.

**Done when** the resolver handles every precedence tier and action without a route reimplementing guild policy.

## 4. REST and SDK contracts

All paths below are under `/api`. In the tables, `G` is `/guilds/:guildId`, and `C` is `/channels/:channelId`. Use existing Elysia route, validation, authentication, and error conventions. Use the same missing-access result for a hidden resource and an unknown resource at protected guild routes. Use the existing missing-permission result when the actor can see the resource but lacks an action grant. Use invalid-body results for malformed IDs, masks, parents, or reorder payloads. Register every route in `server.ts`.

Use `200` for reads and updates with a body, `201` for creates, and `204` for bodyless writes. Preserve existing status and response shapes where an existing endpoint has callers. Use idempotent assignment, removal, ban, unban, and invite redemption for the same resource or desired state. Avoid duplicate audit entries on no-op retries. For lists over membership, bans, or audit entries, return `{ items, nextCursor }` with a stable snowflake cursor, default limit 50, maximum 100. Use bounded optional audit reasons on administrative writes through one header convention (`X-Audit-Log-Reason`, max 512 characters).

### New routes

| Method and path | Request, response, and authorization |
| --- | --- |
| `GET G/channels` | Current member. Return visible guild text channels and categories, each with viewer-specific capabilities. Include a category when at least one visible child needs its section heading. Categories with no visible children require their own visibility. The section heading grants no management authority. |
| `GET G/members` and `GET G/members/:userId` | Current member. Return member DTOs using guild-scoped IDs and public user fields. Paginate the list by user ID. Include nickname and custom role IDs. Expose timeout details to the target, owner, and authorized moderators only. |
| `GET G/roles` | Current member. Return role DTOs ordered by descending position, including `@everyone`. |
| `POST G/roles` | Guild `MANAGE_ROLES`. Body `{ name, permissions?, color?, hoist? }`. Insert a custom role below the actor's highest role, with zero permissions by default. Return the role. |
| `PATCH G/roles/positions` | Guild `MANAGE_ROLES`. Body `{ roleIds }` in ascending position order, containing each custom role exactly once. Validate hierarchy for each changed position and return the ordered roles. Apply the whole order in one transaction. |
| `PATCH G/roles/:roleId` and `DELETE G/roles/:roleId` | Guild `MANAGE_ROLES` and hierarchy. Patch `{ name?, permissions?, color?, hoist? }`, with omitted fields preserved. For `@everyone`, allow permission changes only. Delete a custom role and cascade assignments and overwrites. Return the updated role on PATCH. |
| `PUT G/members/:userId/roles/:roleId` and `DELETE G/members/:userId/roles/:roleId` | Guild `MANAGE_ROLES`, verified role grant and member target. Add or remove one explicit assignment. |
| `GET G/permissions/@me` and `GET C/permissions/@me` | Return `{ permissions, permissionVersion }` for the caller. Require membership, plus channel visibility for the channel route. This is an effective mask, and target-dependent actions still need a separate hierarchy decision. |
| `GET C/permission-overwrites` | Return `{ synced, overwrites }` with the effective overwrite set. Require channel visibility and effective `MANAGE_ROLES`. Guild text channels and categories only. |
| `PUT C/permission-overwrites/:targetType/:targetId` and `DELETE C/permission-overwrites/:targetType/:targetId` | Effective `MANAGE_ROLES` and delegation checks. Target type is `role` or `member`. PUT replaces a single overwrite with `{ allow, deny }`. Role target `guildId` selects `@everyone`. |
| `PATCH G/members/@me` | Body `{ nick: string or null }`. Check `CHANGE_NICKNAME`; return member DTO. |
| `PATCH G/members/:userId` | Body `{ nick?, communicationDisabledUntil? }`. Check `MANAGE_NICKNAMES` and/or `MODERATE_MEMBERS` and hierarchy by supplied field. Request is atomic. Return member DTO. |
| `DELETE G/members/:userId` | `KICK_MEMBERS` and hierarchy. Use the same membership cleanup and Gateway removal as leave. |
| `GET G/bans`, `PUT G/bans/:userId`, `DELETE G/bans/:userId` | `BAN_MEMBERS`. List paginated ban DTOs. PUT applies target checks and atomically removes current membership and creates the ban. DELETE lifts the join restriction. Messages remain governed by the message routes. |
| `PUT G/owner` | Current owner only. Body `{ userId }` identifying a current member. Transfer in one transaction and update guild owner metadata. |
| `GET G/audit-logs` | `VIEW_AUDIT_LOG`. Paginate in descending ID order. Omit channel-linked rows and nested snapshots referencing channels hidden from the viewer. For deleted channels, expose the record only to owner or administrator. Filter before pagination. |
| `POST G/messages/search` | Current member. Reuse the search request and output conventions. Restrict results and counts to guild channels with both view and history rights before pagination. An explicit hidden/out-of-guild channel receives the missing-access result. The existing direct search stays scoped to direct channels. |
| `GET /invites/:code` and `POST /invites/:code` | Authenticated preview and redemption. Lookup by code and enforce expiry. Preview returns guild summary only. Redemption checks the ban within the same guild transaction, creates membership idempotently, and returns `{ ...guild, channelId }`. Use the invite channel if visible, otherwise the first visible text channel in stable order, otherwise null. Restrict both routes using the existing request-rate limiter. |

Ensure the literal `@me` and `positions` routes resolve before colliding parameter routes, or constrain the parameter schema so those literals cannot match.

### Existing routes to update

| Route | Required behavior for guilds |
| --- | --- |
| `POST /guilds`, `GET /users/@me/guilds`, `PATCH G`, `DELETE G`, `DELETE G/members/@me` | Create baseline role, list memberships, require `MANAGE_GUILD` to edit, owner for guild deletion, and non-owner membership for leaving. A redirect or alias is unnecessary if the guild SDK is the only mismatched list caller. |
| `POST G/channels` | Require guild `MANAGE_CHANNELS` for a top-level channel or effective `MANAGE_CHANNELS` on the destination category. Extend input with `permissionOverwrites?` and `syncPermissions?`. Explicit overwrites require `MANAGE_ROLES` and apply the delegation rules. A category cannot have a parent. |
| `GET C`, `PATCH C`, `DELETE C` | Require visibility for guild resources. PATCH and DELETE also require effective `MANAGE_CHANNELS`. Add move/detach and resync to PATCH using `parentId?` and `syncPermissions?`. A move also requires management on a destination category. Require scoped `MANAGE_ROLES` for a move or resync that changes effective overwrites. Honor existing direct-channel request fields in their existing branch. |
| `GET C/invites`, `POST C/invites`, `DELETE G/invites/:code` | Require view plus `MANAGE_CHANNELS` for listing, view plus `CREATE_INSTANT_INVITE` for creation, and guild `MANAGE_GUILD` or effective `MANAGE_CHANNELS` on the invite channel for revocation. Keep the existing expiry units. A guild manager revocation still requires visibility on the source channel. Use the admin invite serializer for authorized list/create and the restricted serializer for previews. |
| `GET C/messages`, `GET C/messages/:messageId`, `GET C/messages/pins`, `POST C/messages/:messageId/ack` | Require view plus history. Keep IDs scoped to the channel. Hide history-derived metadata in channel responses without history permission. |
| `POST C/messages`, `PATCH C/messages/:messageId` | Require view and send, and authorship on edit. New uploads require attach. Explicit embed submissions require embed. Suppress automatic link previews without embed permission, including delayed tasks, and suppress mass-mention flags and fanout without mention permission. Check both edits and creation. Reply targets require view and history. |
| `DELETE C/messages/:messageId` | Require view plus authorship or `MANAGE_MESSAGES`. Audit moderator deletions without storing message content. |
| `PUT C/messages/:messageId/reactions/:emojiKey/@me`, corresponding DELETE | Require view and history for target retrieval. Check `ADD_REACTIONS` when creating a new reaction aggregate, allow joining an existing aggregate, and allow removing one's own reaction. Check active timeout for both mutations within the reaction transaction. |
| `PUT C/messages/pins/:messageId`, corresponding DELETE | Require view, history, and `PIN_MESSAGES`. Keep the existing response and pin event shape. |
| `POST C/typing` | Require view and send. Deliver typing only to the current eligible audience. |
| Direct-only call, voice-state, recipient, DM-list, and DM-search entry points | Retain direct-channel policy and explicitly reject guild channels anywhere the operation is direct-only. |

### API package

Add shared DTOs in `api-types.ts` or an exported permission-specific file. Use the existing Snowflake string representation and ISO timestamps.

| DTO | Fields |
| --- | --- |
| `APIGuildRole` | `guildId, id, name, permissions, position, color, hoist`. Serialize a missing color as null. |
| `APIGuildMember` | Existing user and join time, plus `roleIds, nick, communicationDisabledUntil?`. Role IDs exclude `@everyone`. Omit timeout when the caller lacks access to it. Return null if it is visible and inactive. |
| `APIChannelPermissionOverwrite` | `targetType, targetId, allow, deny`. |
| Effective permissions | `permissions, permissionVersion`, both decimal strings. Add these fields to viewer-specific channel responses. Channel creation and broadcast DTOs must use the destination viewer's values when these fields are present. |
| Ban | `userId, actorId, createdAt, reason`. |
| Audit entry | `id, guildId, actorId, action, targetType, targetId, createdAt, reason, changes`, with action and change shapes defined together. |
| Invite preview and redemption | Preview is `{ guild: { id, name, icon, description } }`. Redemption extends existing guild metadata with nullable `channelId`. |

Add request and response types for every route above, using string cursors and null for an exhausted page.

Extend `GuildAPI` for guild operations and the existing channel API for channel operations. Expose a typed SDK method for every new route. Use authenticated requests and encode opaque invite codes and other interpolated non-ID components. Keep the existing method signatures callable, adding optional inputs for expanded operations. Update the API docs for scopes, flags, errors, route payloads, and events.

**Done when** the private-category, announcements, and delegated-moderation examples are configurable entirely through typed API calls.

## 5. Gateway, derived data, and attachments

- **Gateway.** Inspect [server-gateway.ts](../../packages/huginn-server/src/gateway/server-gateway.ts), [gateway-utils.ts](../../packages/huginn-server/src/utils/gateway-utils.ts), and all guild/channel topic producers. Build viewer-specific `ready` and `guild_create` snapshots using the same filter as REST. On access gain, send `channel_create` to the affected user's sessions and add the channel subscription. On loss, send the existing `channel_delete` identity payload and remove the subscription. Send `channel_update` with current capabilities to users who retain access when capabilities change. Add `guild_role_create/update/delete` and `guild_member_add/update/remove` payloads with guild ID and affected identifiers or DTOs. Send the affected user's fresh effective masks via a targeted `guild_permissions_update` with version and visible channel masks. Never broadcast member-specific masks or restricted overwrites on a guild topic. Redact moderator-only member fields on broadly delivered events. Timeout expiry must refresh active sessions; next authorization must work even when that refresh is delayed.
- **Delivery race.** Treat subscriptions as routing hints. Before protected payload delivery, verify the recipient against current policy or a validated current permission version, including during replay or resume. If replay cannot be reauthorized, require a fresh authorized snapshot. Compute visibility changes against the session's last delivered channel set. Order access events before protected events for the new version and drop obsolete queued payloads. Rebuild snapshots on reconnect. Keep policy mutations, version changes, and audit entries in one transaction. Reconcile sessions against committed versions on event failure. Use the existing deployment and Gateway topology; add cross-process invalidation if it is required by that topology.
- **History and derived data.** Users with view and no history may receive new message creates live. Gate lookbacks, references, last-message values, updates to old messages, pins, unread counts, and other history-derived payloads on history permission. Apply authorization before search/count/pagination, unread aggregation, serializing nested references, and delivering queued push. Recheck the latest policy at push dispatch. Ensure the invite embed has the same pre-join disclosure as the preview endpoint. Inspect [readState.ts](../../packages/huginn-backend-shared/src/database/readState.ts) and [message and push serializers](../../packages/huginn-server/src/utils/helpers.ts). Persisted read-state rows may be retained while hidden, but must be excluded from all returned state and counts. Membership removal deletes current read-state rows.
- **Attachments.** Preserve URL-based media fetches for existing integrations. Add a guild-specific signed capability to the existing CDN attachment GET path. Authenticate its exact path, expiry, and guild permission version. Resolve the guild and attachment against the requested channel and message in the CDN and require the current version before serving any original, range, or transformed response. Use a five-minute TTL and private, non-shared HTTP caching for guild responses. Reject legacy signatures for guild attachments. Mint guild URLs only from authorized message serialization, including history checks on replies. Any authorization change that can revoke access bumps the version and invalidates outstanding guild links. Rotate or refresh the URL when the caller can still retrieve its message. Keep direct-channel signatures unchanged. A current guild URL is a short-lived bearer capability, so links can be shared until expiry or a policy change. If an already issued link cannot be used even during that window, that requires an authenticated download contract and is a separate API/client decision. [Current CDN GET handler](../../packages/huginn-cdn/src/routes/attachments/%5BchannelId%5D/%5BmessageId%5D/%5Bfilename%5D.get.ts)
- **Write ordering.** Replace the owner-filtered lock with a transaction helper that acquires `SELECT … FOR UPDATE` on the guild by ID and returns the locked row, including its current owner and permission version. The lock establishes write ordering. Authorize the requested action afterward using the same transaction, including an explicit owner check for deletion and transfer. Migrate every `lockOwnedGuild` caller and any inline owner-filtered guild lock, including the leave and invite paths. Ownership changes, invite redemption, bans, assignments, role ordering, and overwrite changes must serialize on the same guild row. For protected message writes, recheck authorization at commit after async upload or embed preparation and apply the existing cleanup strategy to staged resources on failure. Bump `permissionVersion` for policy changes affecting authorization. Reevaluate timeouts using time as well as policy version. Publish only committed state.

**Done when** losing view or history blocks the corresponding REST and Gateway payloads across every session, and a revoked guild attachment link stops working before its original expiry.

## 6. Completion checks

Read [testing instructions](../agents/testing.md) before running tests. Use existing checks and manual API/Gateway smoke flows. Add or modify tests only if the task explicitly authorizes it.

- Confirm `@everyone` behavior on migrated and newly created guilds, with direct-channel regressions covered by existing checks.
- Confirm role conflicts resolve identically with both role orders, member overwrites win at their tier, and an administrator bypasses channel denies while remaining subject to role hierarchy.
- Confirm no assignment of a privileged existing role, same-rank moderation, cross-guild target, move, category resync, or simultaneous policy edit bypasses delegation checks.
- Confirm joins, kicks, bans, leaves, timeouts, ownership transfer, and role deletion leave consistent memberships, read states, assignments, and audit rows. Exercise ban versus redemption and role removal versus channel write races.
- Use two sessions and reconnect after a visibility change. Verify REST, `ready`, message and typing events, search, pins, history metadata, notifications, and CDN range and transformed reads. Check a user who can view but lacks history independently from a user denied view.
- Verify every new route is registered, has a typed SDK method and documented contract, and appears in an end-to-end example using API calls only.
- In the implementation summary, name `prisma.user.hasChannel` and `lockOwnedGuild` as the references and identify the intentional changes to member-wide access, owner-only management, and overwrite delegation.
