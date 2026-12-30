import { PrismaPg } from "@prisma/adapter-pg";

import { Prisma, PrismaClient, type Message, type EmailVerification } from "#prisma/client";

import { assertExtension } from "./assert";
import { attachmentExtension } from "./attachment";
import { authSessionExtension } from "./authSession";
import { channelExtension } from "./channel";
import { contributionExtension } from "./contribution";
import { embedExtension } from "./embed";
import { expressionExtension } from "./expression";
import { guildExtension } from "./guild";
import { guildMemberExtension } from "./guildMember";
import { guildRoleExtension } from "./guildRole";
import { messagesExtension } from "./message";
import { messagePinExtension } from "./messagePin";
import { notificationTokenExtension } from "./notificationToken";
import { reactionExtension } from "./reaction";
import { readStateExtension } from "./readState";
import { relationshipExtension } from "./relationship";
import { settingsExtension } from "./settings";
import { userExtension } from "./user";
import { userExpressionExtension } from "./userExpression";

// export const prismaBase = new PrismaClient({ omit: { user: { password: true } } }).$extends({
const adapter = new PrismaPg({ connectionString: process.env.POSTGRESQL_URL });
// const adapter = new PrismaNeon({ connectionString: process.env.POSTGRESQL_URL });
// export const prismaBase = new PrismaClient({ adapter }).$extends(withOptimize({ apiKey: process.env.OPTIMIZE_API_KEY ?? "", enable: false }));
export const prismaBase = new PrismaClient({
   adapter,
   log: process.env.HUGINN_DEV_QUERY_STATS === "1" ? [{ level: "query", emit: "event" }] : [],
});

const baseExtensions = prismaBase
   .$extends({
      model: {
         $allModels: {
            async exists<T>(this: T, where: Prisma.Args<T, "findFirst">["where"]) {
               const context = Prisma.getExtensionContext(this);
               const result = await (context as any).count({ where });
               return result !== 0;
            },
         },
      },
   })
   .$extends(assertExtension);

export type BaseExtensions = typeof baseExtensions;

const messageDependencies = baseExtensions
   .$extends(userExtension)
   .$extends(userExpressionExtension)
   .$extends(channelExtension)
   .$extends(guildExtension)
   .$extends(guildMemberExtension)
   .$extends(guildRoleExtension)
   .$extends(embedExtension)
   .$extends(attachmentExtension);

export type MessageDependencies = typeof messageDependencies;

export const prisma = messageDependencies
   .$extends(messagesExtension)
   .$extends(messagePinExtension)
   .$extends(relationshipExtension)
   .$extends(readStateExtension)
   .$extends(expressionExtension)
   .$extends(settingsExtension)
   .$extends(notificationTokenExtension)
   .$extends(reactionExtension)
   .$extends(contributionExtension)
   .$extends(authSessionExtension);

export * from "./error";
export * from "./common";
export * from "./applicationCatalog";
export { lockGuild } from "./guild";
export { Prisma, type Message, type EmailVerification };
export { drizzle } from "./drizzle/db";
