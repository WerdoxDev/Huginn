import { analytics, SpanStatusCode } from "@huginnjs/shared";

import type { HuginnClient } from "./huginn-client";

export type OperationSpan = NonNullable<ReturnType<typeof analytics.getActiveSpan>>;
type OperationContext = { gateway?: HuginnClient["gateway"]; voice?: Pick<HuginnClient["voice"], "signaling"> };

// Names describe operations, not classes or callbacks: api.<area>.<operation>.
// Keep IDs and media kinds in attributes, and milestones in span events.
export async function traceOperation<T>(
   context: OperationContext,
   name: `api.${"gateway" | "voice"}.${string}`,
   operation: (span: OperationSpan) => Promise<T>,
): Promise<T> {
   return analytics.startActiveSpan(name, async (span) => {
      const updateSessions = () => {
         const gatewaySessionId = context.gateway?.sessionId;
         const voiceSessionId = context.voice?.signaling.sessionId;
         if (gatewaySessionId) span.setAttribute("gateway.session.id", gatewaySessionId);
         if (voiceSessionId) span.setAttribute("voice.signaling.session.id", voiceSessionId);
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
export function recordOperationError(span: OperationSpan, error: unknown): void {
   const exception = error instanceof Error ? error : new Error(String(error));
   span.recordException(exception);
   span.setAttribute("error.type", exception.name);
   if ("code" in exception && (typeof exception.code === "string" || typeof exception.code === "number")) {
      span.setAttribute("error.code", exception.code);
   }
   span.setStatus({ code: SpanStatusCode.ERROR, message: exception.message });
}
