# Huginn voice lab · running notebook

Baseline 9c7fad5d0332c2f241768fb82f551b118fcd1bdd, clean working tree. Node 26.13.1, Bun 1.4.4. Local fixtures only. No live instance, accounts, production secrets, database, external relay or changes to host network settings. All impairment levels are synthetic stress scenarios, including scenarios for users facing intermittent connectivity, high latency or unavailable UDP in Iran. They are not measurements of any provider or country.

## First checkpoint

From packages/huginn-api, `./node_modules/.bin/vitest run src/tests/voice` passed 69/69 in 7 files. These tests use a fake media handler. Subsequent probes check timing and state invariants outside that baseline. A failing assertion in the lab describes desired behavior and should turn green after a correction. No fixes applied.

## API checkpoint 1

Initial Vitest run of voice-lab.test.ts, 7 failed assertions and 1 control passed. All time progression here uses fake timers.

* A1 · During the gap after HELLO and before READY, leave completes but the join stays pending for 120 s. Joining B then fulfills the cancelled join for A. Leaving during the first transport request did reject. See VoiceManager.connectSignalingAndWaitUntilReady, VoiceSignalingClient.connect and hardReset.
* A2 · After the gateway confirms A but no token arrives, even a healthy retry for A rejects at 15 s. VoiceState.updateGatewayVoiceState skips an identical request. Check the state left behind by connectVoice on timeout.
* A3 · A producer announced and removed before transport creation is still present on readiness. Reproduced with producer_closed and peer_left, also with a producer from the initial ready snapshot. Check VoiceTransportManager.pendingRemoteProducers and Voice.handleSignalingReady.
* A4 · Simulating INVALID_SEQ on resume leaves the API disconnected after 60 resume requests in 120 s. Need to check real replay behavior and expiry.

## Gateway checkpoint

G1 · Calling CommonWebsocket._internalOnMessage twice in order, even awaiting the first call, left the user in A after A → leave and A → B at 10, 100 and 400 ms lookup delays. Zero delay passed both. This uses actual ServerGateway, ClientSession, session queue and VoiceManager with in-memory boundaries. Delays here model asynchronous backend work between two closely spaced messages, not packet reordering.

SFU preflight · Two concurrent createRouter("a") calls returned distinct routers with one map entry. Recheck through websocket identify.

## Gateway checkpoint 2

See gateway.jsonl. G1 also recreates a participant after deleteSession. ServerGateway.onMessage returns without awaiting handleUpdateVoiceState. This bypasses the intended ordering of CommonClientSession.enqueue. Await the handler and check session ownership after asynchronous work.

* G2 · After session 2 takes over in B, a late null update from session 1 clears B. Explicit leave lacks the owner check used by onDeleteSession. Reproduced with two authenticated sessions for the same synthetic user.
* G3 · With only issuance delayed 20 ms for A, membership ends correctly in B but the final token is for A. VoiceManager accepts the latest voice_server_update without a channel check. Same ordering defect as G1, different consequence. The fixture serializes channel metadata instead of signing tokens.
* G4 · After ordinary session deletion, membership clears but voiceTokenExpiresAt retains the session key. Check cleanup on deletion as well as manual leave.
* G5 · While the call-history write is pending, call_delete has already gone out and getCallStates still reports an active call. The ring route would skip creating the replacement. On redial the old write completes and leaves one participant with zero calls. Modeled the route's existing-call guard, did not run HTTP or database operations. VoiceManager.deleteCall should retire the exact call and its participants before awaiting persistence.

## SFU checkpoint

Real worker, in-memory peers through VoiceWebsocket and CommonWebsocket. Replay inputs are synthetic dispatches stored through the normal session.send.

* S1 · Three of three simultaneous first joins produced two ready replies but only one registered peer. One transport request closed with 4003 (NOT_AUTHENTICATED). Sequential joins passed. createRouter checks the map before awaiting worker.createRouter and both callers can publish different results.
* A4 · Real replay works at 0, 1, 19 and 20 missed events. At 21 and 30, three consecutive retries each returned 4006. The server attaches the replacement and cancels deletion before checking replay capacity. The API preserves its cursor on 4006. A fresh identify is needed when history is unavailable. The lab's second-close expectation is one possible server remedy, not a protocol requirement.
* S2 · Three peers with different sequence counters. A saw peer_left at 1 live, but replay delivered it at 2 followed by resumed at 2. VoiceWebsocket.broadcastToRouter passes the same object to each CommonClientSession.send, which mutates data.s after previous recipients have retained it. Store a per-session payload.

## Media checkpoint

**A5 · Silent after undeafening during signaling loss.** See signal.jsonl. In Chromium, a real remote Opus consumer played the synthetic tone (peak 1). Deafening paused both sides. A voice WebSocket interruption followed by undeafening produced error 2003. Reconnect left both ICE transports connected and both Voice objects ready, yet the API consumer was resumed and the SFU consumer paused. The packet counter stayed at 101, peak 0, even after reapplying identical preferences. Toggling deafen once more restored playback. VoiceTransportManager.applyVoiceState changes local pause state before the command succeeds and later uses that local flag to decide whether to retry. Reconcile desired and acknowledged state on resume.

**Status caveat.** During a UDP-only cold start with all packets dropped, both sides reported ready for 12 seconds while ICE was connecting and no media arrived. This can be legitimate setup readiness. Do not equate it with media health. Allowing TCP while dropping every UDP datagram produced 592 incoming packets over 12 seconds and a nonzero decoded peak. The receiver later selected UDP when restored. The 18-second established-call blackout recovered. See blocked.jsonl, tcp.jsonl and outages.jsonl.

The Chromium inbound totalAudioEnergy statistic read zero even when a Web Audio analyser on the decoded track measured a full-scale test tone. Ignore energy and deltaEnergy. The initial matrix measured packets, samples and concealment only. The analyser was added for subsequent runs.

## Expanded timing sweep

* A6 · Hold A's first ICE server response, leave, finish joining B, then release A. B remains the signaling channel but its transport ID changes and A's abandoned join resolves. Voice.handleSignalingReady and VoiceTransportManager.createSendTransport / createRecvTransport use the current device after awaits without checking the originating setup. Also A3's pending producers survive reset and appear in B. No cross-channel media delivery was established.
* A7 · A gateway reply at 14,999 ms joins successfully. At 15,001 and 45,000 ms the caller rejects but late state leaves the voice channel in VoiceState while signaling is idle. No compensating leave. A2 is the missing-token variant.
* A8 · With setup result suppressed but heartbeat ACKs flowing, initial transport setup was still pending after five virtual minutes. This models a missing application reply, not ordinary TCP packet loss. No individual command deadline in waitForCommandResult.
* Controls · ACK delays up to 14,999 ms passed. 15,001 ms triggered reconnect. Hung relay lookup respected both optional and required TURN policies. Closing an already installed remote producer passed. The 70-second real media cut also recovered within the first six-second sample with signaling intact. A burst of 5,330 datagrams went through the proxy in that recovery interval versus 684 in the next, so a constrained recovery link merits testing.

## Interrupted command results

**A9 · Producer inventory diverges on reconnect.** Two real browser cases, publish.jsonl and close.jsonl. End the WebSocket after the SFU has processed the command but before returning its result. On microphone publish, the API rejects with 2003, resumes ready and lists 0 producers while the SFU lists 1. On close the API retains 1 and the SFU lists 0. VoiceSignalingClient.waitForCommandResult abandons the waiter on soft reset. Replayed results no longer have an owner. Reconcile inventory or retain outcome tracking by nonce through resume. These counts do not prove that any audio continued transmitting.

A5 repeated with a command counter. Exactly one resume_consumer reached the service from initial playback through reconnect and reapplication. A second arrived only after toggling. ICE stayed connected.

## Gateway and media follow-up

* A10 · Gateway.waitForVoiceStateUpdate accepts an old session or opposite mute flag as confirmation for the current channel. Other-user and exact-match controls passed. This is separate from the session check in VoiceManager.
* A11 · Opening the same kind twice in one tick produces two successful publish commands but only one tracked producer. Reproduced for camera and microphone with the fake handler. VoiceTransportManager.createProducer checks the map before awaiting transport.produce.
* A12 · When an ICE restart gets error 2003 once and the transport stays failed, the client makes no second request in 120 virtual seconds. This is a recovery gap conditional on no subsequent connection state change.
* A13 · A server null state for our session closes a guild voice connection but leaves a direct call ready. VoiceManager gates close on guildId. An additional SFU conflict close could mask this in normal multi-device use.
* A4 confirmed with real Chromium. limit.jsonl and overflow.jsonl differ by a single missed event. At 21, 4006 repeated three times within 7.5 seconds while 380 more packets arrived and decoded peak remained 1. Signaling and media can disagree in either direction.

## Priority finding · A14 · mute can reverse temporarily

Ordered gateway dispatch delay 1,200 ms. Change camera inversion, then mute 650 ms later. With the gateway already holding muted=true, the microphone pauses and the receiving analyser falls to 0. The earlier unmuted confirmation arrives first, changes the sender to muted=false and paused=false, and the receiving analyser returns to 1. The mute echo then pauses the sender again. Zero-delay control stays silent. Reproduced through real Gateway, VoiceManager, ServerGateway, Voice, Chromium and mediasoup, synthetic tone only. The lab bypasses the app's voice activation gate and models active input. No claim about every app/device. The first run logged a missing fixture suspend method on teardown after recording all four samples. Added the stub for repeats.

VoiceState.confirmGatewayVoiceState overwrites newer optimistic state. VoiceManager immediately reapplies it to the producer. Keep pending local mute intent authoritative over stale confirmations. Fixing A10's promise matching alone would not suppress this event.

**A14 timing result.** sweep.jsonl records a clean baseline, a transition to silence and a later peak above 0.2. At 150, 250, 400, 700 and 1,200 ms return delay the tone returned in 8/8 trials across those settings. At 80 ms the producer resumed for about 43 ms, with no detected return after silence. Zero delay passed. The gap between actions was half the delay, minimum 40 ms. Muting with no outstanding older update was not implicated. This is a timing sensitivity test, not a population failure rate.

## Browser checks of API timing

* cancel.jsonl · At 800 ms dispatch delay, disconnecting after 200 ms rejects the pending join. After one second the API is idle with no signaling connection, yet both VoiceState and ServerGateway say A. Before confirmation, the local state was already null so disconnectVoice's update was deduplicated. This is a second path to A7.
* retry.jsonl · 16 s delay yields the same stale membership after timeout. A manual retry succeeds if the late token also arrived. The join field tracks the original attempt. A2 requires a missing token.
* switch.jsonl · When a whole HTTP response was held, browser request serialization masked A6's transport replacement, but A still resolved on B's readiness. With no-store headers and only the end of A's ICE response delayed, the API's new B transport was initially owned by the active B peer. After releasing A's response the API still reported B ready, but the B peer no longer owned the API's send transport ID.
* duplicate.jsonl · Real simultaneous microphone opens both fulfilled with two SFU producers and one API producer. This confirms A11 independently of the fake handler.

**Session expiry control** · With the gateway up and voice signaling refused for 65 seconds the original peer expired, then the API reidentified and owned a new transport within eight seconds of restoration. The first lab version marked missing ownership during the outage as a failure. The check now only applies when ready. This control checks session setup without publishing a track.

**A6 impact confirmed.** Publishing the test microphone on B after releasing the A response returned 1003 UNKNOWN_TRANSPORT while both the local channel and server membership were B and the API still said ready.

## Other API findings

* A15 · VoiceStreamManager.openStream creates video first. Reject only stream_audio with WRONG_STATE. The overall operation rejects yet the video producer and screen-sharing flag remain active. This probe expects all-or-nothing publication. If partial success is intentional, expose it to callers so a failed start cannot be mistaken for an inactive share.
* A16 · On close_producer rejection, Voice updates the camera flag to false before the command succeeds and does not restore it. VoiceTransportManager retains the producer, matching its existing rejection test. The two sources of truth disagree.
* A17 · When a locally unexpired token is rejected and the gateway confirms without issuing a replacement, the API retries the same token 60 times in two virtual minutes. VoiceManager.waitForVoiceToken reuses its cache on forced refresh, while ServerGateway issues only on change or expiry. Conditional on differing validity judgments. No live token rejection was induced.

VoiceHost serializes many app commands, so overlapping API operations do not prove every UI flow can reproduce them. The inversion subscription in voiceStore.ts sends its gateway update without awaiting it. This leaves an overlap window for mute despite VoiceHost's queue.

## Media consequences

* **A11 · Persistent mute failure after duplicate opens.** In doublemute.jsonl, two concurrent opens of cloned test microphone tracks precede the listener joining. The listener consumes the first producer. The API map only retains the last. Muting pauses that last producer while the listener continues decoding the first at peak 1, including the final sample 1.75 s after mute. Gateway and sender both report muted. fastmute.jsonl with a single open gives peak 0. No gateway delay is needed. Prevent concurrent same-kind opens before awaiting produce, and account for all live senders on mute.
* **A15 / A16 · Real worker confirmation.** With a generated canvas and system Chromium, interrupt the voice socket before stream audio publication or camera closure reaches the SFU. After resume, both client and SFU still list stream video in the first case and camera in the second. Camera flag is false. See screen.jsonl and camera.jsonl.
* **Network direction control.** In duplex.jsonl, only user 1's link goes through the proxy. At 3.5 seconds of uplink loss only user 2 heard silence. Downlink loss reversed the affected receiver. Both sides still reported ready. Restoring the link restored both decoded peaks, also after a 20 s blackout. No permanent one-way failure attributed to these cuts.

Repeated A11 with sender/receiver IDs compared. The single-microphone control subscribed to the tracked producer and went silent. In the double-open trial the SFU had two producers, the consumer referenced the untracked one and the signal persisted. For A15 and A16, a one-second SFU stats sample showed 370 more inbound video bytes in each case after resume.

**A15 and A16 verified at the receiver.** After the failed operation and reconnect, the second client requested the remaining video producer. Chromium decoded 10 frames in one second in each case. The sender used a synthetic canvas. The camera test interrupts the close request before the SFU handles it. The screen test interrupts the audio publication after video succeeds. These were rejected commands, not successful close acknowledgments. The last rows of camera.jsonl and screen.jsonl contain both frame counts and SFU byte deltas.

## Longer virtual runs

* A1 / A8 · Suppressing HELLO after socket open leaves the join pending even after local leave or five minutes. VoiceSignalingClient.connect waits on hello and disconnected but hard reset emits neither. The post-HELLO wait has a different listener set and also lacks cancellation.
* Established calls recovered from simulated signaling refusal for 5, 59, 61, 300, 601 and 1,800 seconds with a healthy gateway and a synthetic INVALID_SESSION after 60 s. Token refresh here is simulated. Repeating soft disconnect and resume 30 times preserved transport identity. Leaving at 1.9 s into a scheduled 2 s reconnect prevented another socket.
