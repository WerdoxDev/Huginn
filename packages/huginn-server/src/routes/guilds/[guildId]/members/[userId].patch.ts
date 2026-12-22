import { invalidBody } from "@huginn/backend-shared";
import { CONSTANTS, type APIPatchGuildMemberResult } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

import { updateGuildMember } from "#utils/guild-members";
import { permissionGuard } from "#utils/permissions";

export const patchGuildMember = new Elysia().use(permissionGuard()).patch(
   "/api/guilds/:guildId/members/:userId",
   async ({ guildId, userId, params, body, status }) => {
      const nick = typeof body.nick === "string" ? body.nick.trim() : body.nick;
      const timedOutUntil = typeof body.timedOutUntil === "string" ? new Date(body.timedOutUntil) : body.timedOutUntil;
      if (nick === "" || (nick === undefined && body.roles === undefined && timedOutUntil === undefined)) return invalidBody(status);
      if (timedOutUntil && !(timedOutUntil.getTime() > Date.now())) return invalidBody(status);

      const roles = body.roles === undefined ? undefined : { kind: "replace" as const, ids: body.roles };
      const result = await updateGuildMember(userId, guildId, params.userId, { nick, roles, timedOutUntil }, status);
      if (!("member" in result)) return result;

      const json: APIPatchGuildMemberResult = result.member;
      return status("OK", json);
   },
   {
      guildPermission: { required: [], inaccessible: "missingAccess" },
      body: t.Object({
         nick: t.Optional(t.Nullable(t.String({ maxLength: CONSTANTS.DISPLAY_NAME_MAX_LENGTH }))),
         timedOutUntil: t.Optional(t.Nullable(t.String({ format: "date-time" }))),
         roles: t.Optional(t.Array(t.String(), { uniqueItems: true })),
      }),
   },
);
