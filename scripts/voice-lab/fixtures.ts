import { mock } from "bun:test";

import { ChannelType } from "../../packages/huginn-shared/src/index";

export const fixture = {
   dispatch: (_topic: string, _type: string, _data: unknown) => {},
   events: [] as { topic: string; type: string; data: any }[],
   authSession: async () => ({ id: 1n }),
   context: async (_user: string, _channel: string) => ({ kind: "direct", type: ChannelType.DM }),
   write: async (id: string, update: unknown) => ({ id, update }),
   issue: async (_kind: string, data: any) => JSON.stringify(data),
};

const db = {
   prisma: {
      authSession: { findFirst: () => fixture.authSession() },
      user: { getById: async (id: string) => ({ id }) },
      message: { updateMessage: (...args: Parameters<typeof fixture.write>) => fixture.write(...args) },
   },
   selectPrivateUser: {},
   selectAllMessage: {},
   selectRelationshipUser: {},
   selectGuildMember: {},
   isValidId: () => true,
};
const backend = "../../packages/huginn-backend-shared/src";
const server = "../../packages/huginn-server/src";
const stub = (path: string, exports: object) => mock.module(import.meta.resolve(path), () => exports);
stub(backend + "/database/index.ts", db);
stub(backend + "/database/common.ts", db);
stub(backend + "/logger.ts", { logger: { info() {}, error() {} } });

const { CommonWebsocket } = await import("../../packages/huginn-backend-shared/src/websocket/common-websocket");
const { CommonClientSession } = await import("../../packages/huginn-backend-shared/src/websocket/common-client-session");
stub(backend + "/index.ts", {
   CommonWebsocket,
   CommonClientSession,
   verifyToken: async (_kind: string, token: string) => ({ valid: true, payload: JSON.parse(token) }),
   createToken: (...args: Parameters<typeof fixture.issue>) => fixture.issue(...args),
   DBErrorType: {},
   isDBError: () => false,
});
stub(server + "/utils/gateway-utils.ts", {
   dispatchToTopic: (topic: string, type: string, data: unknown) => {
      fixture.events.push({ topic, type, data: structuredClone(data) });
      fixture.dispatch(topic, type, data);
   },
});
stub(server + "/utils/permissions.ts", {
   loadChannelContext: (...args: Parameters<typeof fixture.context>) => fixture.context(...args),
   loadGuildContext() {},
   getVisibleChannels() {},
});
stub(server + "/utils/helpers.ts", { filterMessage: async (x: unknown) => x, filterGuild() {}, filterGuildMember() {}, filterGuildChannel() {} });
stub(server + "/utils/search.ts", { escapeLikePattern() {} });
stub(server + "/loggers.ts", { voiceLogger: { info() {}, error() {} } });
stub(server + "/gateway/gateway-ready.ts", { createReadyData() {}, createReadySupplementalData() {} });
stub(server + "/gateway/presence-manager.ts", {
   PresenceManager: class {
      removeUserPresence() {}
   },
});
stub(server + "/gateway/channel-member-list-manager.ts", { ChannelMemberListManager: class {} });
stub(server + "/gateway/channel-member-list-subscriptions.ts", {
   ChannelMemberListSubscriptions: class {
      clear() {}
      suspend() {}
   },
});

export function makePeer() {
   const messages: any[] = [];
   const closes: number[] = [];
   const topics = new Set<string>();
   return {
      id: crypto.randomUUID(),
      context: {} as Record<string, any>,
      topics,
      messages,
      closes,
      subscribe: (topic: string) => topics.add(topic),
      unsubscribe: (topic: string) => topics.delete(topic),
      send: (msg: string) => messages.push(JSON.parse(msg)),
      close: (code: number) => {
         closes.push(code);
      },
   };
}
