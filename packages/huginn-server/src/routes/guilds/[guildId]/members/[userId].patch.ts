import { invalidBody } from "@huginn/backend-shared";
import { CONSTANTS, type APIPatchGuildMemberResult } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

import { permissionGuard } from "#utils/permissions";

import { handleGuildMemberUpdate } from "./handle-guild-member-update";

export const patchGuildMember = new Elysia().use(permissionGuard()).patch(
   "/api/guilds/:guildId/members/:userId",
   async ({ guildId, userId, params, body, status }) => {
      const nick = typeof body.nick === "string" ? body.nick.trim() : body.nick;
      if (nick === "" || (nick === undefined && body.roles === undefined)) return invalidBody(status);

      const roles = body.roles === undefined ? undefined : { kind: "replace" as const, ids: body.roles };
      const result = await handleGuildMemberUpdate(userId, guildId, params.userId, { nick, roles }, status);
      if (!("member" in result)) return result;

      const json: APIPatchGuildMemberResult = result.member;
      return status("OK", json);
   },
   {
      guildPermission: { required: [], inaccessible: "missingAccess" },
      body: t.Object({
         nick: t.Optional(t.Nullable(t.String({ maxLength: CONSTANTS.DISPLAY_NAME_MAX_LENGTH }))),
         roles: t.Optional(t.Array(t.String(), { uniqueItems: true })),
      }),
   },
);
