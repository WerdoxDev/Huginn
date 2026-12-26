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
      await first.update("a");
      await first.update(next);
      await Bun.sleep(delay + 5);
      check("G1 lookup " + delay + " ms then " + next, state(), next);
   }
}

fixture.context = normal;
{
   const { first, connect, state } = await setup();
   const second = await connect();
   await first.update("a");
   await second.update("b");
   check("G2 takeover", state(), "b");
   await first.update(null);
   check("G2 late leave from previous device", state(), "b");
}

{
   const { first, state } = await setup();
   const issue = fixture.issue;
   fixture.issue = async (kind, data) => {
      if (data.channelId === "a") await Bun.sleep(20);
      return issue(kind, data);
   };
   await first.update("a");
   await first.update("b");
   await Bun.sleep(30);

   const tokens = fixture.events.filter((e) => e.type === "voice_server_update").map((e) => JSON.parse(e.data.token).channelId);
   check("G3 state after delayed issuance", state(), "b");
   check("G3 channel of final token", tokens.at(-1), state());
   fixture.issue = issue;
}

{
   const { first, gateway, state } = await setup();
   fixture.context = async (...args) => {
      await Bun.sleep(20);
      return normal(...args);
   };
   await first.update("a");
   await gateway.deleteSession(first.session.sessionId);
   await Bun.sleep(30);
   check("G1 deleted session", state(), null);
   fixture.context = normal;
}

{
   const { first, gateway, state } = await setup();
   await first.update("a");
   await Bun.sleep(1);
   await gateway.deleteSession(first.session.sessionId);
   check("G4 ordinary cleanup", state(), null);
   check("G4 expiry entries for deleted sessions", gateway.voiceTokenExpiresAt.size, 0);
}

{
   const { first, gateway, state } = await setup();
   const manager = gateway.voiceManager;
   const write = fixture.write;
   let release!: () => void;
   const blocked = new Promise<void>((resolve) => (release = resolve));
   fixture.write = async (...args) => {
      await blocked;
      return write(...args);
   };
   manager.addCall("a", "m1", "1", []);
   await first.update("a");
   await first.update(null);
   check("G5 call still visible after call_delete", manager.getCallStates(["a"]).length, 0);
   await first.update("a");
   if (!manager.getCallStates(["a"]).length) manager.addCall("a", "m2", "1", []);
   release();
   await Bun.sleep(5);

   check("G5 rejoined participant", state(), "a");
   check("G5 active call after rapid redial", manager.getCallStates(["a"]).length, 1);
   fixture.write = write;
}

process.exitCode = failures ? 1 : 0;
