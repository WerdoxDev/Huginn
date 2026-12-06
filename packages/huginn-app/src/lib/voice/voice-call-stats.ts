import type { MediaStats, TransportStats } from "@huginnjs/api";

export type VoiceStatsAttributes = Record<string, string | number | boolean>;

type Mean = { sum: number; count: number };

export class VoiceCallStats {
   public readonly attributes: VoiceStatsAttributes = {};
   private readonly means = new Map<string, Mean>();
   private readonly streams = new Map<string, Set<string>>();

   public constructor(public readonly startedAt: number) {}

   public get hasSamples(): boolean {
      return Object.keys(this.attributes).length > 0;
   }

   public count(key: string, value = 1): void {
      if (!Number.isFinite(value)) return;
      this.attributes[key] = Number(this.attributes[key] ?? 0) + value;
   }

   private max(key: string, value: VoiceStatsAttributes[string] | undefined): boolean {
      if (typeof value !== "number" || !Number.isFinite(value) || value <= Number(this.attributes[key] ?? -Infinity)) return false;
      this.attributes[key] = value;
      return true;
   }

   public recordTransport(values: VoiceStatsAttributes): void {
      this.count("voice.transport.sample_count");
      this.max("voice.transport.max_rtt_ms", values["voice.transport.candidate_pair.rtt_ms"]);
      this.max("voice.transport.max_stats_read_duration_ms", values["voice.transport.stats_read_duration_ms"]);
      for (const [source, target] of [
         ["voice.transport.candidate_pair.rtt_ms", "voice.transport.mean_rtt_ms"],
         ["voice.transport.send_bitrate_bps", "voice.transport.mean_send_bitrate_bps"],
         ["voice.transport.recv_bitrate_bps", "voice.transport.mean_recv_bitrate_bps"],
      ] as const) {
         const value = values[source];
         if (typeof value !== "number" || !Number.isFinite(value)) continue;
         const mean = this.means.get(target) ?? { sum: 0, count: 0 };
         mean.sum += value;
         mean.count++;
         this.means.set(target, mean);
      }
   }

   public recordMedia(media: MediaStats, kind: string, endpoint?: { id: string; paused: boolean }): void {
      const prefix = `voice.media.${kind}`;
      const streams = this.streams.get(kind) ?? new Set<string>();
      streams.add(media.id);
      this.streams.set(kind, streams);

      const interval = media.interval;
      if (!interval || endpoint?.paused || media.active === false) return;
      const loss = media.direction === "send" ? interval.remotePacketLossRatio : interval.packetLossRatio;
      if (this.max(`${prefix}.max_packet_loss_ratio`, loss) && loss !== undefined && loss > 0) {
         const key = `${prefix}.max_packet_loss_endpoint_id`;
         if (endpoint) this.attributes[key] = endpoint.id;
         else delete this.attributes[key];
      }

      const receivingPackets = (interval.packetsPerSecond ?? 0) > 0;
      const jitter =
         media.direction === "send" ? interval.remoteJitterMs : receivingPackets && media.jitter !== undefined ? media.jitter * 1000 : undefined;
      this.max(`${prefix}.max_jitter_ms`, jitter);
      this.max(`${prefix}.max_remote_rtt_ms`, interval.remoteAverageRttMs);
      this.max(`${prefix}.max_jitter_buffer_delay_ms`, interval.jitterBufferDelayMs);
      this.max(`${prefix}.max_concealment_ratio`, interval.concealmentRatio);
      this.max(`${prefix}.max_encode_time_ms`, interval.averageEncodeTimeMs);
      this.max(`${prefix}.max_decode_time_ms`, interval.averageDecodeTimeMs);

      for (const [key, value] of [
         ["concealment_events", interval.concealmentEvents],
         ["discarded_packets", interval.discardedPackets],
         ["frames_dropped", interval.framesDropped],
         ["freeze_count", interval.freezeCount],
         ["freeze_duration_ms", interval.freezeDurationMs],
      ] as const) {
         if (value !== undefined) this.count(`${prefix}.${key}`, value);
      }
      if (media.kind === "video") {
         // Only count zero-frame intervals while RTP is flowing. A paused or static stream can legitimately be idle.
         const fps = interval.framesPerSecond;
         if (receivingPackets && fps !== undefined && Number.isFinite(fps)) {
            const key = `${prefix}.min_frames_per_second_with_rtp`;
            this.attributes[key] = Math.min(Number(this.attributes[key] ?? Infinity), fps);
            if (fps === 0) this.count(`${prefix}.rtp_without_frames_count`);
         }
         this.max(`${prefix}.max_frames_per_second`, fps);
         const height = media.frameHeight;
         if (fps !== undefined && fps > 0 && height !== undefined && Number.isFinite(height) && height > 0) {
            const key = `${prefix}.min_frame_height`;
            this.attributes[key] = Math.min(Number(this.attributes[key] ?? Infinity), height);
            this.max(`${prefix}.max_frame_height`, height);
         }
         const reason = media.qualityLimitationReason;
         if (reason === "cpu" || reason === "bandwidth" || reason === "other") this.count(`${prefix}.${reason}_limited_sample_count`);
      }
   }

   public recordMissingMedia(missing: ReadonlyMap<string, number>): void {
      for (const [kind, count] of missing) this.max(`voice.media.${kind}.max_endpoints_without_rtp_stats`, count);
   }

   public summarize(now: number, stats?: TransportStats): VoiceStatsAttributes {
      const attributes: VoiceStatsAttributes = {
         ...this.attributes,
         "voice.summary.duration_ms": now - this.startedAt,
      };
      for (const [key, { sum, count }] of this.means) attributes[key] = sum / count;
      for (const [kind, streams] of this.streams) attributes[`voice.media.${kind}.rtp_stream_count`] = streams.size;

      const { connection, transport } = stats ?? {};
      for (const [key, value] of [
         ["ice_state", transport?.iceState],
         ["dtls_state", transport?.dtlsState],
         ["candidate_pair.state", connection?.state],
         ["local_candidate.type", connection?.localCandidate?.candidateType],
         ["local_candidate.protocol", connection?.localCandidate?.protocol],
         ["local_candidate.relay_protocol", connection?.localCandidate?.relayProtocol],
         ["remote_candidate.type", connection?.remoteCandidate?.candidateType],
         ["remote_candidate.protocol", connection?.remoteCandidate?.protocol],
      ] as const) {
         if (value !== undefined) attributes[`voice.transport.${key}`] = value;
      }
      return attributes;
   }
}
