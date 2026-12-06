import type { MediaStats } from "@huginnjs/api";

import { analytics } from "@huginnjs/shared";

export type VoiceMetricAttributes = {
   "voice.transport.direction": "send" | "recv";
   "voice.transport.ice_policy": RTCIceTransportPolicy;
};

type SnapshotAttributes = Record<string, string | number | boolean>;
const RATIO_BOUNDARIES = [0, 0.001, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1];

export function setTransportActive(active: boolean, attributes: VoiceMetricAttributes): void {
   analytics.recordGauge("voice.transport.active", active ? 1 : 0, { unit: "{transport}", attributes });
   if (!active) {
      for (const flow of ["sent", "received"]) {
         analytics.recordGauge("voice.transport.bitrate", 0, { unit: "bit/s", attributes: { ...attributes, flow } });
      }
   }
}

export function recordTransportMetrics(values: SnapshotAttributes, attributes: VoiceMetricAttributes): void {
   for (const [key, name] of [
      ["voice.transport.candidate_pair.rtt_ms", "voice.transport.rtt"],
      ["voice.transport.stats_read_duration_ms", "voice.transport.stats.read_duration"],
   ] as const) {
      const value = values[key];
      if (typeof value === "number") analytics.recordHistogram(name, value, { unit: "ms", attributes });
   }
   for (const [key, flow] of [
      ["voice.transport.send_bitrate_bps", "sent"],
      ["voice.transport.recv_bitrate_bps", "received"],
   ] as const) {
      const value = values[key];
      if (typeof value === "number") analytics.recordGauge("voice.transport.bitrate", value, { unit: "bit/s", attributes: { ...attributes, flow } });
   }
}

export function recordTransportEventMetrics(event: string, values: SnapshotAttributes, attributes: VoiceMetricAttributes): void {
   if (event === "voice.transport.selected_candidate_pair_changed") {
      analytics.incrementCounter("voice.transport.route_changes", 1, { unit: "{change}", attributes });
   }
   for (const [key, name] of [
      ["voice.transport.connection_setup_duration_ms", "voice.transport.connection_setup_duration"],
      ["voice.transport.disconnected_duration_ms", "voice.transport.disconnected_duration"],
      ["voice.transport.time_to_first_media_observed_ms", "voice.transport.time_to_first_media"],
   ] as const) {
      const value = values[key];
      if (typeof value === "number") analytics.recordHistogram(name, value, { unit: "ms", attributes });
   }
}

export function recordMediaMetrics(media: MediaStats, mediaKind: string, transportAttributes: VoiceMetricAttributes): void {
   // Multiple SSRCs aggregate into distributions by media kind, without per-stream identifiers.
   const attributes = { ...transportAttributes, "voice.media.kind": mediaKind };
   const interval = media.interval;
   if (!interval) return;
   const inboundJitter = (interval.packetsPerSecond ?? 0) > 0 && media.jitter !== undefined ? media.jitter * 1000 : undefined;
   for (const [value, name, unit] of [
      [media.direction === "send" ? interval.remoteJitterMs : inboundJitter, "voice.media.jitter", "ms"],
      [interval.remoteAverageRttMs, "voice.media.remote_rtt", "ms"],
      [interval.jitterBufferDelayMs, "voice.media.jitter_buffer_delay", "ms"],
      [interval.averageEncodeTimeMs, "voice.media.encode_time", "ms"],
      [interval.averageDecodeTimeMs, "voice.media.decode_time", "ms"],
   ] as const) {
      if (value !== undefined) analytics.recordHistogram(name, value, { unit, attributes });
   }
   for (const [value, name] of [
      [media.direction === "send" ? interval.remotePacketLossRatio : interval.packetLossRatio, "voice.media.packet_loss_ratio"],
      [interval.concealmentRatio, "voice.media.concealment_ratio"],
   ] as const) {
      if (value !== undefined) analytics.recordHistogram(name, value, { unit: "1", attributes, boundaries: RATIO_BOUNDARIES });
   }
   for (const [value, name, unit] of [
      [interval.concealmentEvents, "voice.media.concealment_events", "{event}"],
      [interval.freezeCount, "voice.media.freezes", "{freeze}"],
      [interval.discardedPackets, "voice.media.discarded_packets", "{packet}"],
   ] as const) {
      if (value !== undefined && value > 0) analytics.incrementCounter(name, value, { unit, attributes });
   }
}
