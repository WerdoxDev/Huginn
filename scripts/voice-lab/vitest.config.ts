import { resolve } from "node:path";

export default {
   resolve: { alias: { vitest: resolve("packages/huginn-api/node_modules/vitest/dist/index.js") } },
   test: { include: ["scripts/voice-lab/*.probe.ts"] },
};
