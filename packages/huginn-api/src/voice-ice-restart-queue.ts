import type { Transport } from "mediasoup-client/types";

const ICE_DISCONNECT_GRACE_MS = 5_000;
const ICE_RETRY_INITIAL_MS = 1_000;
const ICE_RETRY_MAX_MS = 30_000;

type RestartRequest = {
   readyAt: number;
   retryDelay: number;
   promise: Promise<void>;
   resolve: () => void;
   reject: (error: unknown) => void;
};

export class VoiceIceRestartQueue {
   private readonly pending = new Map<Transport, RestartRequest>();
   private active?: { transport: Transport; request: RestartRequest; controller: AbortController };
   private timer?: ReturnType<typeof setTimeout>;
   private paused = true;

   public constructor(
      private readonly applyRestart: (transport: Transport, signal: AbortSignal) => Promise<void>,
      private readonly onRestartFailed: () => void,
   ) {}

   public async resume(transports: readonly (Transport | undefined)[]): Promise<void> {
      this.paused = false;

      await Promise.all(transports.map((transport) => transport && this.request(transport)));
   }

   public pause(): void {
      this.paused = true;

      this.abortActive();
   }

   public clear(): void {
      this.abortActive();

      for (const request of this.pending.values()) request.resolve();
      this.pending.clear();
   }

   public request(transport: Transport): Promise<void> {
      const state = transport.connectionState;
      if (transport.closed || (state !== "disconnected" && state !== "failed")) return Promise.resolve();

      const active = this.active;
      if (active?.transport === transport && !active.controller.signal.aborted) return active.request.promise;

      const readyAt = state === "failed" ? 0 : performance.now() + ICE_DISCONNECT_GRACE_MS;
      let request = this.pending.get(transport);
      if (!request) {
         request = this.enqueue(transport, readyAt);
      } else if (!request.retryDelay && (state === "failed" || request.readyAt === 0)) {
         // Refresh the deadline only when switching between failed and disconnected.
         request.readyAt = readyAt;
      }

      void this.process();

      return request.promise;
   }

   public skipPendingFor(transport: Transport, beforeNextRestart: () => void): void {
      this.pending.get(transport)?.resolve();
      this.pending.delete(transport);

      beforeNextRestart();
      void this.process();
   }

   private enqueue(transport: Transport, readyAt: number, retryDelay = 0): RestartRequest {
      let completion!: Pick<RestartRequest, "resolve" | "reject">;
      const promise = new Promise<void>((resolve, reject) => {
         completion = { resolve, reject };
      });

      const request = { ...completion, promise, readyAt, retryDelay };
      this.pending.set(transport, request);
      return request;
   }

   private scheduleRetry(transport: Transport, previousDelay: number): void {
      const state = transport.connectionState;
      if (transport.closed || (state !== "failed" && state !== "disconnected")) return;

      const delay = previousDelay === 0 ? ICE_RETRY_INITIAL_MS : Math.min(previousDelay * 2, ICE_RETRY_MAX_MS);
      const retry = this.enqueue(transport, performance.now() + delay, delay);

      void retry.promise.catch(() => {
         // Background attempts report failures through the restart span.
      });
   }

   private abortActive(): void {
      clearTimeout(this.timer);

      // The active restart holds its slot until the operation settles.
      this.active?.controller.abort();
   }

   private async process(): Promise<void> {
      clearTimeout(this.timer);

      if (this.paused || this.active) return;

      const next = [...this.pending].sort((a, b) => a[1].readyAt - b[1].readyAt)[0];
      if (!next) return;

      const [transport, request] = next;
      const wait = request.readyAt - performance.now();
      if (wait > 0) {
         this.timer = setTimeout(() => void this.process(), Math.ceil(wait));
         return;
      }

      this.pending.delete(transport);

      const controller = new AbortController();
      this.active = { transport, request, controller };

      try {
         await this.applyRestart(transport, controller.signal);
         request.resolve();
      } catch (error) {
         if (!controller.signal.aborted) {
            this.scheduleRetry(transport, request.retryDelay);
            this.onRestartFailed();
         }

         request.reject(error);
      } finally {
         this.active = undefined;

         void this.process();
      }
   }
}
