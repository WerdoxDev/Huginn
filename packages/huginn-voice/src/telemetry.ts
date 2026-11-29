import { analytics, SpanStatusCode, VoiceOperations, VoiceSignallingErrorCode, type VoiceWebsocketEvents } from "@huginnjs/shared";

import type { ClientSession } from "./client-session";

export type OperationSpan = NonNullable<ReturnType<typeof analytics.getActiveSpan>>;
export type TelemetryAttributes = Record<string, string | number | boolean>;

// Names describe operations, IDs belong in attributes, and milestones belong in events.
const requestOperations = {
   create_transport: "voice.sfu.transport.create",
   connect_transport: "voice.sfu.transport.connect",
   restart_ice: "voice.sfu.transport.restart_ice",
   produce: "voice.sfu.producer.create",
   close_producer: "voice.sfu.producer.close",
   consume: "voice.sfu.consumer.create",
   resume_consumer: "voice.sfu.consumer.resume",
   pause_consumer: "voice.sfu.consumer.pause",
   close_consumer: "voice.sfu.consumer.close",
} as const;

export async function traceOperation<T>(
   name: `voice.sfu.${string}`,
   session: ClientSession | undefined,
   operation: (span: OperationSpan) => Promise<T>,
): Promise<T> {
   return analytics.startActiveSpan(name, async (span) => {
      if (session) span.setAttributes(session.getDefaultAttributes());
      try {
         return await operation(span);
      } catch (error) {
         recordOperationError(span, error);
         throw error;
      } finally {
         // Identify can assign user/channel context after the operation starts.
         if (session) span.setAttributes(session.getDefaultAttributes());
         // The analytics provider owns span.end().
      }
   });
}

export async function traceRequest<Request extends keyof typeof requestOperations>(
   session: ClientSession,
   request: Request,
   data: VoiceWebsocketEvents[Request],
   operation: (span: OperationSpan) => Promise<void>,
): Promise<void> {
   return traceOperation(requestOperations[request], session, async (span) => {
      span.setAttributes({ "voice.signaling.request.type": request, "voice.channel.id": data.channelId });
      if (session.properties && session.properties.channelId !== data.channelId) {
         span.setAttribute("voice.signaling.request.channel.id", data.channelId);
      }
      // Explicitly select fields: signaling payloads can contain credentials and RTP parameters.
      if (data.nonce) span.setAttribute("voice.signaling.request.id", data.nonce);
      if ("transportId" in data) span.setAttribute("voice.transport.id", data.transportId);
      if ("producerId" in data) span.setAttribute("voice.producer.id", data.producerId);
      if ("consumerId" in data) span.setAttribute("voice.consumer.id", data.consumerId);
      if ("direction" in data) span.setAttribute("voice.transport.direction", data.direction);
      if ("kind" in data) span.setAttribute("voice.media.kind", data.kind);
      try {
         await operation(span);
      } catch (error) {
         // Keep the protocol's existing fallback codes while sharing exception handling.
         const code = request === "close_consumer" ? VoiceSignallingErrorCode.UNKNOWN_CONSUMER : VoiceSignallingErrorCode.UNKNOWN_ERROR;
         recordSignalingError(span, code);
         recordOperationError(span, error);
         const resultType: `${keyof typeof requestOperations}_result` = `${request}_result`;
         session.send({ op: VoiceOperations.DISPATCH, t: resultType, d: { error: code, nonce: data.nonce } }, true, true);
      }
   });
}

function recordOperationError(span: OperationSpan, error: unknown): void {
   const exception = error instanceof Error ? error : new Error(String(error));
   span.recordException(exception);
   span.setAttribute("error.type", exception.name);
   span.setStatus({ code: SpanStatusCode.ERROR, message: exception.message });
}

export function recordSignalingError(span: OperationSpan, code: number): void {
   span.setAttribute("error.type", "voice.signaling.rejected");
   span.setAttribute("error.code", code);
   span.setStatus({ code: SpanStatusCode.ERROR });
}
