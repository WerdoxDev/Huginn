# Remaining voice lab bugs

These are the open cases from [Further failures](README.md#further-failures) reproduced on 2026-12-26. Use the original IDs to assign work. A10 confirmation matching and G4 token expiry cleanup passed the rerun.

## Join and publication

### A7 · Cancelled or timed-out joins leave a participant behind

In the browser `cancel` scenario, leave after 200 ms with the gateway reply delayed 800 ms. In `retry`, let the reply arrive at 16 seconds, past the 15-second deadline. Both joins reject. Signaling is idle, yet the gateway and client voice state still show channel A. A manual retry succeeds when the late token arrives.

Inspect [VoiceManager.disconnectVoice](../../packages/huginn-api/src/voice-manager.ts#L308) and [VoiceState.updateGatewayVoiceState](../../packages/huginn-api/src/voice-state.ts#L35). Before confirmation, the local channel is already null, so the leave can be skipped.

**Done when** both scenarios clear membership locally and on the server after the late reply. Cleanup for A must preserve any newer join to B.

### A2 · Missing token blocks a retry in the same channel

Confirm membership in A but withhold the token. After the first join times out, restore normal gateway replies and retry A. The retry also times out. [VoiceManager.connectVoice](../../packages/huginn-api/src/voice-manager.ts#L289) requests the same state again, which [VoiceState](../../packages/huginn-api/src/voice-state.ts#L35) skips.

**Done when** the first join rejects cleanly and a healthy retry obtains a token and reaches ready without an intervening manual leave.

### A1 and A8 · Signaling and setup can wait indefinitely

Suppress HELLO after socket open, or let heartbeats succeed while withholding the first `create_transport` result. In both cases the join remains pending after five virtual minutes. Inspect [VoiceSignalingClient.connect](../../packages/huginn-api/src/voice-signaling-client.ts#L111), [waitForCommandResult](../../packages/huginn-api/src/voice-signaling-client.ts#L539) and [VoiceManager's readiness wait](../../packages/huginn-api/src/voice-manager.ts#L206).

**Done when** both waits have a deadline, reject the stalled join and release its listeners and membership. Preserve the passing cancellation cases before and after HELLO, including joining B after cancelling A.

### A9 · Lost publish reply leaves an untracked microphone producer

In [the browser publish scenario](media.ts#L119), interrupt signaling after the SFU creates the producer but before the client receives `produce_result`. Publication rejects with 2003. After resume the client reports ready with zero local producers and the SFU lists one. The probe measures inventory only. Continued audio transmission was not established.

Inspect [command result handling](../../packages/huginn-api/src/voice-signaling-client.ts#L539) and [producer creation](../../packages/huginn-api/src/voice-transport-manager.ts#L346). [Voice.requestProducerClose](../../packages/huginn-api/src/voice.ts#L210) already handles lost close replies.

**Done when** a rejected publish leaves no orphan on the SFU after resume. Both `publish` and the already passing `close` scenario should show zero producers on both sides.

## State and recovery

### A3 · Departed producers reappear at readiness or in another call

Hold transport setup, then remove a producer from the initial snapshot or a later announcement via `producer_closed` or `peer_left`. Finish setup, or leave A and join B. The removed producer appears in the remote list. Inspect [queued producers and reset](../../packages/huginn-api/src/voice-transport-manager.ts#L740) and [snapshot processing](../../packages/huginn-api/src/voice.ts#L274).

**Done when** removals during setup take precedence over older snapshots and announcements, and B inherits no pending producers from A.

### G5 · Rapid redial loses the replacement call

[The gateway probe](gateway.ts#L204) delays the call history write in memory and models the [ring route's existing-call check](../../packages/huginn-server/src/routes/channels/[channelId]/call/ring.post.ts#L31). After `call_delete`, the old call remains visible, so redial skips creating its replacement. Once the write completes, a participant remains with no active call.

Inspect [VoiceManager.deleteCall](../../packages/huginn-server/src/gateway/voice-manager.ts#L109). Capture the old call's participants and retire its live state before awaiting persistence.

**Done when** the old call disappears immediately and completing its history write leaves the replacement call and its participants intact.

### A12 · Failed ICE restart stalls recovery

Return error 2003 on the first `restart_ice`, then clear the error without another transport state change. [The API probe](api.probe.ts#L261) sees only one request in two virtual minutes. Inspect [VoiceIceRestartQueue](../../packages/huginn-api/src/voice-ice-restart-queue.ts#L92).

**Done when** a still-failed transport retries with bounded backoff without another state event. Stop retrying when the transport recovers or is replaced or closed.

### A13 · Server leave leaves a direct call ready

Deliver a null channel update for the current user and session during an established direct call. The guild control goes idle, but the direct call stays ready. [VoiceManager](../../packages/huginn-api/src/voice-manager.ts#L100) checks the previous guild ID before closing signaling. A separate SFU disconnect can mask this case.

**Done when** an authoritative leave closes either type of call while an intermediate null update during a channel switch preserves the pending join.

### A17 · Reconnect keeps using a rejected token

Reject RESUME with `AUTHENTICATION_FAILED` while the token is locally fresh. Have the gateway confirm voice state without issuing a replacement. [The API probe](api.probe.ts#L348) counts 60 attempts in two virtual minutes. Inspect [the refresh path](../../packages/huginn-api/src/voice-manager.ts#L76) and [token cache](../../packages/huginn-api/src/voice-manager.ts#L159).

**Done when** the rejected token is used only once. Recovery must obtain a replacement or end the attempt cleanly if none arrives.

## Verification

Run the relevant existing probes from the repository root. See [local prerequisites](README.md#run-locally) for browser dependencies and loopback access.

```bash
# API cases and the in-memory gateway probe for G5
bash scripts/voice-lab/run.sh quick

# A7 and A9, including the passing close control
bash scripts/voice-lab/run.sh cancel retry publish close
```

Inspect the printed results directory. Match [API assertions](api.probe.ts) and [gateway checks](gateway.ts) to the assigned case, since unrelated failures can keep the suite exit code nonzero. Check stderr for setup failures. The committed evidence describes earlier runs.
