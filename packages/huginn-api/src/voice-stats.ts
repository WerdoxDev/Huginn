export type CandidateData = {
   id: string;
   address?: string;
   port?: number;
   protocol?: "tcp" | "udp";
   candidateType?: RTCIceCandidateType;
   relayProtocol?: "udp" | "tcp" | "tls";
   tcpType?: RTCIceTcpCandidateType;
};

export type ConnectionStats = {
   id: string;
   timestamp: number;
   state: RTCStatsIceCandidatePairState;
   nominated?: boolean;
   /** Current round-trip time in seconds. */
   rtt?: number;
   totalRoundTripTime?: number;
   /** Bandwidth estimates in bits per second, shared by all media on this pair. */
   availableOutgoingBitrate?: number;
   availableIncomingBitrate?: number;
   bytesReceived?: number;
   bytesSent?: number;
   packetsReceived?: number;
   packetsSent?: number;
   lastPacketReceivedTimestamp?: number;
   lastPacketSentTimestamp?: number;
   requestsReceived?: number;
   requestsSent?: number;
   responsesReceived?: number;
   responsesSent?: number;
   consentRequestsSent?: number;
   packetsDiscardedOnSend?: number;
   bytesDiscardedOnSend?: number;
   localCandidate?: CandidateData;
   remoteCandidate?: CandidateData;
};

export type TransportStats = {
   connection?: ConnectionStats;
   /** All candidate pairs, including checks that have not succeeded. */
   candidatePairs?: ConnectionStats[];
   transport?: {
      id: string;
      timestamp: number;
      bytesReceived?: number;
      bytesSent?: number;
      packetsReceived?: number;
      packetsSent?: number;
      iceState?: RTCIceTransportState;
      iceRole?: RTCIceRole;
      dtlsState: RTCDtlsTransportState;
      dtlsRole?: RTCDtlsRole;
      selectedCandidatePairId?: string;
      selectedCandidatePairChanges?: number;
      tlsVersion?: string;
      dtlsCipher?: string;
      srtpCipher?: string;
   };
};

export type ConsumerStats = TransportStats & {
   codec?: {
      channels?: number;
      clockRate?: number;
      mimeType: string;
   };
   audioInbound?: {
      bitrate: number;
      jitter?: number;
      audioLevel?: number;
      packetsLost?: number;
      concealedSamples?: number;
      silentConcealedSamples?: number;
   };
   videoInbound?: {
      bitrate: number;
      width?: number;
      height?: number;
      fps?: number;
      jitter?: number;
      packetsLost?: number;
      framesDropped?: number;
   };
};

export type ProducerStats = TransportStats & {
   codec?: {
      channels?: number;
      clockRate?: number;
      mimeType: string;
   };
   audioOutbound?: Array<{
      active?: boolean;
      bitrate: number;
      audioLevel?: number;
      packetsSent?: number;
      totalAudioEnergy?: number;
      targetBitrate?: number;
      rid?: string;
      ssrc: number;
   }>;
   videoOutbound?: Array<{
      active?: boolean;
      bitrate: number;
      width?: number;
      height?: number;
      fps?: number;
      packetsSent?: number;
      scalabilityMode?: string;
      targetBitrate?: number;
      rid?: string;
      ssrc: number;
   }>;
};

export type RemoteReceiverStats = {
   id: string;
   timestamp: number;
   packetsLost?: number;
   packetsReceived?: number;
   fractionLost?: number;
   jitter?: number;
   roundTripTime?: number;
   totalRoundTripTime?: number;
   roundTripTimeMeasurements?: number;
};

/** Per-SSRC measurements. Durations and jitter use seconds; timestamps use milliseconds. */
export type MediaStats = {
   id: string;
   timestamp: number;
   ssrc: number;
   kind: "audio" | "video";
   direction: "send" | "recv";
   transportId?: string;
   mid?: string;
   rid?: string;
   codec?: ConsumerStats["codec"];
   remoteReceiver?: RemoteReceiverStats;
   interval?: MediaIntervalStats;
} & Partial<
   Pick<
      RTCInboundRtpStreamStats,
      | "bytesReceived"
      | "packetsReceived"
      | "packetsLost"
      | "jitter"
      | "packetsDiscarded"
      | "concealedSamples"
      | "silentConcealedSamples"
      | "concealmentEvents"
      | "totalSamplesReceived"
      | "jitterBufferDelay"
      | "jitterBufferTargetDelay"
      | "jitterBufferMinimumDelay"
      | "jitterBufferEmittedCount"
      | "fecBytesReceived"
      | "fecPacketsReceived"
      | "fecPacketsDiscarded"
      | "retransmittedBytesReceived"
      | "retransmittedPacketsReceived"
      | "nackCount"
      | "pliCount"
      | "firCount"
      | "frameWidth"
      | "frameHeight"
      | "framesPerSecond"
      | "framesReceived"
      | "framesDecoded"
      | "framesRendered"
      | "framesDropped"
      | "freezeCount"
      | "totalFreezesDuration"
      | "pauseCount"
      | "totalPausesDuration"
      | "totalDecodeTime"
   >
> &
   Partial<
      Pick<
         RTCOutboundRtpStreamStats,
         | "bytesSent"
         | "packetsSent"
         | "active"
         | "targetBitrate"
         | "framesEncoded"
         | "framesSent"
         | "totalEncodeTime"
         | "retransmittedBytesSent"
         | "retransmittedPacketsSent"
         | "qualityLimitationReason"
         | "qualityLimitationDurations"
         | "qualityLimitationResolutionChanges"
         | "totalPacketSendDelay"
         | "scalabilityMode"
      >
   >;

/** Measurements between valid consecutive samples; absent before a baseline or after a counter reset. */
export type MediaIntervalStats = {
   durationMs: number;
   bitrateBps?: number;
   packetsPerSecond?: number;
   packetLossRatio?: number;
   concealmentRatio?: number;
   concealmentEvents?: number;
   discardedPackets?: number;
   jitterBufferDelayMs?: number;
   jitterBufferTargetDelayMs?: number;
   jitterBufferMinimumDelayMs?: number;
   retransmittedPackets?: number;
   retransmittedBytes?: number;
   nackCount?: number;
   pliCount?: number;
   firCount?: number;
   fecPacketsReceived?: number;
   fecPacketsDiscarded?: number;
   framesDropped?: number;
   framesPerSecond?: number;
   freezeCount?: number;
   freezeDurationMs?: number;
   pauseCount?: number;
   pauseDurationMs?: number;
   averageEncodeTimeMs?: number;
   averageDecodeTimeMs?: number;
   averagePacketSendDelayMs?: number;
   remotePacketLossRatio?: number;
   remoteJitterMs?: number;
   remoteAverageRttMs?: number;
};
