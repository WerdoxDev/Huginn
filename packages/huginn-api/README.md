# @huginnjs/api

Typed TypeScript client for Huginn's HTTP API, realtime gateway, CDN, and WebRTC voice stack.

See the [Huginn documentation](https://huginn.dev/docs/api/) for installation, guides, and API reference.

## Telemetry

Spans measure bounded operations: gateway connection and authentication, joining or leaving a call, transport setup, publishing or subscribing to media,
ICE restarts, and media configuration. Names use `api.<area>.<operation>` in lowercase, with underscores within multiword segments (for example,
`api.voice.publish` and `api.voice.stream.set_video_bitrate`). Names never contain IDs or media kinds.

Attributes use `gateway.*` or `voice.*`: `voice.channel.id`, `voice.media.kind`, `voice.producer.id`, `voice.consumer.id`, and `voice.transport.direction`.
Every gateway and voice span includes `gateway.session.id` and `voice.signaling.session.id` when those websocket session IDs are available. Operations
capture IDs assigned by hello messages while they run and retain captured IDs through session cleanup. Absent IDs are omitted. Include the context needed
to diagnose the operation rather than a snapshot of every manager's state.

Use span events for milestones and observed state transitions. Connection operations subscribe to relevant events for their duration and always unsubscribe
when they finish. This records events after `await` without depending on browser async context propagation. Spans may still be separate traces across async
boundaries; no Zone.js instrumentation is required. `api.voice.signaling.reconnect` measures reconnecting through signaling hello, while `api.voice.join`
measures joining through call readiness.

Use `traceOperation` internally so rejected operations record exceptions and error status on their owned span. Handled failure results must also set error
status explicitly. The analytics provider owns span completion. Forwarding methods, local collection changes, status setters, and heartbeats do not create
spans. Socket closures and recoverable ICE credential failures use structured logs.
