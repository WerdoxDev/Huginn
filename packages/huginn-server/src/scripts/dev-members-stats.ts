import { createHistogram } from "node:perf_hooks";

function queryHistogram() {
   return createHistogram({ highest: 3600000001, figures: 2 });
}

function querySummary(histogram: ReturnType<typeof queryHistogram>) {
   if (!histogram.count) return ["0", "-", "-", "-"];

   // Store microseconds plus one because histograms cannot record zero.
   const ms = (value: number) => ((value - 1) / 1000).toFixed(2);
   return [String(histogram.count), ms(histogram.mean), ms(Math.min(histogram.max, histogram.percentile(95))), ms(histogram.max)];
}

function resource(label: string, unit: string) {
   const history: number[] = [];
   let peak = 0;

   return (value: number) => {
      history.push(value);
      if (history.length > 60) history.shift();
      peak = Math.max(peak, value);

      const floor = Math.min(...history);
      const scale = Math.max(...history) - floor;
      const chart = history.map((sample) => "▁▂▃▄▅▆▇█"[scale ? Math.round((7 * (sample - floor)) / scale) : 0]).join("");
      const format = (n: number) => (n.toFixed(1) + unit).padStart(12);
      const width = Math.max(0, (process.stdout.columns || 100) - 40);
      return label.padEnd(12) + format(value) + format(peak) + "   " + chart.slice(-width);
   };
}

function uptime() {
   const seconds = Math.floor(process.uptime());
   return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

// Reserve the top rows for stats so regular server logs scroll underneath.
function terminal() {
   const output = process.stdout;
   let reserved = false;

   function reset() {
      if (reserved) output.write("\x1b[r\x1b[999;1H\n");
      reserved = false;
   }

   if (output.isTTY) {
      process.on("exit", reset);
      process.once("SIGINT", () => process.exit(130));
      process.once("SIGTERM", () => process.exit(143));
      output.on("resize", reset);
   }

   return (lines: string[]) => {
      if (!output.isTTY || output.rows < lines.length + 3 || output.columns < 55) {
         console.log(lines.join("\n"));
         return;
      }

      if (!reserved) {
         reserved = true;
         output.write(`${"\n".repeat(output.rows)}\x1b[${lines.length + 1};${output.rows}r\x1b[${lines.length + 1};1H`);
      }

      const rows = lines.map((line, i) => `\x1b[${i + 1};1H\x1b[2K${line.slice(0, output.columns - 1)}`);
      output.write("\x1b7" + rows.join("") + "\x1b8");
   };
}

export function startStats(options: { count: number; maxOnline: number; getOnline: () => number; interval: number; changes: number }) {
   const render = terminal();
   const cpu = resource("CPU", "%");
   const rss = resource("RSS", " MiB");
   const heap = resource("JS heap", " MiB");
   const external = resource("External", " MiB");
   const mib = 1024 * 1024;

   const lifetime = queryHistogram();
   const minute = queryHistogram();
   const recent: { time: number; queries: ReturnType<typeof queryHistogram> }[] = [];
   let queries = queryHistogram();
   let lastTime = performance.now();
   let lastCpu = process.cpuUsage();
   let tick: number | undefined;

   const simulation = options.interval ? `${options.changes} changes every ${options.interval} ms` : "static";
   setInterval(() => {
      const now = performance.now();
      const elapsed = now - lastTime;
      const usage = process.cpuUsage();
      const cpuMs = (usage.user - lastCpu.user + usage.system - lastCpu.system) / 1000;
      lastCpu = usage;
      lastTime = now;

      lifetime.add(queries);
      recent.push({ time: now, queries });
      let expired;
      while (recent.length && recent[0].time <= now - 60000) expired = recent.shift();
      minute.reset();
      for (const sample of recent) minute.add(sample.queries);

      const windows = [queries, minute, lifetime].map(querySummary);
      const database = ["Queries", "Avg ms", "P95 ms", "Max ms"].map((label, i) => label.padEnd(12) + windows.map((w) => w[i].padStart(13)).join(""));
      queries = expired?.queries ?? queryHistogram();
      queries.reset();

      const memory = process.memoryUsage();
      const delay = Math.max(0, elapsed - 1000);
      render([
         `MEMBER LIST DEMO    Uptime ${uptime()}`,
         `${options.count} members   ${options.getOnline()}/${options.maxOnline} online   ${simulation}`,
         "",
         "RESOURCE         CURRENT        PEAK   HISTORY (60s)",
         cpu((cpuMs / elapsed) * 100),
         rss(memory.rss / mib),
         heap(memory.heapUsed / mib),
         external(memory.external / mib),
         "",
         "PRISMA            LAST 1s     LAST 60s     LIFETIME",
         ...database,
         "",
         `Last tick ${tick === undefined ? "-" : tick.toFixed(2) + " ms"}    Timer lag ${delay.toFixed(2)} ms`,
         "─".repeat(99),
      ]);
   }, 1000).unref();

   return {
      recordQuery(duration: number) {
         queries.record(Math.round(duration * 1000) + 1);
      },
      recordTick(duration: number) {
         tick = duration;
      },
   };
}
