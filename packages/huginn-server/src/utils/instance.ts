import { env } from "#setup";

type UrlOverrides = Partial<Record<"origin" | "webOrigin" | "api" | "gateway" | "cdn" | "voice" | "posthog", string>>;

export function getInstanceUrls(request: Request) {
   const host = request.headers.get("host") ?? "";
   const proto = request.headers.get("x-forwarded-proto")?.split(",")[0] ?? new URL(request.url).protocol.slice(0, -1);
   const protocol = proto === "https" ? "https" : "http";
   const configured: Record<string, UrlOverrides> = env.INSTANCE_URLS_BY_HOST ? JSON.parse(env.INSTANCE_URLS_BY_HOST) : {};
   if (env.INSTANCE_URLS_BY_HOST && !Object.hasOwn(configured, host)) return;

   const origin = configured[host]?.origin ?? `${protocol}://${host}`;
   const socketOrigin = origin.replace(/^http/, "ws");
   const { origin: _configuredOrigin, ...overrides } = configured[host] ?? {};
   const webOrigin = new URL(overrides.webOrigin ?? origin);
   if (
      !["http:", "https:"].includes(webOrigin.protocol) ||
      webOrigin.username ||
      webOrigin.password ||
      webOrigin.pathname !== "/" ||
      webOrigin.search ||
      webOrigin.hash
   ) {
      throw new Error("Invalid web app origin");
   }

   return {
      api: `${origin}/api`,
      gateway: `${socketOrigin}/gateway`,
      cdn: `${origin}/cdn`,
      voice: `${socketOrigin}/voice`,
      voiceApi: `${origin}/voice`,
      posthog: env.POSTHOG_HOST,
      ...overrides,
      webOrigin: webOrigin.origin,
   };
}
