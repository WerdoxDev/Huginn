import { verifyJwt } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import Elysia from "elysia";

import { gateway } from "#server";
import { dispatchToTopic } from "#utils/gateway-utils";

export const deleteUserRelationship = new Elysia()
   .use(verifyJwt())
   .delete("/api/users/@me/relationships/:userId", async ({ tokenPayload, params: { userId }, status }) => {
      await prisma.relationship.deleteByUserId(tokenPayload.id, userId);

      dispatchToTopic(tokenPayload.id, "relationship_remove", userId);
      dispatchToTopic(userId, "relationship_remove", tokenPayload.id);

      gateway.updateFriendPresence(tokenPayload.id, userId, false);
      gateway.unsubscribeSessionsFromTopic(tokenPayload.id, `${userId}_public`);
      gateway.unsubscribeSessionsFromTopic(userId, `${tokenPayload.id}_public`);

      return status("No Content");
   });
