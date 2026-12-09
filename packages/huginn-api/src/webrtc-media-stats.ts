import { pick } from "@huginnjs/shared";

import type { MediaIntervalStats, MediaStats, RemoteReceiverStats } from "./voice-stats";

const COMMON_FIELDS = ["mid", "frameWidth", "frameHeight", "framesPerSecond", "nackCount", "pliCount", "firCount"] as const;
const INBOUND_FIELDS = [
   "bytesReceived",
   "packetsReceived",
   "packetsLost",
   "jitter",
   "packetsDiscarded",
   "concealedSamples",
   "silentConcealedSamples",
   "concealmentEvents",
   "totalSamplesReceived",
   "jitterBufferDelay",
   "jitterBufferTargetDelay",
   "jitterBufferMinimumDelay",
   "jitterBufferEmittedCount",
   "fecBytesReceived",
   "fecPacketsReceived",
   "fecPacketsDiscarded",
   "retransmittedBytesReceived",
   "retransmittedPacketsReceived",
   "framesReceived",
   "framesDecoded",
   "framesRendered",
   "framesDropped",
   "freezeCount",
   "totalFreezesDuration",
   "pauseCount",
   "totalPausesDuration",
   "totalDecodeTime",
] as const;
const OUTBOUND_FIELDS = [
   "rid",
   "bytesSent",
   "packetsSent",
   "active",
   "targetBitrate",
   "framesEncoded",
   "framesSent",
   "totalEncodeTime",
   "retransmittedBytesSent",
   "retransmittedPacketsSent",
   "qualityLimitationReason",
   "qualityLimitationDurations",
   "qualityLimitationResolutionChanges",
   "totalPacketSendDelay",
   "scalabilityMode",
] as const;

function delta(current: number | undefined, previous: number | undefined): number | undefined {
   if (current === undefined || previous === undefined || !Number.isFinite(current) || !Number.isFinite(previous) || current < previous) return undefined;

   return current - previous;
}

function intervalStats(current: MediaStats, previous: MediaStats | undefined): MediaIntervalStats | undefined {
   if (
      !previous ||
      current.ssrc !== previous.ssrc ||
      current.kind !== previous.kind ||
      current.direction !== previous.direction ||
      current.transportId !== previous.transportId ||
      current.timestamp <= previous.timestamp
   )
      return undefined;

   const durationMs = current.timestamp - previous.timestamp;
   if (!Number.isFinite(durationMs)) return undefined;

   const send = current.direction === "send";
   const bytesKey = send ? "bytesSent" : "bytesReceived";
   const packetsKey = send ? "packetsSent" : "packetsReceived";
   const bytes = delta(current[bytesKey], previous[bytesKey]);
   const packets = delta(current[packetsKey], previous[packetsKey]);

   // A primary counter moving backwards means this SSRC's counters restarted.
   if (
      (current[bytesKey] !== undefined && previous[bytesKey] !== undefined && bytes === undefined) ||
      (current[packetsKey] !== undefined && previous[packetsKey] !== undefined && packets === undefined)
   )
      return undefined;

   const interval: MediaIntervalStats = { durationMs };
   if (bytes !== undefined) interval.bitrateBps = (bytes * 8000) / durationMs;
   if (packets !== undefined) interval.packetsPerSecond = (packets * 1000) / durationMs;

   if (!send && packets !== undefined && current.packetsLost !== undefined && previous.packetsLost !== undefined) {
      // Late arrivals can reduce the signed cumulative loss counter; they are not a counter reset.
      const lost = Math.max(0, current.packetsLost - previous.packetsLost);
      if (packets + lost > 0) interval.packetLossRatio = lost / (packets + lost);
   }

   const ratio = (numerator: keyof MediaStats, denominator: keyof MediaStats, multiplier = 1): number | undefined => {
      const n = delta(current[numerator] as number | undefined, previous[numerator] as number | undefined);
      const d = delta(current[denominator] as number | undefined, previous[denominator] as number | undefined);
      return n !== undefined && d !== undefined && d > 0 ? (n * multiplier) / d : undefined;
   };

   interval.concealmentRatio = ratio("concealedSamples", "totalSamplesReceived");
   interval.jitterBufferDelayMs = ratio("jitterBufferDelay", "jitterBufferEmittedCount", 1000);
   interval.jitterBufferTargetDelayMs = ratio("jitterBufferTargetDelay", "jitterBufferEmittedCount", 1000);
   interval.jitterBufferMinimumDelayMs = ratio("jitterBufferMinimumDelay", "jitterBufferEmittedCount", 1000);
   interval.averageEncodeTimeMs = ratio("totalEncodeTime", "framesEncoded", 1000);
   interval.averageDecodeTimeMs = ratio("totalDecodeTime", "framesDecoded", 1000);
   interval.averagePacketSendDelayMs = ratio("totalPacketSendDelay", "packetsSent", 1000);

   for (const [source, target, multiplier] of [
      ["concealmentEvents", "concealmentEvents", 1],
      ["packetsDiscarded", "discardedPackets", 1],
      [send ? "retransmittedPacketsSent" : "retransmittedPacketsReceived", "retransmittedPackets", 1],
      [send ? "retransmittedBytesSent" : "retransmittedBytesReceived", "retransmittedBytes", 1],
      ["nackCount", "nackCount", 1],
      ["pliCount", "pliCount", 1],
      ["firCount", "firCount", 1],
      ["fecPacketsReceived", "fecPacketsReceived", 1],
      ["fecPacketsDiscarded", "fecPacketsDiscarded", 1],
      ["framesDropped", "framesDropped", 1],
      ["freezeCount", "freezeCount", 1],
      ["totalFreezesDuration", "freezeDurationMs", 1000],
      ["pauseCount", "pauseCount", 1],
      ["totalPausesDuration", "pauseDurationMs", 1000],
   ] as const) {
      const difference = delta(current[source], previous[source]);
      if (difference !== undefined) interval[target] = difference * multiplier;
   }

   const frames = delta(send ? current.framesEncoded : current.framesDecoded, send ? previous.framesEncoded : previous.framesDecoded);
   if (frames !== undefined) interval.framesPerSecond = (frames * 1000) / durationMs;

   const remote = current.remoteReceiver;
   const lastRemote = previous.remoteReceiver;
   if (remote && (!lastRemote || remote.id !== lastRemote.id || remote.timestamp > lastRemote.timestamp)) {
      if (remote.fractionLost !== undefined && remote.fractionLost >= 0 && remote.fractionLost <= 1) interval.remotePacketLossRatio = remote.fractionLost;
      interval.remoteJitterMs = remote.jitter === undefined ? undefined : remote.jitter * 1000;
      if (lastRemote?.id === remote.id) {
         const totalRtt = delta(remote.totalRoundTripTime, lastRemote.totalRoundTripTime);
         const measurements = delta(remote.roundTripTimeMeasurements, lastRemote.roundTripTimeMeasurements);
         if (totalRtt !== undefined && measurements !== undefined && measurements > 0) interval.remoteAverageRttMs = (totalRtt * 1000) / measurements;
      }
   }

   return interval;
}

/** Normalizes local RTP streams and links remote receiver reports without additional getStats calls. */
export function parseMediaStats(report: RTCStatsReport, previous: ReadonlyMap<string, MediaStats>): MediaStats[] {
   const streams: Array<RTCInboundRtpStreamStats | RTCOutboundRtpStreamStats> = [];
   type ReceiverReport = RTCStats & RemoteReceiverStats & { localId?: string };
   const receivers = new Map<string, ReceiverReport>();

   report.forEach((stat: RTCStats) => {
      if (stat.type === "inbound-rtp" || stat.type === "outbound-rtp") streams.push(stat as RTCInboundRtpStreamStats | RTCOutboundRtpStreamStats);
      else if (stat.type === "remote-inbound-rtp") {
         const receiver = stat as ReceiverReport;
         if (receiver.localId) receivers.set(receiver.localId, receiver);
      }
   });

   return streams
      .filter((stream) => stream.kind === "audio" || stream.kind === "video")
      .map((stream) => {
         const outbound = stream.type === "outbound-rtp";
         const stats: MediaStats = {
            id: stream.id,
            timestamp: stream.timestamp,
            ssrc: stream.ssrc,
            kind: stream.kind as "audio" | "video",
            direction: outbound ? "send" : "recv",
            transportId: stream.transportId,
            ...pick(stream, COMMON_FIELDS),
            ...(outbound ? pick(stream as RTCOutboundRtpStreamStats, OUTBOUND_FIELDS) : pick(stream as RTCInboundRtpStreamStats, INBOUND_FIELDS)),
         };

         const codec = stream.codecId ? (report.get(stream.codecId) as (RTCStats & NonNullable<MediaStats["codec"]>) | undefined) : undefined;
         if (codec?.type === "codec") stats.codec = pick(codec, ["mimeType", "clockRate", "channels"]);

         if (outbound) {
            const referenced = stream.remoteId ? (report.get(stream.remoteId) as ReceiverReport | undefined) : undefined;
            const remote = referenced?.type === "remote-inbound-rtp" ? referenced : receivers.get(stream.id);
            if (remote)
               stats.remoteReceiver = pick(remote, [
                  "id",
                  "timestamp",
                  "packetsLost",
                  "packetsReceived",
                  "fractionLost",
                  "jitter",
                  "roundTripTime",
                  "totalRoundTripTime",
                  "roundTripTimeMeasurements",
               ]);
         }

         stats.interval = intervalStats(stats, previous.get(stats.id));

         return stats;
      });
}
