import type { APIExpressionReference } from "@huginnjs/shared";

import { sql } from "drizzle-orm";
import {
   pgTable,
   uniqueIndex,
   foreignKey,
   bigint,
   text,
   boolean,
   timestamp,
   integer,
   index,
   smallint,
   type AnyPgColumn,
   jsonb,
   serial,
   primaryKey,
   pgEnum,
   uuid,
} from "drizzle-orm/pg-core";

export const expression = pgTable(
   "Expression",
   {
      kind: text().notNull(),
      type: smallint().notNull(),
      id: text().notNull(),
      title: text().notNull(),
      url: text().notNull(),
      src: text().notNull(),
      contentType: text().notNull(),
      width: integer().notNull(),
      height: integer().notNull(),
      attachmentId: bigint({ mode: "bigint" }),
   },
   (table) => [primaryKey({ columns: [table.kind, table.type, table.id] })],
);
export const userExpression = pgTable(
   "UserExpression",
   {
      userId: bigint({ mode: "bigint" })
         .notNull()
         .references(() => user.id, { onDelete: "cascade", onUpdate: "cascade" }),
      kind: text().notNull(),
      type: smallint().notNull(),
      expressionId: text().notNull(),
      usageCount: integer().notNull().default(0),
      lastUsedAt: timestamp({ precision: 3, mode: "date" }),
      createdAt: timestamp({ precision: 3, mode: "date" })
         .notNull()
         .default(sql`CURRENT_TIMESTAMP`),
   },
   (table) => [
      primaryKey({ columns: [table.userId, table.kind, table.type, table.expressionId] }),
      foreignKey({ columns: [table.kind, table.type, table.expressionId], foreignColumns: [expression.kind, expression.type, expression.id] }),
      index("UserExpression_userId_kind_usageCount_lastUsedAt_idx").on(table.userId, table.kind, table.usageCount, table.lastUsedAt),
   ],
);

export const authSession = pgTable(
   "AuthSession",
   {
      id: uuid().primaryKey().notNull(),
      userId: bigint({ mode: "bigint" }).notNull(),
      refreshTokenHash: text().notNull(),
      authType: text().notNull(),
      authProvider: text(),
      authenticatedAt: timestamp({ precision: 3, mode: "date" }).notNull(),
      userAgent: text(),
      deviceName: text(),
      createdAt: timestamp({ precision: 3, mode: "date" })
         .default(sql`CURRENT_TIMESTAMP`)
         .notNull(),
      lastSeenAt: timestamp({ precision: 3, mode: "date" })
         .default(sql`CURRENT_TIMESTAMP`)
         .notNull(),
      expiresAt: timestamp({ precision: 3, mode: "date" }).notNull(),
      revokedAt: timestamp({ precision: 3, mode: "date" }),
   },
   (table) => [
      uniqueIndex("AuthSession_refreshTokenHash_key").on(table.refreshTokenHash),
      index("AuthSession_userId_revokedAt_expiresAt_idx").on(table.userId, table.revokedAt, table.expiresAt),
      foreignKey({ columns: [table.userId], foreignColumns: [user.id], name: "AuthSession_userId_fkey" })
         .onUpdate("cascade")
         .onDelete("cascade"),
   ],
);

export const identityProvider = pgTable(
   "IdentityProvider",
   {
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      id: bigint({ mode: "bigint" }).primaryKey().notNull(),
      providerUserId: text().notNull(),
      accountIdentifier: text(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      userId: bigint({ mode: "bigint" }),
      completed: boolean().notNull(),
      providerType: text().notNull(),
   },
   (table) => [
      uniqueIndex("IdentityProvider_providerType_providerUserId_key").on(table.providerType, table.providerUserId),
      foreignKey({
         columns: [table.userId],
         foreignColumns: [user.id],
         name: "IdentityProvider_userId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("set null"),
   ],
);

export const embed = pgTable(
   "Embed",
   {
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      id: bigint({ mode: "bigint" }).primaryKey().notNull(),
      title: text(),
      providerName: text(),
      providerUrl: text(),
      type: text().notNull(),
      description: text(),
      url: text(),
      timestamp: timestamp({ precision: 3, mode: "string" }),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      messageId: bigint({ mode: "bigint" }),
   },
   (table) => [
      foreignKey({
         columns: [table.messageId],
         foreignColumns: [message.id],
         name: "Embed_messageId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
   ],
);

export const embedAuthor = pgTable(
   "EmbedAuthor",
   {
      id: bigint({ mode: "bigint" }).primaryKey().notNull(),
      name: text().notNull(),
      url: text(),
      iconUrl: text(),
      embedId: bigint({ mode: "bigint" }).notNull(),
   },
   (table) => [
      uniqueIndex("EmbedAuthor_embedId_key").on(table.embedId),
      foreignKey({
         columns: [table.embedId],
         foreignColumns: [embed.id],
         name: "EmbedAuthor_embedId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
   ],
);

export const embedFooter = pgTable(
   "EmbedFooter",
   {
      id: bigint({ mode: "bigint" }).primaryKey().notNull(),
      text: text().notNull(),
      url: text(),
      embedId: bigint({ mode: "bigint" }).notNull(),
   },
   (table) => [
      uniqueIndex("EmbedFooter_embedId_key").using("btree", table.embedId.asc().nullsLast().op("int8_ops")),
      foreignKey({
         columns: [table.embedId],
         foreignColumns: [embed.id],
         name: "EmbedFooter_embedId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
   ],
);

export const thumbnail = pgTable(
   "Thumbnail",
   {
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      id: bigint({ mode: "bigint" }).primaryKey().notNull(),
      width: integer().notNull(),
      height: integer().notNull(),
      url: text().notNull(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      embedId: bigint({ mode: "bigint" }).notNull(),
   },
   (table) => [
      uniqueIndex("Thumbnail_embedId_key").using("btree", table.embedId.asc().nullsLast().op("int8_ops")),
      foreignKey({
         columns: [table.embedId],
         foreignColumns: [embed.id],
         name: "Thumbnail_embedId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
   ],
);

export const relationship = pgTable(
   "Relationship",
   {
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      id: bigint({ mode: "bigint" }).primaryKey().notNull(),
      type: smallint().notNull(),
      nickname: text().notNull(),
      since: timestamp({ precision: 3, mode: "date" }),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      ownerId: bigint({ mode: "bigint" }).notNull(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      userId: bigint({ mode: "bigint" }).notNull(),
      createdAt: timestamp({ precision: 3, mode: "date" })
         .default(sql`CURRENT_TIMESTAMP`)
         .notNull(),
      updatedAt: timestamp({ precision: 3, mode: "date" }),
   },
   (table) => [
      index("Relationship_ownerId_idx").using("btree", table.ownerId.asc().nullsLast().op("int8_ops")),
      foreignKey({
         columns: [table.ownerId],
         foreignColumns: [user.id],
         name: "Relationship_ownerId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
      foreignKey({
         columns: [table.userId],
         foreignColumns: [user.id],
         name: "Relationship_userId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
   ],
);

export const message = pgTable(
   "Message",
   {
      id: bigint({ mode: "bigint" }).primaryKey().notNull(),
      authorId: bigint({ mode: "bigint" }).notNull(),
      // circular reference -> use inline .references() with AnyPgColumn
      channelId: bigint({ mode: "bigint" })
         .notNull()
         .references((): AnyPgColumn => channel.id, { onUpdate: "cascade", onDelete: "cascade" }),
      content: text().notNull(),
      gifs: jsonb()
         .$type<APIExpressionReference[]>()
         .default(sql`'[]'::jsonb`)
         .notNull(),
      stickers: jsonb()
         .$type<APIExpressionReference[]>()
         .default(sql`'[]'::jsonb`)
         .notNull(),
      timestamp: timestamp({ precision: 3, mode: "date" }).notNull(),
      editedTimestamp: timestamp({ precision: 3, mode: "date" }),
      pinned: boolean().notNull(),
      type: integer().notNull(),
      flags: smallint().notNull(),
   },
   (table) => [
      index("Message_channelId_idx").using("btree", table.channelId.asc().nullsLast().op("int8_ops")),
      // non-circular FK can stay as a table-level constraint
      foreignKey({
         columns: [table.authorId],
         foreignColumns: [user.id],
         name: "Message_authorId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
   ],
);

export const channel = pgTable(
   "Channel",
   {
      id: bigint({ mode: "bigint" }).primaryKey().notNull(),
      icon: text(),
      // circular reference -> use inline .references() with AnyPgColumn
      lastMessageId: bigint({ mode: "bigint" }).references((): AnyPgColumn => message.id, {
         onUpdate: "cascade",
         onDelete: "set null",
      }),
      name: text(),
      ownerId: bigint({ mode: "bigint" }),
      type: integer().notNull(),
      createdAt: timestamp({ precision: 3, mode: "date" })
         .default(sql`CURRENT_TIMESTAMP`)
         .notNull(),
      updatedAt: timestamp({ precision: 3, mode: "date" }),
   },
   (table) => [
      index("Channel_type_idx").using("btree", table.type.asc().nullsLast().op("int4_ops")),
      // non-circular FK can stay as a table-level constraint
      foreignKey({
         columns: [table.ownerId],
         foreignColumns: [user.id],
         name: "Channel_ownerId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("set null"),
   ],
);

export const emailVerification = pgTable(
   "EmailVerification",
   {
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      id: bigint({ mode: "bigint" }).primaryKey().notNull(),
      expiresAt: timestamp({ precision: 3, mode: "date" }).notNull(),
      createdAt: timestamp({ precision: 3, mode: "date" })
         .default(sql`CURRENT_TIMESTAMP`)
         .notNull(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      userId: bigint({ mode: "bigint" }).notNull(),
      codeHash: text().notNull(),
      purpose: text().default("email_change").notNull(),
      email: text().notNull(),
   },
   (table) => [
      uniqueIndex("EmailVerification_userId_key").using("btree", table.userId.asc().nullsLast().op("int8_ops")),
      foreignKey({
         columns: [table.userId],
         foreignColumns: [user.id],
         name: "EmailVerification_userId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
   ],
);

export const user = pgTable(
   "User",
   {
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      id: bigint({ mode: "bigint" }).primaryKey().notNull(),
      username: text().notNull(),
      displayName: text(),
      email: text().notNull(),
      avatar: text(),
      password: text(),
      flags: smallint().notNull(),
      system: boolean().default(false).notNull(),
      createdAt: timestamp({ precision: 3, mode: "date" })
         .default(sql`CURRENT_TIMESTAMP`)
         .notNull(),
      updatedAt: timestamp({ precision: 3, mode: "date" }),
      bannerColor: text(),
      banner: text(),
      bio: text(),
      accentColor: text(),
      emailVerifiedAt: timestamp({ precision: 3, mode: "date" }),
   },
   (table) => [
      uniqueIndex("User_email_key").using("btree", table.email.asc().nullsLast().op("text_ops")),
      uniqueIndex("User_username_key").using("btree", table.username.asc().nullsLast().op("text_ops")),
   ],
);

export const messagePin = pgTable(
   "MessagePin",
   {
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      messageId: bigint({ mode: "bigint" }).primaryKey().notNull(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      channelId: bigint({ mode: "bigint" }).notNull(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      pinnedById: bigint({ mode: "bigint" }).notNull(),
      pinnedAt: timestamp({ precision: 3, mode: "date" })
         .default(sql`CURRENT_TIMESTAMP`)
         .notNull(),
   },
   (table) => [
      index("MessagePin_channelId_idx").using("btree", table.channelId.asc().nullsLast().op("int8_ops")),
      index("MessagePin_pinnedById_idx").using("btree", table.pinnedById.asc().nullsLast().op("int8_ops")),
      foreignKey({
         columns: [table.channelId],
         foreignColumns: [channel.id],
         name: "MessagePin_channelId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
      foreignKey({
         columns: [table.messageId],
         foreignColumns: [message.id],
         name: "MessagePin_messageId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
      foreignKey({
         columns: [table.pinnedById],
         foreignColumns: [user.id],
         name: "MessagePin_pinnedById_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
   ],
);

export const attachment = pgTable(
   "Attachment",
   {
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      id: bigint({ mode: "bigint" }).primaryKey().notNull(),
      filename: text().notNull(),
      description: text(),
      contentType: text().notNull(),
      size: integer().notNull(),
      url: text().notNull(),
      width: integer(),
      height: integer(),
      flags: smallint().notNull(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      messageId: bigint({ mode: "bigint" }),
   },
   (table) => [
      foreignKey({
         columns: [table.messageId],
         foreignColumns: [message.id],
         name: "Attachment_messageId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
   ],
);

export const video = pgTable(
   "Video",
   {
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      id: bigint({ mode: "bigint" }).primaryKey().notNull(),
      width: integer().notNull(),
      height: integer().notNull(),
      url: text().notNull(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      embedId: bigint({ mode: "bigint" }).notNull(),
   },
   (table) => [
      uniqueIndex("Video_embedId_key").using("btree", table.embedId.asc().nullsLast().op("int8_ops")),
      foreignKey({
         columns: [table.embedId],
         foreignColumns: [embed.id],
         name: "Video_embedId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
   ],
);

export const notificationToken = pgTable(
   "NotificationToken",
   {
      token: text().notNull(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      userId: bigint({ mode: "bigint" }).notNull(),
      createdAt: timestamp({ precision: 3, mode: "date" })
         .default(sql`CURRENT_TIMESTAMP`)
         .notNull(),
      deviceId: text().primaryKey().notNull(),
   },
   (table) => [
      foreignKey({
         columns: [table.userId],
         foreignColumns: [user.id],
         name: "NotificationToken_userId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
   ],
);

export const call = pgTable(
   "Call",
   {
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      id: bigint({ mode: "bigint" }).primaryKey().notNull(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      messageId: bigint({ mode: "bigint" }).notNull(),
      endedTimestamp: timestamp({ precision: 3, mode: "string" }),
   },
   (table) => [
      uniqueIndex("Call_messageId_key").using("btree", table.messageId.asc().nullsLast().op("int8_ops")),
      foreignKey({
         columns: [table.messageId],
         foreignColumns: [message.id],
         name: "Call_messageId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
   ],
);

export const settings = pgTable(
   "Settings",
   {
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      userId: bigint({ mode: "bigint" }).primaryKey().notNull(),
      json: jsonb().notNull(),
   },
   (table) => [
      uniqueIndex("Settings_userId_key").using("btree", table.userId.asc().nullsLast().op("int8_ops")),
      foreignKey({
         columns: [table.userId],
         foreignColumns: [user.id],
         name: "Settings_userId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
   ],
);

export const applicationMatcherStatus = pgEnum("ApplicationMatcherStatus", ["pending", "verified", "rejected"]);
export const applicationVerificationMethod = pgEnum("ApplicationVerificationMethod", ["exact_title", "fuzzy_title", "external_id", "manual", "legacy"]);
export const contributionStatus = pgEnum("ContributionStatus", ["pending", "accepted", "rejected"]);

export const knownGame = pgTable(
   "KnownGame",
   {
      id: serial().primaryKey().notNull(),
      igdbId: integer().notNull(),
      canonicalName: text().notNull(),
      aliases: text().array().notNull(),
      revision: bigint({ mode: "bigint" }).notNull(),
      createdAt: timestamp({ precision: 3, mode: "string" })
         .default(sql`CURRENT_TIMESTAMP`)
         .notNull(),
      updatedAt: timestamp({ precision: 3, mode: "string" }),
      deletedAt: timestamp({ precision: 3, mode: "string" }),
   },
   (table) => [
      uniqueIndex("KnownGame_igdbId_key").using("btree", table.igdbId.asc().nullsLast().op("int4_ops")),
      index("KnownGame_aliases_idx").using("gin", table.aliases.asc().nullsLast().op("array_ops")),
      index("KnownGame_revision_idx").using("btree", table.revision.asc().nullsLast().op("int8_ops")),
   ],
);

export const applicationMatcher = pgTable(
   "ApplicationMatcher",
   {
      id: serial().primaryKey().notNull(),
      knownGameId: integer().notNull(),
      iconHash: text(),
      exeNames: text().array().notNull(),
      windowTitles: text().array().notNull(),
      platform: text().notNull(),
      status: applicationMatcherStatus().default("pending").notNull(),
      verificationMethod: applicationVerificationMethod().notNull(),
      contributorId: bigint({ mode: "bigint" }),
      commandLinePatterns: text().array().notNull(),
      revision: bigint({ mode: "bigint" }).notNull(),
      createdAt: timestamp({ precision: 3, mode: "string" })
         .default(sql`CURRENT_TIMESTAMP`)
         .notNull(),
      updatedAt: timestamp({ precision: 3, mode: "string" }),
      deletedAt: timestamp({ precision: 3, mode: "string" }),
   },
   (table) => [
      index("ApplicationMatcher_knownGameId_idx").using("btree", table.knownGameId.asc().nullsLast().op("int4_ops")),
      index("ApplicationMatcher_exeNames_idx").using("gin", table.exeNames.asc().nullsLast().op("array_ops")),
      index("ApplicationMatcher_status_idx").using("btree", table.status.asc().nullsLast().op("enum_ops")),
      index("ApplicationMatcher_revision_idx").using("btree", table.revision.asc().nullsLast().op("int8_ops")),
      foreignKey({
         columns: [table.knownGameId],
         foreignColumns: [knownGame.id],
         name: "ApplicationMatcher_knownGameId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
      foreignKey({
         columns: [table.contributorId],
         foreignColumns: [user.id],
         name: "ApplicationMatcher_contributorId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("set null"),
   ],
);

export const contribution = pgTable(
   "Contribution",
   {
      id: serial().primaryKey().notNull(),
      windowTitle: text().notNull(),
      cleanedWindowTitle: text().notNull(),
      exePath: text().notNull(),
      commandLine: text(),
      platform: text().notNull(),
      iconHash: text(),
      status: contributionStatus().default("pending").notNull(),
      contributorId: bigint({ mode: "bigint" }),
      knownGameId: integer(),
      applicationMatcherId: integer(),
      legacyData: boolean().default(false).notNull(),
      createdAt: timestamp({ precision: 3, mode: "string" })
         .default(sql`CURRENT_TIMESTAMP`)
         .notNull(),
      updatedAt: timestamp({ precision: 3, mode: "string" }),
   },
   (table) => [
      index("Contribution_contributorId_idx").using("btree", table.contributorId.asc().nullsLast().op("int8_ops")),
      index("Contribution_knownGameId_idx").using("btree", table.knownGameId.asc().nullsLast().op("int4_ops")),
      index("Contribution_applicationMatcherId_idx").using("btree", table.applicationMatcherId.asc().nullsLast().op("int4_ops")),
      index("Contribution_status_idx").using("btree", table.status.asc().nullsLast().op("enum_ops")),
      foreignKey({
         columns: [table.contributorId],
         foreignColumns: [user.id],
         name: "Contribution_contributorId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("set null"),
      foreignKey({
         columns: [table.knownGameId],
         foreignColumns: [knownGame.id],
         name: "Contribution_knownGameId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("set null"),
      foreignKey({
         columns: [table.applicationMatcherId],
         foreignColumns: [applicationMatcher.id],
         name: "Contribution_applicationMatcherId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("set null"),
   ],
);

export const messageReference = pgTable(
   "MessageReference",
   {
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      id: bigint({ mode: "bigint" }).primaryKey().notNull(),
      type: integer().notNull(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      referrerMessageId: bigint({ mode: "bigint" }).notNull(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      messageId: bigint({ mode: "bigint" }),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      channelId: bigint({ mode: "bigint" }).notNull(),
   },
   (table) => [
      index("MessageReference_referrerMessageId_idx").using("btree", table.referrerMessageId.asc().nullsLast().op("int8_ops")),
      uniqueIndex("MessageReference_referrerMessageId_key").using("btree", table.referrerMessageId.asc().nullsLast().op("int8_ops")),
      foreignKey({
         columns: [table.messageId],
         foreignColumns: [message.id],
         name: "MessageReference_messageId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("set null"),
      foreignKey({
         columns: [table.channelId],
         foreignColumns: [channel.id],
         name: "MessageReference_channelId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("restrict"),
      foreignKey({
         columns: [table.referrerMessageId],
         foreignColumns: [message.id],
         name: "MessageReference_referrerMessageId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
   ],
);

export const channelRecipients = pgTable(
   "_channel_recipients",
   {
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      a: bigint("A", { mode: "bigint" }).notNull(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      b: bigint("B", { mode: "bigint" }).notNull(),
   },
   (table) => [
      index().using("btree", table.b.asc().nullsLast().op("int8_ops")),
      foreignKey({
         columns: [table.a],
         foreignColumns: [channel.id],
         name: "_channel_recipients_A_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
      foreignKey({
         columns: [table.b],
         foreignColumns: [user.id],
         name: "_channel_recipients_B_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
      primaryKey({ columns: [table.a, table.b], name: "_channel_recipients_AB_pkey" }),
   ],
);

export const channelTempDeleted = pgTable(
   "_channel_temp_deleted",
   {
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      a: bigint("A", { mode: "bigint" }).notNull(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      b: bigint("B", { mode: "bigint" }).notNull(),
   },
   (table) => [
      index().using("btree", table.b.asc().nullsLast().op("int8_ops")),
      foreignKey({
         columns: [table.a],
         foreignColumns: [channel.id],
         name: "_channel_temp_deleted_A_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
      foreignKey({
         columns: [table.b],
         foreignColumns: [user.id],
         name: "_channel_temp_deleted_B_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
      primaryKey({ columns: [table.a, table.b], name: "_channel_temp_deleted_AB_pkey" }),
   ],
);

export const messageMentions = pgTable(
   "_message_mentions",
   {
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      a: bigint("A", { mode: "bigint" }).notNull(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      b: bigint("B", { mode: "bigint" }).notNull(),
   },
   (table) => [
      index().using("btree", table.b.asc().nullsLast().op("int8_ops")),
      foreignKey({
         columns: [table.a],
         foreignColumns: [message.id],
         name: "_message_mentions_A_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
      foreignKey({
         columns: [table.b],
         foreignColumns: [user.id],
         name: "_message_mentions_B_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
      primaryKey({ columns: [table.a, table.b], name: "_message_mentions_AB_pkey" }),
   ],
);

export const participatedCalls = pgTable(
   "_participated_calls",
   {
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      a: bigint("A", { mode: "bigint" }).notNull(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      b: bigint("B", { mode: "bigint" }).notNull(),
   },
   (table) => [
      index().using("btree", table.b.asc().nullsLast().op("int8_ops")),
      foreignKey({
         columns: [table.a],
         foreignColumns: [call.id],
         name: "_participated_calls_A_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
      foreignKey({
         columns: [table.b],
         foreignColumns: [user.id],
         name: "_participated_calls_B_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
      primaryKey({ columns: [table.a, table.b], name: "_participated_calls_AB_pkey" }),
   ],
);

export const readState = pgTable(
   "ReadState",
   {
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      channelId: bigint({ mode: "bigint" }).notNull(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      userId: bigint({ mode: "bigint" }).notNull(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      lastReadMessageId: bigint({ mode: "bigint" }),
   },
   (table) => [
      foreignKey({
         columns: [table.channelId],
         foreignColumns: [channel.id],
         name: "ReadState_channelId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
      foreignKey({
         columns: [table.userId],
         foreignColumns: [user.id],
         name: "ReadState_userId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("cascade"),
      foreignKey({
         columns: [table.lastReadMessageId],
         foreignColumns: [message.id],
         name: "ReadState_lastReadMessageId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("set null"),
      primaryKey({ columns: [table.channelId, table.userId], name: "ReadState_pkey" }),
   ],
);

export const reactionAggregate = pgTable(
   "ReactionAggregate",
   {
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      messageId: bigint({ mode: "bigint" }).notNull(),
      emojiKey: text().notNull(),
      count: integer().notNull(),
   },
   (table) => [
      foreignKey({
         columns: [table.messageId],
         foreignColumns: [message.id],
         name: "ReactionAggregate_messageId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("restrict"),
      primaryKey({ columns: [table.messageId, table.emojiKey], name: "ReactionAggregate_pkey" }),
   ],
);

export const reaction = pgTable(
   "Reaction",
   {
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      channelId: bigint({ mode: "bigint" }).notNull(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      messageId: bigint({ mode: "bigint" }).notNull(),
      // You can use { mode: "bigint" } if numbers are exceeding js number limitations
      userId: bigint({ mode: "bigint" }).notNull(),
      emojiKey: text().notNull(),
   },
   (table) => [
      index("Reaction_messageId_emojiKey_idx").using(
         "btree",
         table.messageId.asc().nullsLast().op("int8_ops"),
         table.emojiKey.asc().nullsLast().op("text_ops"),
      ),
      foreignKey({
         columns: [table.messageId],
         foreignColumns: [message.id],
         name: "Reaction_messageId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("restrict"),
      foreignKey({
         columns: [table.channelId],
         foreignColumns: [channel.id],
         name: "Reaction_channelId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("restrict"),
      foreignKey({
         columns: [table.userId],
         foreignColumns: [user.id],
         name: "Reaction_userId_fkey",
      })
         .onUpdate("cascade")
         .onDelete("restrict"),
      primaryKey({ columns: [table.channelId, table.messageId, table.userId, table.emojiKey], name: "Reaction_pkey" }),
   ],
);
