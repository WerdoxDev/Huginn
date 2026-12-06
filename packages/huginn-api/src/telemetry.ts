import { analytics, SpanStatusCode, type Snowflake, type Span } from "@huginnjs/shared";

import type { HuginnClient } from "./huginn-client";

type OperationContext = { gateway?: HuginnClient["gateway"]; voice?: Pick<HuginnClient["voice"], "signaling"> };
type SignalingIdentity = { signalingSessionId?: Snowflake; channelId?: Snowflake };
type TelemetryIdentity = SignalingIdentity & { gatewaySessionId?: Snowflake; signalingHostname?: string };

export type TelemetryAttributes = Record<string, string | number | boolean>;

export function readSignalingIdentity(signaling?: Pick<HuginnClient["voice"]["signaling"], "sessionId" | "connectionData">): SignalingIdentity {
   return { signalingSessionId: signaling?.sessionId, channelId: signaling?.connectionData?.channelId };
}

export function telemetryIdentityAttributes(identity: TelemetryIdentity): TelemetryAttributes {
   return {
      ...(identity.gatewaySessionId ? { "gateway.session.id": identity.gatewaySessionId } : {}),
      ...(identity.signalingSessionId ? { "voice.signaling.session.id": identity.signalingSessionId } : {}),
      ...(identity.channelId !== undefined ? { "voice.channel.id": identity.channelId } : {}),
      ...(identity.signalingHostname !== undefined ? { "voice.signaling.server.address": identity.signalingHostname } : {}),
   };
}

// Names describe operations, not classes or callbacks: api.<area>.<operation>.
// Keep IDs and media kinds in attributes, and milestones in span events.
export async function traceOperation<T>(
   context: OperationContext,
   name: `api.${"gateway" | "voice"}.${string}`,
   operation: (span: Span) => Promise<T>,
): Promise<T> {
   return analytics.startActiveSpan(name, async (span) => {
      const updateSessions = () => {
         span.setAttributes(
            telemetryIdentityAttributes({ gatewaySessionId: context.gateway?.sessionId, signalingSessionId: context.voice?.signaling.sessionId }),
         );
      };
      updateSessions();

      // Hello can assign an ID after the operation starts. Capture it before
      // failure cleanup or leaving a call clears the session again.
      const stopObserving = [context.gateway?.listen("hello", updateSessions), context.voice?.signaling.listen("hello", updateSessions)];

      try {
         return await operation(span);
      } catch (error) {
         recordOperationError(span, error);
         throw error;
      } finally {
         updateSessions();

         stopObserving.forEach((stop) => stop?.());
      }
   });
}

// Use the owned span explicitly: browser active context does not survive await.
// The analytics provider remains responsible for ending the span.
export function recordOperationError(span: Span, error: unknown): void {
   const exception = error instanceof Error ? error : new Error(String(error));

   span.recordException(exception);
   span.setAttribute("error.type", exception.name);
   if ("code" in exception && (typeof exception.code === "string" || typeof exception.code === "number")) {
      span.setAttribute("error.code", exception.code);
   }

   span.setStatus({ code: SpanStatusCode.ERROR, message: exception.message });
}
