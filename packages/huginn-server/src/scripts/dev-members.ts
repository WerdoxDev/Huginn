import { ActivityType, snowflake, UserFlags, WorkerID } from "@huginnjs/shared";
import { parseArgs } from "node:util";

const { values } = parseArgs({
   options: {
      owner: { type: "string" },
      members: { type: "string", default: "2000" },
      online: { type: "string" },
      interval: { type: "string", default: "1000" },
      changes: { type: "string", default: "10" },
      "color-every": { type: "string", default: "5" },
      "no-sync": { type: "boolean" }, // Accepted for older invocations.
      "allow-remote": { type: "boolean" },
      stats: { type: "boolean" },
      help: { type: "boolean" },
   },
});

if (values.help || !values.owner) {
   console.log(`bun run dev:members --owner USERNAME [--members 2000] [--online 1200]
   [--interval 1000] [--changes 10] [--color-every 5] [--allow-remote] [--stats]
Starts the server with a persistent development guild. Interval is in milliseconds.
--online sets both the initial and maximum number of online simulated members.
Use --interval 0 for a static list or --color-every 0 to disable profile color edits.
Use --stats to display live process and Prisma query statistics in the terminal.`);
   process.exit(values.help ? 0 : 1);
}

function integer(name: string, value: string, min: number, max: number) {
   const n = Number(value);
   if (!Number.isSafeInteger(n) || n < min || n > max) throw new Error(`${name} must be an integer from ${min} to ${max}`);
   return n;
}

const count = integer("members", values.members, 1, 1000000);
const maxOnline = integer("online", values.online ?? String(Math.round(count * 0.6)), 0, count);
const interval = integer("interval", values.interval, 0, 3600000);
const changes = integer("changes", values.changes, 0, 10000);
const colorEvery = integer("color-every", values["color-every"], 0, 1000000);

if (process.env.NODE_ENV === "production" || process.env.TEST) throw new Error("Development only");
const host = new URL(process.env.POSTGRESQL_URL!).hostname;
if (!["localhost", "127.0.0.1", "[::1]"].includes(host) && !values["allow-remote"]) {
   throw new Error(`Database host is ${host}. Only pass --allow-remote for a disposable development database.`);
}

// Prisma configures query events when the shared client is constructed.
if (values.stats) process.env.HUGINN_DEV_QUERY_STATS = "1";
const { prisma, prismaBase } = await import("@huginn/backend-shared/database");

let online = maxOnline;
const stats = values.stats ? (await import("./dev-members-stats")).startStats({ count, maxOnline, getOnline: () => online, interval, changes }) : undefined;
if (stats) prismaBase.$on("query", (event) => stats.recordQuery(event.duration));

function randomIndex(length: number) {
   return Math.floor(Math.random() * length);
}

const names = "Alex Blair Casey Drew Eli Fran Gray Harper Ira Jules Kai Lee Morgan Noor Ola Parker Quinn Remy Sam Taylor Uma Val Winter Xavi Yuki Zara".split(
   " ",
);

function displayName() {
   return `${names[randomIndex(names.length)]} ${randomIndex(10000)}`;
}

async function prepareGuild(username: string) {
   const owner = await prisma.user.findUniqueOrThrow({ where: { username }, select: { id: true } });
   const name = `Member list demo (${count})`;
   const existing = await prisma.guild.findFirst({ where: { ownerId: owner.id, name }, select: { id: true } });
   const guildId = existing?.id ?? BigInt((await prisma.guild.createGuild(owner.id.toString(), name)).id);
   const domain = `@${guildId}.members.invalid`;

   // Only simulate passwordless fixture accounts belonging to this guild.
   const users = await prisma.user.findMany({
      where: { email: { endsWith: domain }, password: null },
      select: { id: true, username: true },
   });
   const byName = new Map(users.map((user) => [user.username, user.id]));
   const ids: bigint[] = [];

   // Bound each transaction so large demos can resume after the last committed batch.
   const batchSize = 2048;
   for (let start = 0; start < count; start += batchSize) {
      // The snowflake increment wraps after 4096 IDs in one millisecond.
      if (start) await Bun.sleep(1);

      const missing = [];
      const memberships = [];
      const end = Math.min(start + batchSize, count);
      for (let i = start; i < end; i++) {
         const username = `demo_${guildId.toString(36)}_${i}`;
         const id = byName.get(username) ?? snowflake.generate(WorkerID.TESTING);
         if (!byName.has(username)) missing.push({ id, username, email: username + domain, flags: UserFlags.NONE, displayName: displayName() });

         ids.push(id);
         memberships.push({ guildId, userId: id });
      }

      await prisma.$transaction([
         prisma.user.createMany({ data: missing }),
         prisma.guildMember.createMany({ data: memberships, skipDuplicates: true }),
      ]);
   }

   return { guildId: guildId.toString(), ids: ids.map(String) };
}

const { guildId, ids } = await prepareGuild(values.owner);
await import("#run");
const { gateway } = await import("#server");
const presence = gateway.presenceManager;
const statuses = ["online", "idle", "dnd"] as const;
const activities = [
   { name: "Meadow Cartographer", type: ActivityType.PLAYING },
   { name: "Orbit Workshop", type: ActivityType.PLAYING },
   { name: "Evening Sketches", type: ActivityType.LISTENING },
   { name: "Quiet Signal", type: ActivityType.LISTENING },
];

const members = ids.map((id, index) => {
   const status = index < online ? randomIndex(statuses.length) : -1;
   const session = {
      sessionId: snowflake.generateString(WorkerID.TESTING),
      getDefaultAttributes: () => ({}),
      *getSubscribedGuildIds() {
         yield guildId;
      },
   };

   presence.setUserPresence(id, session, { status: statuses[status] ?? "invisible" });
   return { id, session, status };
});

// The first `online` members are visible. Move one member across that boundary per transition.
function changePresence() {
   if (!maxOnline) return;

   const transition = online === 0 || Math.random() < 0.25;
   const goingOnline = transition && online < maxOnline && (online === 0 || Math.random() < 0.5);
   const index = goingOnline ? online + randomIndex(count - online) : randomIndex(online);
   const active = members[index];

   if (transition) {
      const boundary = goingOnline ? online : online - 1;
      members[index] = members[boundary];
      members[boundary] = active;
      online += goingOnline ? 1 : -1;

      if (!goingOnline) {
         active.status = -1;
         presence.updateUserPresence(active.id, { session: active.session, status: "invisible", activities: [] });
         return;
      }
   }

   active.status = goingOnline ? randomIndex(statuses.length) : (active.status + 1 + randomIndex(statuses.length - 1)) % statuses.length;
   const activity = activities[randomIndex(activities.length + 1)];
   const now = Date.now();

   presence.updateUserPresence(active.id, {
      session: active.session,
      status: statuses[active.status],
      activities: activity ? [{ ...activity, createdAt: now, startedAt: now }] : [],
   });
}

function randomColor() {
   return `#${randomIndex(0x1000000).toString(16).padStart(6, "0")}`;
}

async function tick(batch: number) {
   for (let i = 0; i < changes; i++) changePresence();

   if (colorEvery && batch % colorEvery === 0) {
      const { id } = members[randomIndex(count)];
      const user = await prisma.user.edit(
         id,
         { accentColor: randomColor(), bannerColor: randomColor() },
         { select: { id: true, accentColor: true, bannerColor: true } },
      );

      presence.updateUserPresence(id, { user });
   }
}

console.log(`Member list demo in guild ${guildId} with ${count} simulated members, up to ${maxOnline} online, interval ${interval} ms`);
for (let batch = 1; interval; batch++) {
   await Bun.sleep(interval);
   const start = performance.now();
   try {
      await tick(batch);
   } catch (error) {
      console.error("Member list demo update failed", error);
   } finally {
      stats?.recordTick(performance.now() - start);
   }
}
