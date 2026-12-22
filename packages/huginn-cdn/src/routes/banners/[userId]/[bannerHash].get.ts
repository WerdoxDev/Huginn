import { globalPlugin } from "@huginn/backend-shared";
import Elysia, { StatusMap } from "elysia";

import { storage } from "#server";
import { extractFileInfo } from "#utils/file-utils";
import { imageSizeQuery, tryResolveImage } from "#utils/route-utils";

export const getUserBanner = new Elysia().use(globalPlugin).get(
   "/cdn/banners/:userId/:bannerHash",
   async ({ params: { userId, bannerHash }, query, global }) => {
      const size = query.size ? Number(query.size) : undefined;
      const { file, transformation } = await tryResolveImage("banners", userId, bannerHash, { width: size });

      // Cache the file if it was transformed
      if (transformation) {
         global.waitUntil(async () => {
            await storage.writeFile("banners", userId, transformation.key, file);
         });
      }

      return new Response(file.stream(), { status: StatusMap["OK"], headers: { "content-type": extractFileInfo(bannerHash).mimeType } });
   },
   { query: imageSizeQuery },
);
