export type CustomEmbed = {
   url: string;
} & ({ type: "youtube"; videoId: string; playerUrl: string } | { type: "spotify"; contentType: string; playerUrl: string } | { type: "x"; postId: string });

export type PlayerSiteEmbed = Extract<CustomEmbed, { playerUrl: string }>;

const youtubeHosts = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"]);
const spotifyTypes = new Set(["track", "album", "artist", "playlist", "episode", "show"]);
const xHosts = new Set(["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com", "m.twitter.com"]);

function youtubeStartTime(value: string | null) {
   if (!value) return 0;
   if (/^\d+$/.test(value)) return Math.min(Number(value), 2147483647);
   const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
   if (!match) return 0;
   return Math.min(Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0), 2147483647);
}

/** Recognizes supported public URLs and constructs canonical embed data from validated IDs only. */
export function resolveSiteEmbed(value: string): CustomEmbed | undefined {
   let url: URL;
   try {
      url = new URL(value);
   } catch {
      return;
   }
   if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) return;

   if (xHosts.has(url.hostname)) {
      const match = /^\/(?:[a-zA-Z0-9_]{1,15}\/status|i\/web\/status|i\/status)\/([1-9]\d{0,19})(?:\/(?:photo|video)\/[1-4])?\/?$/.exec(url.pathname);
      if (!match) return;
      const postId = match[1];
      return { type: "x", postId, url: `https://x.com/i/status/${postId}` };
   }

   if (youtubeHosts.has(url.hostname) || url.hostname === "youtu.be" || url.hostname === "www.youtu.be") {
      const path = url.pathname.split("/").filter(Boolean);
      const shortLink = url.hostname === "youtu.be" || url.hostname === "www.youtu.be";
      let videoId: string | null | undefined;
      if (shortLink && path.length === 1) {
         videoId = path[0];
      } else if (!shortLink && url.pathname === "/watch") {
         videoId = url.searchParams.get("v");
      } else if (!shortLink && path.length === 2 && ["shorts", "embed", "live"].includes(path[0])) {
         videoId = path[1];
      }
      if (!videoId || !/^[\w-]{11}$/.test(videoId)) return;

      const start = youtubeStartTime(url.searchParams.get("t") ?? url.searchParams.get("start") ?? new URLSearchParams(url.hash.slice(1)).get("t"));
      const canonical = new URL("https://www.youtube.com/watch");
      canonical.searchParams.set("v", videoId);
      const player = new URL(`https://www.youtube.com/embed/${videoId}`);
      player.searchParams.set("playsinline", "1");
      if (start) {
         canonical.searchParams.set("t", `${start}s`);
         player.searchParams.set("start", String(start));
      }
      return { type: "youtube", videoId, url: canonical.href, playerUrl: player.href };
   }

   if (url.hostname === "open.spotify.com") {
      const path = url.pathname.split("/").filter(Boolean);
      if (/^intl-[a-z-]+$/i.test(path[0] ?? "")) path.shift();
      if (path[0] === "embed") path.shift();
      const [contentType, id] = path;
      if (path.length !== 2 || !spotifyTypes.has(contentType) || !/^[a-zA-Z0-9]{22}$/.test(id)) return;
      return {
         type: "spotify",
         contentType,
         url: `https://open.spotify.com/${contentType}/${id}`,
         playerUrl: `https://open.spotify.com/embed/${contentType}/${id}`,
      };
   }

   // const path = url.pathname.split("/").filter(Boolean);
   // if (url.hostname === "github.com" || url.hostname === "www.github.com") {
   //    const [owner, rawRepository, resource, number] = path;
   //    const repository = rawRepository?.replace(/\.git$/, "");
   //    if (!/^[a-zA-Z0-9-]{1,39}$/.test(owner ?? "") || !repository || !/^[\w.-]+$/.test(repository) || /^\.+$/.test(repository)) return;
   //    const root = `https://github.com/${owner}/${repository}`;
   //    const github = { provider: { name: "GitHub", url: "https://github.com" }, owner, repository };
   //    if (path.length === 2) return { ...github, site: "github", resource: "repository", url: root };
   //    if (path.length === 4 && ["issues", "pull"].includes(resource) && /^[1-9]\d*$/.test(number)) {
   //       return { ...github, site: "github", resource: resource === "issues" ? "issue" : "pull", number, url: `${root}/${resource}/${number}` };
   //    }
   // }
}
