import type { WebRtcTransport } from "mediasoup/types";

import { analytics } from "@huginnjs/shared";

import type { TelemetryAttributes } from "./telemetry";

export function getTransportAttributes(transport: WebRtcTransport): TelemetryAttributes {
   return {
      "voice.transport.id": transport.id,
      "voice.transport.closed": transport.closed,
      "voice.transport.ice_role": transport.iceRole,
      "voice.transport.ice_state": transport.iceState,
      "voice.transport.dtls_role": transport.dtlsParameters.role ?? "auto",
      "voice.transport.dtls_state": transport.dtlsState,
      // Describe the selected path without exporting client addresses or ICE credentials.
      ...(transport.iceSelectedTuple ? { "network.transport": transport.iceSelectedTuple.protocol } : {}),
   };
}

export function observeTransport(transport: WebRtcTransport, context: TelemetryAttributes): void {
   const log = (event: string, attributes: TelemetryAttributes = {}, level: "info" | "warn" = "info") => {
      // Worker notifications outlive the create request; do not attach them to its ended span.
      analytics.withRootContext(() =>
         analytics.log({
            body: event,
            level,
            attributes: { "event.name": event, ...context, ...getTransportAttributes(transport), ...attributes },
         }),
      );
   };

   const snapshot = async (reason: string) => {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
         const stats = await Promise.race([
            transport.getStats(),
            new Promise<never>((_, reject) => {
               timeout = setTimeout(() => reject(new Error("Transport stats read timed out")), 1000);
            }),
         ]);
         for (const stat of stats) {
            const attributes: TelemetryAttributes = {
               "voice.transport.diagnostic.reason": reason,
               "voice.transport.stats.timestamp": stat.timestamp,
               "voice.transport.bytes_received": stat.bytesReceived,
               "voice.transport.bytes_sent": stat.bytesSent,
               "voice.transport.receive_bitrate": stat.recvBitrate,
               "voice.transport.send_bitrate": stat.sendBitrate,
               "voice.transport.rtp.bytes_received": stat.rtpBytesReceived,
               "voice.transport.rtp.bytes_sent": stat.rtpBytesSent,
               "voice.transport.rtx.bytes_received": stat.rtxBytesReceived,
               "voice.transport.rtx.bytes_sent": stat.rtxBytesSent,
               "voice.transport.ice_state": stat.iceState,
               "voice.transport.dtls_state": stat.dtlsState,
            };
            if (stat.availableOutgoingBitrate !== undefined) attributes["voice.transport.available_outgoing_bitrate"] = stat.availableOutgoingBitrate;
            if (stat.availableIncomingBitrate !== undefined) attributes["voice.transport.available_incoming_bitrate"] = stat.availableIncomingBitrate;
            if (stat.rtpPacketLossReceived !== undefined) attributes["voice.transport.rtp.packet_loss_received"] = stat.rtpPacketLossReceived;
            if (stat.rtpPacketLossSent !== undefined) attributes["voice.transport.rtp.packet_loss_sent"] = stat.rtpPacketLossSent;
            log("voice.transport.stats", attributes);
         }
      } catch {
         log("voice.transport.stats_unavailable", { "voice.transport.diagnostic.reason": reason });
      } finally {
         clearTimeout(timeout);
      }
   };

   const onIceStateChange = () => {
      const disconnected = transport.iceState === "disconnected";
      log("voice.transport.ice_state_changed", {}, disconnected ? "warn" : "info");
      if (disconnected) analytics.withRootContext(() => void snapshot("ice_disconnected"));
   };
   const onDtlsStateChange = () => {
      const failed = transport.dtlsState === "failed";
      log("voice.transport.dtls_state_changed", {}, failed ? "warn" : "info");
      if (failed) analytics.withRootContext(() => void snapshot("dtls_failed"));
   };
   const onSelectedTupleChange = () => log("voice.transport.ice_selected_tuple_changed");
   const onRouterClose = () => log("voice.transport.router_closed");
   const onListenServerClose = () => log("voice.transport.listen_server_closed");
   const onClose = () => {
      log("voice.transport.closed");
      transport.off("icestatechange", onIceStateChange);
      transport.off("dtlsstatechange", onDtlsStateChange);
      transport.off("iceselectedtuplechange", onSelectedTupleChange);
      transport.off("routerclose", onRouterClose);
      transport.off("listenserverclose", onListenServerClose);
   };

   transport.on("icestatechange", onIceStateChange);
   transport.on("dtlsstatechange", onDtlsStateChange);
   transport.on("iceselectedtuplechange", onSelectedTupleChange);
   transport.on("routerclose", onRouterClose);
   transport.on("listenserverclose", onListenServerClose);
   transport.observer.once("close", onClose);
   log("voice.transport.created", { "voice.transport.ice_candidate.count": transport.iceCandidates.length });
}
