import type { APIExpressionReference, APIPostMessageReferenceJSONBody, BigIntToString, Snowflake } from "@huginnjs/shared";

import { WorkerID, analytics, idFix, recordSpanError, snowflake } from "@huginnjs/shared";
import { MessageType } from "@huginnjs/shared";

import { assertExists, assertId, assertObj, type MessageDependencies, type MessageArgs, type MessagePayload, Prisma } from "#database";
import { type Attachment, type Embed } from "#prisma/client";
import { type DBAttachment, type DBCall, type DBEmbed, DBErrorType } from "#types";

export const messagesExtension = Prisma.defineExtension({
   model: {
      message: {
         async getById<Args extends MessageArgs>(channelId: Snowflake, messageId: Snowflake, args?: Args) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.message.getById", async (span) => {
               span.setAttributes({ "query.channel.id": channelId, "query.message.id": messageId });
               const methodName = "message.getById";
               assertId(methodName, channelId, messageId);
               try {
                  const message = await ctx.findUniqueOrThrow({
                     where: {
                        channelId: BigInt(channelId),
                        id: BigInt(messageId),
                     },
                     ...args,
                  });

                  return idFix(message) as MessagePayload<Args>;
               } catch (e) {
                  recordSpanError(e);
                  await assertExists(ctx.$parent, methodName, DBErrorType.NULL_CHANNEL, [channelId]);
                  await assertExists(ctx.$parent, methodName, DBErrorType.NULL_MESSAGE, [messageId]);
                  throw e;
               }
            });
         },
         async getMessages<Args extends MessageArgs>(
            channelId: Snowflake,
            limit: number,
            before?: Snowflake,
            after?: Snowflake,
            around?: Snowflake,
            args?: Args,
         ) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.message.getMessages", async (span) => {
               span.setAttributes({
                  "query.channel.id": channelId,
                  "query.limit": limit,
                  "query.has_before": !!before,
                  "query.has_after": !!after,
                  "query.has_around": !!around,
               });

               const methodName = "message.getMessages";
               assertId(methodName, channelId);

               try {
                  if (around) {
                     span.setAttribute("query.around.id", around);
                     assertId(methodName, around);
                     const aroundId = BigInt(around);
                     const beforeCount = Math.max(Math.floor((limit - 1) / 2), 0);
                     const afterCount = Math.max(limit - beforeCount - 1, 0);

                     const beforeMessages =
                        beforeCount === 0
                           ? []
                           : await ctx.findMany({
                                where: {
                                   channelId: BigInt(channelId),
                                   id: { lt: aroundId },
                                },
                                ...args,
                                orderBy: { id: "desc" },
                                take: beforeCount,
                             });

                     const aroundMessage = await ctx.findFirst({
                        where: {
                           channelId: BigInt(channelId),
                           id: aroundId,
                        },
                        ...args,
                     });

                     const afterMessages =
                        afterCount === 0
                           ? []
                           : await ctx.findMany({
                                where: {
                                   channelId: BigInt(channelId),
                                   id: { gt: aroundId },
                                },
                                ...args,
                                orderBy: { id: "asc" },
                                take: afterCount,
                             });

                     const messages = [...beforeMessages.reverse(), ...(aroundMessage ? [aroundMessage] : []), ...afterMessages];

                     span.setAttribute("messages.count", messages.length);
                     assertObj(methodName, messages, DBErrorType.NULL_MESSAGE);
                     return idFix(messages) as BigIntToString<Prisma.MessageGetPayload<Args>[]>;
                  }

                  const cursor = after ?? before;
                  const direction = after ? "forward" : before ? "backward" : "none";

                  span.setAttribute("cursor.direction", direction);

                  const messages = await ctx.findMany({
                     where: { channelId: BigInt(channelId) },
                     ...args,
                     orderBy: { id: "asc" },
                     cursor: cursor ? { id: BigInt(cursor) } : undefined,
                     skip: direction === "none" ? undefined : 1,
                     take: (direction === "forward" ? 1 : -1) * limit,
                  });

                  span.setAttribute("messages.count", messages.length);

                  assertObj(methodName, messages, DBErrorType.NULL_MESSAGE);
                  return idFix(messages) as BigIntToString<Prisma.MessageGetPayload<Args>[]>;
               } catch (e) {
                  recordSpanError(e);
                  await assertExists(ctx.$parent, methodName, DBErrorType.NULL_CHANNEL, [channelId]);
                  throw e;
               }
            });
         },
         async createOne<Args extends MessageArgs>(
            options: {
               id?: bigint;
               authorId: Snowflake;
               channelId: Snowflake;
               type: MessageType;
               content?: string;
               gifs?: APIExpressionReference[];
               stickers?: APIExpressionReference[];
               attachments?: DBAttachment[];
               embeds?: DBEmbed[];
               messageReference?: APIPostMessageReferenceJSONBody;
               mentionRoles?: Snowflake[];
               mentions?: Snowflake[];
               flags?: number;
               call?: DBCall;
               timestamp?: Date;
               mentionEveryone?: boolean;
               mentionOwner?: boolean;
            },
            args?: Args,
         ) {
            const ctx = Prisma.getExtensionContext(this);
            const client = ctx.$parent as MessageDependencies;

            return analytics.startActiveSpan("db.message.createOne", async (span) => {
               span.setAttributes({
                  "query.channel.id": options.channelId,
                  "query.user.id": options.authorId,
                  "query.message.type": options.type,
                  "query.attachment.count": options.attachments?.length ?? 0,
                  "query.embed.count": options.embeds?.length ?? 0,
                  "query.mention.count": options.mentions?.length ?? 0,
                  "query.has_reference": !!options.messageReference,
                  "query.has_call": !!options.call,
                  "query.call.participant_count": options.call?.participants?.length ?? 0,
                  "query.has_custom_id": !!options.id,
               });

               const methodName = "message.createMessage";
               assertId(methodName, options.authorId, options.channelId);
               if (options.call) assertId(methodName, ...options.call.participants);
               if (options.messageReference) assertId(methodName, options.messageReference.channelId, options.messageReference.messageId);

               try {
                  const createdEmbeds: Embed[] = [];
                  const createdAttachments: Attachment[] = [];
                  const participantsConnect = options.call?.participants?.map((x) => ({
                     id: BigInt(x),
                  }));

                  if (options.embeds) {
                     for (const embed of options.embeds) {
                        createdEmbeds.push(await client.embed.createOne(embed));
                     }

                     span.setAttribute("embeds.count", createdEmbeds.length);
                  }

                  if (options.attachments) {
                     for (const attachment of options.attachments) {
                        createdAttachments.push(
                           await client.attachment.createOne(
                              attachment.filename,
                              attachment.contentType,
                              attachment.size,
                              attachment.url,
                              attachment.flags,
                              attachment.width,
                              attachment.height,
                              attachment.description,
                              attachment.duration,
                              attachment.waveform,
                           ),
                        );
                     }

                     span.setAttribute("attachments.count", createdAttachments.length);
                  }

                  const messageId = options.id ?? snowflake.generate(WorkerID.MESSAGE);
                  const message = await ctx.create({
                     data: {
                        id: messageId,
                        type: options.type,
                        channelId: BigInt(options.channelId),
                        content: options.content ?? "",
                        gifs: options.gifs ?? [],
                        stickers: options.stickers ?? [],
                        attachments: options.attachments ? { connect: createdAttachments.map((x) => ({ id: x.id })) } : undefined,
                        mentions: { connect: options.mentions?.map((x) => ({ id: BigInt(x) })) },
                        authorId: BigInt(options.authorId),
                        timestamp: options.timestamp ?? new Date(),
                        embeds: options.embeds ? { connect: createdEmbeds.map((x) => ({ id: x.id })) } : undefined,
                        editedTimestamp: null,
                        pinned: false,
                        reactions: undefined,
                        flags: options.flags ?? 0,
                        mentionRoles: options.mentionRoles,
                        mentionEveryone: options.mentionEveryone ?? false,
                        mentionOwner: options.mentionOwner ?? false,
                        call:
                           participantsConnect && participantsConnect.length !== 0 && options.type === MessageType.CALL
                              ? {
                                   create: {
                                      id: snowflake.generate(WorkerID.CALL),
                                      endedTimestamp: options.call?.endedTimestamp ?? null,
                                      participants: { connect: participantsConnect },
                                   },
                                }
                              : undefined,
                        messageReference:
                           options.messageReference && (options.type === MessageType.REPLY || options.type === MessageType.CHANNEL_PINNED_MESSAGE)
                              ? {
                                   create: {
                                      id: snowflake.generate(WorkerID.MESSAGE_REFERENCE),
                                      type: options.messageReference.type,
                                      channelId: BigInt(options.messageReference.channelId),
                                      messageId: BigInt(options.messageReference.messageId),
                                   },
                                }
                              : undefined,
                     },
                     ...args,
                  });

                  span.setAttribute("message.id", message.id.toString());

                  // Has select none with {id : true}
                  await client.channel.updateMany({
                     where: { id: BigInt(options.channelId), OR: [{ lastMessageId: null }, { lastMessageId: { lt: messageId } }] },
                     data: { lastMessageId: messageId },
                  });

                  assertObj(methodName, message, DBErrorType.NULL_MESSAGE);
                  return idFix(message) as MessagePayload<Args>;
               } catch (e) {
                  recordSpanError(e);
                  await assertExists(client, methodName, DBErrorType.NULL_CHANNEL, [options.channelId]);
                  await assertExists(client, methodName, DBErrorType.NULL_USER, [options.authorId]);
                  if (options.call?.participants) {
                     await assertExists(client, methodName, DBErrorType.NULL_USER, options.call.participants);
                  }
                  if (options.messageReference) {
                     await assertExists(client, methodName, DBErrorType.NULL_CHANNEL, [options.messageReference.channelId]);
                     await assertExists(client, methodName, DBErrorType.NULL_MESSAGE, [options.messageReference.messageId]);
                  }
                  if (options.mentions) {
                     await assertExists(client, methodName, DBErrorType.NULL_USER, options.mentions);
                  }
                  throw e;
               }
            });
         },
         async updateMessage<Args extends MessageArgs>(
            id: Snowflake,
            options: {
               content?: string;
               gifs?: APIExpressionReference[];
               stickers?: APIExpressionReference[];
               embeds?: DBEmbed[];
               attachments?: DBAttachment[];
               call?: { participants: Snowflake[]; setEndedTimestamp: boolean };
               mentionRoles?: Snowflake[];
               mentionEveryone?: boolean;
               setEditedTimestamp?: boolean;
            },
            args?: Args,
         ) {
            const ctx = Prisma.getExtensionContext(this);
            const client = ctx.$parent as MessageDependencies;

            return analytics.startActiveSpan("db.message.updateMessage", async (span) => {
               span.setAttributes({
                  "query.message.id": id,
                  "query.embeds.count": options.embeds?.length ?? 0,
                  "query.has_call": !!options.call,
                  "query.call.participant_count": options.call?.participants.length ?? 0,
                  "query.call.set_ended_timestamp": options.call?.setEndedTimestamp ?? false,
                  "query.has_content": options.content !== undefined,
               });

               const methodName = "message.updateMessage";
               assertId(methodName, id);
               try {
                  const createdEmbeds: Embed[] = [];
                  const participantsConnect = options.call?.participants.map((x) => ({
                     id: BigInt(x),
                  }));

                  if (options.embeds) {
                     for (const embed of options.embeds) {
                        createdEmbeds.push(await client.embed.createOne(embed));
                     }

                     span.setAttribute("embeds.count", createdEmbeds.length);
                  }

                  const message = await ctx.update({
                     where: { id: BigInt(id) },
                     data: {
                        content: options.content,
                        gifs: options.gifs,
                        stickers: options.stickers,
                        embeds: options.embeds === undefined ? undefined : { set: createdEmbeds.map((x) => ({ id: x.id })) },
                        mentionRoles: options.mentionRoles,
                        mentionEveryone: options.mentionEveryone,
                        editedTimestamp: options.setEditedTimestamp ? new Date() : undefined,
                        call: options.call
                           ? {
                                update: {
                                   endedTimestamp: options.call.setEndedTimestamp ? new Date() : undefined,
                                   participants: { set: participantsConnect },
                                },
                             }
                           : undefined,
                     },
                     ...args,
                  });

                  span.setAttribute("message.id", message.id.toString());

                  assertObj(methodName, message, DBErrorType.NULL_MESSAGE);
                  return idFix(message) as MessagePayload<Args>;
               } catch (e) {
                  recordSpanError(e);
                  await assertExists(client, methodName, DBErrorType.NULL_MESSAGE, [id]);
                  throw e;
               }
            });
         },
         async deleteById<Args extends MessageArgs>(id: Snowflake, channelId: Snowflake, args?: Args) {
            const ctx = Prisma.getExtensionContext(this);
            const client = ctx.$parent as MessageDependencies;

            return analytics.startActiveSpan("db.message.deleteById", async (span) => {
               span.setAttributes({ "query.message.id": id, "query.channel.id": channelId });

               const methodName = "message.deleteById";
               assertId(methodName, id, channelId);
               try {
                  const channel = await client.channel.getById(channelId, {
                     select: { lastMessageId: true },
                  });

                  span.setAttribute("channel.last_message_id", channel?.lastMessageId ?? "null");

                  let lastMessage;
                  if (channel.lastMessageId === id) {
                     lastMessage = await ctx.findFirst({
                        where: {
                           channelId: BigInt(channelId),
                           id: { not: BigInt(id) },
                        },
                        orderBy: { id: "desc" },
                        select: { id: true },
                     });
                  }

                  const where = { id: BigInt(id), channelId: BigInt(channelId) };
                  let deletedMessage;
                  if (lastMessage) {
                     span.setAttribute("last_message.id", lastMessage.id.toString());

                     deletedMessage = await client.$transaction(async (tx) => {
                        await tx.channel.update({
                           where: { id: BigInt(channelId) },
                           data: { lastMessageId: lastMessage.id },
                        });
                        await tx.readState.updateMany({
                           where: { channelId: BigInt(channelId), lastReadMessageId: BigInt(id) },
                           data: { lastReadMessageId: lastMessage.id },
                        });

                        return tx.message.delete({ where, ...args });
                     });
                  } else {
                     // Both last-message references use ON DELETE SET NULL when the channel becomes empty.
                     deletedMessage = await ctx.delete({ where, ...args });
                  }

                  if (deletedMessage) span.setAttribute("deleted_message.id", deletedMessage.id.toString());

                  assertObj(methodName, deletedMessage, DBErrorType.NULL_MESSAGE);
                  return idFix(deletedMessage) as MessagePayload<Args>;
               } catch (e) {
                  recordSpanError(e);
                  await assertExists(client, methodName, DBErrorType.NULL_MESSAGE, [id]);
                  await assertExists(client, methodName, DBErrorType.NULL_CHANNEL, [channelId]);
                  throw e;
               }
            });
         },
      },
   },
});
