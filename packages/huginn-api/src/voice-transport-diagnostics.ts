import type { Transport } from "mediasoup-client/types";

import { analytics, VoiceTransportErrorCode, type HMediaKind, type VoiceSignallingErrorCode } from "@huginnjs/shared";

import type { HuginnClient } from "./huginn-client";

import { readSignalingIdentity, telemetryIdentityAttributes, type TelemetryAttributes } from "./telemetry";
import { TransportError } from "./types";
import { parseTransportStats } from "./webrtc-stats-parser";

type SnapshotReason = "connection_timeout" | "connect_error" | "publish_error" | "before_ice_restart" | "failed" | "disconnected";

type TurnDiagnostics = {
   iceServersUnavailable(exception: unknown): void;
   relayUnavailable(): void;
};

export function createTurnDiagnostics(
   signaling: HuginnClient["voice"]["signaling"] | undefined,
   direction: Transport["direction"],
   icePolicy: RTCIceTransportPolicy,
): TurnDiagnostics {
   const attributes = {
      "voice.transport.direction": direction,
      "voice.transport.ice_policy": icePolicy,
      ...telemetryIdentityAttributes(readSignalingIdentity(signaling)),
   };

   return {
      iceServersUnavailable(exception) {
         const event = "voice.transport.ice_servers_unavailable";

         analytics.log({ body: event, level: "warn", attributes: { "event.name": event, ...attributes }, exception });
      },
      relayUnavailable() {
         const event = "voice.transport.relay_unavailable";

         analytics.log({
            body: event,
            level: "warn",
            attributes: { "event.name": event, ...attributes, "error.code": VoiceTransportErrorCode.RELAY_NOT_CONFIGURED },
         });
      },
   };
}

const CONNECTION_DEADLINE_MS = 15_000;
const SNAPSHOT_DEADLINE_MS = 1000;
const ICE_ERROR_WINDOW_MS = 30_000;
const MAX_ICE_ERROR_GROUPS = 8;

/** Transport diagnostics must finish before ICE restart discards the failed checklist. */
export class VoiceTransportDiagnostics {
   private deadline?: ReturnType<typeof setTimeout>;
   private pendingSnapshot?: Promise<void>;

   private readonly context: TelemetryAttributes;

   private iceErrorTimer?: ReturnType<typeof setTimeout>;
   private readonly iceErrors = new Map<string, { attributes: TelemetryAttributes; count: number }>();
   private otherIceErrors = 0;

   public constructor(
      client: HuginnClient,
      private readonly transport: Transport,
      private readonly icePolicy: RTCIceTransportPolicy,
   ) {
      const signaling = client.voice?.signaling;
      const signalingUrl = signaling?.socket?.url;
      this.context = telemetryIdentityAttributes({
         gatewaySessionId: client.gateway?.sessionId,
         ...readSignalingIdentity(signaling),
         signalingHostname: signalingUrl ? new URL(signalingUrl).hostname : undefined,
      });

      transport.on("connectionstatechange", this.onStateChanged);
      transport.on("icecandidateerror", this.onCandidateError);
      transport.observer.on("close", this.onClose);
   }

   private log(event: string, attributes: TelemetryAttributes): void {
      analytics.log({
         body: event,
         level: "warn",
         attributes: {
            "event.name": event,
            ...this.context,
            "voice.transport.id": this.transport.id,
            "voice.transport.direction": this.transport.direction,
            "voice.transport.ice_policy": this.icePolicy,
            "voice.transport.connection_state": this.transport.connectionState,
            ...attributes,
         },
      });
   }

   // Start at produce()/connect, since negotiation may stall while the state is still new.
   public startConnectionDeadline(): void {
      if (this.deadline !== undefined || this.transport.closed || this.transport.connectionState === "connected") return;

      this.deadline = analytics.withRootContext(() =>
         setTimeout(() => {
            this.deadline = undefined;

            this.log("voice.transport.connection_timeout", { "voice.transport.connection_deadline_ms": CONNECTION_DEADLINE_MS });
            void this.snapshot("connection_timeout");
         }, CONNECTION_DEADLINE_MS),
      );
   }

   public connectFailed(code: VoiceSignallingErrorCode, startedAt: number): void {
      const duration = performance.now() - startedAt;
      this.clearConnectionDeadline();

      this.log("voice.transport.connect_errback", { "voice.transport.connect_duration_ms": duration, "error.code": code });
      void this.snapshot("connect_error");
   }

   public publishFailed(kind: HMediaKind, startedAt: number, error: unknown): void {
      this.clearConnectionDeadline();

      this.log("voice.media.publish_failed", {
         "voice.media.kind": kind,
         "voice.publish.duration_ms": performance.now() - startedAt,
         ...(error instanceof Error ? { "error.type": error.name } : {}),
         ...(error instanceof TransportError ? { "error.code": error.code } : {}),
      });
      void this.snapshot("publish_error");
   }

   public snapshotBeforeIceRestart(): Promise<void> {
      return this.snapshot("before_ice_restart");
   }

   private clearConnectionDeadline(): void {
      clearTimeout(this.deadline);
      this.deadline = undefined;
   }

   private snapshot(reason: SnapshotReason): Promise<void> {
      if (this.pendingSnapshot) return this.pendingSnapshot;

      this.pendingSnapshot = this.readSnapshot(reason).finally(() => {
         this.pendingSnapshot = undefined;
      });

      return this.pendingSnapshot;
   }

   private async readSnapshot(reason: SnapshotReason): Promise<void> {
      if (this.transport.closed) return;

      const attributes: TelemetryAttributes = { "voice.transport.diagnostic.reason": reason };
      let timeout: ReturnType<typeof setTimeout> | undefined;

      try {
         const report = await Promise.race([
            this.transport.getStats(),
            new Promise<never>((_, reject) => {
               timeout = setTimeout(() => reject(new Error("ICE diagnostic stats read timed out")), SNAPSHOT_DEADLINE_MS);
            }),
         ]);

         const { transport, connection, candidatePairs: pairs = [] } = parseTransportStats(report);

         const values: TelemetryAttributes = {
            ...attributes,
            "voice.transport.candidate_pair_count": pairs.length,
            "voice.transport.selected_candidate_pair_present": !!connection && connection.id === transport?.selectedCandidatePairId,
         };

         for (const [key, value] of [
            ["ice_state", transport?.iceState],
            ["dtls_state", transport?.dtlsState],
            ["candidate_pair.state", connection?.state],
            ["candidate_pair.id", connection?.id],
            ["local_candidate.type", connection?.localCandidate?.candidateType],
            ["local_candidate.protocol", connection?.localCandidate?.protocol],
            ["local_candidate.relay_protocol", connection?.localCandidate?.relayProtocol],
            ["remote_candidate.type", connection?.remoteCandidate?.candidateType],
            ["remote_candidate.protocol", connection?.remoteCandidate?.protocol],
         ] as const) {
            if (value !== undefined) values[`voice.transport.${key}`] = value;
         }

         for (const state of ["failed", "succeeded", "in-progress", "waiting", "frozen"] as const) {
            values[`voice.transport.candidate_pair.${state.replace("-", "_")}_count`] = 0;
         }
         let failedRelayPairs = 0;
         let requestsSent = 0;
         let responsesReceived = 0;
         for (const pair of pairs) {
            const stateKey = `voice.transport.candidate_pair.${pair.state.replace("-", "_")}_count`;
            if (stateKey in values) values[stateKey] = Number(values[stateKey]) + 1;
            if (pair.state === "failed" && pair.localCandidate?.candidateType === "relay") failedRelayPairs++;
            requestsSent += pair.requestsSent ?? 0;
            responsesReceived += pair.responsesReceived ?? 0;
         }

         values["voice.transport.candidate_pair.failed_relay_count"] = failedRelayPairs;
         values["voice.transport.candidate_pair.requests_sent"] = requestsSent;
         values["voice.transport.candidate_pair.responses_received"] = responsesReceived;

         this.log("voice.transport.ice_snapshot", values);
      } catch (error) {
         this.log("voice.transport.ice_snapshot_unavailable", {
            ...attributes,
            "error.message": error instanceof Error ? error.message : "ICE diagnostic stats unavailable",
         });
      } finally {
         clearTimeout(timeout);
      }
   }

   private onStateChanged = (): void => {
      const state = this.transport.connectionState;

      if (state === "connecting") this.startConnectionDeadline();
      else this.clearConnectionDeadline();
      if (state === "failed" || state === "disconnected") void this.snapshot(state);
   };

   private onCandidateError = (event: RTCPeerConnectionIceErrorEvent): void => {
      const attributes: TelemetryAttributes = { error_code: event.errorCode };
      // Export the server identity and protocol without the browser's raw URL or error text.
      const match = /^(stuns?|turns?):(?:\/\/)?(.+)$/i.exec(event.url);
      if (match) {
         try {
            const server = new URL(`https://${match[2]}`);
            attributes.scheme = match[1].toLowerCase();
            attributes.host = server.hostname;
            const protocol = server.searchParams.get("transport");
            if (protocol === "udp" || protocol === "tcp") attributes.transport = protocol;
         } catch {
            // The browser's error code remains useful when the URL is malformed.
         }
      }

      if (this.iceErrorTimer === undefined) {
         const values = Object.fromEntries(Object.entries(attributes).map(([key, value]) => [`voice.ice_server.${key}`, value]));
         this.log("voice.transport.ice_candidate_error", values);

         this.iceErrorTimer = analytics.withRootContext(() => setTimeout(this.flushIceErrors, ICE_ERROR_WINDOW_MS));

         return;
      }

      const key = JSON.stringify(attributes);
      const group = this.iceErrors.get(key);
      if (group) group.count++;
      else if (this.iceErrors.size < MAX_ICE_ERROR_GROUPS) this.iceErrors.set(key, { attributes, count: 1 });
      else this.otherIceErrors++;
   };

   private flushIceErrors = (): void => {
      clearTimeout(this.iceErrorTimer);
      this.iceErrorTimer = undefined;

      if (this.iceErrors.size === 0) return;

      let total = this.otherIceErrors;
      const values: TelemetryAttributes = {};
      let index = 0;

      for (const { attributes, count } of this.iceErrors.values()) {
         const prefix = `voice.ice_server.errors.${index++}`;
         for (const [key, value] of Object.entries(attributes)) values[`${prefix}.${key}`] = value;
         values[`${prefix}.count`] = count;
         total += count;
      }

      this.iceErrors.clear();

      values["voice.ice_server.other_error_count"] = this.otherIceErrors;
      values["voice.ice_server.error_count"] = total;

      this.otherIceErrors = 0;

      this.log("voice.transport.ice_candidate_errors", values);
   };

   private onClose = (): void => {
      this.clearConnectionDeadline();
      this.flushIceErrors();

      this.transport.off("connectionstatechange", this.onStateChanged);
      this.transport.off("icecandidateerror", this.onCandidateError);
      this.transport.observer.off("close", this.onClose);
   };
}
