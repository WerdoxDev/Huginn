import { analytics, idFix, recordSpanError, type Snowflake } from "@huginnjs/shared";

import { Prisma } from "#prisma/client";
import { DBErrorType } from "#types";

import { assertExists, assertId } from "./error";

export const notificationTokenExtension = Prisma.defineExtension({
   model: {
      notificationToken: {
         getByUserId(userId: Snowflake) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.notificationToken.getByUserId", async (span) => {
               span.setAttribute("query.user.id", userId);
               try {
                  const result = await ctx.findMany({ where: { userId: BigInt(userId) } });
                  span.setAttribute("notification_token.count", result.length);
                  return idFix(result);
               } catch (e) {
                  recordSpanError(e);
                  throw e;
               }
            });
         },
         createOrUpdate(options: { userId: Snowflake; deviceId: string; token: string }) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.notificationToken.createOrUpdate", async (span) => {
               span.setAttributes({
                  "query.user.id": options.userId,
                  "query.device_id": options.deviceId,
                  "query.token_exists": !!options.token,
               });

               const methodName = "notificationToken.createOrUpdate";

               try {
                  assertId(methodName, options.userId);

                  const data = { token: options.token, userId: BigInt(options.userId) };
                  const notificationToken = await ctx.upsert({
                     where: { deviceId: options.deviceId },
                     create: { deviceId: options.deviceId, ...data },
                     update: data,
                  });

                  span.setAttribute("notification_token.device_id", notificationToken.deviceId);
               } catch (e) {
                  recordSpanError(e);
                  await assertExists(ctx.$parent, methodName, DBErrorType.NULL_USER, [options.userId]);
                  throw e;
               }
            });
         },
      },
   },
});
