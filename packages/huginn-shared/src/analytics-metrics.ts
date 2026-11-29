import type { Attributes, Counter, Gauge, Histogram, Meter, MetricOptions as InstrumentOptions } from "@opentelemetry/api";

import { metrics, ROOT_CONTEXT } from "@opentelemetry/api";

export type MetricOptions = {
   /** Explicit metric dimensions. Analytics default attributes are not merged into metrics. */
   attributes?: Attributes;
   unit?: string;
   description?: string;
};

export type HistogramMetricOptions = MetricOptions & {
   boundaries?: number[];
};

/** Instruments belong to one analytics provider and are recreated when analytics is reinitialized. */
export class AnalyticsMetrics {
   private readonly meter: Meter;
   private readonly counters = new Map<string, Counter>();
   private readonly gauges = new Map<string, Gauge>();
   private readonly histograms = new Map<string, Histogram>();

   public constructor(serviceName: string, serviceVersion?: string) {
      this.meter = metrics.getMeter(serviceName, serviceVersion);
   }

   public incrementCounter(name: string, value: number, options: MetricOptions): void {
      if (!Number.isFinite(value) || value < 0) return;
      this.instrument(this.counters, name, options, (instrumentOptions) => this.meter.createCounter(name, instrumentOptions)).add(
         value,
         options.attributes,
         ROOT_CONTEXT,
      );
   }

   public recordGauge(name: string, value: number, options: MetricOptions): void {
      if (!Number.isFinite(value)) return;
      this.instrument(this.gauges, name, options, (instrumentOptions) => this.meter.createGauge(name, instrumentOptions)).record(
         value,
         options.attributes,
         ROOT_CONTEXT,
      );
   }

   public recordHistogram(name: string, value: number, options: HistogramMetricOptions): void {
      if (!Number.isFinite(value) || value < 0) return;
      this.instrument(this.histograms, name, options, (instrumentOptions) => this.meter.createHistogram(name, instrumentOptions)).record(
         value,
         options.attributes,
         ROOT_CONTEXT,
      );
   }

   private instrument<T>(cache: Map<string, T>, name: string, options: HistogramMetricOptions, create: (options: InstrumentOptions) => T): T {
      const key = JSON.stringify([name, options.unit ?? "", options.description ?? "", options.boundaries]);
      let instrument = cache.get(key);
      if (!instrument) {
         instrument = create({
            unit: options.unit,
            description: options.description,
            ...(options.boundaries ? { advice: { explicitBucketBoundaries: options.boundaries } } : {}),
         });
         cache.set(key, instrument);
      }
      return instrument;
   }
}
