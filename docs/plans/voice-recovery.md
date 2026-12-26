# Voice recovery after signaling interruptions

Restore the audio the user expects without requiring a manual rejoin. A successful WebSocket resume confirms signaling is back. Verify media recovery separately for each requested direction and speaker.

The [December 23 incident report](../research/2026-12-26-voice-recovery-incident.md) documents two production failures on desktop 0.98.0 and a separate local reproduction. The working tree reviewed on December 26 already included some recovery changes. Check the current implementation before changing each path.

## 1. Recover missing microphones · Critical

Three times, a listener kept hearing existing streams but missed a new microphone. The client advanced its event cursor before subscription completed. Resume replayed zero events, so the speaker announcement never triggered another attempt.

Start with [VoiceBridge.handleRemoteProducerCreated](../../packages/huginn-app/src/lib/voice/voice-bridge.ts), [VoiceSignalingClient.onMessage](../../packages/huginn-api/src/voice-signaling-client.ts) and [Voice.listenSignalingEvents](../../packages/huginn-api/src/voice.ts). The existing handling of late creation results cleans up orphaned resources. The missing step is to retry subscriptions the listener still wants.

- On every authenticated resume, compare intended subscriptions by session and producer ID with live consumers. Account for a consumer already created on the voice server when its reply was lost.
- Deduplicate pending work and retry missing subscriptions on authenticated resume. Preserve working streams, per-person mute, deafen and explicit stream selection.
- Cancel stale work on producer departure, leave or channel switch. Recheck session and producer identity before attaching a result.

**Acceptance check** — Interrupt signaling after the announcement, first before the request reaches the server and then after server creation but before the reply. With zero events replayed, each intended microphone has exactly one live consumer, the new speaker becomes audible and existing streams continue uninterrupted.

## 2. Recover incomplete media setup · Critical

One session stayed silent for 14 minutes and 19 seconds through seven successful resumes. Both transports stayed `new`. The first lost operation is unknown.

Keep initial readiness in [VoiceTransportManager](../../packages/huginn-api/src/voice-transport-manager.ts) so the first publication or subscription can start. [VoiceTransportDiagnostics](../../packages/huginn-api/src/voice-transport-diagnostics.ts) currently records a timeout. [VoiceIceRestartQueue](../../packages/huginn-api/src/voice-ice-restart-queue.ts) handles disconnected or failed transports and skips `new`.

- Track requested send and receive work independently. When the connection deadline expires, retry the incomplete operation once signaling is authenticated.
- If the transport can no longer be reused safely, rebuild that direction or attempt one fresh session. Preserve device choices, mute and deafen. Show recovery progress and offer a retry if automatic recovery fails.

**Acceptance check** — Interrupt the first transport connect and first microphone publication separately. Expected media starts after recovery. An idle call stays idle, silence alone triggers no retries, and recovery never publishes a microphone the user disabled.

## 3. Verify pause and resume recovery · High

The [local reproduction](../research/2026-12-26-voice-recovery-incident.md#local-reproduction-of-a-separate-silence-bug) left an existing consumer paused on the server after undeafening offline. This differs from a missing subscription.

The reviewed [VoiceTransportManager](../../packages/huginn-api/src/voice-transport-manager.ts) already marks failed playback commands for retry in `applyConsumerPlayback`. [Voice](../../packages/huginn-api/src/voice.ts) invokes `retryConsumerUpdates` on authentication. Verify this path before adding more state. If it still fails, track the latest desired state separately from local playback and server acknowledgment. Keep local mutes effective throughout recovery.

**Acceptance check** — In the [voice lab](../../scripts/voice-lab/README.md) signaling scenario, undeafen during the interruption. After reconnect, the server resumes the consumer, received packet counts increase and the decoded tone returns before another deafen toggle. Repeat with a second interruption during retry.

## 4. Make joins resilient · High

- **Authentication** — Refresh invalid voice tokens. Start a fresh session when the old one has expired and the user still intends to join. Check whether a failed gateway update leaves a pending join.
- **Relay credentials** — Inspect the transport manager and [ICE server route](../../packages/huginn-voice/src/routes/ice-servers.get.ts). Share a valid short-lived credential lookup across both directions, and preserve relay-only policy.

**Acceptance check** — Cover valid and expired tokens, outages shorter and longer than the 60-second session lifetime, and a credential timeout. A pending join either completes once or ends with a visible retry option. Leaving during recovery cancels the join.

## 5. Verify end-to-end recovery and measure the network separately

Follow the [repository testing guidance](../agents/testing.md) before running checks. For each scenario above, record which interruption was exercised, what media was expected, and the observed consumer counts, packet deltas and decoded audio. Include concurrent speakers and a channel switch during repair. Identify any scenarios that remain unverified.

Use the [telemetry audit](../research/2026-12-06-huginn-api-telemetry.md) to correlate socket lifetime, heartbeat latency, resume outcome, selected candidate protocol and time to first media. Measure credential latency separately at the client, proxy, voice route and provider. Never log credentials.

Keep the current session timeout, TURN provider and relay policy unless separate measurements justify a change. All three sustained two-way sessions used UDP relay. The incident evidence cannot identify the cause of the socket drops. For network attribution, compare the same build and server over normal and alternate routes with consenting users.
