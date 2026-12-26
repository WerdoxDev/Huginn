import { GatewayOperations } from "../../packages/huginn-shared/src/index";
import { fixture, makePeer } from "./fixtures";

const { ServerGateway } = await import("../../packages/huginn-server/src/gateway/server-gateway");

async function setup() {
   fixture.events.length = 0;
   const gateway = new ServerGateway();
   async function connect() {
      const peer = makePeer();
      await gateway._internalOnOpen(peer as never);
      const session = gateway.getSession(peer.context.sessionId)!;
      session.user = { id: "1" } as never;
      session.properties = {} as never;
      session.authSessionId = "1";
      session.stopHeartbeatTimeout();
      peer.subscribe("a");
      peer.subscribe("b");

      return {
         session,
         peer,
         update: (channelId: string | null, muted = false) =>
            gateway._internalOnMessage(
               peer as never,
               {
                  json: () => ({
                     op: GatewayOperations.VOICE_STATE_UPDATE,
                     d: {
                        channelId,
                        guildId: null,
                        isAudioMuted: muted,
                        isAudioDeafened: false,
                        isCameraOn: false,
                        isCameraInverted: false,
                        isScreenSharing: false,
                        isAudioStreaming: false,
                     },
                  }),
               } as never,
            ),
      };
   }

   const first = await connect();
   return { gateway, connect, first, state: () => gateway.voiceManager.getVoiceState("1")?.channelId ?? null };
}

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
   const pass = JSON.stringify(actual) === JSON.stringify(expected);
   if (!pass) failures++;
   console.log(JSON.stringify({ name, actual, expected, pass }));
}

const normal = fixture.context;
for (const delay of [0, 10, 100, 400]) {
   for (const next of [null, "b"]) {
      const { first, state } = await setup();
      fixture.context = async (user, channel) => {
         if (channel === "a" && delay) await Bun.sleep(delay);
         return normal(user, channel);
      };
      await Promise.all([first.update("a"), first.update(next)]);
      check("G1 lookup " + delay + " ms then " + next, state(), next);
   }
}

fixture.context = normal;
{
   const { first, connect, state, gateway } = await setup();
   const second = await connect();
   await first.update("a");
   await second.update("b");
   check("G2 takeover", state(), "b");
   check("G4 takeover removes previous expiry", gateway.voiceTokenExpiresAt.has(first.session.sessionId), false);
   await first.update(null);
   check("G2 late leave from previous device", state(), "b");

   await second.update("b", true);
   const tokens = fixture.events.filter((event) => event.type === "voice_server_update" && event.topic === second.session.sessionId);
   check("G3 mute reuses the owner's token", tokens.length, 1);
   check("G2 owner can still mute", gateway.voiceManager.getVoiceState("1")?.isAudioMuted, true);

   await second.update(null);
   check("G4 owner leave clears expiry", gateway.voiceTokenExpiresAt.size, 0);
}

{
   const { first, state } = await setup();
   const issue = fixture.issue;
   fixture.issue = async (kind, data) => {
      if (data.channelId === "a") await Bun.sleep(20);
      return issue(kind, data);
   };
   await Promise.all([first.update("a"), first.update("b")]);

   const tokens = fixture.events.filter((e) => e.type === "voice_server_update").map((e) => JSON.parse(e.data.token).channelId);
   check("G3 state after delayed issuance", state(), "b");
   check("G3 tokens follow the session queue", tokens, ["a", "b"]);
   fixture.issue = issue;
}

function pauseOperation() {
   const started = Promise.withResolvers<void>();
   const release = Promise.withResolvers<void>();
   return {
      started: started.promise,
      release: release.resolve,
      wait() {
         started.resolve();
         return release.promise;
      },
   };
}

{
   const { first, connect, state } = await setup();
   const second = await connect();
   const authSession = fixture.authSession;
   const auth = pauseOperation();
   fixture.authSession = async () => {
      fixture.authSession = authSession;
      await auth.wait();
      return authSession();
   };

   const pending = first.update("a");
   await auth.started;
   await second.update("b");
   auth.release();
   await pending;

   check("G1 delayed authentication cannot reverse a takeover", state(), "b");
}

for (const { action, expected } of [
   { action: "delete", expected: null },
   { action: "takeover", expected: "b" },
   { action: "rejected join", expected: "a" },
   { action: "unowned leave", expected: "a" },
   { action: "takeover then leave", expected: null },
]) {
   const { first, connect, gateway, state } = await setup();
   const second = await connect();
   const lookup = pauseOperation();
   fixture.context = async (user, channel) => {
      if (channel === "a") await lookup.wait();
      return normal(user, channel);
   };

   const pending = first.update("a");
   await lookup.started;
   if (action === "delete") await gateway.deleteSession(first.session.sessionId);
   else if (action === "rejected join") await second.update("unsubscribed");
   else if (action === "unowned leave") await second.update(null);
   else {
      await second.update("b");
      if (action === "takeover then leave") await second.update(null);
   }

   lookup.release();
   await pending;
   fixture.context = normal;

   check("G1 pending lookup during " + action, state(), expected);
   const sent = fixture.events.some((event) => event.type === "voice_server_update" && event.topic === first.session.sessionId);
   check("G1 token after lookup during " + action, sent, expected === "a");
}

for (const action of ["delete", "takeover", "same-channel takeover"]) {
   const { first, connect, gateway } = await setup();
   const second = await connect();
   const issue = fixture.issue;
   const issuance = pauseOperation();
   fixture.issue = async (kind, data) => {
      fixture.issue = issue;
      await issuance.wait();
      return issue(kind, data);
   };

   const pending = first.update("a");
   await issuance.started;
   if (action === "delete") await gateway.deleteSession(first.session.sessionId);
   else await second.update(action === "takeover" ? "b" : "a");

   issuance.release();
   await pending;

   const recipients = fixture.events.filter((event) => event.type === "voice_server_update").map((event) => event.topic);
   check("G3 token recipients after " + action, recipients, action === "delete" ? [] : [second.session.sessionId]);
   check("G4 stale expiry after " + action, gateway.voiceTokenExpiresAt.has(first.session.sessionId), false);
}

{
   const { first, gateway, state } = await setup();
   await first.update("a");
   await gateway.deleteSession(first.session.sessionId);
   check("G4 ordinary cleanup", state(), null);
   check("G4 expiry entries for deleted sessions", gateway.voiceTokenExpiresAt.size, 0);
}

{
   const { first, gateway, state } = await setup();
   const manager = gateway.voiceManager;
   const write = fixture.write;
   const history = pauseOperation();
   fixture.write = async (...args) => {
      await history.wait();
      return write(...args);
   };

   manager.addCall("a", "m1", "2", []);
   await first.update("a");
   await first.update(null);
   check("G5 call still visible after call_delete", manager.getCallStates(["a"]).length, 0);
   await first.update("a");
   if (!manager.getCallStates(["a"]).length) manager.addCall("a", "m2", "1", []);
   history.release();
   await Bun.sleep(0);
   fixture.write = write;

   check("G5 rejoined participant", state(), "a");
   check("G5 active call after rapid redial", manager.getCallStates(["a"])[0]?.messageId, "m2");

   await first.update(null);
   await Bun.sleep(0);
   const calls = fixture.events.filter((event) => event.type === "message_update").map(({ data }) => [data.id, data.update.call.participants]);
   check("G5 participants by call", calls, [
      ["m1", ["2", "1"]],
      ["m2", ["1"]],
   ]);
}

process.exitCode = failures ? 1 : 0;
