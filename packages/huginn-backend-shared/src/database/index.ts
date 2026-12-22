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
export const prismaBase = new PrismaClient({ adapter });

export const prisma = prismaBase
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
   .$extends(assertExtension)
   .$extends(userExtension)
   .$extends(userExpressionExtension)
   .$extends(channelExtension)
   .$extends(guildExtension)
   .$extends(guildMemberExtension)
   .$extends(guildRoleExtension)
   .$extends(messagesExtension)
   .$extends(messagePinExtension)
   .$extends(relationshipExtension)
   .$extends(readStateExtension)
   .$extends(embedExtension)
   .$extends(expressionExtension)
   .$extends(attachmentExtension)
   .$extends(settingsExtension)
   .$extends(notificationTokenExtension)
   .$extends(reactionExtension)
   .$extends(contributionExtension)
   .$extends(authSessionExtension);

// let longest = 0;
// prismaBase.$on("query", (e) => {
// 	if (e.duration > longest) {
// 		console.log(`Duration: ${e.duration}ms, Query: ${e.query}, ${e.params}`);
// 		longest = e.duration;
// 	}
// 	// console.log(`Query: ${e.query}`);
// 	// console.log(`Params: ${e.params}`);
// 	// console.log(`Duration: ${e.duration}ms`);
// });

export * from "./error";
export * from "./common";
export * from "./applicationCatalog";
export { lockGuild } from "./guild";
export { Prisma, type Message, type EmailVerification };
export { drizzle } from "./drizzle/db";
