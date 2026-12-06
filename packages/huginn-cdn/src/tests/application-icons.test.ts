import { testHandler } from "@huginn/backend-shared";
import { getFileHash } from "@huginnjs/shared";
import { describe, expect, test } from "bun:test";
import path from "node:path";
import sharp from "sharp";

import { cdnTokenHeader } from "./utils";

describe("POST /application-icons/:id", () => {
   test("requires CDN authentication", async () => {
      const formData = new FormData();
      formData.append("files[0]", Bun.file(path.resolve(__dirname, "pixel.png")), "pixel.png");

      const result = testHandler("/cdn/application-icons/123", {}, "POST", formData);
      expect(result).rejects.toThrow("Unauthorized");
   });

   test("converts an extensionless SVG application icon to WebP at its original hash", async () => {
      const svg = new TextEncoder().encode(`<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 128">
   <rect width="180" height="100" fill="blue" />
</svg>`);
      const hash = getFileHash(svg.buffer);
      const formData = new FormData();
      formData.append("files[0]", new Blob([svg]), hash);

      const upload = (await testHandler("/cdn/application-icons/123", await cdnTokenHeader(), "POST", formData, true)) as Response;
      expect(upload.status).toBe(201);
      expect(await upload.text()).toBe(hash);

      const download = (await testHandler(`/cdn/application-icons/123/${hash}.webp`, {}, "GET", undefined, true)) as Response;
      expect(download.status).toBe(200);
      expect(download.headers.get("content-type")).toBe("image/webp");

      const image = await sharp(Buffer.from(await download.arrayBuffer())).metadata();
      expect(image).toMatchObject({ format: "webp", width: 128, height: 64, hasAlpha: true });
   });
});
