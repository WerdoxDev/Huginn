import { globalPlugin } from "@huginn/backend-shared";
import Elysia, { StatusMap } from "elysia";

import { storage } from "#server";
import { extractFileInfo } from "#utils/file-utils";
import { imageSizeQuery, tryResolveImage } from "#utils/route-utils";

export const getGuildIcon = new Elysia().use(globalPlugin).get(
   "/cdn/icons/:guildId/:iconHash",
   async ({ params: { guildId, iconHash }, query, global }) => {
      const size = query.size ? Number(query.size) : undefined;
      const { file, transformation } = await tryResolveImage("icons", guildId, iconHash, { width: size, height: size });

      // Cache the file if it was transformed
      if (transformation) {
         global.waitUntil(async () => {
            await storage.writeFile("icons", guildId, transformation.key, file);
         });
      }

      return new Response(file.stream(), { status: StatusMap["OK"], headers: { "content-type": extractFileInfo(iconHash).mimeType } });
   },
   { query: imageSizeQuery },
);
