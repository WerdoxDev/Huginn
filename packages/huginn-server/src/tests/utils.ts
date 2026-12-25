import { prisma } from "@huginn/backend-shared/database";
import {
   type APIUser,
   type ChannelType,
   type GatewayWebsocketEvents,
   type GatewayIdentify,
   type GatewayIdentifyProperties,
   type GatewayOperationTypes,
   GatewayOperations,
   type GatewayPayload,
   type GatewayReadyData,
   MessageType,
   RelationshipType,
   type Snowflake,
   WorkerID,
   isOpcode,
   snowflake,
   omitArray,
} from "@huginnjs/shared";

import { gateway } from "#server";
import { env } from "#setup";
import { createAuthSession } from "#utils/auth-session";

export const isCDNRunning = await checkCDNRunning();
export type TestUser = Omit<APIUser, "id"> & {
   id: bigint;
   accessToken: string;
   refreshToken: string;
};

const connectedWebsockets: WebSocket[] = [];
const currentIndexes = { users: 0, channels: 0, relationships: 0, messages: 0 };

const removeUsersQueue: bigint[] = [];
const removeChannelsQueue: bigint[] = [];

export async function handle<P extends Promise<any>>(promise: P) {
   const result = await promise;
   if (result.error) {
      throw result.error.value.message;
   }

   return result as Awaited<P>;
}

export async function getWebSocket() {
   const ws = new WebSocket(`ws://${env.SERVER_HOST}:${env.SERVER_PORT}/gateway`);
   connectedWebsockets.push(ws);
   return ws;
}

export function wsSend(ws: WebSocket, data: unknown) {
   if (typeof data === "object") {
      ws.send(JSON.stringify(data));
   } else if (typeof data === "string") {
      ws.send(data);
   }
}

export function waitForDispatch<Event extends keyof GatewayWebsocketEvents>(
   ws: WebSocket,
   eventType: Event,
   matches: (data: GatewayWebsocketEvents[Event]) => boolean = () => true,
): Promise<GatewayWebsocketEvents[Event]> {
   return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
         cleanup();
         reject(new Error(`Timed out waiting for ${eventType}`));
      }, 3000);

      function cleanup() {
         clearTimeout(timeout);
         ws.removeEventListener("message", onMessage);
         ws.removeEventListener("close", onClose);
      }

      function onMessage(event: MessageEvent) {
         const data = JSON.parse(event.data);
         if (testIsDispatch(data, eventType)) {
            const payload = data.d as GatewayWebsocketEvents[Event];
            if (matches(payload)) {
               cleanup();
               resolve(payload);
            }
         }
      }

      function onClose() {
         cleanup();
         reject(new Error(`WebSocket closed while waiting for ${eventType}`));
      }

      ws.addEventListener("message", onMessage);
      ws.addEventListener("close", onClose);
   });
}

export async function getReadyWebSocket(user?: TestUser, properties?: Partial<GatewayIdentifyProperties>) {
   let finalUser = user;
   if (!finalUser) {
      finalUser = (await createTestUsers(1))[0];
   }

   const { ws, sessionId } = await getIdentifiedWebSocket(finalUser, properties);

   const startup = await new Promise<{
      readyData: GatewayReadyData;
      supplemental: GatewayWebsocketEvents["ready_supplemental"];
      sequence: number;
   }>((resolve, reject) => {
      let readyData: GatewayReadyData | undefined;
      ws.onmessage = (event) => {
         const data = JSON.parse(event.data);
         if (testIsDispatch(data, "ready")) {
            readyData = data.d;
         } else if (testIsDispatch(data, "ready_supplemental")) {
            if (!readyData || data.s === undefined) {
               reject(new Error("Expected READY followed by a sequenced READY_SUPPLEMENTAL"));
               return;
            }

            ws.onmessage = null;
            ws.onclose = null;
            resolve({ readyData, supplemental: data.d, sequence: data.s });
         }
      };

      ws.onclose = ({ code }) => reject(code);
   });

   return { ws, ...startup, user: finalUser, sessionId };
}

export async function getIdentifiedWebSocket(user?: TestUser, properties?: Partial<GatewayIdentifyProperties>) {
   let finalUser = user;
   if (!finalUser) {
      finalUser = (await createTestUsers(1))[0];
   }

   const ws = await getWebSocket();

   const identifyData: GatewayIdentify = {
      op: GatewayOperations.IDENTIFY,
      d: {
         token: finalUser.accessToken,
         intents: 0,
         properties: { os: "test", library: "test", device: "test", client: "Huginn Web", ...properties },
      },
   };

   const sessionId = await new Promise<string>((resolve, reject) => {
      ws.onmessage = (event) => {
         const data = JSON.parse(event.data);
         if (testIsOpcode(data, GatewayOperations.HELLO)) {
            wsSend(ws, identifyData);
            resolve(data.d.sessionId);
         }
      };

      ws.onclose = ({ code }) => {
         reject(code);
      };
   });

   return { ws, sessionId };
}

export function testIsOpcode<O extends keyof GatewayOperationTypes>(data: unknown, opcode: O): data is GatewayOperationTypes[O] {
   let parsedData = data;
   if (typeof data === "string") {
      parsedData = JSON.parse(data);
   }

   if (isOpcode(parsedData, opcode)) {
      return true;
   }

   return false;
}

export function testIsDispatch<Event extends keyof GatewayWebsocketEvents>(data: unknown, eventType: Event): data is GatewayPayload<Event> {
   if (testIsOpcode(data, GatewayOperations.DISPATCH)) {
      let parsedData = data as GatewayPayload<Event>;
      if (typeof data === "string") {
         parsedData = JSON.parse(data as unknown as string);
      }

      if (parsedData.t === eventType) {
         return true;
      }
   }

   return false;
}

export function authHeader(token: string) {
   return { Authorization: `Bearer ${token}` };
}

export function authHeader2(token: string) {
   return { headers: { Authorization: `Bearer ${token}` } };
}

export async function resolveAll(...promises: Promise<unknown>[]) {
   const results = (await Promise.allSettled(promises)).map((x) => (x.status === "rejected" ? (x?.reason?.message as string) : x.value));
   return results;
}

export async function checkCDNRunning() {
   try {
      const url = env.CDN_LOCAL_URL;
      if (!url) return false;

      const result = await fetch(url);
      return result.ok;
      // oxlint-disable-next-line no-unused-vars
   } catch (e) {
      return false;
   }
}

export const timeSpent = {
   createUsers: 0,
   deleteUsers: 0,
   createRelationships: 0,
   createChannels: 0,
   deleteChannels: 0,
   createMessages: 0,
   createMessagePins: 0,
   deleteMessages: 0,
   deleteReadStates: 0,
};

export async function createTestUsers(amount: number) {
   const t0 = performance.now();

   const users: any[] = [];
   for (let i = 0; i < amount; i++) {
      const index = currentIndexes.users + i;
      users.push({
         id: snowflake.generate(WorkerID.TESTING),
         username: `test${index}`,
         displayName: `test${index}`,
         email: `test${index}@gmail.com`,
         password: await Bun.password.hash(`test${index}`),
         originalPassword: `test${index}`,
         flags: 0,
         emailVerifiedAt: new Date(),
      });
   }

   currentIndexes.users += amount;

   const createdUsers = await prisma.user.createManyAndReturn({ data: omitArray(users, ["originalPassword"]) as any[] });

   const t1 = performance.now();
   timeSpent.createUsers += t1 - t0;

   await new Promise((r) => setImmediate(r));

   return await Promise.all(
      createdUsers.map(async (x) => {
         const { token: accessToken, refreshToken } = await createAuthSession(x.id.toString(), "password", undefined, "Huginn test client");

         removeUserLater(x);

         const password = (users as any[]).find((u) => u.id === x.id).originalPassword;

         return { ...x, accessToken, refreshToken, password } as TestUser;
      }),
   );
}

export async function createTestRelationships(userId: bigint, user2Id: bigint, friendType?: boolean) {
   const t0 = performance.now();
   const relationship = prisma.relationship.create({
      data: {
         id: snowflake.generate(WorkerID.TESTING),
         type: friendType ? RelationshipType.FRIEND : RelationshipType.PENDING_OUTGOING,
         ownerId: userId,
         userId: user2Id,
         nickname: "",
         since: friendType ? new Date() : null,
      },
   });

   const relationship2 = prisma.relationship.create({
      data: {
         id: snowflake.generate(WorkerID.TESTING),
         type: friendType ? RelationshipType.FRIEND : RelationshipType.PENDING_INCOMING,
         ownerId: user2Id,
         userId: userId,
         nickname: "",
         since: friendType ? new Date() : null,
      },
   });

   const [userRelationship, user2Relationship] = await prisma.$transaction([relationship, relationship2]);
   gateway.subscribeSessionsToTopic(userId.toString(), `${user2Id}_presence`);
   gateway.subscribeSessionsToTopic(user2Id.toString(), `${userId}_presence`);

   const t1 = performance.now();
   timeSpent.createRelationships += t1 - t0;

   await new Promise((r) => setImmediate(r));

   return [userRelationship, user2Relationship];
}

export async function createTestChannel(ownerId: bigint | undefined, type: ChannelType, ...recipients: bigint[]) {
   const t0 = performance.now();
   const recipientsConnect = recipients.map((x) => ({ id: x }));

   const channel = await prisma.channel
      .create({
         data: {
            id: snowflake.generate(WorkerID.TESTING),
            type,
            recipients: { connect: recipientsConnect },
            ownerId,
            lastMessageId: null,
            icon: null,
            name: null,
         },
         include: { recipients: true },
      })
      .then(removeChannelLater);

   await prisma.readState.createMany({
      data: recipients.map((x) => ({ userId: x, channelId: channel.id })),
   });

   for (const recipient of recipients) {
      gateway.subscribeSessionsToTopic(recipient.toString(), channel.id.toString());
   }

   const t1 = performance.now();
   timeSpent.createChannels += t1 - t0;

   await new Promise((r) => setImmediate(r));

   return channel;
}

export async function createTestMessages(channelId: bigint, authorId: bigint, amount: number) {
   const t0 = performance.now();

   const messages = [];
   for (let i = 0; i < amount; i++) {
      messages.push({
         id: snowflake.generate(WorkerID.TESTING),
         content: `test${i}`,
         channelId,
         authorId,
         type: MessageType.DEFAULT,
         timestamp: new Date(),
         pinned: false,
         flags: 0,
         mentionEveryone: false,
         mentionOwner: false,
      });
   }

   const createdMessages = await prisma.message.createManyAndReturn({
      data: messages,
   });

   const t1 = performance.now();
   timeSpent.createMessages += t1 - t0;

   await new Promise((r) => setImmediate(r));

   return createdMessages;
}

export async function createTestMessagePin(channelId: bigint, messageId: bigint, pinnedById: bigint) {
   const t0 = performance.now();

   const createdPin = await prisma.messagePin.createPin({
      channelId: channelId.toString(),
      messageId: messageId.toString(),
      pinnedById: pinnedById.toString(),
      pinnedAt: new Date(),
   });

   const t1 = performance.now();
   timeSpent.createMessagePins += t1 - t0;

   await new Promise((r) => setImmediate(r));

   return createdPin;
}

export function removeUserLater<T>(user: T) {
   if (user && typeof user === "object" && "id" in user) {
      removeUsersQueue.push(BigInt(user.id as string));
   }

   return user as T;
}

export function removeChannelLater<T>(channel: T) {
   if (channel && typeof channel === "object" && "id" in channel) {
      removeChannelsQueue.push(BigInt(channel.id as string));
   }

   return channel as T;
}

export async function removeUsers() {
   const t0 = performance.now();
   await prisma.user.deleteMany({ where: { id: { in: removeUsersQueue } } });
   removeUsersQueue.splice(0, removeUsersQueue.length);

   const t1 = performance.now();
   timeSpent.deleteUsers += t1 - t0;
}

export async function removeChannels() {
   let t0 = 0;
   let t1 = 0;

   t0 = performance.now();
   await prisma.readState.deleteMany({ where: { channelId: { in: removeChannelsQueue } } });

   t1 = performance.now();
   timeSpent.deleteReadStates += t1 - t0;

   t0 = performance.now();
   await prisma.message.deleteMany({ where: { channelId: { in: removeChannelsQueue } } });

   t1 = performance.now();
   timeSpent.deleteMessages += t1 - t0;

   t0 = performance.now();
   await prisma.channel.deleteMany({ where: { id: { in: removeChannelsQueue } } });

   t1 = performance.now();
   timeSpent.deleteChannels += t1 - t0;

   removeChannelsQueue.splice(0, removeChannelsQueue.length);
}

export function disconnectWebSockets() {
   for (const ws of connectedWebsockets) {
      ws.close();
   }
}

export function containsId(recipients: any[], id: Snowflake | undefined) {
   return recipients.some((x) => x.id === id);
}

let timesDoneCalled = 0;
export function multiDone(done: (err?: unknown) => void, amount: number) {
   function tryDone() {
      timesDoneCalled++;

      if (timesDoneCalled === amount) {
         done();
         timesDoneCalled = 0;
      }
   }

   return tryDone;
}
