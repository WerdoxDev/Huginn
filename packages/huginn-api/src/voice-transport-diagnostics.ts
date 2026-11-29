import type { Transport } from "mediasoup-client/types";

import { analytics } from "@huginnjs/shared";

import type { HuginnClient } from "./huginn-client";

import { parseTransportStats } from "./webrtc-stats-parser";

type Attributes = Record<string, string | number | boolean>;

const CONNECTION_DEADLINE_MS = 15_000;
const SNAPSHOT_DEADLINE_MS = 1000;

/** Transport diagnostics must finish before ICE restart discards the failed checklist. */
export class VoiceTransportDiagnostics {
   private deadline?: ReturnType<typeof setTimeout>;
   private pendingSnapshot?: Promise<void>;
   private readonly context: Attributes;

   public constructor(
      client: HuginnClient,
      private readonly transport: Transport,
      private readonly icePolicy: RTCIceTransportPolicy,
   ) {
      const signaling = client.voice?.signaling;
      const gatewaySession = client.gateway?.sessionId;
      this.context = {
         ...(gatewaySession ? { "gateway.session.id": gatewaySession } : {}),
         ...(signaling?.sessionId ? { "voice.signaling.session.id": signaling.sessionId } : {}),
         ...(signaling?.connectionData ? { "voice.channel.id": signaling.connectionData.channelId } : {}),
      };
      // URL.hostname excludes paths, query parameters and credentials.
      if (signaling?.socket?.url) this.context["voice.signaling.server.address"] = new URL(signaling.socket.url).hostname;

      transport.on("connectionstatechange", this.onStateChanged);
      transport.on("icecandidateerror", this.onCandidateError);
      transport.observer.on("close", this.onClose);
   }

   public log(event: string, attributes: Attributes = {}): void {
      analytics.log({
         body: event,
         level: "info",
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

   public clearConnectionDeadline(): void {
      clearTimeout(this.deadline);
      this.deadline = undefined;
   }

   public snapshot(reason: string): Promise<void> {
      if (this.pendingSnapshot) return this.pendingSnapshot;
      this.pendingSnapshot = this.readSnapshot(reason).finally(() => {
         this.pendingSnapshot = undefined;
      });
      return this.pendingSnapshot;
   }

   private async readSnapshot(reason: string): Promise<void> {
      if (this.transport.closed) return;
      const attributes: Attributes = { "voice.transport.diagnostic.reason": reason };
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
         const report = await Promise.race([
            this.transport.getStats(),
            new Promise<never>((_, reject) => {
               timeout = setTimeout(() => reject(new Error("ICE diagnostic stats read timed out")), SNAPSHOT_DEADLINE_MS);
            }),
         ]);
         const stats = parseTransportStats(report);
         const pairs = stats.candidatePairs ?? [];
         this.log("voice.transport.ice_snapshot", {
            ...attributes,
            "voice.transport.candidate_pair_count": pairs.length,
            ...(stats.transport?.iceState ? { "voice.transport.ice_state": stats.transport.iceState } : {}),
            ...(stats.transport?.dtlsState ? { "voice.transport.dtls_state": stats.transport.dtlsState } : {}),
         });
         for (const pair of pairs) {
            const values: Attributes = {
               ...attributes,
               "voice.transport.candidate_pair.id": pair.id,
               "voice.transport.candidate_pair.state": pair.state,
               "voice.transport.candidate_pair.timestamp": pair.timestamp,
               "voice.transport.candidate_pair.selected": pair.id === stats.transport?.selectedCandidatePairId,
            };
            for (const key of ["nominated", "requestsSent", "requestsReceived", "responsesSent", "responsesReceived", "consentRequestsSent"] as const) {
               const value = pair[key];
               if (value !== undefined) values[`voice.transport.candidate_pair.${key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)}`] = value;
            }
            for (const [side, candidate] of [
               ["local", pair.localCandidate],
               ["remote", pair.remoteCandidate],
            ] as const) {
               for (const key of ["candidateType", "protocol", "relayProtocol", "tcpType"] as const) {
                  const value = candidate?.[key];
                  if (value !== undefined) values[`voice.transport.${side}_candidate.${key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)}`] = value;
               }
            }
            this.log("voice.transport.ice_candidate_pair", values);
         }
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
      const attributes: Attributes = { "voice.ice_server.error_code": event.errorCode };
      // Parse only server identity. Never export credentials, client address, port or raw URL.
      const match = /^(stuns?|turns?):(?:\/\/)?([^/?#]+)/i.exec(event.url);
      let text = event.errorText.replace(/(?:stuns?|turns?):[^\s"'<>]+/gi, "<ice-server>");
      if (event.address) text = text.replaceAll(event.address, "<local-address>");
      if (match) {
         try {
            const server = new URL(`${match[1]}://${match[2]}`);
            attributes["voice.ice_server.scheme"] = match[1].toLowerCase();
            attributes["voice.ice_server.host"] = server.hostname;
            text = text.replaceAll(server.hostname, "<ice-server>");
         } catch {
            // Keep the error code even if a browser returns a malformed server URL.
         }
      }
      attributes["voice.ice_server.error_text"] = text;
      this.log("voice.transport.ice_candidate_error", attributes);
   };

   private onClose = (): void => {
      this.clearConnectionDeadline();
      this.transport.off("connectionstatechange", this.onStateChanged);
      this.transport.off("icecandidateerror", this.onCandidateError);
      this.transport.observer.off("close", this.onClose);
   };
}
