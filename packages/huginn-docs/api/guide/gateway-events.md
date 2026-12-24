---
title: Gateway & events
description: Connect to Huginn's realtime gateway and consume typed events.
---

# Gateway & events

The gateway is a resumable WebSocket connection. It delivers messages, channel changes, presence, relationships, calls, settings, and voice coordination events.

## Connect and authenticate

::: warning
Prefer `client.initialize()` for normal application startup. It connects, authenticates, and sets `currentUser`.
:::

For manual control:

```ts
const connected = await client.gateway.connect();

if (connected) {
   const auth = await client.gateway.authenticate();
   console.log(auth.authenticated, auth.status);
}
```

Calling `client.connect()` is shorthand for `client.gateway.connect()`; it does not authenticate.

## Subscribe to events

Gateway inherits the typed event-emitter methods `on`, `off`, `offAll`, and `listen`.

```ts
function onMessage(message: GatewayMessageCreateData) {
   console.log(message.content);
}

client.gateway.on("message_create", onMessage);
client.gateway.off("message_create", onMessage);
```

`listen()` returns an unsubscribe function:

```ts
const unlisten = client.gateway.listen("typing_start", ({ userId, channelId }) => {
   showTyping(userId, channelId);
});

unlisten();
```

## Event catalog

### Connection events

| Event            | Payload            | When it fires                                    |
| ---------------- | ------------------ | ------------------------------------------------ |
| `connected`      | `undefined`        | The WebSocket opens.                             |
| `disconnected`   | close code         | The socket closes without a full reset.          |
| `reconnected`    | `undefined`        | Automatic reconnect and authentication succeed.  |
| `reset`          | `undefined`        | Session state is discarded.                      |
| `status_changed` | `GatewayStatus`    | Connection status changes.                       |
| `message`        | `GatewayPayload`   | Any parsed gateway payload arrives.              |
| `send`           | `GatewayPayload`   | The client sends a payload.                      |
| `hello`          | `GatewayHelloData` | The gateway supplies heartbeat and session data. |
| `ready`          | `GatewayReadyData` | Identification succeeds.                         |
| `resumed`        | `undefined`        | A previous session resumes.                      |

### Dispatch events

| Area          | Events                                                                                                    |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| Messages      | `message_create`, `message_delete`, `message_update`, `message_ack`                                       |
| Expressions   | `expression_update`                                                                                       |
| Reactions     | `message_reaction_add`, `message_reaction_remove`                                                         |
| Channels      | `channel_create`, `channel_update`, `channel_delete`, `channel_recipient_add`, `channel_recipient_remove` |
| Guilds        | `guild_create`, `guild_delete`, `guild_update`                                                             |
| Guild roles   | `guild_role_create`, `guild_role_update`, `guild_role_delete`                                              |
| Users         | `user_update`, `presence_update`, `typing_start`                                                          |
| Relationships | `relationship_add`, `relationship_remove`                                                                 |
| Calls         | `call_create`, `call_update`, `call_delete`, `voice_state_update`, `voice_server_update`                  |
| Account       | `settings_update`, `session_update`                                                                       |

Event payload types are defined in `@huginnjs/shared` as `GatewayWebsocketEvents`.

Guild members receive `channel_create` and `channel_update` with the guild channel object, and `channel_delete` with its `id`, `guildId`, and `type`. Deleting a category also sends `channel_update` for each channel moved to the top level.

Creating or joining a guild sends `guild_create` to the user's sessions. The guild object includes `roles`. The payload also includes `channels`, `memberCount`, `members`, `presences`, `voiceStates`, and the receiving user's `joinedAt` as an ISO 8601 timestamp. On identification, `ready.guilds` contains a payload of this shape for each guild the user belongs to.

`memberCount` is the total guild membership. `members` always includes the receiving user's membership, even in guilds with more than 100 members. Each entry includes the member's public user data, join timestamp, and assigned role IDs. `presences` includes visible presences for those members, with only `id` in the embedded `user` object. `CONSTANTS.GATEWAY_GUILD_CREATE_MEMBER_LIMIT` caps each array at 100 entries. `voiceStates` contains active states for channels in the guild.

Guild members receive `guild_role_create` and `guild_role_update` with `{ guildId, role }` and `guild_role_delete` with `{ guildId, roleId }`. Creating or repositioning a role sends one `guild_role_update` for each existing role whose position changed.

Guild list, creation, and edit responses from the REST API include guild metadata and the full `roles` array. `guild_update` includes the same fields. `guild_delete` contains the guild's `id` and goes to every member when the guild is deleted, or to the departing member when they leave.

`expression_updated` sends `{ kind, expression }` to the sending user’s sessions after a successful GIF or sticker send. The expression includes the updated `usageCount` and `lastUsedAt`; each distinct expression in the message emits one event.

## Voice events

`voice_state_update` carries a `GatewayVoiceState`: `userId`, `sessionId`, `channelId`, `guildId`, and the flags `isAudioDeafened`, `isAudioMuted`, `isCameraOn`, `isCameraInverted`, `isScreenSharing`, and `isAudioStreaming`. A null `channelId` represents leaving the call.

`voice_server_update` carries `{ token: string }` to the gateway session requesting the voice state change. The instance issues a token when joining a different channel, transferring voice state to another gateway session, or updating voice state after that session's cached token has expired. Ordinary media-flag updates in the same channel and session do not necessarily issue another token. Voice tokens expire after ten minutes.

The event contains no endpoint URL. Configure signaling with `voice.url` and the HTTP API with `voice.api`. `VoiceManager` handles token caching and updates for SDK clients; see [Voice & media](/api/guide/voice).

## Presence

Presence updates are sent only while the gateway is authenticated:

```ts
client.gateway.updatePresence({
   status: "online",
   overallStatus: "online",
   activities: [
      {
         name: "Building Huginn",
         type: 0,
      },
   ],
});
```

The request type is `GatewayUpdatePresenceData`.

## Status and session state

| Property          | Meaning                                                                           |
| ----------------- | --------------------------------------------------------------------------------- |
| `status`          | `idle`, `connecting`, `connected`, `helloed`, `authenticated`, or `disconnected`. |
| `user`            | User from the ready payload, when authenticated.                                  |
| `sessionId`       | Current resumable gateway session ID.                                             |
| `socket`          | Underlying `WebSocket`, when present.                                             |
| `isConnected`     | `true` after hello or authentication.                                             |
| `isAuthenticated` | `true` after ready or resumed.                                                    |
| `canResume`       | Whether session ID, sequence, user, and token are sufficient to resume.           |

## Reconnection and shutdown

Unexpected closes schedule a reconnect after two seconds. When the client still has a user, the gateway re-authenticates and emits `reconnected`.

```ts
client.gateway.close();
```

`close()` is intentional: it prevents automatic reconnection. `reset()` clears sequence and session ID and returns the gateway to `idle`.

## Waiting for lifecycle events

Advanced code can await the first matching event:

```ts
const result = await client.gateway.waitForAnyEvents(["ready", "disconnected", "reset"]);
```

Or wait until a payload meets a predicate:

```ts
const result = await client.gateway.waitForAnyEventUntil(
   ["message_create", "disconnected"],
   (event, data) => event === "disconnected" || data.channelId === channelId,
);
```

See the [Gateway reference](/api/reference/gateway) for the complete method list.
