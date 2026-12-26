import { mock } from "bun:test";

import "./fixtures";

export async function start(port: number) {
   mock.module(import.meta.resolve("../../packages/huginn-voice/src/env.ts"), () => ({
      env: { MEDIA_LISTEN_INFOS: `udp:${port}:127.0.0.1:127.0.0.1;tcp:${port}:127.0.0.1:127.0.0.1` },
   }));
   const media = await import("../../packages/huginn-voice/src/mediasoup");
   const { VoiceWebsocket } = await import("../../packages/huginn-voice/src/voice-websocket");
   await media.runMediasoupWorker();
   return { media, ws: new VoiceWebsocket() };
}

if (import.meta.main) {
   const { media } = await start(42481);
   const routers = await Promise.all([media.createRouter("a"), media.createRouter("a")]);
   console.log(routers[0] === routers[1], media.routers.size);
   process.exit(0);
}
