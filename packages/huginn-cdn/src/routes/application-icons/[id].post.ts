import { invalidBody, verifyJwt } from "@huginn/backend-shared";
import Elysia, { t } from "elysia";

import { storage } from "#server";
import { extractFileInfo, transformImage } from "#utils/file-utils";

const schema = t.Object({ files: t.Array(t.File()) });

export const postApplicationIcon = new Elysia().use(verifyJwt("cdn")).post(
   "/cdn/application-icons/:id",
   async ({ body, status, params: { id } }) => {
      const file = body.files[0];

      if (!file) {
         return invalidBody(status);
      }

      const name = file.name.includes(".") ? extractFileInfo(file.name).name : file.name;

      const transformedFile = await transformImage(file, { format: "webp", width: 128, height: 128 });

      await storage.writeFile("application-icons", id, `${name}.webp`, transformedFile);

      return status("Created", name);
   },
   {
      body: schema,
   },
);
