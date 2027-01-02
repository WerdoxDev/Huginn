import type { Context } from "elysia";

import { invalidBody, missingAccess, missingPermission, singleError } from "@huginn/backend-shared";
import { assertId, lockGuild, prisma, selectGuildChannel } from "@huginn/backend-shared/database";
import { type APIPatchGuildChannelJSONBody, ChannelType, type Snowflake, computeChannelPermissions, Errors, hasPermission, idFix, P } from "@huginnjs/shared";

import { gateway } from "#server";
import { prepareChannelOverwrites, syncCategoryOverwrites } from "#utils/channel-permissions";
import { dispatchToTopic } from "#utils/gateway-utils";
import { filterGuildChannel } from "#utils/helpers";
import { loadGuildContext, mapPermissionOverwrites } from "#utils/permissions";

type ChannelEdit = APIPatchGuildChannelJSONBody & { id: Snowflake; lockPermissions?: boolean };

export async function updateGuildChannels(userId: Snowflake, guild: Snowflake, input: ChannelEdit | ChannelEdit[], status: Context["status"]) {
   const dbGuildId = BigInt(guild);
   const guildId = dbGuildId.toString();
   const single = !Array.isArray(input);
   const edits: ChannelEdit[] = single ? [input] : input.map(({ id, position, parentId, lockPermissions }) => ({ id, position, parentId, lockPermissions }));

   const moves = edits.map((entry) => {
      assertId("updateGuildChannels", entry.id);
      if (entry.parentId != null) assertId("updateGuildChannels", entry.parentId);

      return { ...entry, id: BigInt(entry.id), parentId: entry.parentId == null ? entry.parentId : BigInt(entry.parentId) };
   });

   if (new Set(moves.map((move) => move.id)).size !== moves.length) return invalidBody(status);
   if (
      moves.some(
         (move) =>
            move.position === undefined &&
            move.parentId === undefined &&
            move.name === undefined &&
            move.topic === undefined &&
            move.permissionOverwrites === undefined,
      )
   )
      return invalidBody(status);

   const update = () =>
      prisma.$transaction(async (tx) => {
         if (!(await lockGuild(tx, dbGuildId))) return missingAccess(status);

         const ctx = await loadGuildContext(userId, guildId, tx);
         if (!ctx) return missingAccess(status);

         const channels = await tx.channel.findMany({
            where: {
               guildId: dbGuildId,
               id: { in: moves.flatMap(({ id, parentId }) => (parentId == null ? [id] : [id, parentId])) },
               type: { in: [ChannelType.GUILD_TEXT, ChannelType.GUILD_VOICE, ChannelType.GUILD_CATEGORY] },
            },
            select: selectGuildChannel,
         });
         const byId = new Map(channels.map((channel) => [channel.id, channel]));
         const permissions = (channel: (typeof channels)[number]) =>
            computeChannelPermissions({ kind: "guild", ...ctx, permissionOverwrites: mapPermissionOverwrites(channel.permissionOverwrites) });

         const updates = [];
         let changedParent = false;
         for (const { id, name, topic, position, parentId, lockPermissions, permissionOverwrites } of moves) {
            const channel = byId.get(id);
            if (!channel) return singleError(Errors.unknownChannel(id.toString()), status, "Not Found");

            const current = permissions(channel);
            if (single && !hasPermission(current, P.VIEW_CHANNEL)) return missingAccess(status);
            if (!hasPermission(current, P.MANAGE_CHANNELS)) return missingPermission(status);

            const relocating = parentId !== undefined && parentId !== channel.parentId;
            if (
               name === undefined &&
               topic === undefined &&
               permissionOverwrites === undefined &&
               !relocating &&
               (position === undefined || position === channel.position)
            )
               continue;

            const category = parentId == null ? undefined : byId.get(parentId);
            if (relocating) {
               if (changedParent) return singleError(Errors.multipleChannelParentChanges(), status);
               if (channel.type === ChannelType.GUILD_CATEGORY) return invalidBody(status);
               if (!hasPermission(current, P.VIEW_CHANNEL)) return missingAccess(status);
               if (parentId !== null) {
                  if (category?.type !== ChannelType.GUILD_CATEGORY) return invalidBody(status);
                  if (!hasPermission(permissions(category), P.VIEW_CHANNEL)) return missingAccess(status);
               }

               changedParent = true;
            }

            let overwrites = relocating && lockPermissions ? category?.permissionOverwrites : undefined;

            if (permissionOverwrites !== undefined) {
               if (!hasPermission(current, P.MANAGE_ROLES)) return missingPermission(status);

               const replacement = await prepareChannelOverwrites(tx, dbGuildId, current, channel.permissionOverwrites, permissionOverwrites, status);
               if (!Array.isArray(replacement)) return replacement;
               overwrites = replacement;
            }

            updates.push({ channel, name, topic, position, parentId: relocating ? parentId : undefined, overwrites });
         }

         const result = [];
         for (const { channel: previous, name, topic, position, parentId, overwrites } of updates) {
            const channel = await tx.channel.update({
               where: { id: previous.id, guildId: dbGuildId },
               data: {
                  name,
                  topic,
                  position,
                  parentId,
                  permissionOverwrites: overwrites && { deleteMany: {}, createMany: { data: overwrites } },
               },
               select: selectGuildChannel,
            });
            result.push(filterGuildChannel(idFix(channel)));
            if (overwrites && channel.type === ChannelType.GUILD_CATEGORY) {
               result.push(...(await syncCategoryOverwrites(tx, dbGuildId, channel.id, previous.permissionOverwrites, channel.permissionOverwrites)));
            }
         }
         return result;
      });

   const result = moves.some((move) => move.parentId !== undefined || move.permissionOverwrites !== undefined)
      ? await gateway.updateGuildVisibility(guildId, update)
      : await update();
   if (!Array.isArray(result)) return result;

   for (const channel of result) {
      dispatchToTopic(channel.id, "channel_update", channel);
   }
   return status("No Content");
}
