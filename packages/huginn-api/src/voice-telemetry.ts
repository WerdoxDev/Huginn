import { analytics, SpanStatusCode, type HMediaKind, type Snowflake, type Span, type VoiceConnectTransportResult } from "@huginnjs/shared";

import type { VoiceSignalingClient } from "./voice-signaling-client";
import type { VoiceTransportDiagnostics } from "./voice-transport-diagnostics";
import type { VoiceTransportManager } from "./voice-transport-manager";

import { readSignalingIdentity, recordOperationError, telemetryIdentityAttributes, type TelemetryAttributes } from "./telemetry";

type SignalingState = Pick<VoiceSignalingClient, "status" | "canResume" | "sessionId" | "connectionData">;
type TransportState = Pick<VoiceTransportManager, "sendTransport" | "recvTransport" | "iceTransportPolicy">;

export function voiceSignalingAttributes(signaling: SignalingState): TelemetryAttributes {
   return {
      "voice.signaling.status": signaling.status,
      "voice.signaling.can_resume": signaling.canResume,
      ...telemetryIdentityAttributes(readSignalingIdentity(signaling)),
   };
}

export function voiceTransportAttributes(transports: TransportState): TelemetryAttributes {
   return {
      "voice.transport.send_state": transports.sendTransport?.connectionState ?? "none",
      "voice.transport.recv_state": transports.recvTransport?.connectionState ?? "none",
      "voice.transport.ice_policy": transports.iceTransportPolicy,
   };
}

export type ConnectPhase = "check_state" | "send" | "await_response";

type TransportConnectTrace = {
   requestSent(): void;
   responseReceived(result: VoiceConnectTransportResult): void;
   requestFailed(phase: ConnectPhase, error: unknown): void;
   finish(): void;
};

export function startTransportConnectTrace(
   span: Span,
   signaling: SignalingState,
   request: { transportId: string; direction?: "send" | "recv"; nonce: Snowflake; signalingUrl: string },
): TransportConnectTrace {
   const startedAt = performance.now();
   const attributes = {
      ...voiceSignalingAttributes(signaling),
      "voice.transport.id": request.transportId,
      "voice.signaling.command.nonce": request.nonce,
      ...telemetryIdentityAttributes({ signalingHostname: new URL(request.signalingUrl).hostname }),
      ...(request.direction ? { "voice.transport.direction": request.direction } : {}),
   };

   span.setAttributes(attributes);

   const elapsed = () => ({ "voice.transport.connect_duration_ms": performance.now() - startedAt });

   return {
      requestSent() {
         span.addEvent("voice.transport.connect_request_sent", { ...attributes, ...elapsed() });
      },
      responseReceived(result) {
         span.addEvent("voice.transport.connect_response_received", {
            ...attributes,
            ...elapsed(),
            "voice.transport.success": !("error" in result),
            ...("error" in result ? { "error.code": result.error } : {}),
         });

         if ("error" in result) span.setStatus({ code: SpanStatusCode.ERROR, message: `Transport connect rejected (${result.error})` });
      },
      requestFailed(phase, error) {
         recordOperationError(span, error);

         const event = "voice.transport.connect_request_failed";
         const values = {
            ...attributes,
            ...elapsed(),
            "voice.transport.connect_phase": phase,
            "error.type": error instanceof Error ? error.name : "Error",
            "error.message": error instanceof Error ? error.message : String(error),
         };

         span.addEvent(event, values);
         analytics.log({ body: event, level: "warn", attributes: { "event.name": event, ...values } });
      },
      finish() {
         span.setAttributes(elapsed());
      },
   };
}

type PublishTrace = {
   producing(transportId: string, diagnostics?: VoiceTransportDiagnostics): { succeeded(producerId: string): void; failed(error: unknown): void };
};

export function startPublishTrace(span: Span, transports: TransportState, kind: HMediaKind, track: Pick<MediaStreamTrack, "id" | "kind">): PublishTrace {
   span.setAttributes({
      ...voiceTransportAttributes(transports),
      "voice.media.kind": kind,
      "voice.track.id": track.id,
      "voice.track.kind": track.kind,
   });

   return {
      producing(transportId, diagnostics) {
         span.setAttributes({ "voice.transport.id": transportId, "voice.transport.direction": "send", "voice.publish.phase": "produce" });

         diagnostics?.startConnectionDeadline();
         span.addEvent("voice.media.publish_started");
         const startedAt = performance.now();

         return {
            succeeded(producerId) {
               span.setAttribute("voice.publish.duration_ms", performance.now() - startedAt);
               span.setAttributes({ "voice.producer.id": producerId, "voice.publish.phase": "complete" });
               span.addEvent("voice.media.published");
            },
            failed(error) {
               diagnostics?.publishFailed(kind, startedAt, error);
            },
         };
      },
   };
}
