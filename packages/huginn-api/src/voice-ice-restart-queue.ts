import type { Transport } from "mediasoup-client/types";

export class VoiceIceRestartQueue {
   private readonly pending = new Map<Transport, PromiseWithResolvers<void>>();
   private active?: { transport: Transport; promise: Promise<void>; controller: AbortController };
   private paused = true;

   public constructor(private readonly applyRestart: (transport: Transport, signal: AbortSignal) => Promise<void>) {}

   public async resume(transports: readonly (Transport | undefined)[]): Promise<void> {
      this.paused = false;

      await Promise.all(transports.map((transport) => transport && this.request(transport)));
   }

   public pause(): void {
      this.paused = true;
      this.active?.controller.abort();
   }

   public clear(): void {
      this.active?.controller.abort();

      for (const request of this.pending.values()) request.resolve();
      this.pending.clear();
   }

   public request(transport: Transport): Promise<void> {
      const state = transport.connectionState;
      if (transport.closed || (state !== "disconnected" && state !== "failed")) return Promise.resolve();

      const active = this.active;
      if (active?.transport === transport && !active.controller.signal.aborted) return active.promise;

      let request = this.pending.get(transport);
      if (!request) {
         request = Promise.withResolvers<void>();
         this.pending.set(transport, request);
      }

      void this.process();
      return request.promise;
   }

   public skipPendingFor(transport: Transport): void {
      this.pending.get(transport)?.resolve();
      this.pending.delete(transport);
   }

   private async process(): Promise<void> {
      if (this.active) return;

      for (const [transport, request] of this.pending) {
         if (this.paused) return;

         this.pending.delete(transport);
         const controller = new AbortController();
         this.active = { transport, promise: request.promise, controller };

         try {
            await this.applyRestart(transport, controller.signal);
            request.resolve();
         } catch (error) {
            request.reject(error);
         } finally {
            this.active = undefined;
         }
      }
   }
}
