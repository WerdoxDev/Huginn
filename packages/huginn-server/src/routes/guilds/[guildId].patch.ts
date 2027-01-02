import { invalidBody, singleError } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import { prepareGuildImage } from "@huginn/backend-shared/guild-image";
import { CDNRoutes, CONSTANTS, Errors, getFileHash, type RouteLike, toArrayBuffer } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

import { dispatchToTopic } from "#utils/gateway-utils";
import { filterGuild } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";
import { cdnUpload } from "#utils/server-request";

const image = t.Optional(t.Nullable(t.String({ pattern: "^data:image/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$" })));
const schema = t.Object({
   name: t.Optional(t.String({ minLength: 1 })),
   description: t.Optional(t.Nullable(t.String())),
   icon: image,
   banner: image,
});

async function uploadGuildImage(data: ArrayBuffer | null | undefined, route: RouteLike) {
   if (data == null) return data;

   const filename = await cdnUpload<string>(route, { files: [{ data, name: getFileHash(data) }] });
   return filename.split(".")[0];
}

export const patchGuild = new Elysia().use(permissionGuard()).patch(
   "/api/guilds/:guildId",
   async ({ guildId, body, status }) => {
      const name = body.name?.trim();
      if (name === "" || (name === undefined && body.description === undefined && body.icon === undefined && body.banner === undefined)) {
         return invalidBody(status);
      }

      const description = body.description === undefined ? undefined : body.description?.trim() || null;

      const images: { icon?: ArrayBuffer | null; banner?: ArrayBuffer | null } = {};
      for (const kind of ["icon", "banner"] as const) {
         const value = body[kind];
         if (value == null) {
            images[kind] = value;
            continue;
         }

         const limit = kind === "icon" ? CONSTANTS.AVATAR_MAX_FILE_SIZE : CONSTANTS.BANNER_MAX_FILE_SIZE;
         try {
            const data = toArrayBuffer(value);
            if (data.byteLength > limit) return singleError(Errors.fileTooLarge(data.byteLength, limit), status);

            images[kind] = await prepareGuildImage(data, kind);
         } catch {
            return invalidBody(status);
         }
      }

      const icon = await uploadGuildImage(images.icon, CDNRoutes.uploadGuildIcon(guildId));
      const banner = await uploadGuildImage(images.banner, CDNRoutes.uploadBanner(guildId));
      const guild = filterGuild(await prisma.guild.editGuild(guildId, { name, description, icon, banner }));

      dispatchToTopic(guild.id, "guild_update", guild);
      return guild;
   },
   { body: schema, guildPermission: { required: ["MANAGE_GUILD"], inaccessible: "notFound" } },
);
