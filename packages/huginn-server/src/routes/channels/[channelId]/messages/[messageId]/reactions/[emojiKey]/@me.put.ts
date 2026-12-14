import { singleError } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database/index";
import { decodeEmojiKey, Errors } from "@huginnjs/shared";
import { Elysia } from "elysia";

import { dispatchToTopic } from "#utils/gateway-utils";
import { permissionGuard } from "#utils/permissions";

export const putMeReaction = new Elysia().use(permissionGuard()).put(
   "/api/channels/:channelId/messages/:messageId/reactions/:emojiKey/@me",
   async ({ channelId, guildId, params: { messageId, emojiKey }, userId, status }) => {
      await prisma.message.getById(channelId, messageId, { select: { id: true } });

      const decodedEmojiKey = decodeURIComponent(emojiKey);
      const emoji = decodeEmojiKey(decodedEmojiKey);
      if (!emoji) return singleError(Errors.unknownEmoji(decodedEmojiKey), status);

      const hasReacted = await prisma.reaction.hasUserReacted({
         channelId,
         messageId,
         userId,
         emojiKey: decodedEmojiKey,
      });
      if (hasReacted) {
         return status("No Content");
      }

      await prisma.reaction.createOrIncrement({
         userId,
         messageId,
         channelId,
         emojiKey: decodedEmojiKey,
      });

      dispatchToTopic(channelId, "message_reaction_add", {
         channelId,
         guildId,
         messageId,
         userId,
         // messageAuthorId: message.authorId,
         emoji: { id: null, name: decodedEmojiKey },
      });

      return status("No Content");
   },
   { channelPermission: { required: [], inaccessible: "missingAccess", messageChannel: true } },
);
