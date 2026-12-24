# Huginn Gateway startup with READY and READY_SUPPLEMENTAL

After every successful fresh `IDENTIFY`, send two `GatewayOperations.DISPATCH` events on the same connection, in order.

1. `ready` lets the client authenticate, render channels and compute permissions.
2. `ready_supplemental` adds selected guild members, other users’ presences, call states and voice states.

Both events are the default, even when the supplemental collections are empty. The client sends no flags or follow-up request. Keep the existing resume flow and the session ID supplied by `hello`. Neither dispatch provides a complete guild roster.

The sketches below propose changes to [GatewayWebsocketEvents and GatewayReadyData](../../packages/huginn-shared/src/gateway-types.ts) using [Huginn API types](../../packages/huginn-shared/src/api-types.ts). Keep the ID-based representations local to startup so REST responses and live events such as `guild_create` retain their existing shapes.

## READY

```ts
type GatewayReadyData = {
   user: APIUser;
   users: APIPublicUser[];
   guilds: Omit<GatewayGuildCreateData, "members" | "presences" | "voiceStates">[];
   mergedMembers: GatewayReadyMember[][];
   relationships: (Omit<APIRelationshipWithoutOwner, "user"> & { userId: Snowflake })[];
   privateChannels: GatewayReadyChannel<DirectChannel>[];
   userSettings: UserSettings;
   readStates: APIReadStateWithoutUser[];
   sessions: GatewaySession[];
};

type GatewayReadyMember = Omit<APIGuildMember, "user"> & (
   | { userId: Snowflake }
   | { user: APIPublicUser }
);

type GatewayReadyChannel<T extends DirectChannel> = T extends DirectChannel
   ? Omit<T, "recipients"> & { recipientIds: Snowflake[] }
   : never;
```

- **Users.** Send the authenticated user once in `user`. Collect the other profiles referenced by relationships and direct channels once per ID in `users`. Resolve `userId` and `recipientIds` against both sources before passing relationships and channels to existing consumers. Preserve group DM fields and keep the relationship’s own ID separate from the user ID.
- **Guilds.** Keep roles, visible channels, member count and join time on each guild. Send only the current user’s membership in `mergedMembers[i]`, using `userId`. Apply its roles, guild roles and channel permission overwrites immediately.
- **Account.** Apply user settings and read states. Use `sessions` for the current user’s presence.

## READY_SUPPLEMENTAL

```ts
type GatewayReadySupplementalData = {
   callStates: GatewayCallState[];
   voiceStates: GatewayVoiceState[];
   guilds: {
      id: Snowflake;
      voiceStates: GatewayVoiceState[];
   }[];
   mergedMembers: GatewayReadyMember[][];
   mergedPresences: {
      friends: UserPresence[];
      guilds: UserPresence[][];
   };
};
```

Use the existing presence visibility rules. Include activities in `UserPresence.activities`. Huginn has no shared type for separate guild activity instances.

| User | Membership in each shared guild | Initial presence |
| --- | --- | --- |
| Current user | Already in `ready` | From `sessions` |
| Friend | Include | In `friends` when visible and non-offline |
| Other user with an open DM channel | Include | In `guilds[i]` when visible and non-offline |
| Other guild voice participant | Include in the guild where they joined voice | Voice alone grants no presence |
| Other guild member | Omit | Omit |

Emit one membership per guild and user, even when several rules apply. Send friend presences once globally, including friends without a shared guild. Use the same global collection for visible, non-offline DM contacts without a shared guild, since they have no guild slot. Load additional members through member-list subscriptions, targeted requests or message data. An omitted membership says nothing about whether the user left.

## Merge both dispatches

1. Save the ordered guild IDs from `ready.guilds` for this session. Both `mergedMembers` arrays and `mergedPresences.guilds` use that order. Emit an empty array for each empty position. Sidebar sorting and filtering must never change the mapping.
2. Index profiles by ID. If a supplemental member’s profile was absent from `ready`, embed an `APIPublicUser` on first use and cache it before resolving later references. Preserve known fields when an update omits them.
3. Merge memberships by `(guildId, userId)` so nicknames and roles stay guild-specific and the current user’s membership survives. Read presence IDs from `UserPresence.user.id`.
4. Apply the supplemental `callStates` and `voiceStates` to direct channels by `channelId`. Match supplemental guilds by `id` and merge each guild’s `voiceStates`. Keep unresolved IDs for later lookup, including voice participants whose profiles are missing.
5. Make replay safe. Preserve newer live updates if startup processing finishes late. Discard the saved guild order and pending work when a fresh session starts.

## Acceptance criteria

- A fresh identify always produces both dispatches in order. With the second delayed, the client can navigate visible channels and compute permissions.
- Only `ready_supplemental` carries initial call and voice states. After it arrives, the client displays active direct calls and voice participants in direct and guild channels.
- With guilds `[A, B, C]` and supplemental memberships `[[alice], [], [alice]]`, Alice keeps distinct roles in A and C after sidebar sorting. All three self memberships survive.
- An offline friend, an online DM recipient with visible presence and an unrelated voice participant in one shared guild all receive memberships. Only the DM recipient contributes a presence in this example.
- A user referenced by a relationship and a group DM appears once in `users`. Both references resolve and the group DM retains its owner, name and icon.
- An embedded supplemental profile resolves later ID references. An unknown ID keeps its voice state without borrowing another user’s profile.
- Replaying the second event creates no duplicate members, calls or voice participants. A late snapshot cannot overwrite a newer presence update or populate another session.

## Design references

The [Discord startup dispatches](https://docs.discord.food/gateway/gateway-events#ready) and [discord.py-self supplemental merge](https://github.com/dolfies/discord.py-self/blob/master/discord/state.py#L1731-L1769) illustrate the split and reference resolution. The payloads above define the proposed Huginn contract.
