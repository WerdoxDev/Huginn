import { prisma } from "@huginn/backend-shared/database";
import { snowflake, UserFlags, WorkerID } from "@huginnjs/shared";
import { parseArgs } from "node:util";

const { values } = parseArgs({
   options: {
      owner: { type: "string" },
      members: { type: "string", default: "2000" },
      online: { type: "string" },
      interval: { type: "string", default: "1000" },
      changes: { type: "string", default: "10" },
      "rename-every": { type: "string", default: "5" },
      "no-sync": { type: "boolean" },
      "allow-remote": { type: "boolean" },
      help: { type: "boolean" },
   },
});

if (values.help || !values.owner) {
   console.log(`bun run dev:members --owner USERNAME [--members 2000] [--online 1200]
   [--interval 1000] [--changes 10] [--rename-every 5] [--no-sync] [--allow-remote]
Starts the server with a persistent development guild. Interval is in milliseconds.
Use --interval 0 for a static list or --rename-every 0 to disable display name edits.`);
   process.exit(values.help ? 0 : 1);
}

function integer(name: string, value: string, min: number, max: number) {
   const n = Number(value);
   if (!Number.isSafeInteger(n) || n < min || n > max) throw new Error(`${name} must be an integer from ${min} to ${max}`);
   return n;
}

const count = integer("members", values.members, 1, 10000);
const online = integer("online", values.online ?? String(Math.round(count * 0.6)), 0, count);
const interval = integer("interval", values.interval, 0, 3600000);
const changes = integer("changes", values.changes, 0, 10000);
const renameEvery = integer("rename-every", values["rename-every"], 0, 1000000);

if (process.env.NODE_ENV === "production" || process.env.TEST) throw new Error("Development only");
const host = new URL(process.env.POSTGRESQL_URL!).hostname;
if (!["localhost", "127.0.0.1", "[::1]"].includes(host) && !values["allow-remote"]) {
   throw new Error(`Database host is ${host}. Only pass --allow-remote for a disposable development database.`);
}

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
   const missing = [];
   for (let i = 0; i < count; i++) {
      // The snowflake increment wraps after 4096 IDs in one millisecond.
      if (i && i % 2048 === 0) await Bun.sleep(1);

      const username = `demo_${guildId.toString(36)}_${i}`;
      const id = byName.get(username) ?? snowflake.generate(WorkerID.TESTING);
      ids.push(id);
      if (!byName.has(username)) missing.push({ id, username, email: username + domain, flags: UserFlags.NONE, displayName: displayName() });
   }

   await prisma.$transaction([
      prisma.user.createMany({ data: missing }),
      prisma.guildMember.createMany({ data: ids.map((userId) => ({ guildId, userId })), skipDuplicates: true }),
   ]);
   return { guildId: guildId.toString(), ids: ids.map(String) };
}

const { guildId, ids } = await prepareGuild(values.owner);
await import("#run");
const { gateway } = await import("#server");
const presence = gateway.presenceManager;
const statuses = ["online", "idle", "dnd"] as const;
const members = ids.map((id, index) => {
   const status = index < online ? randomIndex(statuses.length) : -1;
   presence.setUserPresence(
      id,
      {
         sessionId: snowflake.generateString(WorkerID.TESTING),
         getDefaultAttributes: () => ({}),
         *getSubscribedGuildIds() {
            yield guildId;
         },
      },
      { status: statuses[status] ?? "invisible" },
   );
   return { id, status };
});

// Keep online members in the first part of the array so swaps preserve the requested count.
function changePresence() {
   if (!online) return false;

   const index = randomIndex(online);
   const member = members[index];
   const swap = online < count && Math.random() < 0.25;
   if (swap) {
      const other = online + randomIndex(count - online);
      members[index] = members[other];
      members[other] = member;
      presence.updateUserPresence(member.id, { status: "invisible" });
   }

   const active = members[index];
   active.status = (active.status + 1 + randomIndex(statuses.length - 1)) % statuses.length;
   presence.updateUserPresence(active.id, { status: statuses[active.status] });
   return swap;
}

async function tick(batch: number) {
   let reorder = false;
   for (let i = 0; i < changes; i++) {
      if (changePresence()) reorder = true;
   }

   if (renameEvery && batch % renameEvery === 0) {
      const { id } = members[randomIndex(count)];
      const user = { id, displayName: displayName() };
      await prisma.user.update({ where: { id: BigInt(id) }, data: { displayName: user.displayName } });
      presence.updateUserPresence(id, { user });
      reorder = true;
   }

   // The gateway currently caches ordering until the last window is released.
   if (values["no-sync"] || (!reorder && (!changes || !online))) return;
   if (reorder) gateway.channelMemberListManager.removeGuild(guildId);

   await Promise.all([...gateway.sessions.values()].map((session) => session.memberListSubscriptions?.syncGuild(guildId)));
}

console.log(`Member list demo in guild ${guildId} with ${count} simulated members, ${online} online, interval ${interval} ms`);
for (let batch = 1; interval; batch++) {
   await Bun.sleep(interval);
   try {
      await tick(batch);
   } catch (error) {
      console.error("Member list demo update failed", error);
   }
}
