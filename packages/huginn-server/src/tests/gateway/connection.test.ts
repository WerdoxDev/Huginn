import { ChannelType, GatewayCode, type GatewayIdentify, GatewayOperations, type GatewayResume, RelationshipType } from "@huginnjs/shared";
import { describe, expect, test } from "bun:test";

import { gateway } from "#server";
import {
   expectChannelExactSchema,
   expectRelationshipExactSchema,
   expectUserExactSchema,
   expectUserSettingsExactSchema,
} from "#tests/expect-utils";
import {
   createTestChannel,
   createTestRelationships,
   createTestUsers,
   getReadyWebSocket,
   getWebSocket,
   testIsDispatch,
   testIsOpcode,
   wsSend,
} from "#tests/utils";

describe("Connection", () => {
   test("should close the websocket with code 4001 (UNKNOWN_OPCODE) when the sent message has an unknown op code", async () => {
      const { ws } = await getReadyWebSocket();

      wsSend(ws, { op: 99 });
      const closeCode = await new Promise((resolve, reject) => {
         ws.onclose = ({ code }) => resolve(code);
         ws.onerror = (err) => reject(err);
      });

      expect(closeCode).toBe(GatewayCode.UNKNOWN_OPCODE);
   });

   test("should close the websocket with code 4002 (DECODE_ERROR) when sent message cannot be decoded", async () => {
      const { ws } = await getReadyWebSocket();

      ws.send("[123,]");
      const closeCode = await new Promise((resolve, reject) => {
         ws.onclose = ({ code }) => resolve(code);
         ws.onerror = (err) => reject(err);
      });

      expect(closeCode).toBe(GatewayCode.DECODE_ERROR);
   });

   test("should close the websocket with code 4003 (NOT_AUTHENTICATED) when the websocket is not authenticated", async () => {
      const ws = await getWebSocket();

      ws.onmessage = ({ data }) => {
         if (testIsOpcode(data, GatewayOperations.HELLO)) {
            wsSend(ws, { op: 99, d: 0 });
         }
      };

      const closeCode = await new Promise((resolve, reject) => {
         ws.onclose = ({ code }) => resolve(code);
         ws.onerror = (err) => reject(err);
      });

      expect(closeCode).toBe(GatewayCode.NOT_AUTHENTICATED);
   }, 8000); // third arg sets a per-test timeout in ms, replacing your old setTimeout delay

   test("should close the websocket with code 4004 (AUTHENTICATION_FAILED) when the authentication process fails", async () => {
      const ws = await getWebSocket();

      const identifyData: GatewayIdentify = {
         op: GatewayOperations.IDENTIFY,
         d: {
            token: "",
            intents: 0,
            properties: { os: "test", client: "Huginn Web", device: "test" },
         },
      };

      ws.onmessage = ({ data }) => {
         if (testIsOpcode(data, GatewayOperations.HELLO)) {
            wsSend(ws, identifyData);
         }
      };

      const closeCode = await new Promise((resolve, reject) => {
         ws.onclose = ({ code }) => resolve(code);
         ws.onerror = (err) => reject(err);
      });

      expect(closeCode).toBe(GatewayCode.AUTHENTICATION_FAILED);
   });

   test("should close the websocket with code 4005 (ALREADY_AUTHENTICATED) when the websocket is already authenticated", async () => {
      const [user] = await createTestUsers(1);
      const ws = await getWebSocket();

      const identifyData: GatewayIdentify = {
         op: GatewayOperations.IDENTIFY,
         d: {
            token: user.accessToken,
            intents: 0,
            properties: { os: "test", client: "Huginn Web", device: "test" },
         },
      };

      ws.onmessage = ({ data }) => {
         if (testIsOpcode(data, GatewayOperations.HELLO)) {
            wsSend(ws, identifyData);
         } else if (testIsDispatch(data, "ready")) {
            // Test
            wsSend(ws, identifyData);
         }
      };

      const closeCode = await new Promise((resolve, reject) => {
         ws.onclose = ({ code }) => resolve(code);
         ws.onerror = (err) => reject(err);
      });

      expect(closeCode).toBe(GatewayCode.ALREADY_AUTHENTICATED);
   });

   test("should close the websocket with code 4006 (INVALID_SEQ) when the sent sequence number for resuming is invalid", async () => {
      const { ws, user, sessionId, sequence } = await getReadyWebSocket();
      ws.close();

      for (let i = 0; i < 10; i++) {
         // @ts-ignore
         gateway.sendToTopic(user.id.toString(), { op: GatewayOperations.DISPATCH, s: 0, d: i });
      }

      const ws2 = await getWebSocket();

      const resumeData: GatewayResume = {
         op: GatewayOperations.RESUME,
         d: { sessionId, token: user.accessToken, seq: sequence + 99 },
      };

      ws2.onmessage = (event) => {
         if (testIsOpcode(event.data, GatewayOperations.HELLO)) {
            wsSend(ws2, resumeData);
         }
      };

      const closeCode = await new Promise((resolve, reject) => {
         ws2.onclose = ({ code }) => resolve(code);
         ws2.onerror = (err) => reject(err);
      });

      expect(closeCode).toBe(GatewayCode.INVALID_SEQ);
   });

   test(
      "should close the websocket with code 4006 (INVALID_SEQ) when the message queue cannot cover all missed messages",
      async () => {
         const { ws, user, sessionId, sequence } = await getReadyWebSocket();
         ws.close();

         for (let i = 0; i < 40; i++) {
            gateway.sendToTopic(user.id.toString(), {
               op: GatewayOperations.DISPATCH,
               s: 0,
               t: "typing_start",
               d: { channelId: "123", userId: "123", timestamp: i },
            });
         }

         const ws2 = await getWebSocket();

         const resumeData: GatewayResume = {
            op: GatewayOperations.RESUME,
            d: { sessionId, token: user.accessToken, seq: sequence },
         };

         ws2.onmessage = (event) => {
            if (testIsOpcode(event.data, GatewayOperations.HELLO)) {
               wsSend(ws2, resumeData);
            }
            expect(testIsDispatch(event.data, "resumed")).toBe(false);
         };

         const result = await new Promise((resolve, reject) => {
            ws2.onclose = ({ code }) => resolve(code);
            ws2.onerror = (err) => reject(err);
         });

         expect(result).toBe(GatewayCode.INVALID_SEQ);
      },
      { timeout: 10000 },
   );

   test("should close the websocket with code 4009 (INVALID_SESSION) when trying to resume a non existing session", async () => {
      const { ws, user } = await getReadyWebSocket();
      ws.close();

      const ws2 = await getWebSocket();

      const resumeData: GatewayResume = {
         op: GatewayOperations.RESUME,
         d: { seq: 0, sessionId: "invalid", token: user.accessToken },
      };

      ws2.onmessage = (event) => {
         if (testIsOpcode(event.data, GatewayOperations.HELLO)) {
            wsSend(ws2, resumeData);
         }
      };

      const closeCode = await new Promise((resolve, reject) => {
         ws2.onclose = ({ code }) => resolve(code);
         ws2.onerror = (err) => reject(err);
      });

      expect(closeCode).toBe(GatewayCode.INVALID_SESSION);
   });

   test("should resume the websocket when it is disconnected and has not received some messages", async (done) => {
      const { ws, sessionId, sequence, user } = await getReadyWebSocket();
      ws.close();

      for (let i = 0; i < 10; i++) {
         // @ts-ignore
         gateway.sendToTopic(user.id.toString(), {
            op: GatewayOperations.DISPATCH,
            s: 0,
            t: "typing_start",
            d: { channelId: "123", userId: "123", timestamp: i },
         });
      }

      const ws2 = await getWebSocket();

      const resumeData: GatewayResume = {
         op: GatewayOperations.RESUME,
         d: { seq: sequence, sessionId, token: user.accessToken },
      };

      let received = 0;
      ws2.onmessage = (event) => {
         if (testIsOpcode(event.data, GatewayOperations.HELLO)) {
            wsSend(ws2, resumeData);
         }

         if (testIsDispatch(event.data, "resumed")) {
            done();
            return;
         }

         const data = JSON.parse(event.data);
         if (testIsOpcode(data, GatewayOperations.DISPATCH)) {
            // @ts-ignore
            if (data.t === "typing_start") {
               expect((data as { d: { channelId: string; userId: string; timestamp: number } }).d).toEqual({
                  channelId: "123",
                  userId: "123",
                  timestamp: received,
               });
               received++;
            }
         }
      };
   });

   test("should ignore a delayed close from the connection displaced by resume", async () => {
      const { ws, sessionId, sequence, user } = await getReadyWebSocket();
      const originalSession = gateway.getSession(sessionId);
      expect(originalSession?.connectionEpoch).toBe(0);

      const ws2 = await getWebSocket();
      const resumeData: GatewayResume = {
         op: GatewayOperations.RESUME,
         d: { seq: sequence, sessionId, token: user.accessToken },
      };

      await new Promise<void>((resolve, reject) => {
         ws2.onerror = (error) => reject(error);
         ws2.onmessage = (event) => {
            if (testIsOpcode(event.data, GatewayOperations.HELLO)) {
               wsSend(ws2, resumeData);
            } else if (testIsDispatch(event.data, "resumed")) {
               resolve();
            }
         };
      });

      const resumedSession = gateway.getSession(sessionId);
      expect(resumedSession).toBe(originalSession);
      expect(resumedSession?.connectionEpoch).toBe(1);
      expect(resumedSession?.isStale).toBe(false);

      await new Promise<void>((resolve, reject) => {
         ws.onerror = (error) => reject(error);
         ws.onclose = () => resolve();
         ws.close();
      });

      // Allow the server-side close callback to run after the client event.
      await Bun.sleep(25);

      expect(gateway.getSession(sessionId)).toBe(resumedSession);
      expect(resumedSession?.connectionEpoch).toBe(1);
      expect(resumedSession?.isStale).toBe(false);

      ws2.close();
   });

   test("sends a single profile for shared READY references followed by an empty supplemental dispatch", async () => {
      const [user, user2] = await createTestUsers(2);
      const [relationship] = await createTestRelationships(user.id, user2.id, true);
      const channel = await createTestChannel(undefined, ChannelType.DM, user.id, user2.id);

      const { readyData, supplemental } = await getReadyWebSocket(user);
      expect(readyData.users).toHaveLength(1);
      expectUserExactSchema(readyData.users[0], { ...user2, email: undefined });
      expectUserExactSchema(readyData.user, user);
      expectUserSettingsExactSchema(readyData.userSettings, { status: "online", pinnedChannels: [], channelBackgrounds: [] });

      expect(readyData.privateChannels).toHaveLength(1);
      expectChannelExactSchema(readyData.privateChannels[0], { type: ChannelType.DM, id: channel.id, withoutRecipients: true });
      expect(readyData.privateChannels[0]).not.toHaveProperty("recipients");
      expect(readyData.privateChannels[0].recipientIds).toEqual([user2.id.toString()]);

      expect(readyData.relationships).toHaveLength(1);
      expectRelationshipExactSchema(readyData.relationships[0], { id: relationship.id, type: RelationshipType.FRIEND });
      expect(readyData.relationships[0]).not.toHaveProperty("user");
      expect(readyData.relationships[0].userId).toBe(user2.id.toString());

      expect(supplemental).toEqual({
         callStates: [],
         voiceStates: [],
         guilds: [],
         mergedMembers: [],
         mergedPresences: { friends: [], guilds: [] },
      });
   });
});
