import { analytics, SpanStatusCode, type Span } from "@huginnjs/shared";

import type { Gateway } from "./gateway";

export async function traceOperation<T>(gateway: Gateway, name: `api.gateway.${string}`, operation: (span: Span) => Promise<T>): Promise<T> {
   return analytics.startActiveSpan(name, async (span) => {
      const updateSession = () => {
         if (gateway.sessionId) span.setAttribute("gateway.session.id", gateway.sessionId);
      };
      updateSession();

      const stopObserving = gateway.listen("hello", updateSession);

      try {
         return await operation(span);
      } catch (error) {
         recordOperationError(span, error);
         throw error;
      } finally {
         updateSession();
         stopObserving();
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
