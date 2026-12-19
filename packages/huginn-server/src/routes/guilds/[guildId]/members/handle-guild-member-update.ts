import type { Context } from "elysia";

import { invalidBody, missingAccess, missingPermission, singleError } from "@huginn/backend-shared";
import { assertId } from "@huginn/backend-shared/database";
import { Errors, idFix, type Snowflake } from "@huginnjs/shared";

import { gateway } from "#server";
import { dispatchToTopic } from "#utils/gateway-utils";
import { filterGuildMember } from "#utils/helpers";

import { updateGuildMember } from "./update-guild-member";

type RoleChange = { kind: "replace"; ids: Snowflake[] } | { kind: "add" | "remove"; id: Snowflake };

export async function handleGuildMemberUpdate(
   actorId: Snowflake,
   guildId: Snowflake,
   memberId: Snowflake,
   change: { nick?: string | null; roles?: RoleChange },
   status: Context["status"],
) {
   const { nick, roles } = change;
   const requestedIds = roles?.kind === "replace" ? roles.ids : roles ? [roles.id] : [];
   assertId("updateGuildMember", guildId, memberId, ...requestedIds);

   const dbGuildId = BigInt(guildId);
   const roleIds = new Set(requestedIds.map((id) => BigInt(id)));
   if (roleIds.has(dbGuildId)) return missingPermission(status);
   if (roleIds.size !== requestedIds.length) return invalidBody(status);

   const topic = dbGuildId.toString();
   const roleChange = roles && { kind: roles.kind, ids: roleIds };
   const update = async () => {
      const result = await updateGuildMember(actorId, dbGuildId, memberId, { nick, roles: roleChange });
      if ("error" in result) {
         switch (result.error) {
            case "missingAccess":
               return missingAccess(status);
            case "missingPermission":
               return missingPermission(status);
            case "unknownMember":
               return singleError(Errors.unknownMember(result.memberId), status, "Not Found");
            case "unknownRole":
               return singleError(Errors.unknownRole(result.roleId), status, "Not Found");
         }
      }

      const member = filterGuildMember(idFix(result.member));
      // Publish before the gateway refreshes subscriptions for a role change.
      if (result.changed) dispatchToTopic(topic, "guild_member_update", { guildId: topic, member });
      return { member };
   };

   return roles ? gateway.updateGuildVisibility(topic, update) : update();
}
