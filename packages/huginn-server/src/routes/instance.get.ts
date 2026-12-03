import Elysia from "elysia";

import { env } from "#setup";
import { getInstanceUrls } from "#utils/instance";

export const getInstance = new Elysia().get("/api/instance", ({ request, status }) => {
   try {
      const urls = getInstanceUrls(request);
      if (!urls) return status(404, { error: "Unknown access address" });
      return { instanceId: env.INSTANCE_ID ?? "huginn", urls };
   } catch {
      return status(500, { error: "Invalid INSTANCE_URLS_BY_HOST configuration" });
   }
});
