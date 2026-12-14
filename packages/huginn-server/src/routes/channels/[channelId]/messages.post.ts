import { createErrorFactory, createHuginnError, globalPlugin, invalidBody, missingAccess, tryCatch, verifyJwt } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import { selectAllMessage } from "@huginn/backend-shared/database/common";
import { type APIMessage, Errors, MessageType, WorkerID, snowflake } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

import { generateEmbedsFromContent } from "#utils/embed-utils";
import { expressionListSchema, expressionToAPI, resolveExpressions } from "#utils/expressions";
import { dispatchToTopic } from "#utils/gateway-utils";
import { filterMessage, sendAddMessagePushNotification } from "#utils/helpers";
import { getInstanceUrls } from "#utils/instance";
import { getMessageTokens, processAttachments, processEmbeds, processMentions } from "#utils/route-utils";
import { validateEmbeds } from "#utils/validation";

const schema = t.Object({
   content: t.Optional(t.String()),
   gifs: expressionListSchema,
   stickers: expressionListSchema,
   attachments: t.Optional(t.Array(t.Object({ id: t.Number(), description: t.Optional(t.String()), filename: t.String(), waveform: t.Optional(t.String()) }))),
   embeds: t.Optional(
      t.Array(
         t.Object({
            type: t.Union([t.Literal("rich"), t.Literal("image"), t.Literal("video")]),
            title: t.Optional(t.String()),
            url: t.Optional(t.String()),
            description: t.Optional(t.String()),
            timestamp: t.Optional(t.String()),
            author: t.Optional(t.Object({ name: t.String({ minLength: 1 }), url: t.Optional(t.String()), iconUrl: t.Optional(t.String()) })),
            footer: t.Optional(t.Object({ text: t.String({ minLength: 1 }), iconUrl: t.Optional(t.String()) })),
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
   messageReference: t.Optional(t.Object({ type: t.Number(), messageId: t.String(), channelId: t.String() })),
   flags: t.Optional(t.Number()),
   nonce: t.Optional(t.String()),
   payload_json: t.Optional(t.Union([t.String({ minLength: 1 }), t.Record(t.String(), t.Unknown())])),
   files: t.Optional(t.Array(t.File())),
});

export const postChannelMessage = new Elysia()
   .use(globalPlugin)
   .use(verifyJwt())
   .post(
      "/api/channels/:channelId/messages",
      async ({ request, params: { channelId }, body, tokenPayload, status, global }) => {
         // Check permission
         const channel = await prisma.channel.getById(channelId, { select: { id: true, guildId: true } });
         if (!(await prisma.user.hasChannel(tokenPayload.id, channel.id))) {
            return missingAccess(status);
         }

         // Body must have either content, attachment or embeds
         if (!body.content && !body.attachments?.length && !body.embeds?.length && !body.stickers?.length && !body.gifs?.length) {
            return invalidBody(status);
         }

         // Validate embeds
         const formError = createErrorFactory(Errors.invalidFormBody());
         if (body.embeds && !validateEmbeds(body.embeds, formError)) {
            return createHuginnError(formError, status, "Bad Request");
         }

         // Validate attachments
         if (body.attachments && !body.files) return invalidBody(status);
         if (body.attachments && body.files) {
            for (const attachment of body.attachments) {
               if (!body.files[attachment.id] || body.files[attachment.id]?.name !== attachment.filename) return invalidBody(status);
            }
         }

         if (body.messageReference) {
            if (body.messageReference.channelId !== channelId) return invalidBody(status);
         }

         const tokens = body.content ? getMessageTokens(body.content) : [];
         const messageId = snowflake.generate(WorkerID.MESSAGE);

         const gifs = await resolveExpressions("gifs", body.gifs);
         const stickers = await resolveExpressions("stickers", body.stickers);
         if (!gifs || !stickers) return invalidBody(status);

         const processedAttachments = await processAttachments(body.attachments, body.files, channelId, messageId.toString());
         const processedEmbeds = await processEmbeds(body.embeds);
         const processedMentions = await processMentions(tokens);

         const dbMessage = await prisma.message.createOne(
            {
               id: messageId,
               authorId: tokenPayload.id,
               channelId,
               type: body.messageReference ? MessageType.REPLY : MessageType.DEFAULT,
               content: body.content,
               gifs: gifs.map(({ id, type }) => ({ id, type })),
               stickers: stickers.map(({ id, type }) => ({ id, type })),
               attachments: processedAttachments,
               messageReference: body.messageReference,
               embeds: processedEmbeds.length === 0 ? undefined : processedEmbeds,
               mentions: processedMentions.userMentions,
               mentionEveryone: processedMentions.everyoneMentions.length > 0,
               mentionOwner: processedMentions.ownerMentions.length > 0,
               flags: body.flags,
            },
            { select: selectAllMessage },
         );

         await Promise.all(
            (
               [
                  ["gifs", gifs],
                  ["stickers", stickers],
               ] as const
            ).map(async ([kind, expressions]) => {
               const updated = await prisma.userExpression.recordUsage(tokenPayload.id, kind, expressions);
               for (const item of updated) {
                  dispatchToTopic(tokenPayload.id, "expression_update", {
                     kind,
                     expression: {
                        ...expressionToAPI(kind, item.expression),
                        usageCount: item.usageCount,
                        lastUsedAt: item.lastUsedAt?.toISOString() ?? null,
                     },
                  });
               }
            }),
         );

         const message: APIMessage = await filterMessage(dbMessage, { receiverId: tokenPayload.id });
         message.nonce = body.nonce;
         dispatchToTopic(channelId, "message_create", { ...message, guildId: channel.guildId ?? undefined });

         global.waitUntil(async () => {
            await sendAddMessagePushNotification(channelId, dbMessage);

            await tryCatch(() => prisma.readState.updateLastRead(tokenPayload.id, channelId, message.id));
            // dispatchToTopic(tokenPayload.id, "message_ack", { channelId, messageId: message.id });

            // Embed generation from urls inside the message content
            const embeds = await generateEmbedsFromContent(tokens, getInstanceUrls(request)?.webOrigin);

            if (!embeds?.length) {
               return;
            }

            const updatedMessage = await prisma.message.updateMessage(message.id, { embeds }, { select: selectAllMessage });

            dispatchToTopic(channelId, "message_update", {
               ...(await filterMessage(updatedMessage, { receiverId: tokenPayload.id })),
               guildId: channel.guildId ?? undefined,
            });
         });

         return status("Created", message);
      },
      {
         body: schema,
         transform(ctx) {
            const contentType = ctx.headers["content-type"];
            if (contentType?.includes("multipart/form-data") && ctx.body.payload_json) {
               const { payload_json, files } = ctx.body;
               const json = typeof payload_json === "string" ? JSON.parse(payload_json) : payload_json;
               ctx.body = { ...json, files };
            }
         },
      },
   );
