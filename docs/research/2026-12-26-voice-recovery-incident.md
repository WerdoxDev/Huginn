# Huginn voice incident · 23 December 2026

**Investigation date** 26 December 2026 · **Client** Windows desktop 0.98.0 · **Instance access address** midgard.huginn.dev

## What broke

**Huginn could restore signaling while leaving media unusable.** The affected client spent a full voice session without either media direction connecting. Separately, another listener in the same call kept receiving the existing speakers but failed to subscribe to one new microphone. In both cases a fresh join succeeded where resuming the old session had failed.

| Finding | Confidence | Decisive evidence |
|---|---|---|
| A call can stay silent while marked ready | Confirmed in production | Seven successful server resumes. All 40 client summaries showed ready with new transports. The voice server saw zero transport connections, publishers or subscriptions for that session. |
| A listener can miss just one person | Confirmed missing subscription in production | Three failed subscriptions on one listener. The same three speaker subscriptions succeeded after separate rejoins. Existing audio traffic continued. |
| Signaling interruptions trigger these failures | High | WebSocket errors and heartbeat timeouts affected both gateway and voice. Subscription failures ended at the listener’s signaling timeout. The exact first lost operation for the fully silent session is unknown. |
| A paused listener can stay silent after reconnect | Reproduced locally | In two runs, the browser thought playback had resumed while the voice server still had the subscription paused. This is a separate failure mode. |
| A particular ISP, VPN, relay provider or nationwide disruption caused the interruptions | Unresolved | No network capture or controlled route comparison. Country codes varied within this user’s events. Three other listeners kept receiving traffic during the long stall. |

**Priority** · Repair incomplete media setup and missing subscriptions after signaling returns. Increasing the session timeout alone would leave the demonstrated failures intact.

## Scope and clocks

I filtered PostHog project 23843 by user `266670700641652906` and client `71308a62-3f7b-430b-b21a-5ed838e49ebc`. Client logs matched both identifiers. Electron records without a user ID were matched by client. Server joins were matched by user, channel, session and transport IDs. The call was in channel `266671253459439800`. I checked other participants only for call behavior and omit their identities.

I searched from 22 December 20:30 UTC through 24 December 00:00 UTC, covering December 23 in Tehran and UTC. **Times below are UTC on December 23** unless indicated. Add 3½ hours for Tehran. The affected client first joined at 23:54 on December 23 in Tehran. Everything after 20:30 UTC falls on **December 24** there. PostHog may display local time. The other listener’s clock ran approximately 28–29 seconds ahead of server timestamps, based on matching join, producer and consumer records. The timeline uses server time where possible. Listener trace times are explicitly labeled.

## Timeline of the affected client

| UTC | Evidence and consequence |
|---|---|
| 20:24:36–43 | Joined and established both media directions over a UDP relay. Published a microphone and initially subscribed to two. A third subscription followed at 20:26. |
| 20:27:55–20:28:37 | Send and receive disconnected for about 2.6 and 4.7 seconds. A voice heartbeat timed out, one reconnect failed and the next succeeded. The worst receive summary reported 6,309 ms RTT and a peak loss ratio of 85.7% for a microphone. Both values are peaks within individual samples. |
| 20:31:08–20:32:26 | Voice and gateway sockets closed abnormally, 11 seconds apart. [Voice expired at 20:32:08](https://eu.posthog.com/project/23843/tracing?trace=bc2f14677e5ee1208f166beea062838b). [The gateway removed the last session and cleared voice at 20:32:19](https://eu.posthog.com/project/23843/tracing?trace=835cd735040e9107192fe1e888aa509d). A [late resume](https://eu.posthog.com/project/23843/tracing?trace=149f8480d2038fbaff46631050667571) had a valid token but the voice session was gone. |
| 20:35:44–55 | [Setup failed after 10.24 seconds](https://eu.posthog.com/project/23843/tracing?trace=a324141f85f40edf3cf351ff2e234c65) with “Could not get relay credentials.” The client then ran its leave path. A leave span can reflect automatic cleanup. |
| 20:39:39–20:41:18 | Relay policy. Neither transport connected. The server created one consumer and never received its resume. At 20:41:12 the client logged a receive connection timeout in state `new`. |
| 20:41:18–20:47:42 | Policy changed to `all`. Only send connected, briefly using a direct server-reflexive candidate. Eight server ICE restart requests for send, no microphone producer, three consumers created and none resumed. No receive connection. An ICE server lookup aborted at 20:46:50. |
| 20:47:42–21:02:01 | **14 min 19 s with no media connection.** Both server transports were allocated. At 20:47:58 the client reported a send timeout. Seven signaling resumes succeeded. Voice closed at 21:01:01 and [expired at 21:02:01](https://eu.posthog.com/project/23843/tracing?trace=518d778a0d8d0dd714131665f1b27a14). |
| 21:02:02–05 | Gateway recorded a leave and new join. A fresh voice session established both directions on UDP relay, published one microphone and resumed three consumers in about two seconds. A [fetch exception at 21:02:18](https://eu.posthog.com/project/23843/error-tracking/01a2a4b6-5174-7df3-a310-56e0eb14a2b9) resolved to Mediabunny reader frames. There is no evidence it caused the earlier voice failure. |
| 21:13:43–55 | Voice and gateway sockets dropped a second apart. Voice rejected an invalid token and then resumed with a valid one. The established media session survived. |
| 22:27:11–12 | Gateway recorded mute and then deafen. All four consumers paused. This period of silence agrees with the user’s preferences. |
| 22:30:09–20 | Both directions disconnected. ICE recovery brought receive back after 7.5 seconds and send after 10.7 seconds. This was a real recovery of established transports. |
| 22:31:22–22:32:22 | Both sockets closed with code 1006. Both ICE states were disconnected by 22:31:50. The [voice service](https://eu.posthog.com/project/23843/tracing?trace=c3a816d6e093c8986f2ecdac61b70308) and [gateway](https://eu.posthog.com/project/23843/tracing?trace=56cec35b58bbde6bcf8f7447a1b2e8f4) deleted their sessions 60 seconds after closure. |
| 22:34:36–22:35:19 | [Relay credentials failed again](https://eu.posthog.com/project/23843/tracing?trace=ac2d8a14f5b9aab6857d01ae3fcecac7). The next attempt [timed out waiting for a voice token](https://eu.posthog.com/project/23843/tracing?trace=83db6fdfde6ddd566b73e72229d04fbd) after 15 seconds. Another [hit a disconnected gateway](https://eu.posthog.com/project/23843/tracing?trace=b8e7d81c14e0e6a19705bb258573565c). The [22:35:13 join](https://eu.posthog.com/project/23843/tracing?trace=baa44768307f14e37ee0a5615225759c) succeeded and media connected by 22:35:19. |
| 23:15:27–23:59:53 | A gateway restore warning said “Disconnected while waiting for voice state update.” The gateway processed the next update at 23:15:30 and voice resumed at 23:16:51. All 332 summaries from this last session showed connected transports and microphone RTP statistics through the end of the window. |

## Why a full call stayed silent

The gateway tracks who is in the call. Voice signaling negotiates audio. The selective forwarding unit (SFU) forwards each published microphone to a separate subscription, called a consumer. Sending and receiving media require separate transports. Reopening a WebSocket can succeed even when none of those steps has completed.

**Server operations for the affected user** · Counts below are recorded spans, including subscriptions added during a session. “Resumed” counts consumer resume operations. The two allocated transports per session are omitted for clarity.

| Session ID | Start | Connects | Microphones published | Consumers created | Resumed | ICE restarts |
|---|---|---:|---:|---:|---:|---:|
| 526495368378716162 | 20:24:37 | 2 | 1 | 3 | 3 | 0 |
| 526498165887209480 | 20:35:44 | 0 | 0 | 0 | 0 | 0 |
| 526499149380194313 | 20:39:39 | 0 | 0 | 1 | 0 | 0 |
| 526499566914768911 | 20:41:18 | 1 | 0 | 3 | 0 | 8 |
| 526501175208054804 | 20:47:42 | 0 | 0 | 0 | 0 | 0 |
| 526504787485265948 | 21:02:03 | 2 | 1 | 8 | 8 | 2 |
| 526528081760489519 | 22:34:37 | 0 | 0 | 0 | 0 | 0 |
| 526528236425449520 | 22:35:14 | 2 | 1 | 3 | 3 | 0 |

In session `526501175208054804` the SFU [created send](https://eu.posthog.com/project/23843/tracing?trace=8a938c3e0d58b122a3d17e97e862737b) and [receive](https://eu.posthog.com/project/23843/tracing?trace=097f37d668b553fc48bf8098e3924949). The connection timeout snapshot showed zero candidate requests and responses. [First resume](https://eu.posthog.com/project/23843/tracing?trace=66654b87d91db46935bdac02a60849b2) and [last resume](https://eu.posthog.com/project/23843/tracing?trace=2999b5365cb8fe6dcf6d2ee89c028cb2) bracket seven successful resumes from 20:48:05 to 20:59:11. No missed messages or retransmissions were recorded for any of the seven. The gateway kept accepting voice-state updates with both mute and deafen false.

The 40 available summaries from 20:48:43 to 21:00:27 cover 11 min 44 s of that session. Every one reported authenticated signaling, ready voice and ready transport manager, yet the underlying connections stayed `new` and no microphone RTP streams were reported. The server confirms that neither media direction connected throughout the session. In the same window, the three other receiving sessions in the channel had **85 of 85** receive summaries connected, with median receive rates of about 70–77 kbps each.

**What the evidence cannot recover** · Some client spans are missing, including joins that clearly reached the SFU. The timeout proves negotiation was attempted. The server saw no corresponding connect operation. The traces do not distinguish a local stall, a lost command or an interrupted setup before delivery. The subsequent lack of repair is clear.

## Why one person was missing

A second Windows desktop client on 0.98.0 experienced the same sequence **three times**. I matched the same listener, client and speaker IDs across each pair of attempts. Each failed `api.voice.subscribe` began on a connected receive transport. Other microphones continued arriving. Each ended with `Failed to create consumer: 2003` as the voice heartbeat timed out. The SFU saw no corresponding new consumer in that session.

| Failed subscription on listener clock | Speaker | Server resume UTC | Subscription after rejoin on listener clock | Microphone streams before → after |
|---|---|---|---|---|
| [20:25:07 · 31.7 s](https://eu.posthog.com/project/23843/tracing?trace=254f9283c5f9089e921c0f778376165e) | Affected user | [20:25:16](https://eu.posthog.com/project/23843/tracing?trace=75331cece367d9bcf67d927731f20406) | [20:26:28 · 467 ms](https://eu.posthog.com/project/23843/tracing?trace=5d2e7f9ca6d27ab6a07e00e9f1fa09ca) | 1 → 2 |
| [20:40:10 · 31.2 s](https://eu.posthog.com/project/23843/tracing?trace=47995122a90576dc9b477b00cc049665) | Another speaker | [20:40:19](https://eu.posthog.com/project/23843/tracing?trace=bf043c95ecc1c6b28323a6e63cf50848) | [20:41:25 · 357 ms](https://eu.posthog.com/project/23843/tracing?trace=c54ac4f7b3a9d8bcf944fc0363e4e9ce) | 1 → 2 |
| [21:02:33 · 25.5 s](https://eu.posthog.com/project/23843/tracing?trace=421b169631176e6155f4adf71c26fcd8) | Affected user | [21:02:37](https://eu.posthog.com/project/23843/tracing?trace=7983bbda227d485697b065399a1f768e) | [21:05:42 · 513 ms](https://eu.posthog.com/project/23843/tracing?trace=ae2b4a328a1016364a0c308959bfeccf) | 2 → 3 |

The apparently early server resumes reflect the clock offset. On each attempt the listener reported a 4007 heartbeat timeout, then 4004 authentication failure. The SFU recorded an invalid token followed about three seconds later by a valid token and successful resume. Voice tokens last ten minutes in this release. Expiry is plausible, although token validity alone does not establish why validation failed.

**The key distinction is between receiving the speaker announcement and completing the subscription.** The client had already advanced its sequence number when it tried to subscribe. Each successful resume reported zero missed messages and zero replayed. The old session therefore had no fresh announcement to trigger another attempt. The client had no consumer for that microphone. It showed no further attempt for that speaker until a fresh join supplied the producer list again.

For the third incident, two other listeners subscribed to the affected user’s microphone at 21:02:05 server time. The affected listener kept receiving two existing streams at approximately 68–84 kbps combined while missing the new one. Following rejoin, it received three. The affected user’s same producer remained available. This narrows the failure to the listener’s subscription. Telemetry establishes stream delivery. It cannot confirm what the listener heard from their speakers. A [stream video subscription](https://eu.posthog.com/project/23843/tracing?trace=32c556050ac1a3a8e17f17083e066282) also failed with 2003 later on the same client.

## How the release handles recovery

Source references use [desktop 0.98.0 · bcf51ab9](https://github.com/WerdoxDev/Huginn/tree/bcf51ab921dc368ed497de055d2f6eaccf06c592), also identified in PostHog release metadata. The two backend containers reported revision `34cbb9a4`. That revision was unavailable in the local repository and GitHub lookup. I compared file checksums directly in the running containers. The SFU WebSocket and ICE route, shared WebSocket implementation, server gateway, gateway voice manager and gateway route all matched the 0.98.0 sources. This verifies those files only.

1. [VoiceBridge.handleRemoteProducerCreated](https://github.com/WerdoxDev/Huginn/blob/bcf51ab921dc368ed497de055d2f6eaccf06c592/packages/huginn-app/src/lib/voice/voice-bridge.ts#L206-L232) calls `createConsumer` when a microphone is announced. A rejection interrupts the handler. There is no durable work item for that speaker.
2. [VoiceSignalingClient.onMessage](https://github.com/WerdoxDev/Huginn/blob/bcf51ab921dc368ed497de055d2f6eaccf06c592/packages/huginn-api/src/voice-signaling-client.ts#L242-L254) advances the dispatch sequence before the asynchronous media work finishes. [sendCommand and waitForCommandResult](https://github.com/WerdoxDev/Huginn/blob/bcf51ab921dc368ed497de055d2f6eaccf06c592/packages/huginn-api/src/voice-signaling-client.ts#L520-L552) convert signaling disruption into 2003, the shared `WRONG_STATE` code. A 2003 here can be generated locally. It does not establish that the SFU rejected the subscription.
3. [CommonWebsocket.resumeSession](https://github.com/WerdoxDev/Huginn/blob/bcf51ab921dc368ed497de055d2f6eaccf06c592/packages/huginn-backend-shared/src/websocket/common-websocket.ts#L280-L300) replays dispatches newer than the cursor. [VoiceWebsocket.onResume](https://github.com/WerdoxDev/Huginn/blob/bcf51ab921dc368ed497de055d2f6eaccf06c592/packages/huginn-voice/src/voice-websocket.ts#L787-L810) sends `resumed`. [The client](https://github.com/WerdoxDev/Huginn/blob/bcf51ab921dc368ed497de055d2f6eaccf06c592/packages/huginn-api/src/voice-signaling-client.ts#L347-L355) authenticates without the full snapshot that a fresh `ready` would deliver. [Voice](https://github.com/WerdoxDev/Huginn/blob/bcf51ab921dc368ed497de055d2f6eaccf06c592/packages/huginn-api/src/voice.ts#L61-L90) checks ICE on authentication. It does not rebuild missing subscriptions.
4. [VoiceTransportManager.updateReadiness](https://github.com/WerdoxDev/Huginn/blob/bcf51ab921dc368ed497de055d2f6eaccf06c592/packages/huginn-api/src/voice-transport-manager.ts#L145-L176) accepts `new` so that first publication and subscription can start. [The ICE restart queue](https://github.com/WerdoxDev/Huginn/blob/bcf51ab921dc368ed497de055d2f6eaccf06c592/packages/huginn-api/src/voice-ice-restart-queue.ts#L23-L49) only restarts failed or disconnected transports. [The 15-second deadline](https://github.com/WerdoxDev/Huginn/blob/bcf51ab921dc368ed497de055d2f6eaccf06c592/packages/huginn-api/src/voice-transport-diagnostics.ts#L97-L110) logs and captures a snapshot. A transport stuck in `new` has no corresponding recovery step. Requiring both directions to connect before emitting ready could prevent initial media setup or break legitimate idle calls.
5. [The SFU creates consumers paused](https://github.com/WerdoxDev/Huginn/blob/bcf51ab921dc368ed497de055d2f6eaccf06c592/packages/huginn-voice/src/voice-websocket.ts#L311-L323). [applyVoiceState](https://github.com/WerdoxDev/Huginn/blob/bcf51ab921dc368ed497de055d2f6eaccf06c592/packages/huginn-api/src/voice-transport-manager.ts#L613-L664) changes the local pause flag before the remote command succeeds. A later pass may see the desired local state and skip the still-needed command.
6. [The client fetches ICE credentials](https://github.com/WerdoxDev/Huginn/blob/bcf51ab921dc368ed497de055d2f6eaccf06c592/packages/huginn-api/src/voice-transport-manager.ts#L289-L325) separately for send and receive. Relay-only policy fails setup when lookup fails. Policy `all` can continue without the list. [The server route](https://github.com/WerdoxDev/Huginn/blob/bcf51ab921dc368ed497de055d2f6eaccf06c592/packages/huginn-voice/src/routes/ice-servers.get.ts) requests Cloudflare credentials. A credential lookup failure occurs before candidate selection. The two events do not prove a relay allocation failure.

The investigation used the released sources for production attribution. The local reproduction used the December 26 working tree at `3ac7be5f` with in-progress voice edits, including guards against stale setup. Check the current implementation before applying the recommendations. The [telemetry audit](2026-12-06-huginn-api-telemetry.md) documents how Huginn records the spans and transport summaries used here.

## Local reproduction of a separate silence bug

I ran the [voice lab](../../scripts/voice-lab/README.md) [signaling scenario](../../scripts/voice-lab/media.ts) twice with Chromium and mediasoup, using generated audio and local fixtures. Both runs exited 1 on the same recovery failure. No live accounts or database-dependent tests were used.

```sh
bun --no-env-file scripts/voice-lab/media.ts signal
```

| Step | Local paused | SFU paused | Resume commands at SFU | Received packets | Decoded peak |
|---|---|---|---:|---:|---:|
| Playing | No | No | 1 | 102 | 1 |
| Deafened | Yes | Yes | 1 | 102 | 0 |
| Undeafen during signaling loss, reconnect | No | Yes | 1 | 102 | 0 |
| Reapply preferences | No | Yes | 1 | 102 | 0 |
| Toggle deafen again | No | No | 2 | 202 | 1 |

Both clients were ready and both ICE connections connected after resume. The error was `Failed to resume consumer: 2003`. Reapplying preferences did nothing. Toggling deafen restored decoded audio. This is a separate demonstration involving an existing consumer. The three production cases failed earlier during consumer creation. Toggling deafen cannot be relied on to create a missing subscription.

## Network and infrastructure findings

- **Connection instability was substantial.** On December 23 UTC, the affected client emitted 256 gateway-close logs, including 177 abnormal closes (1006), 75 heartbeat ACK timeouts (4007), three invalid sessions and one going-away close. Most were outside the call. Between 20:24 and midnight, Electron recorded 27 gateway and 19 voice socket closures with 1006. Some followed client-initiated closure and one voice socket never opened. These are different layers, so do not sum them. Several established sockets lasted around 80–100 seconds. At 21:13:43–44 both sockets failed nearly together. This is compatible with a shared path interruption. The traces do not identify which hop broke.
- **The successful media route matters.** All three sustained two-way sessions on this client reported UDP relay candidates. Two stalls occurred under policy `all` and another under `relay`. The client reported 19 individual 701 candidate errors, six for Cloudflare STUN, nine for TURN over TCP and four for TURN over TLS/TCP. The 19 grouped follow-up logs describe the same events. Some occurred during successful UDP media. A candidate failure alone is insufficient to declare the call failed. Forcing direct media or disabling TURN would discard the route that worked best in this sample.
- **Iran is a useful context for reproduction.** The user’s product events included both IR and FI GeoIP codes, sometimes within seconds of each other. These are observed analytics egress locations. They cannot establish physical location, VPN use or the actual media path. Three Electron proxy-setting events reported `use_proxy=false`, which says nothing conclusive about routing outside Huginn. The evidence supports testing difficult routes from Iran. It does not establish a country-specific cause or prevalence.
- **Voice host · hope.werdox.com.** The serving container started at 02:07:27 UTC following earlier task changes, over 18 hours before the call. No restart or OOM kill during the incident. In the 20:20–00:00 check, the voice output included 35 paired mediasoup error/warning records for closing an already missing consumer and 12 ICE state warnings. The close errors were teardown operations, with no corresponding failed SFU consumer-create operation in the missing-speaker cases. Docker logged membership warnings around 20:42 and one failed UDP probe at 20:45. These warrant monitoring, but do not explain why established media continued for peers or why missing subscriptions were never retried. No useful coturn session logs were available for the window. The release’s credential route points to Cloudflare.
- **Reverse proxy and gateway · hope and thebox.** The backend Caddy log had 150 incomplete CDN responses and one 60-second 502 on a channel messages request at 22:31:23. That is close to the simultaneous disconnect, but there is no request-level attribution to this client. No matching voice proxy error was logged. Caddy’s available output was not a complete access log. The gateway container had been up since December 9. Its log confirmed seven voice null-state updates, including last-session removal at 20:32:19 and 22:32:22. Its one warning in this interval concerned a link embed. Host-wide journals on thebox were not visible to the SSH account. No historical per-link packet capture or resource time series was available in the inspected logs.
- **The server did expire stale sessions.** Both session timeouts are [60 seconds](https://github.com/WerdoxDev/Huginn/blob/bcf51ab921dc368ed497de055d2f6eaccf06c592/packages/huginn-shared/src/constants.ts#L25-L26). A new session is required once the stale one has expired. The 20:32 and 22:32 events fit the configured behavior. The long 20:47 stall continued across multiple successful resumes well inside that timeout.
- **Limits of causality.** A socket error across the app and a media failure are different observations. There is no evidence for a shared worker crash or a continuous outage affecting the entire call. Partial infrastructure trouble remains possible. No packet capture identifies the cause of the recurring socket failures, and server-side timing of credential lookups is missing. This sample establishes recovery defects without establishing a particular network operator as the trigger.

## Recommended changes in order

Start with the three recovery failures. Use the first two production cases and the third local reproduction as separate acceptance checks.

| Failure | Implementation to inspect | Evidence of recovery |
|---|---|---|
| A new speaker is missing | [VoiceBridge](../../packages/huginn-app/src/lib/voice/voice-bridge.ts), [VoiceSignalingClient](../../packages/huginn-api/src/voice-signaling-client.ts), [Voice](../../packages/huginn-api/src/voice.ts) | Interrupt the subscription, resume with zero replayed events and verify that the speaker becomes audible exactly once while existing streams continue. |
| Neither media direction starts | [VoiceTransportManager](../../packages/huginn-api/src/voice-transport-manager.ts), [VoiceIceRestartQueue](../../packages/huginn-api/src/voice-ice-restart-queue.ts), [VoiceTransportDiagnostics](../../packages/huginn-api/src/voice-transport-diagnostics.ts) | Interrupt the first connection request. After signaling recovers, verify that expected media flows without a manual rejoin. An idle call must stay idle. |
| The SFU keeps a consumer paused | [VoiceTransportManager.applyVoiceState](../../packages/huginn-api/src/voice-transport-manager.ts), [VoiceWebsocket](../../packages/huginn-voice/src/voice-websocket.ts) | In the lab, the packet count increases and the decoded tone returns after resume, before a second deafen toggle. |

1. **Reconcile missing microphones after every authenticated resume.** Track desired subscriptions by current voice session and producer ID. Compare them to live local consumers and the SFU inventory. Retry interrupted operations with a bounded delay, deduplicate pending work and handle a lost reply after server success. Recheck that the producer still exists and the session is current. Cancel on leave, speaker departure or channel switch. Keep existing working streams alive. Respect per-person mute, deafen and explicit stream selection.
2. **Recover incomplete setup.** Track expected send and receive work separately from initial readiness. When a requested publish or subscription exceeds the existing deadline, retry the incomplete step once signaling is authenticated. If ownership or state is ambiguous, rebuild the affected transport or start one bounded fresh voice session with backoff. Preserve mute, device choices and user intent. Expose a recovering state and retry control. Avoid treating a muted user, idle call or silence as failure.
3. **Track acknowledged pause state.** Keep desired, local and server-confirmed state separate. Reapply unacknowledged pause and resume operations after reconnect, even if the local flag already matches. Keep privacy-sensitive local mutes effective during recovery.
4. **Separate gateway and relay failures.** Reacquire a usable voice token on authentication failure and start fresh when the session is gone. Check whether a failed gateway update left a pending join. Share a valid short-lived credential lookup across both directions, give lookup failures a bounded retry and preserve relay-only policy. Instrument the client request, proxy, voice route and upstream provider separately. Never record credential values.
5. **Verify with end-to-end media.** Interrupt signaling after the speaker announcement but before the consume request, then after server creation but before the reply. Repeat for the first transport connect, pause/resume and first publish. Include valid and expired tokens, under/over 60-second outages, concurrent speakers and a user leaving during repair. Require exactly one current consumer per intended microphone, continuing playback of other speakers, restored decoded audio and no unintended publication. Use the existing voice lab as a starting point.
6. **Measure the network separately.** With consenting users on affected connections, compare the same build and server over normal and alternate routes. Log WebSocket lifetimes, heartbeat RTT, session-resume outcome, relay credential latency, selected candidate protocol, first media time and per-consumer packet deltas. Compare with unaffected participants at the same time. Avoid inferring voice routing from product analytics country codes.

**Interim advice** · When a single new speaker is missing, the listener can leave and rejoin. The captured cases did not require the speaker to reconnect. If the symptom starts after undeafening during an interruption, toggling deafen once more helped the local reproduction. For complete loss, wait for the gateway to authenticate before retrying. A new join can still fail while credentials are unavailable.

## Reproducible evidence

The following read-only HogQL queries were executed against [Huginn PostHog](https://eu.posthog.com/project/23843). The first returned the same rows on repeat. Date columns can display the project timezone. The last query explicitly formats UTC. Results depend on retention.

### Client readiness versus media

```sql
SELECT attributes['voice.signaling.session.id'] AS sid,
       attributes['voice.transport.direction'] AS direction,
       min(timestamp) AS first_sample, max(timestamp) AS last_sample,
       count() AS samples,
       countIf(attributes['voice.transport.connection_state'] = 'connected') AS connected_samples,
       countIf(attributes['voice.status']='ready' AND attributes['voice.transport.connection_state']='new') AS ready_new_samples,
       countIf(toInt64OrZero(ifNull(attributes['voice.media.microphone.rtp_stream_count'],'0'))>0) AS mic_samples
FROM logs
WHERE service_name='app-web'
  AND timestamp >= toDateTime('2026-12-23 20:24:00','UTC')
  AND timestamp < toDateTime('2026-12-24 00:00:00','UTC')
  AND resource_attributes['client.id']='71308a62-3f7b-430b-b21a-5ed838e49ebc'
  AND attributes['user.id']='266670700641652906'
  AND body='voice.call.transport_summary'
GROUP BY sid, direction
ORDER BY sid, direction
LIMIT 100
```

Look for session `526501175208054804` with 20 samples per direction, 20 ready/new, zero connected and zero microphone samples. A single idle transport on its own is not a failure signal.

### Voice server operations

```sql
SELECT attributes['voice.signaling.session.id'] AS sid,
       countIf(name='voice.sfu.transport.create') AS created,
       countIf(name='voice.sfu.transport.connect') AS connects,
       countIf(name='voice.sfu.producer.create') AS published,
       countIf(name='voice.sfu.consumer.create') AS consumers,
       countIf(name='voice.sfu.consumer.resume') AS resumed,
       countIf(name='voice.sfu.transport.restart_ice') AS ice_restarts
FROM posthog.trace_spans
WHERE service_name='voice'
  AND timestamp >= toDateTime('2026-12-23 20:24:00','UTC')
  AND timestamp < toDateTime('2026-12-24 00:00:00','UTC')
  AND attributes['user.id']='266670700641652906'
  AND name LIKE 'voice.sfu.%' AND name!='voice.sfu.signaling.resume'
GROUP BY sid ORDER BY sid LIMIT 100
```

### Listener subscriptions

```sql
SELECT formatDateTime(timestamp,'%T','UTC') AS utc,
       attributes['voice.signaling.session.id'] AS sid,
       attributes['voice.peer.id']='266670700641652906' AS requested_speaker,
       status_code, round(duration_nano/1000000) AS ms,
       attributes['voice.transport.recv_state'] AS recv_state,
       lower(hex(base64Decode(trace_id))) AS trace
FROM posthog.trace_spans
WHERE service_name='app-web'
  AND timestamp >= toDateTime('2026-12-23 20:20:00','UTC')
  AND timestamp < toDateTime('2026-12-23 21:07:00','UTC')
  AND name='api.voice.subscribe' AND attributes['voice.media.kind']='microphone'
  AND attributes['voice.signaling.session.id'] IN
    ('526491418044796929','526495706284429317','526499470189924366','526505579797680159')
ORDER BY timestamp LIMIT 100
```

The three error rows have status 2. Compare the failures and replacement subscriptions using `attributes['voice.peer.id']` in the same project when speaker identity is needed. The report leaves other users’ identifiers out of the results. Trace links require project access.
