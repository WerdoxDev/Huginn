import { relations } from "drizzle-orm/relations";

import {
   user,
   expression,
   userExpression,
   identityProvider,
   message,
   embed,
   embedAuthor,
   embedFooter,
   thumbnail,
   relationship,
   channel,
   emailVerification,
   messagePin,
   attachment,
   video,
   notificationToken,
   call,
   settings,
   knownGame,
   applicationMatcher,
   contribution,
   messageReference,
   channelRecipients,
   channelTempDeleted,
   messageMentions,
   participatedCalls,
   readState,
   reactionAggregate,
   reaction,
} from "./schema";

export const identityProviderRelations = relations(identityProvider, ({ one }) => ({
   user: one(user, {
      fields: [identityProvider.userId],
      references: [user.id],
   }),
}));

export const userRelations = relations(user, ({ many }) => ({
   expressions: many(userExpression),
   identityProviders: many(identityProvider),
   relationships: many(relationship, {
      relationName: "relationship_ownerId_user_id",
   }),
   relatedRelationships: many(relationship, {
      relationName: "relationship_userId_user_id",
   }),
   messages: many(message, {
      relationName: "message_authorId_user_id",
   }),
   ownedChannels: many(channel),
   emailVerifications: many(emailVerification),
   pinnedMessages: many(messagePin),
   notificationTokens: many(notificationToken),
   settings: many(settings),
   applicationMatchers: many(applicationMatcher, {
      relationName: "applicationMatcher_contributorId_user_id",
   }),
   contributions: many(contribution, {
      relationName: "contribution_contributorId_user_id",
   }),
   includedChannels: many(channelRecipients),
   tempDeletedChannels: many(channelTempDeleted),
   mentionedMessages: many(messageMentions),
   participatedCalls: many(participatedCalls),
   readStates: many(readState),
   reactions: many(reaction),
}));

export const expressionRelations = relations(expression, ({ many }) => ({ users: many(userExpression) }));

export const userExpressionRelations = relations(userExpression, ({ one }) => ({
   user: one(user, { fields: [userExpression.userId], references: [user.id] }),
   expression: one(expression, {
      fields: [userExpression.kind, userExpression.type, userExpression.expressionId],
      references: [expression.kind, expression.type, expression.id],
   }),
}));

export const embedRelations = relations(embed, ({ one }) => ({
   message: one(message, {
      fields: [embed.messageId],
      references: [message.id],
   }),
   author: one(embedAuthor),
   footer: one(embedFooter),
   thumbnail: one(thumbnail),
   video: one(video),
}));

export const messageRelations = relations(message, ({ one, many }) => ({
   embeds: many(embed),
   author: one(user, {
      fields: [message.authorId],
      references: [user.id],
      relationName: "message_authorId_user_id",
   }),
   channel: one(channel, {
      fields: [message.channelId],
      references: [channel.id],
      relationName: "message_channelId_channel_id",
   }),
   channels: many(channel, {
      relationName: "channel_lastMessageId_message_id",
   }),
   messagePins: many(messagePin),
   attachments: many(attachment),
   call: one(call),
   referringMessages: many(messageReference, {
      relationName: "messageReference_messageId_message_id",
   }),
   messageReference: one(messageReference, {
      relationName: "messageReference_referrerMessageId_message_id",
      references: [messageReference.referrerMessageId],
      fields: [message.id],
   }),
   mentions: many(messageMentions),
   readStates: many(readState),
   reactionAggregates: many(reactionAggregate),
   reactions: many(reaction),
}));

export const embedAuthorRelations = relations(embedAuthor, ({ one }) => ({
   embed: one(embed, {
      fields: [embedAuthor.embedId],
      references: [embed.id],
   }),
}));

export const embedFooterRelations = relations(embedFooter, ({ one }) => ({
   embed: one(embed, {
      fields: [embedFooter.embedId],
      references: [embed.id],
   }),
}));

export const thumbnailRelations = relations(thumbnail, ({ one }) => ({
   embed: one(embed, {
      fields: [thumbnail.embedId],
      references: [embed.id],
   }),
}));

export const relationshipRelations = relations(relationship, ({ one }) => ({
   user_ownerId: one(user, {
      fields: [relationship.ownerId],
      references: [user.id],
      relationName: "relationship_ownerId_user_id",
   }),
   user_userId: one(user, {
      fields: [relationship.userId],
      references: [user.id],
      relationName: "relationship_userId_user_id",
   }),
}));

export const channelRelations = relations(channel, ({ one, many }) => ({
   messages: many(message, {
      relationName: "message_channelId_channel_id",
   }),
   message: one(message, {
      fields: [channel.lastMessageId],
      references: [message.id],
      relationName: "channel_lastMessageId_message_id",
   }),
   user: one(user, {
      fields: [channel.ownerId],
      references: [user.id],
   }),
   messagePins: many(messagePin),
   messageReferences: many(messageReference),
   recipients: many(channelRecipients),
   tempDeletedChannels: many(channelTempDeleted),
   readStates: many(readState),
   reactions: many(reaction),
}));

export const emailVerificationRelations = relations(emailVerification, ({ one }) => ({
   user: one(user, {
      fields: [emailVerification.userId],
      references: [user.id],
   }),
}));

export const messagePinRelations = relations(messagePin, ({ one }) => ({
   channel: one(channel, {
      fields: [messagePin.channelId],
      references: [channel.id],
   }),
   message: one(message, {
      fields: [messagePin.messageId],
      references: [message.id],
   }),
   user: one(user, {
      fields: [messagePin.pinnedById],
      references: [user.id],
   }),
}));

export const attachmentRelations = relations(attachment, ({ one }) => ({
   message: one(message, {
      fields: [attachment.messageId],
      references: [message.id],
   }),
}));

export const videoRelations = relations(video, ({ one }) => ({
   embed: one(embed, {
      fields: [video.embedId],
      references: [embed.id],
   }),
}));

export const notificationTokenRelations = relations(notificationToken, ({ one }) => ({
   user: one(user, {
      fields: [notificationToken.userId],
      references: [user.id],
   }),
}));

export const callRelations = relations(call, ({ one, many }) => ({
   message: one(message, {
      fields: [call.messageId],
      references: [message.id],
   }),
   participants: many(participatedCalls),
}));

export const settingsRelations = relations(settings, ({ one }) => ({
   user: one(user, {
      fields: [settings.userId],
      references: [user.id],
   }),
}));

export const knownGameRelations = relations(knownGame, ({ many }) => ({
   applicationMatchers: many(applicationMatcher),
   contributions: many(contribution),
}));

export const applicationMatcherRelations = relations(applicationMatcher, ({ one, many }) => ({
   knownGame: one(knownGame, {
      fields: [applicationMatcher.knownGameId],
      references: [knownGame.id],
   }),
   contributor: one(user, {
      fields: [applicationMatcher.contributorId],
      references: [user.id],
      relationName: "applicationMatcher_contributorId_user_id",
   }),
   contributions: many(contribution),
}));

export const contributionRelations = relations(contribution, ({ one }) => ({
   contributor: one(user, {
      fields: [contribution.contributorId],
      references: [user.id],
      relationName: "contribution_contributorId_user_id",
   }),
   knownGame: one(knownGame, {
      fields: [contribution.knownGameId],
      references: [knownGame.id],
   }),
   applicationMatcher: one(applicationMatcher, {
      fields: [contribution.applicationMatcherId],
      references: [applicationMatcher.id],
   }),
}));

export const messageReferenceRelations = relations(messageReference, ({ one }) => ({
   message: one(message, {
      fields: [messageReference.messageId],
      references: [message.id],
      relationName: "messageReference_messageId_message_id",
   }),
   channel: one(channel, {
      fields: [messageReference.channelId],
      references: [channel.id],
   }),
   referrerMessage: one(message, {
      fields: [messageReference.referrerMessageId],
      references: [message.id],
      relationName: "messageReference_referrerMessageId_message_id",
   }),
}));

export const channelRecipientsRelations = relations(channelRecipients, ({ one }) => ({
   channel: one(channel, {
      fields: [channelRecipients.a],
      references: [channel.id],
   }),
   user: one(user, {
      fields: [channelRecipients.b],
      references: [user.id],
   }),
}));

export const channelTempDeletedRelations = relations(channelTempDeleted, ({ one }) => ({
   channel: one(channel, {
      fields: [channelTempDeleted.a],
      references: [channel.id],
   }),
   user: one(user, {
      fields: [channelTempDeleted.b],
      references: [user.id],
   }),
}));

export const messageMentionsRelations = relations(messageMentions, ({ one }) => ({
   message: one(message, {
      fields: [messageMentions.a],
      references: [message.id],
   }),
   user: one(user, {
      fields: [messageMentions.b],
      references: [user.id],
   }),
}));

export const participatedCallsRelations = relations(participatedCalls, ({ one }) => ({
   call: one(call, {
      fields: [participatedCalls.a],
      references: [call.id],
   }),
   user: one(user, {
      fields: [participatedCalls.b],
      references: [user.id],
   }),
}));

export const readStateRelations = relations(readState, ({ one }) => ({
   channel: one(channel, {
      fields: [readState.channelId],
      references: [channel.id],
   }),
   user: one(user, {
      fields: [readState.userId],
      references: [user.id],
   }),
   message: one(message, {
      fields: [readState.lastReadMessageId],
      references: [message.id],
   }),
}));

export const reactionAggregateRelations = relations(reactionAggregate, ({ one }) => ({
   message: one(message, {
      fields: [reactionAggregate.messageId],
      references: [message.id],
   }),
}));

export const reactionRelations = relations(reaction, ({ one }) => ({
   message: one(message, {
      fields: [reaction.messageId],
      references: [message.id],
   }),
   channel: one(channel, {
      fields: [reaction.channelId],
      references: [channel.id],
   }),
   user: one(user, {
      fields: [reaction.userId],
      references: [user.id],
   }),
}));
