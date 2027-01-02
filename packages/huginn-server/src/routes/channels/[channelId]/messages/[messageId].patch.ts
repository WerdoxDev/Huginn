import { createErrorFactory, createHuginnError, globalPlugin, invalidBody, missingPermission } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import { selectAllMessage } from "@huginn/backend-shared/database/common";
import { type APIMessage, Errors } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

import { generateEmbedsFromContent } from "#utils/embed-utils";
import { expressionListSchema, resolveExpressions } from "#utils/expressions";
import { dispatchToTopic } from "#utils/gateway-utils";
import { filterMessage } from "#utils/helpers";
import { getInstanceUrls } from "#utils/instance";
import { permissionGuard } from "#utils/permissions";
import { getChannelAudience, getMessageTokens, processEmbeds, processRoleMentions } from "#utils/route-utils";
import { validateEmbeds } from "#utils/validation";

const schema = t.Object({
   content: t.Optional(t.String()),
   gifs: expressionListSchema,
   stickers: expressionListSchema,
   attachments: t.Optional(t.Array(t.Object({ id: t.Number(), description: t.Optional(t.String()), filename: t.String() }))),
   embeds: t.Optional(
      t.Array(
         t.Object({
            type: t.Union([t.Literal("rich"), t.Literal("image"), t.Literal("video")]),
            title: t.Optional(t.String()),
            url: t.Optional(t.String()),
            description: t.Optional(t.String()),
            timestamp: t.Optional(t.String()),
            author: t.Optional(t.Object({ name: t.String({ minLength: 1 }), url: t.Optional(t.String()), iconUrl: t.Optional(t.String()) })),
            footer: t.Optional(t.Object({ text: t.String({ minLength: 1 }), url: t.Optional(t.String()) })),
            thumbnail: t.Optional(
               t.Object({
                  url: t.String(),
                  width: t.Optional(t.Number()),
                  height: t.Optional(t.Number()),
               }),
            ),
         }),
      ),
   ),
   payload_json: t.Optional(t.String({ minLength: 1 })),
   files: t.Optional(t.Nullable(t.Record(t.String(), t.File()))),
});

export const patchMessage = new Elysia()
   .use(globalPlugin)
   .use(permissionGuard())
   .patch(
      "/api/channels/:channelId/messages/:messageId",
      async ({ request, userId, channelId, guildId, params: { messageId }, status, body, global }) => {
         const messageToCheck = await prisma.message.getById(channelId, messageId, {
            select: {
               author: { select: { id: true } },
               content: true,
               gifs: true,
               stickers: true,
               attachments: { select: { id: true } },
               embeds: { select: { id: true } },
            },
         });
         if (messageToCheck.author.id !== userId) {
            return missingPermission(status);
         }

         const effectiveContent = body.content ?? messageToCheck.content;
         const effectiveGifs = body.gifs ?? (messageToCheck.gifs as unknown[]);
         const effectiveStickers = body.stickers ?? (messageToCheck.stickers as unknown[]);
         const effectiveEmbeds = body.embeds ?? (body.content === undefined ? messageToCheck.embeds : []);
         if (!effectiveContent && !effectiveGifs.length && !effectiveStickers.length && !effectiveEmbeds.length && !messageToCheck.attachments.length) {
            return invalidBody(status);
         }

         // Validate embeds
         const formError = createErrorFactory(Errors.invalidFormBody());
         if (body.embeds && !validateEmbeds(body.embeds, formError)) {
            return createHuginnError(formError, status);
         }

         const gifs = body.gifs === undefined ? undefined : await resolveExpressions("gifs", body.gifs);
         const stickers = body.stickers === undefined ? undefined : await resolveExpressions("stickers", body.stickers);
         if ((body.gifs && !gifs) || (body.stickers && !stickers)) return invalidBody(status);
         const processedEmbeds = body.embeds === undefined ? (body.content === undefined ? undefined : []) : await processEmbeds(body.embeds);

         const tokens = body.content ? getMessageTokens(body.content) : [];
         const mentionRoles = body.content === undefined ? undefined : await processRoleMentions(tokens, guildId);

         const dbMessage = await prisma.message.updateMessage(
            messageId,
            {
               content: body.content,
               mentionRoles: mentionRoles?.map((role) => role.id),
               mentionEveryone: body.content === undefined ? undefined : getChannelAudience(tokens, guildId) !== undefined,
               embeds: processedEmbeds,
               gifs: gifs?.map(({ id, type }) => ({ id, type })),
               stickers: stickers?.map(({ id, type }) => ({ id, type })),
               setEditedTimestamp: true,
            },
            { select: selectAllMessage },
         );

         const message: APIMessage = await filterMessage(dbMessage, { receiverId: userId });
         dispatchToTopic(channelId, "message_update", { ...message, guildId });

         global.waitUntil(async () => {
            // Embed generation from urls inside the message content
            const embeds = await generateEmbedsFromContent(tokens, getInstanceUrls(request)?.webOrigin);

            if (!embeds?.length) {
               return;
            }

            const updatedMessage = await prisma.message.updateMessage(message.id, { embeds }, { select: selectAllMessage });

            const updated = await filterMessage(updatedMessage, { receiverId: userId });
            dispatchToTopic(channelId, "message_update", { ...updated, guildId });
         });

         return status("OK", message);
      },
      {
         channelPermission: { required: [], inaccessible: "missingAccess", messageChannel: true },
         body: schema,
         transform(ctx) {
            const contentType = ctx.headers["content-type"];
            if (contentType?.includes("multipart/form-data") && ctx.body.payload_json) {
               const { payload_json, ...rest } = ctx.body;
               const json = JSON.parse(payload_json);
               const files = Object.keys(rest).length !== 0 ? { files: rest } : {};
               ctx.body = { ...json, ...files };
            }
         },
      },
   );
