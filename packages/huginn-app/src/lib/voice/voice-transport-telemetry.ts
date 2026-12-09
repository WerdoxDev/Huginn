import type { TransportStats, Voice } from "@huginnjs/api";
import type { Transport } from "mediasoup-client/types";

import { parseTransportStats, WebRTCStatsParser } from "@huginnjs/api";
import { analytics } from "@huginnjs/shared";

import type { VoiceStatsAttributes } from "./voice-call-stats";
import type { VoiceMetricAttributes } from "./voice-metrics";

import { VoiceCallStats } from "./voice-call-stats";
import { recordMediaMetrics, recordTransportEventMetrics, recordTransportMetrics, setTransportActive } from "./voice-metrics";

type Direction = "send" | "recv";
type TransportSample = {
   transport: Transport;
   direction: Direction;
   failed: boolean;
   parser: WebRTCStatsParser;
   createdAt: number;
   connectingAt?: number;
   connected: boolean;
   firstMedia: boolean;
   delayed: boolean;
   readStartedAt?: number;
   context: VoiceStatsAttributes;
   summary: VoiceCallStats;
   metricAttributes: VoiceMetricAttributes;
   previous?: TransportStats;
   disconnectedAt?: number;
   unlisten: () => void;
};

const INTERVAL_MS = 1000;
const SUMMARY_INTERVAL_MS = 30_000;

function delta(current: number | undefined, previous: number | undefined): number | undefined {
   if (current === undefined || previous === undefined || !Number.isFinite(current) || !Number.isFinite(previous) || current < previous)
      return undefined;
   return current - previous;
}

function transportMeasurements(stats: TransportStats, previous: TransportStats | undefined, readDurationMs: number): VoiceStatsAttributes {
   const attributes: VoiceStatsAttributes = { "voice.transport.stats_read_duration_ms": readDurationMs };
   if (stats.connection?.rtt !== undefined) attributes["voice.transport.candidate_pair.rtt_ms"] = stats.connection.rtt * 1000;

   const current = stats.transport;
   const last = previous?.transport;
   if (!current || !last || current.id !== last.id) return attributes;
   const seconds = (current.timestamp - last.timestamp) / 1000;
   if (!Number.isFinite(seconds) || seconds <= 0) return attributes;
   for (const [key, name] of [
      ["bytesSent", "voice.transport.send_bitrate_bps"],
      ["bytesReceived", "voice.transport.recv_bitrate_bps"],
   ] as const) {
      const bytes = delta(current[key], last[key]);
      if (bytes !== undefined) attributes[name] = (bytes * 8) / seconds;
   }
   return attributes;
}

/** Owned by the call host so child windows never start additional telemetry pollers. */
export class VoiceTransportTelemetry {
   private readonly samples = new Map<Direction, TransportSample>();
   private readonly unlisteners: Array<() => void>;
   private interval?: ReturnType<typeof setInterval>;

   public constructor(private readonly voice: Voice) {
      this.unlisteners = [
         voice.transport.listen("send_transport_ready", () => this.watch("send", voice.transport.sendTransport)),
         voice.transport.listen("recv_transport_ready", () => this.watch("recv", voice.transport.recvTransport)),
         voice.transport.listen("reset", () => this.stop()),
      ];
      this.watch("send", voice.transport.sendTransport);
      this.watch("recv", voice.transport.recvTransport);
   }

   public dispose(): void {
      this.unlisteners.forEach((unlisten) => unlisten());
      this.stop();
   }

   private stop(): void {
      for (const direction of this.samples.keys()) this.remove(direction);
   }

   private remove(direction: Direction): void {
      const sample = this.samples.get(direction);
      if (sample) {
         sample.unlisten();
         this.flushSummary(sample, "transport_ended");
         setTransportActive(false, sample.metricAttributes);
      }
      this.samples.delete(direction);
      if (this.samples.size === 0 && this.interval !== undefined) {
         clearInterval(this.interval);
         this.interval = undefined;
      }
   }

   private watch(direction: Direction, transport: Transport | undefined): void {
      if (this.samples.get(direction)?.transport === transport) return;
      this.remove(direction);
      if (!transport || transport.closed) return;

      const now = performance.now();
      const sample: TransportSample = {
         transport,
         direction,
         failed: false,
         parser: new WebRTCStatsParser(transport.id, direction === "send" ? "producer" : "consumer"),
         createdAt: now,
         connected: false,
         firstMedia: false,
         delayed: false,
         summary: new VoiceCallStats(now),
         context: this.contextAttributes(),
         metricAttributes: { "voice.transport.direction": direction, "voice.transport.ice_policy": this.voice.transport.iceTransportPolicy },
         unlisten: () => {},
      };
      const onStateChanged = () => {
         this.updateContext(sample);
         const state = transport.connectionState;
         const now = performance.now();
         if (!sample.connected && state === "connecting") sample.connectingAt ??= now;
         if (!sample.connected && state === "connected") {
            const attributes = { "voice.transport.connection_setup_duration_ms": now - (sample.connectingAt ?? sample.createdAt) };
            Object.assign(sample.summary.attributes, attributes);
            recordTransportEventMetrics("voice.transport.state_changed", attributes, sample.metricAttributes);
            sample.connected = true;
         }
         if (state === "disconnected" || state === "failed") {
            if (sample.disconnectedAt === undefined) {
               analytics.incrementCounter("voice.transport.disconnects", 1, { unit: "{disconnect}", attributes: sample.metricAttributes });
               sample.summary.count("voice.transport.disconnect_count");
               sample.disconnectedAt = now;
            }
            this.log("voice.transport.state_changed", sample, {}, "warn");
         } else if (state === "connected" && sample.disconnectedAt !== undefined) {
            const attributes = { "voice.transport.disconnected_duration_ms": now - sample.disconnectedAt };
            recordTransportEventMetrics("voice.transport.state_changed", attributes, sample.metricAttributes);
            this.log("voice.transport.state_changed", sample, attributes);
            sample.disconnectedAt = undefined;
         }
      };
      const onClose = () => {
         if (sample.disconnectedAt !== undefined) {
            recordTransportEventMetrics(
               "voice.transport.closed",
               { "voice.transport.disconnected_duration_ms": performance.now() - sample.disconnectedAt },
               sample.metricAttributes,
            );
         }
         this.remove(direction);
      };
      transport.on("connectionstatechange", onStateChanged);
      transport.observer.on("close", onClose);
      sample.unlisten = () => {
         transport.off("connectionstatechange", onStateChanged);
         transport.observer.off("close", onClose);
      };
      this.samples.set(direction, sample);
      setTransportActive(true, sample.metricAttributes);
      onStateChanged();

      if (this.interval === undefined) {
         // Independent guards prevent overlapping reads without letting one transport stall the other.
         this.interval = analytics.withRootContext(() =>
            setInterval(() => {
               for (const entry of this.samples.values()) void this.poll(entry);
            }, INTERVAL_MS),
         );
      }
   }

   private isCurrent(sample: TransportSample): boolean {
      return this.samples.get(sample.direction) === sample && !sample.transport.closed;
   }

   private async poll(sample: TransportSample): Promise<void> {
      if (!this.isCurrent(sample)) return;
      const sessionId = this.voice.signaling.sessionId;
      const channelId = this.voice.signaling.connectionData?.channelId;
      const isCurrentRead = () =>
         this.isCurrent(sample) && this.voice.signaling.sessionId === sessionId && this.voice.signaling.connectionData?.channelId === channelId;
      this.updateContext(sample);
      setTransportActive(true, sample.metricAttributes);
      const now = performance.now();
      if (sample.readStartedAt !== undefined) {
         sample.summary.count("voice.transport.skipped_poll_count");
         analytics.incrementCounter("voice.transport.stats.skipped_polls", 1, { unit: "{poll}", attributes: sample.metricAttributes });
         if (!sample.delayed) {
            sample.delayed = true;
            this.log(
               "voice.transport.stats_delayed",
               sample,
               {
                  "voice.transport.stats_read_elapsed_ms": now - sample.readStartedAt,
               },
               "warn",
            );
         }
         this.flushSummary(sample);
         return;
      }

      sample.delayed = false;
      sample.readStartedAt = now;
      try {
         const report = await sample.transport.getStats();
         const readDurationMs = performance.now() - now;
         // Reset, replacement or a new signaling session may have happened during the read.
         if (!isCurrentRead()) return;
         const stats = parseTransportStats(report);
         const previous = sample.previous;

         if (sample.failed) this.log("voice.transport.stats_recovered", sample);
         sample.failed = false;
         if (previous?.connection && stats.connection && previous.connection.id !== stats.connection.id) {
            sample.summary.count("voice.transport.route_change_count");
            recordTransportEventMetrics("voice.transport.selected_candidate_pair_changed", {}, sample.metricAttributes);
         }

         if (previous?.transport?.iceState && stats.transport?.iceState && previous.transport.iceState !== stats.transport.iceState) {
            sample.summary.count("voice.transport.ice_state_change_count");
         }
         if (previous?.transport?.dtlsState && stats.transport?.dtlsState && previous.transport.dtlsState !== stats.transport.dtlsState) {
            sample.summary.count("voice.transport.dtls_state_change_count");
         }

         const measurements = transportMeasurements(stats, previous, readDurationMs);
         recordTransportMetrics(measurements, sample.metricAttributes);
         sample.summary.recordTransport(measurements);
         this.recordMedia(sample, report);
         sample.previous = stats;
      } catch (error) {
         if (!isCurrentRead()) return;
         sample.summary.count("voice.transport.stats_error_count");
         analytics.incrementCounter("voice.transport.stats.errors", 1, { unit: "{error}", attributes: sample.metricAttributes });
         if (!sample.failed) {
            sample.failed = true;
            this.log("voice.transport.stats_unavailable", sample, { "error.type": error instanceof Error ? error.name : "Error" }, "warn");
         }
      } finally {
         sample.readStartedAt = undefined;
         if (isCurrentRead()) this.flushSummary(sample);
      }
   }

   private recordMedia(sample: TransportSample, report: RTCStatsReport): void {
      const endpoints = sample.direction === "send" ? this.voice.transport.getProducers() : this.voice.transport.getConsumers();
      type Endpoint = (typeof endpoints)[number];
      const bySsrc = new Map<number, Endpoint>();
      const byMid = new Map<string, Endpoint>();
      const reportedEndpoints = new Set<Endpoint>();
      for (const endpoint of endpoints) {
         const { mid, encodings } = endpoint.rtpParameters;
         if (mid !== undefined) byMid.set(mid, endpoint);
         for (const { ssrc, rtx } of encodings ?? []) {
            if (ssrc !== undefined) bySsrc.set(ssrc, endpoint);
            if (rtx) bySsrc.set(rtx.ssrc, endpoint);
         }
      }

      for (const media of sample.parser.parseMedia(report)) {
         if (media.direction !== sample.direction) continue;
         // RIDs can be reused by different producers, so match SSRC first, then MID.
         const endpoint = bySsrc.get(media.ssrc) ?? (media.mid === undefined ? undefined : byMid.get(media.mid));
         if (endpoint) reportedEndpoints.add(endpoint);
         const kind = endpoint?.appData.mediaKind;
         recordMediaMetrics(media, kind ?? media.kind, sample.metricAttributes);
         sample.summary.recordMedia(media, !kind || kind === "unknown" ? media.kind : kind, endpoint);
         if (!sample.firstMedia && ((media.bytesReceived ?? media.bytesSent ?? 0) > 0 || (media.packetsReceived ?? media.packetsSent ?? 0) > 0)) {
            sample.firstMedia = true;
            const attributes = { "voice.transport.time_to_first_media_observed_ms": performance.now() - sample.createdAt };
            Object.assign(sample.summary.attributes, attributes);
            recordTransportEventMetrics("voice.transport.first_media", attributes, sample.metricAttributes);
         }
      }

      if (sample.transport.connectionState === "connected") {
         const missing = new Map<string, number>();
         for (const endpoint of endpoints) {
            if (endpoint.closed || endpoint.paused || reportedEndpoints.has(endpoint)) continue;
            const kind = endpoint.appData.mediaKind === "unknown" ? endpoint.kind : endpoint.appData.mediaKind;
            missing.set(kind, (missing.get(kind) ?? 0) + 1);
         }
         sample.summary.recordMissingMedia(missing);
      }
   }

   private updateContext(sample: TransportSample): void {
      const context = this.contextAttributes();
      const sessionChanged = ["voice.signaling.session.id", "voice.channel.id"].some(
         (key) => context[key] !== undefined && sample.context[key] !== undefined && context[key] !== sample.context[key],
      );
      if (sessionChanged) {
         this.flushSummary(sample, "signaling_session_changed");
         sample.previous = undefined;
         sample.parser.reset();
         sample.failed = false;
      }
      // Signaling may clear its IDs before closing the transports.
      sample.context = { ...sample.context, ...context };
   }

   private flushSummary(sample: TransportSample, reason?: "transport_ended" | "signaling_session_changed"): void {
      const now = performance.now();
      if (!reason && now - sample.summary.startedAt < SUMMARY_INTERVAL_MS) return;
      if (sample.summary.hasSamples) {
         this.log("voice.call.transport_summary", sample, {
            ...sample.summary.summarize(now, sample.previous),
            "voice.summary.reason": reason ?? "interval",
            ...(sample.disconnectedAt !== undefined ? { "voice.transport.ongoing_disconnect_ms": now - sample.disconnectedAt } : {}),
         });
      }
      sample.summary = new VoiceCallStats(now);
   }

   private contextAttributes(): VoiceStatsAttributes {
      const { voice } = this;
      const gatewaySessionId = voice.client.gateway.sessionId;
      const voiceSessionId = voice.signaling.sessionId;
      const connection = voice.signaling.connectionData;
      return {
         ...(gatewaySessionId ? { "gateway.session.id": gatewaySessionId } : {}),
         ...(voiceSessionId ? { "voice.signaling.session.id": voiceSessionId } : {}),
         ...(connection ? { "voice.channel.id": connection.channelId } : {}),
      };
   }

   private log(event: string, sample: TransportSample, attributes: VoiceStatsAttributes = {}, level: "info" | "warn" = "info"): void {
      const { voice } = this;
      analytics.withRootContext(() =>
         analytics.log({
            body: event,
            level,
            attributes: {
               "event.name": event,
               "voice.status": voice.status,
               "voice.signaling.status": voice.signaling.status,
               "voice.transport.status": voice.transport.status,
               "voice.transport.id": sample.transport.id,
               "voice.transport.direction": sample.direction,
               "voice.transport.connection_state": sample.transport.connectionState,
               "voice.transport.ice_gathering_state": sample.transport.iceGatheringState,
               "voice.transport.ice_policy": sample.metricAttributes["voice.transport.ice_policy"],
               ...sample.context,
               ...attributes,
            },
         }),
      );
   }
}
