import { invalidBody, serverError, verifyJwt } from "@huginn/backend-shared";
import Elysia, { t } from "elysia";

import { storage } from "#server";

const schema = t.Object({ files: t.Array(t.File()) });

export const postGuildIcon = new Elysia().use(verifyJwt("cdn")).post(
   "/cdn/icons/:guildId",
   async ({ body, status, params: { guildId } }) => {
      const file = body.files[0];

      if (!file) {
         return invalidBody(status);
      }

      const stored = await storage.writeFile("icons", guildId, file.name, file);
      if (!stored) return serverError(status);

      return status("Created", file.name);
   },
   { body: schema },
);
