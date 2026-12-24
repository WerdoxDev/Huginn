import { verifyJwt } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import { selectGuildDefaults } from "@huginn/backend-shared/database/common";
import { type APIGetUserGuildsResult } from "@huginnjs/shared";
import Elysia from "elysia";

import { filterGuild } from "#utils/helpers";

export const getGuilds = new Elysia().use(verifyJwt()).get("/api/users/@me/guilds", async ({ tokenPayload, status }) => {
   const dbGuilds = await prisma.guild.getUserGuilds(tokenPayload.id, { select: selectGuildDefaults });
   const guilds: APIGetUserGuildsResult = dbGuilds.map(filterGuild);

   return status("OK", guilds);
});
