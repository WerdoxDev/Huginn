---
title: REST APIs
description: Complete reference for HuginnClient's typed REST namespaces.
outline: deep
---

# REST APIs

Every namespace delegates to `client.rest`, supplies the corresponding route, and returns types from `@huginnjs/shared`. Unless noted otherwise, methods require an authenticated access token.

## Authentication

Accessed through `client.auth`.

| Method                                                          | Returns                     | Description                                                                              |
| --------------------------------------------------------------- | --------------------------- | ---------------------------------------------------------------------------------------- |
| `login(body: APIPostLoginJSONBody)`                             | `APIPostLoginResult`        | Log in without modifying client token state. Prefer `client.login()` for managed tokens. |
| `register(body: APIPostRegisterJSONBody)`                       | `APIPostRegisterResult`     | Register an account.                                                                     |
| `logout()`                                                      | `unknown`                   | Invalidate the authenticated session. Prefer `client.logout()` for cleanup.              |
| `refreshToken(body: APIPostRefreshTokenJSONBody)`               | `APIPostRefreshTokenResult` | Exchange a refresh token.                                                                |
| `sendNotificationToken(body: APIPostNotificationTokenJSONBody)` | `unknown`                   | Register a push-notification token.                                                      |

## Users

Accessed through `client.users`.

| Method                      | Returns                      | Description                                                               |
| --------------------------- | ---------------------------- | ------------------------------------------------------------------------- |
| `get(userId)`               | `APIGetUserByIdResult`       | Fetch a user.                                                             |
| `getProfile(userId)`        | `APIGetProfileResult`        | Fetch a user's profile.                                                   |
| `getCurrent()`              | `APIGetCurrentUserResult`    | Fetch the authenticated user.                                             |
| `edit(body)`                | `APIPatchCurrentUserResult`  | Edit the current user. Image input in `avatar` is resolved before upload. |
| `editSettings(body)`        | `APIPatchUserSettingsResult` | Update user settings.                                                     |
| `verifyEmail(body)`         | `APIPostVerifyEmailResult`   | Submit email verification data. Authentication is not required.           |
| `resendVerificationEmail()` | `void`                       | Request another verification email.                                       |

## Channels and messages

Accessed through `client.channels`.

### Read channels

| Method                                                     | Returns                       | Description                                    |
| ---------------------------------------------------------- | ----------------------------- | ---------------------------------------------- |
| `get(channelId)`                                           | `APIGetChannelByIdResult`     | Fetch one channel.                             |
| `getAll()`                                                 | `APIGetUserChannelsResult`    | Fetch channels visible to the current user.    |
| `getMessage(channelId, messageId)`                         | `APIGetMessageByIdResult`     | Fetch one message.                             |
| `getMessages(channelId, limit?, before?, after?, around?)` | `APIGetChannelMessagesResult` | Fetch a message page around cursor snowflakes. |
| `getPinnedMessages(channelId, limit?, before?)`            | `APIGetChannelPinsResult`     | Fetch pinned messages.                         |

`before`, `after`, and `around` are passed as query parameters. Choose the cursor mode supported by the endpoint.

### Search messages

| Method | Returns | Description |
| --- | --- | --- |
| `searchMessages(body: APIPostChannelSearchJSONBody)` | `APIPostChannelSearchResult` | Search accessible DMs and group DMs with content and structured filters. |

Sends a JSON body to `POST /api/channels/@me/search` and returns an `APIMessage[]`. Omit `channelId` to search all accessible direct conversations. Results default to the newest 25 matches; use `limit`, `offset`, and `sortOrder` to page through results.

See [Message search](/api/guide/message-search) for all filters, content categories, date bounds, pagination, and examples.

### Manage direct-message channels

| Method                                    | Returns                    | Description                                           |
| ----------------------------------------- | -------------------------- | ----------------------------------------------------- |
| `createDM(body)`                          | `APIPostDMChannelResult`   | Create a DM channel.                                  |
| `editDM(channelId, body)`                 | `APIPatchDMChannelResult`  | Edit a DM channel and resolve an optional icon input. |
| `addRecipient(channelId, recipientId)`    | `unknown`                  | Add a recipient.                                      |
| `removeRecipient(channelId, recipientId)` | `unknown`                  | Remove a recipient.                                   |
| `deleteDM(channelId)`                     | `APIDeleteDMChannelResult` | Delete or leave a DM channel.                         |

### Manage guild channels

| Method                                  | Returns | Notes                                                        |
| --------------------------------------- | ------- | ------------------------------------------------------------ |
| `editGuildChannel(channelId, body)`      | `void`  | Rename a channel or clear its category with `parentId: null`. |
| `deleteGuildChannel(channelId)`         | `void`  | Delete a channel or category.                                |

Guild owners use `PATCH /api/channels/{channelId}` to edit channels and `DELETE /api/channels/{channelId}` to delete them. Both requests return HTTP 204 on success.

### Send and manage messages

| Method                                                               | Returns                  | Description                                                   |
| -------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------- |
| `createMessage(channelId, body, files?, onUploadProgress?, signal?)` | `APIPostMessageResult`   | Send content and optional file uploads.                       |
| `editMessage(channelId, messageId, body)`                            | `APIPatchMessageResult`  | Edit a message.                                               |
| `deleteMessage(channelId, messageId)`                                | `unknown`                | Delete a message.                                             |
| `pinMessage(channelId, messageId)`                                   | `APIPutChannelPinResult` | Pin a message.                                                |
| `unpinMessage(channelId, messageId)`                                 | `unknown`                | Remove a pin.                                                 |
| `typing(channelId)`                                                  | `unknown`                | Send a typing indicator.                                      |
| `ackMessage(channelId, messageId)`                                   | `unknown`                | Acknowledge reading a message.                                |
| `ring(channelId, recipients)`                                        | `unknown`                | Request call ringing; see the current recipient-selection limitation below. |

In browsers, file uploads use `XMLHttpRequest` to expose upload progress and abort support.

::: warning Recipient selection
`ring()` accepts a recipient ID array or `null`. The current server validates any supplied array but creates ringing state for every other channel recipient, including when the array is empty. To request ringing for everyone else, pass `null`; selecting a subset is currently unsupported. If a call already exists, the endpoint returns HTTP 204 without changing its ringing recipients.
:::

## Reactions

Accessed through `client.messages`.

| Method                                                     | Returns | Description                              |
| ---------------------------------------------------------- | ------- | ---------------------------------------- |
| `createReaction(channelId, messageId, emojiId, emojiName)` | `void`  | Add a standard or custom emoji reaction. |
| `removeReaction(channelId, messageId, emojiId, emojiName)` | `void`  | Remove the current user's reaction.      |

Pass `emojiId: null` for a Unicode emoji. A custom emoji route key is encoded as `name:id`.

## Relationships

Accessed through `client.relationships`.

| Method                               | Returns                            | Description                                |
| ------------------------------------ | ---------------------------------- | ------------------------------------------ |
| `get(userId)`                        | `APIGetUserRelationshipByIdResult` | Fetch a relationship with one user.        |
| `getAll()`                           | `APIGetUserRelationshipsResult`    | Fetch all relationships.                   |
| `createRelationship(body)`           | `unknown`                          | Create a relationship from a typed body.   |
| `createRelationshipByUserId(userId)` | `unknown`                          | Create a relationship directly by user ID. |
| `remove(userId)`                     | `unknown`                          | Remove a relationship.                     |

## Applications

Accessed through `client.applications`.

| Method                      | Returns                         | Description                                                          |
| --------------------------- | ------------------------------- | -------------------------------------------------------------------- |
| `getKnown(cursor?: string)` | `APIGetKnownApplicationsResult` | Fetch a full application catalog or changes after a revision cursor. |
| `submitKnown(body)`         | `APIPostKnownApplicationResult` | Submit the observed process metadata for IGDB verification.          |
| `uploadIcon(body)`          | `APIPostApplicationIconResult`  | Upload an application icon.                                          |

## GIFs and stickers

`client.gifs` and `client.stickers` expose the same collection methods:

| Method | Returns | Description |
| --- | --- | --- |
| `getMine()` | `APIExpression[]` | Your uploaded or added media, ordered by send count, then last use and creation time. |
| `add(reference)` | `APIExpression` | Add Klipy media or a signed upload using an expression reference. |
| `remove({ type, id })` | `void` | Remove media from your collection; shared assets and sent messages remain available. |
| `upload({ data, name, contentType? }, title?)` | `APIExpression` | Upload a GIF, or an image/animation for stickers. Adds it to your collection. |
| `getCategories()` | Category response | Browse Klipy categories. |
| `getTrending(limit?, page?)` | `APIExpression[]` | Browse Klipy media. |
| `search(query, limit?, page?)` | `APIExpression[]` | Search Klipy media. |

Collections use authenticated `GET`/`POST /users/@me/gifs` and `/users/@me/stickers`.
Removal uses `DELETE /users/@me/{gifs|stickers}/:type/:id`. Uploads use multipart
`POST /gifs` or `/stickers` with one file. Collection additions require an
expression reference; attachment IDs are not accepted.

Send media through `gifs` or `stickers`, each containing up to three references:

```ts
import { expressionReference } from "@huginnjs/api";
const [trendingGif] = await client.gifs.getTrending();
const gif = await client.gifs.add(expressionReference(trendingGif));
await client.channels.createMessage(channel.id, { gifs: [expressionReference(gif)] });
const sticker = (await client.stickers.getMine())[0];
await client.channels.createMessage(channel.id, { stickers: [expressionReference(sticker)] });
```

A reference is `{ id, type, ex?, hm? }`. `ExpressionType.KLIPY = 0` uses the
provider slug as ID; `ExpressionType.UPLOADED = 1` uses an immutable Snowflake
and requires an unexpired `ex` (Unix seconds) and `hm` signature. The server
resolves provider metadata and verifies uploaded references; client URLs and
dimensions are never accepted as authority. The same reference format is accepted
on message edits; omitted lists are preserved, and empty lists clear that media.

Responses include embeds of type `gif` or `sticker` with resolved metadata in
`embed.media`, plus a video or thumbnail. Uploaded URLs and `embed.media.ex/hm`
are freshly signed on every message or collection fetch. Use `embed.media` when
adding or resending media from another message. Refresh the collection/message
before expiry. Successful sends add media to the sender's collection and increment
usage once per unique item per message; edits, browsing, and adding do not count.


## Common

Accessed through `client.common`.

| Method                       | Returns                       | Description                                                                                        |
| ---------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------- |
| `uniqueUsername(body)`       | `APIPostUniqueUsernameResult` | Generate or check a unique username. No authentication required.                                   |
| `changelog(version, since?)` | `APIGetChangelogResult`       | Fetch changes for `current=version`, optionally since another version. No authentication required. |

## OAuth

Accessed through `client.oauth`.

| Method                                 | Returns                     | Description                                                                                                 |
| -------------------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `confirmOAuth(body, identityToken)`    | `APIPostOAuthConfirmResult` | Confirm OAuth using the identity token as request authorization.                                            |
| `exchangeHandoff(code)`                | `APIPostOAuthHandoffResult` | Redeem a short-lived, single-use sign-in code for access and refresh tokens.                                 |
| `getOAuthURL(type, flow, redirectUrl)` | `string`                    | Build an authorization URL. Currently returns a URL for `google` and an empty string for unsupported types. |

```ts
const url = client.oauth.getOAuthURL("google", "browser", `${location.origin}/redirect`);

location.assign(url);
```

The generated Google URL contains a random base64 state, flow, and redirect URL.

## Errors

The shared REST client:

- throws `HTTPError` for `5xx` responses;
- throws `HuginnAPIError` with decoded server error data for `4xx` responses;
- clears `tokenHandler.token` after an authenticated `401`;
- returns parsed JSON, text, or an empty response through `parseResponse`.

Use [`client.rest`](/api/reference/cdn-rest#raw-rest) when a typed namespace does not yet expose an endpoint.
