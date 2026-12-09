import type { CandidateData, ConnectionStats, ConsumerStats, MediaStats, ProducerStats, TransportStats } from "./voice-stats";

import { parseMediaStats } from "./webrtc-media-stats";

function getStats<T extends RTCStats>(report: RTCStatsReport, type: RTCStatsType): T[] {
   const stats: T[] = [];
   report.forEach((stat: RTCStats) => {
      if (stat.type === type) stats.push(stat as T);
   });

   return stats;
}

function getStat<T extends RTCStats>(report: RTCStatsReport, id: string | undefined, type: RTCStatsType): T | undefined {
   if (!id) return undefined;

   const stat = report.get(id) as RTCStats | undefined;

   return stat?.type === type ? (stat as T) : undefined;
}

function getCodec(report: RTCStatsReport, id: string | undefined): ConsumerStats["codec"] {
   type CodecStats = RTCStats & NonNullable<ConsumerStats["codec"]>;
   const codec = getStat<CodecStats>(report, id, "codec");
   if (!codec) return undefined;

   return { channels: codec.channels, clockRate: codec.clockRate, mimeType: codec.mimeType };
}

function getCandidate(report: RTCStatsReport, id: string, type: "local-candidate" | "remote-candidate"): CandidateData | undefined {
   // Candidate stats are not included in TypeScript's DOM declarations.
   const candidate = getStat<RTCStats & CandidateData>(report, id, type);
   if (!candidate) return undefined;

   return {
      id: candidate.id,
      address: candidate.address,
      port: candidate.port,
      protocol: candidate.protocol,
      candidateType: candidate.candidateType,
      relayProtocol: candidate.relayProtocol,
      tcpType: candidate.tcpType,
   };
}

/** Parses one transport, its selected ICE pair, and all attempted pairs. Times are seconds unless named timestamp; bitrates are bits per second. */
export function parseTransportStats(report: RTCStatsReport, transportId?: string): TransportStats {
   const stats: TransportStats = {};
   const transport = transportId ? getStat<RTCTransportStats>(report, transportId, "transport") : getStats<RTCTransportStats>(report, "transport")[0];

   if (transport) {
      stats.transport = {
         id: transport.id,
         timestamp: transport.timestamp,
         bytesReceived: transport.bytesReceived,
         bytesSent: transport.bytesSent,
         packetsReceived: transport.packetsReceived,
         packetsSent: transport.packetsSent,
         dtlsState: transport.dtlsState,
         dtlsRole: transport.dtlsRole,
         iceState: transport.iceState,
         iceRole: transport.iceRole,
         selectedCandidatePairId: transport.selectedCandidatePairId,
         selectedCandidatePairChanges: transport.selectedCandidatePairChanges,
         tlsVersion: transport.tlsVersion,
         dtlsCipher: transport.dtlsCipher,
         srtpCipher: transport.srtpCipher,
      };
   }

   const selectedPairId = transport?.selectedCandidatePairId;
   const scopeId = transportId ?? transport?.id;
   const pairs = getStats<RTCIceCandidatePairStats>(report, "candidate-pair").filter((pair) => !scopeId || pair.transportId === scopeId);
   // Older/partial reports may omit the selected-pair reference. Prefer a nominated successful pair in that case.
   const pair = selectedPairId
      ? pairs.find((candidate) => candidate.id === selectedPairId)
      : (pairs.find((candidate) => candidate.state === "succeeded" && candidate.nominated) ?? pairs.find((candidate) => candidate.state === "succeeded"));

   stats.candidatePairs = pairs.map((pair): ConnectionStats => {
      const rtt = pair.currentRoundTripTime;

      return {
         id: pair.id,
         timestamp: pair.timestamp,
         state: pair.state,
         nominated: pair.nominated,
         rtt: typeof rtt === "number" && Number.isFinite(rtt) && rtt >= 0 ? rtt : undefined,
         totalRoundTripTime: pair.totalRoundTripTime,
         availableIncomingBitrate: pair.availableIncomingBitrate,
         availableOutgoingBitrate: pair.availableOutgoingBitrate,
         bytesReceived: pair.bytesReceived,
         bytesSent: pair.bytesSent,
         packetsReceived: pair.packetsReceived,
         packetsSent: pair.packetsSent,
         lastPacketReceivedTimestamp: pair.lastPacketReceivedTimestamp,
         lastPacketSentTimestamp: pair.lastPacketSentTimestamp,
         requestsReceived: pair.requestsReceived,
         requestsSent: pair.requestsSent,
         responsesReceived: pair.responsesReceived,
         responsesSent: pair.responsesSent,
         consentRequestsSent: pair.consentRequestsSent,
         packetsDiscardedOnSend: pair.packetsDiscardedOnSend,
         bytesDiscardedOnSend: pair.bytesDiscardedOnSend,
         localCandidate: getCandidate(report, pair.localCandidateId, "local-candidate"),
         remoteCandidate: getCandidate(report, pair.remoteCandidateId, "remote-candidate"),
      };
   });
   stats.connection = stats.candidatePairs.find((candidate) => candidate.id === pair?.id);

   return stats;
}

export type Bitrate = {
   bitrate: number; // bits per second
   timestamp: number;
   bytes: number;
};

export class WebRTCStatsParser {
   private lastBytes: Record<string, Bitrate> = {};
   private lastMedia = new Map<string, MediaStats>();

   public readonly id: string;
   public readonly type: "producer" | "consumer";

   public constructor(id: string, type: "producer" | "consumer") {
      this.id = id;
      this.type = type;
   }

   public reset(): void {
      this.lastBytes = {};
      this.lastMedia.clear();
   }

   public parseMedia(report: RTCStatsReport): MediaStats[] {
      const stats = parseMediaStats(report, this.lastMedia);

      this.lastMedia = new Map(stats.map((stream) => [stream.id, stream]));

      return stats;
   }

   public computeBitrate(id: string, bytes: number, timestamp: number): number {
      const prev = this.lastBytes[id];

      this.lastBytes[id] = { bytes, timestamp, bitrate: 0 };

      if (!prev) return 0;

      const timeDiff = timestamp - prev.timestamp;
      const byteDiff = bytes - prev.bytes;

      if (timeDiff <= 0 || byteDiff < 0) return 0;

      const bitsPerSecond = Math.floor((byteDiff * 8 * 1000) / timeDiff);

      return bitsPerSecond;
   }

   public parseConsumer(report: RTCStatsReport): ConsumerStats {
      const inbound = getStats<RTCInboundRtpStreamStats>(report, "inbound-rtp");
      const stats: ConsumerStats = parseTransportStats(report, inbound[0]?.transportId);

      for (const data of inbound) {
         const { timestamp, id } = data;
         stats.codec = getCodec(report, data.codecId);

         if (data.kind === "audio") {
            stats.audioInbound = {
               bitrate: this.computeBitrate(id, data.bytesReceived ?? 0, timestamp),
               audioLevel: data.audioLevel,
               packetsLost: data.packetsLost,
               jitter: data.jitter,
               concealedSamples: data.concealedSamples,
               silentConcealedSamples: data.silentConcealedSamples,
            };
         } else if (data.kind === "video") {
            stats.videoInbound = {
               bitrate: this.computeBitrate(id, data.bytesReceived ?? 0, timestamp),
               fps: data.framesPerSecond,
               jitter: data.jitter,
               width: data.frameWidth,
               height: data.frameHeight,
               framesDropped: data.framesDropped,
               packetsLost: data.packetsLost,
            };
         }
      }

      return stats;
   }

   public parseProducer(report: RTCStatsReport): ProducerStats {
      const outbound = getStats<RTCOutboundRtpStreamStats>(report, "outbound-rtp");
      const stats: ProducerStats = parseTransportStats(report, outbound[0]?.transportId);

      for (const data of outbound) {
         const { timestamp, id } = data;
         stats.codec = getCodec(report, data.codecId);

         if (data.kind === "audio") {
            const track = getStat<RTCStats & { audioLevel?: number; totalAudioEnergy?: number }>(report, data.mediaSourceId, "media-source");
            if (!stats.audioOutbound) stats.audioOutbound = [];
            stats.audioOutbound.push({
               active: data.active,
               bitrate: this.computeBitrate(id, data.bytesSent ?? 0, timestamp),
               targetBitrate: data.targetBitrate,
               packetsSent: data.packetsSent,
               audioLevel: track?.audioLevel,
               totalAudioEnergy: track?.totalAudioEnergy,
               rid: data.rid,
               ssrc: data.ssrc,
            });
         } else if (data.kind === "video") {
            if (!stats.videoOutbound) stats.videoOutbound = [];
            stats.videoOutbound.push({
               active: data.active,
               bitrate: this.computeBitrate(id, data.bytesSent ?? 0, timestamp),
               targetBitrate: data.targetBitrate,
               fps: data.framesPerSecond,
               width: data.frameWidth,
               height: data.frameHeight,
               scalabilityMode: data.scalabilityMode,
               packetsSent: data.packetsSent,
               rid: data.rid,
               ssrc: data.ssrc,
            });
         }
      }

      return stats;
   }
}
