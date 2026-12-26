import { createSocket } from "node:dgram";

export type Profile = {
   name: string;
   delay?: number;
   jitter?: number;
   loss?: number;
   block?: "up" | "down" | "both";
   duration?: number;
   burst?: number;
   kbps?: number;
};

// Each source port gets its own upstream socket so the SFU still sees distinct ICE tuples.
export async function startProxy(port: number, initial: Profile) {
   const host = "127.0.0.1";
   let profile = initial;
   let seen = 0;
   let dropped = 0;
   let seed = 375;
   function random() {
      seed = (1664525 * seed + 1013904223) >>> 0;
      return seed / 2 ** 32;
   }

   const available = { up: 0, down: 0 };
   function deliver(direction: "up" | "down", bytes: number, fn: () => void) {
      seen++;
      const now = performance.now();
      if (profile.burst && now % 1000 < profile.burst) {
         dropped++;
         return;
      }
      let queued = 0;
      if (profile.kbps) {
         queued = Math.max(0, available[direction] - now);
         if (queued > 200) {
            dropped++;
            return;
         }
         available[direction] = now + queued + (bytes * 8) / profile.kbps;
      }
      if (profile.block === direction || profile.block === "both" || random() < (profile.loss ?? 0)) {
         dropped++;
         return;
      }

      const delay = queued + (profile.delay ?? 0) + (profile.jitter ?? 0) * (2 * random() - 1);
      if (delay > 0) setTimeout(fn, delay);
      else fn();
   }

   const udp = createSocket("udp4");
   const routes = new Map<number, typeof udp>();
   udp.on("message", (packet, remote) => {
      let route = routes.get(remote.port);
      if (!route) {
         route = createSocket("udp4");
         route.bind(0, host);
         routes.set(remote.port, route);
         route.on("message", (data) => deliver("down", data.length, () => udp.send(data, remote.port, host)));
      }
      deliver("up", packet.length, () => route!.send(packet, port, host));
   });
   await new Promise<void>((resolve) => udp.bind(0, host, resolve));
   const udpPort = udp.address().port;

   return {
      udpPort,
      switchProfile(next: Profile) {
         if (next.name === "change-port") {
            for (const route of routes.values()) route.close();
            routes.clear();
         }
         profile = next;
         seen = dropped = 0;
      },
      counters() {
         return { seen, dropped };
      },
   };
}

export function networkProfiles(mode: string, initial: Profile): Profile[] {
   const recover = { name: "restored", duration: 6000 };
   const matrix: Profile[] = [
      { name: "clean" },
      { name: "nearby", delay: 10, jitter: 2 },
      { name: "mobile", delay: 45, jitter: 20, loss: 0.01 },
      { name: "long-path", delay: 110, jitter: 30, loss: 0.03 },
      { name: "unstable", delay: 180, jitter: 110, loss: 0.08 },
      { name: "very-slow", delay: 400, jitter: 180, loss: 0.15 },
      { name: "extreme", delay: 850, jitter: 400, loss: 0.25 },
      recover,
      ...[0.01, 0.05, 0.1, 0.2, 0.4, 0.7, 0.95].map((loss) => ({ name: "loss", loss })),
      recover,
      ...[100, 300, 700].map((burst) => ({ name: "burst", burst })),
      ...[128, 64, 32, 12].map((kbps) => ({ name: "cap", kbps })),
      recover,
      ...(["up", "down", "both"] as const).flatMap((block) => [{ name: "cut", block, duration: 3500 }, recover]),
   ];
   const outages: Profile[] = [
      { name: "initial" },
      { name: "blackout", block: "both", duration: 18000 },
      recover,
      recover,
      { name: "blackout", block: "both", duration: 70000 },
      recover,
      recover,
      recover,
   ];
   const limited = { name: "limited", delay: 110, jitter: 35, loss: 0.03, kbps: 96, duration: 6000 };
   const constrained: Profile[] = [limited, limited, { name: "blackout", block: "both", duration: 70000 }, limited, limited, limited, limited, recover];
   const duplex: Profile[] = [
      { name: "initial" },
      ...(["up", "down", "both"] as const).flatMap((block) => [{ name: "cut", block, duration: 3500 }, recover]),
      { name: "unstable", delay: 150, jitter: 60, loss: 0.08, kbps: 96, duration: 12000 },
      recover,
      { name: "cut", block: "both", duration: 20000 },
      recover,
      recover,
   ];

   switch (mode) {
      case "matrix":
         return matrix;
      case "duplex":
         return duplex;
      case "constrained":
         return constrained;
      case "outages":
         return outages;
      case "handoff":
         return [{ name: "initial" }, { name: "change-port" }, recover, recover];
      case "combined":
         return [{ name: "initial" }, { name: "offline", block: "both", duration: 22000 }, recover, recover, recover];
      case "overflow":
      case "limit":
         return [{ name: "initial" }, { name: "resume", duration: 7500 }];
      case "check":
         return [{ name: "check" }];
      case "tcp":
      case "blocked":
      case "slow":
         return [initial, initial, initial, recover, recover];
      default:
         return [];
   }
}
