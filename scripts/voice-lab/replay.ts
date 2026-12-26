import { GatewayCode, VoiceOperations as op } from "../../packages/huginn-shared/src/index";
import { makePeer } from "./fixtures";
import { start } from "./sfu";

const { media, ws } = await start(42482);
let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
   const pass = JSON.stringify(actual) === JSON.stringify(expected);
   if (!pass) failures++;
   console.log(JSON.stringify({ name, actual, expected, pass }));
}

async function open(userId: string, channelId: string) {
   const peer = makePeer();
   await ws._internalOnOpen(peer as never);
   const id = peer.context.sessionId;
   const session = ws.getSession(id)!;
   const token = JSON.stringify({ userId, channelId, guildId: null });
   const send = (payload: unknown) => ws._internalOnMessage(peer as never, { json: () => payload } as never);
   return {
      peer,
      id,
      session,
      send,
      identify: () => send({ op: op.IDENTIFY, d: { token, channelId, guildId: null } }),
      resume: (sessionId: string, seq: number) => send({ op: op.RESUME, d: { token, sessionId, seq } }),
      transport: () => send({ op: op.DISPATCH, t: "create_transport", d: { channelId, direction: "send", nonce: crypto.randomUUID() } }),
   };
}

for (const concurrent of [false, true, true, true]) {
   const channel = crypto.randomUUID();
   const a = await open(crypto.randomUUID(), channel);
   const b = await open(crypto.randomUUID(), channel);
   if (concurrent) await Promise.all([a.identify(), b.identify()]);
   else {
      await a.identify();
      await b.identify();
   }

   await a.transport();
   await b.transport();
   check(
      "S1 concurrent=" + concurrent,
      {
         ready: [a, b].filter((p) => p.peer.messages.some((m) => m.t === "ready")).length,
         peers: media.routers.get(channel)?.peers.size,
         closed: [...a.peer.closes, ...b.peer.closes],
      },
      { ready: 2, peers: 2, closed: [] },
   );
}

for (const count of [0, 1, 19, 20, 21, 30]) {
   const user = crypto.randomUUID();
   const channel = crypto.randomUUID();
   const a = await open(user, channel);
   await a.identify();
   const last = a.session.sequence!;
   await ws._internalOnClose(a.peer as never, { code: 1006 });
   await Bun.sleep(1);
   for (let i = 0; i < count; i++)
      a.session.send({ op: op.DISPATCH, t: "peer_left", d: { userId: String(i), sessionId: String(i), producerIds: [], consumerIds: [] } }, true, true);

   const replacement = await open(user, channel);
   await replacement.resume(a.id, last);
   const replayed = replacement.peer.messages.filter((m) => m.t === "peer_left").length;

   if (count <= 20) {
      check(
         "A4 replay " + count,
         { replayed, closes: replacement.peer.closes, resumed: a.session.peer === replacement.peer },
         { replayed: count, closes: [], resumed: true },
      );
   } else {
      check(
         "A4 overflow " + count,
         {
            replayed,
            closes: replacement.peer.closes,
            previousPeerRetained: a.session.peer === a.peer,
            previousSessionStale: a.session.isStale,
         },
         { replayed: 0, closes: [GatewayCode.INVALID_SEQ], previousPeerRetained: true, previousSessionStale: true },
      );

      await ws._internalOnClose(replacement.peer as never, { code: GatewayCode.INVALID_SEQ });
      const fresh = await open(user, channel);
      await fresh.identify();
      check(
         "A4 fresh identify " + count,
         { ready: fresh.peer.messages.some((m) => m.t === "ready"), previousSessionRemoved: !ws.getSession(a.id) },
         { ready: true, previousSessionRemoved: true },
      );
   }
}

{
   const a = await open("ua", "broadcast");
   const b = await open("ub", "broadcast");
   const c = await open("uc", "broadcast");
   for (const p of [a, b, c]) await p.identify();
   await b.transport();
   await ws.deleteSession(c.id);
   const live = a.peer.messages.at(-1);
   const next = await open("ua", "broadcast");
   await next.resume(a.id, 0);
   const replay = next.peer.messages.find((m) => m.t === "peer_left");
   check("S2 replay sequence of shared peer_left", { event: replay?.s, resumed: next.peer.messages.at(-1)?.s }, { event: live.s, resumed: live.s + 1 });
}

process.exit(failures ? 1 : 0);
