import type { MediaStats, TransportStats, Voice } from "@huginnjs/api";
import type { Transport } from "mediasoup-client/types";

import { parseTransportStats, WebRTCStatsParser } from "@huginnjs/api";
import { analytics } from "@huginnjs/shared";

import type { VoiceMetricAttributes } from "./voice-metrics";

import { recordMediaMetrics, recordTransportEventMetrics, recordTransportMetrics, setTransportActive } from "./voice-metrics";

type Attributes = Record<string, string | number | boolean>;
type Direction = "send" | "recv";
type TransportSample = {
   transport: Transport;
   direction: Direction;
   polling: boolean;
   failed: boolean;
   parser: WebRTCStatsParser;
   createdAt: number;
   connectingAt?: number;
   connected: boolean;
   firstMedia: boolean;
   skippedPolls: number;
   consecutiveSkips: number;
   readStartedAt?: number;
   context: Attributes;
   metricAttributes: VoiceMetricAttributes;
   previous?: TransportStats;
   disconnectedAt?: number;
   unlisten: () => void;
};

const INTERVAL_MS = 1000;

function appendAttributes(attributes: Attributes, prefix: string, values: object | undefined): void {
   for (const [key, value] of Object.entries(values ?? {})) {
      if (typeof value !== "string" && typeof value !== "boolean" && !(typeof value === "number" && Number.isFinite(value))) continue;
      attributes[`${prefix}.${key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)}`] = value;
   }
}

function delta(current: number | undefined, previous: number | undefined): number | undefined {
   if (current === undefined || previous === undefined || !Number.isFinite(current) || !Number.isFinite(previous) || current < previous)
      return undefined;
   return current - previous;
}

function statsAttributes(stats: TransportStats, previous: TransportStats | undefined): Attributes {
   const attributes: Attributes = {};
   appendAttributes(attributes, "voice.transport.stats", stats.transport);

   if (stats.connection) {
      const { localCandidate, remoteCandidate, rtt, totalRoundTripTime, ...pair } = stats.connection;
      appendAttributes(attributes, "voice.transport.candidate_pair", {
         ...pair,
         rttMs: rtt === undefined ? undefined : rtt * 1000,
         totalRoundTripTimeSeconds: totalRoundTripTime,
      });

      // Export route characteristics; addresses and ports stay in the local debugger.
      for (const [side, candidate] of [
         ["local", localCandidate],
         ["remote", remoteCandidate],
      ] as const) {
         appendAttributes(attributes, `voice.transport.${side}_candidate`, {
            candidateType: candidate?.candidateType,
            protocol: candidate?.protocol,
            relayProtocol: candidate?.relayProtocol,
            tcpType: candidate?.tcpType,
         });
      }
   }

   const current = stats.transport;
   const last = previous?.transport;
   if (current && last && current.id === last.id) {
      const seconds = (current.timestamp - last.timestamp) / 1000;
      if (Number.isFinite(seconds) && seconds > 0) {
         const rates: Attributes = {};
         for (const [key, name, multiplier] of [
            ["bytesSent", "send_bitrate_bps", 8],
            ["bytesReceived", "recv_bitrate_bps", 8],
            ["packetsSent", "send_packets_per_second", 1],
            ["packetsReceived", "recv_packets_per_second", 1],
         ] as const) {
            const difference = delta(current[key], last[key]);
            if (difference !== undefined) rates[name] = (difference * multiplier) / seconds;
         }
         appendAttributes(attributes, "voice.transport", rates);
      }
   }

   const pair = stats.connection;
   const lastPair = previous?.connection;
   if (pair && lastPair && pair.id === lastPair.id && pair.timestamp > lastPair.timestamp) {
      const responses = delta(pair.responsesReceived, lastPair.responsesReceived);
      const roundTripTime = delta(pair.totalRoundTripTime, lastPair.totalRoundTripTime);
      if (responses !== undefined && responses > 0 && roundTripTime !== undefined) {
         attributes["voice.transport.candidate_pair.average_rtt_ms"] = (roundTripTime * 1000) / responses;
      }
   }

   return attributes;
}

function mediaAttributes(stats: MediaStats): Attributes {
   const attributes: Attributes = {};
   const { codec, remoteReceiver, interval, qualityLimitationDurations, jitter, ...stream } = stats;
   appendAttributes(attributes, "voice.media.stats", { ...stream, jitterMs: jitter === undefined ? undefined : jitter * 1000 });
   appendAttributes(attributes, "voice.media.codec", codec);
   appendAttributes(attributes, "voice.media.interval", interval);
   appendAttributes(attributes, "voice.media.quality_limitation_duration_seconds", qualityLimitationDurations);
   if (remoteReceiver) {
      const { jitter: remoteJitter, roundTripTime, totalRoundTripTime, ...remote } = remoteReceiver;
      appendAttributes(attributes, "voice.media.remote_receiver", {
         ...remote,
         jitterMs: remoteJitter === undefined ? undefined : remoteJitter * 1000,
         rttMs: roundTripTime === undefined ? undefined : roundTripTime * 1000,
         totalRoundTripTimeSeconds: totalRoundTripTime,
         ageMs: Math.max(0, stats.timestamp - remoteReceiver.timestamp),
         measurementScope: "client_sfu",
      });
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

      const sample: TransportSample = {
         transport,
         direction,
         polling: false,
         failed: false,
         parser: new WebRTCStatsParser(transport.id, direction === "send" ? "producer" : "consumer"),
         createdAt: performance.now(),
         connected: false,
         firstMedia: false,
         skippedPolls: 0,
         consecutiveSkips: 0,
         context: this.contextAttributes(),
         metricAttributes: { "voice.transport.direction": direction, "voice.transport.ice_policy": this.voice.transport.iceTransportPolicy },
         unlisten: () => {},
      };
      const onStateChanged = () => {
         const attributes: Attributes = {};
         if (!sample.connected) {
            if (transport.connectionState === "connecting") sample.connectingAt ??= performance.now();
            if (transport.connectionState === "connected") {
               attributes["voice.transport.connection_setup_duration_ms"] = performance.now() - (sample.connectingAt ?? sample.createdAt);
               sample.connected = true;
            }
         }
         if (transport.connectionState === "disconnected" || transport.connectionState === "failed") {
            if (sample.disconnectedAt === undefined) {
               analytics.incrementCounter("voice.transport.disconnects", 1, { unit: "{disconnect}", attributes: sample.metricAttributes });
            }
            sample.disconnectedAt ??= performance.now();
         } else if (transport.connectionState === "connected" && sample.disconnectedAt !== undefined) {
            attributes["voice.transport.disconnected_duration_ms"] = performance.now() - sample.disconnectedAt;
            sample.disconnectedAt = undefined;
         }
         this.log("voice.transport.state_changed", sample, attributes);
      };
      const onGatheringStateChanged = () => this.log("voice.transport.ice_gathering_state_changed", sample);
      const onClose = () => {
         const attributes: Attributes = {};
         if (sample.disconnectedAt !== undefined) {
            attributes["voice.transport.disconnected_duration_ms"] = performance.now() - sample.disconnectedAt;
         }
         this.log("voice.transport.closed", sample, attributes);
         this.remove(direction);
      };
      transport.on("connectionstatechange", onStateChanged);
      transport.on("icegatheringstatechange", onGatheringStateChanged);
      transport.observer.on("close", onClose);
      sample.unlisten = () => {
         transport.off("connectionstatechange", onStateChanged);
         transport.off("icegatheringstatechange", onGatheringStateChanged);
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
      setTransportActive(true, sample.metricAttributes);
      if (sample.polling) {
         sample.skippedPolls++;
         analytics.incrementCounter("voice.transport.stats.skipped_polls", 1, { unit: "{poll}", attributes: sample.metricAttributes });
         if (++sample.consecutiveSkips === 1) {
            this.log("voice.transport.stats_delayed", sample, {
               "voice.transport.stats_read_elapsed_ms": performance.now() - sample.readStartedAt!,
               "voice.transport.skipped_poll_count": sample.skippedPolls,
            });
         }
         return;
      }
      sample.polling = true;
      sample.consecutiveSkips = 0;
      sample.readStartedAt = performance.now();
      const sessionId = this.voice.signaling.sessionId;
      const context = this.contextAttributes();
      if (sample.context["voice.signaling.session.id"] !== context["voice.signaling.session.id"]) {
         sample.previous = undefined;
         sample.parser.reset();
      }
      sample.context = context;
      try {
         const report = await sample.transport.getStats();
         const readDurationMs = performance.now() - sample.readStartedAt;
         // Reset, replacement or a new signaling session may have happened during the read.
         if (!this.isCurrent(sample) || this.voice.signaling.sessionId !== sessionId) return;
         const stats = parseTransportStats(report);
         const previous = sample.previous;

         if (sample.failed) this.log("voice.transport.stats_recovered", sample);
         sample.failed = false;

         if (previous?.connection && stats.connection && previous.connection.id !== stats.connection.id) {
            this.log("voice.transport.selected_candidate_pair_changed", sample, {
               "voice.transport.previous_candidate_pair.id": previous.connection.id,
               "voice.transport.candidate_pair.id": stats.connection.id,
            });
         }
         if (
            previous?.transport &&
            stats.transport &&
            (previous.transport.iceState !== stats.transport.iceState || previous.transport.dtlsState !== stats.transport.dtlsState)
         ) {
            this.log("voice.transport.ice_dtls_state_changed", sample, statsAttributes(stats, undefined));
         }

         const attributes: Attributes = {
            ...statsAttributes(stats, previous),
            "voice.transport.stats_read_duration_ms": readDurationMs,
            "voice.transport.skipped_poll_count": sample.skippedPolls,
            "voice.transport.sample_interval_ms": INTERVAL_MS,
         };
         recordTransportMetrics(attributes, sample.metricAttributes);
         this.log("voice.transport.stats", sample, attributes);
         for (const media of sample.parser.parseMedia(report)) {
            if (media.direction === sample.direction) this.logMedia(sample, media);
         }
         sample.previous = stats;
      } catch {
         if (this.isCurrent(sample) && this.voice.signaling.sessionId === sessionId) {
            analytics.incrementCounter("voice.transport.stats.errors", 1, { unit: "{error}", attributes: sample.metricAttributes });
            // A single diagnostic per failure streak avoids logging closed-transport races every second.
            if (!sample.failed) {
               sample.failed = true;
               this.log("voice.transport.stats_unavailable", sample);
            }
         }
      } finally {
         sample.polling = false;
      }
   }

   private logMedia(sample: TransportSample, media: MediaStats): void {
      const endpoints = sample.direction === "send" ? this.voice.transport.getProducers() : this.voice.transport.getConsumers();
      // RIDs can be reused by different producers; match SSRC first, then the transceiver MID.
      const endpoint =
         endpoints.find((candidate) =>
            candidate.rtpParameters.encodings?.some((encoding) => encoding.ssrc === media.ssrc || encoding.rtx?.ssrc === media.ssrc),
         ) ?? (media.mid !== undefined ? endpoints.find((candidate) => candidate.rtpParameters.mid === media.mid) : undefined);
      const attributes = mediaAttributes(media);
      recordMediaMetrics(media, endpoint?.appData.mediaKind ?? media.kind, sample.metricAttributes);
      if (endpoint) {
         attributes["voice.media.kind"] = endpoint.appData.mediaKind;
         attributes["voice.media.paused"] = endpoint.paused;
         if ("producerId" in endpoint) {
            attributes["voice.consumer.id"] = endpoint.id;
            attributes["voice.producer.id"] = endpoint.producerId;
         } else {
            attributes["voice.producer.id"] = endpoint.id;
         }
      }
      if (!sample.firstMedia && ((media.bytesReceived ?? media.bytesSent ?? 0) > 0 || (media.packetsReceived ?? media.packetsSent ?? 0) > 0)) {
         sample.firstMedia = true;
         this.log("voice.transport.first_media", sample, {
            "voice.transport.time_to_first_media_observed_ms": performance.now() - sample.createdAt,
            "voice.media.stats.id": media.id,
            "voice.media.stats.ssrc": media.ssrc,
         });
      }
      this.log("voice.media.stats", sample, attributes);
   }

   private contextAttributes(): Attributes {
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

   private log(event: string, sample: TransportSample, attributes: Attributes = {}): void {
      const { voice } = this;
      recordTransportEventMetrics(event, attributes, sample.metricAttributes);
      analytics.withRootContext(() =>
         analytics.log({
            body: event,
            level: "info",
            attributes: {
               "event.name": event,
               "voice.status": voice.status,
               "voice.signaling.status": voice.signaling.status,
               "voice.transport.status": voice.transport.status,
               "voice.transport.id": sample.transport.id,
               "voice.transport.direction": sample.direction,
               "voice.transport.connection_state": sample.transport.connectionState,
               "voice.transport.ice_gathering_state": sample.transport.iceGatheringState,
               "voice.transport.ice_policy": voice.transport.iceTransportPolicy,
               // Keep the last known call IDs when signaling clears them before the transports close.
               ...sample.context,
               ...this.contextAttributes(),
               ...attributes,
            },
         }),
      );
   }
}
