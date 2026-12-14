import { getImageData, getVideoData } from "@huginn/backend-shared";
import { logger } from "@huginn/backend-shared/logger";
import { CacheStorage, type MarkedToken, isImageMediaType, isVideoMediaType, parseMessageLink, resolveSiteEmbed } from "@huginnjs/shared";
import { JSDOM } from "jsdom";

import type { DBEmbed } from "./types";

import { parseGuildInviteUrl } from "./helpers";
import { fetchGifItems, filterGifs } from "./klipy";

const metadataCache = new CacheStorage<string, OEmbedMetadata>(60 * 60);
// const embedCache = new CacheStorage<string, DBEmbed>(5 * 60);

type OEmbedMetadata = {
   url?: string;
   title?: string;
   width?: number;
   height?: number;
   thumbnail_url?: string;
   thumbnail_width?: number;
   thumbnail_height?: number;
   provider_name?: string;
   provider_url?: string;
   author_name?: string;
   author_url?: string;
   html?: string;
};

function toAuthor(metadata: OEmbedMetadata, name = metadata.author_name): DBEmbed["author"] {
   if (typeof name !== "string" || !name.trim()) return;
   let url: string | undefined;
   if (typeof metadata.author_url === "string") {
      try {
         const parsed = new URL(metadata.author_url);
         if (parsed.protocol === "https:" && !parsed.username && !parsed.password) url = parsed.href;
      } catch {
         // Author attribution is still useful without a valid profile URL.
      }
   }
   return { name: name.trim(), url };
}

function xPostContent(metadata: OEmbedMetadata): { text: string; authorName?: string; timestamp?: string } {
   if (typeof metadata.html !== "string") throw new Error("Missing X oEmbed HTML");
   const fragment = JSDOM.fragment(metadata.html);
   const blockquote = fragment.querySelector("blockquote.twitter-tweet");
   const paragraph = blockquote?.querySelector(":scope > p");
   if (!blockquote || !paragraph) throw new Error("Missing X oEmbed post text");
   // X puts the attribution between the post paragraph and the date link.
   const attribution = Array.from(blockquote.childNodes)
      .filter((node) => node.nodeType === node.TEXT_NODE)
      .map((node) => node.textContent)
      .join("")
      .trim();
   const authorName = attribution.match(/^—\s*(.+\s+\(@[A-Za-z0-9_]+\))$/s)?.[1]?.trim();
   const date = blockquote.querySelector(":scope > a")?.textContent?.trim();
   // The HTML supplies a calendar date; use UTC to preserve it across time zones.
   const dateTimestamp = date ? Date.parse(`${date} UTC`) : NaN;
   const timestamp = Number.isFinite(dateTimestamp) ? new Date(dateTimestamp).toISOString() : undefined;
   for (const element of paragraph.querySelectorAll("script, style")) element.remove();
   for (const br of paragraph.querySelectorAll("br")) br.replaceWith(fragment.ownerDocument.createTextNode("\n"));
   return { text: paragraph.textContent?.trim() ?? "", authorName, timestamp };
}

function toThumbnail(metadata: OEmbedMetadata): { url: string; height: number; width: number } | undefined {
   if (typeof metadata.thumbnail_url !== "string") return;
   try {
      const url = new URL(metadata.thumbnail_url);
      if (url.protocol !== "https:") return;
      const width = metadata.thumbnail_width;
      const height = metadata.thumbnail_height;
      return {
         url: url.href,
         width: typeof width === "number" && Number.isFinite(width) ? Math.max(0, Math.round(width)) : 0,
         height: typeof height === "number" && Number.isFinite(height) ? Math.max(0, Math.round(height)) : 0,
      };
   } catch {
      return;
   }
}

async function xPostThumbnail(url: string): Promise<DBEmbed["thumbnail"]> {
   try {
      const { response } = await userAgentFetch(url);
      const tags = await extractEmbedTags(response);
      const thumbnail = toThumbnail({
         thumbnail_url: tags.image,
         thumbnail_width: Number(tags.image_width),
         thumbnail_height: Number(tags.image_height),
      });

      if (!thumbnail) return;
      if (thumbnail.width && thumbnail.height) return thumbnail;

      const { response: image } = await userAgentFetch(thumbnail.url);
      if (!image.ok) return;

      const dimensions = await getImageData(await image.arrayBuffer());
      if (dimensions?.width && dimensions.height) return { ...thumbnail, ...dimensions };
   } catch (error) {
      logger.warn({ error }, "fetching X post thumbnail failed");
   }
}

/** Returns native embed data without forwarding provider HTML to clients. */
export async function generateSiteEmbed(url: string): Promise<DBEmbed | undefined> {
   const site = resolveSiteEmbed(url);
   if (!site) return;

   try {
      const metadata = await metadataCache.cacheOrGet(site.url, async () => {
         const endpoints = {
            youtube: "https://www.youtube.com/oembed",
            spotify: "https://open.spotify.com/oembed",
            x: "https://publish.x.com/oembed",
         };
         const endpoint = new URL(endpoints[site.type]);
         endpoint.searchParams.set("url", site.url);
         endpoint.searchParams.set("format", "json");

         if (site.type === "x") {
            endpoint.searchParams.set("omit_script", "true");
            endpoint.searchParams.set("hide_thread", "true");
         }

         const { response } = await userAgentFetch(endpoint);
         if (!response.ok) throw new Error(`oEmbed request failed: ${response.status}`);

         const data: unknown = await response.json();
         if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid oEmbed response");

         const metadata = data as OEmbedMetadata;
         if (site.type === "x" && !toThumbnail(metadata)) {
            const postUrl = typeof metadata.url === "string" && resolveSiteEmbed(metadata.url)?.url === site.url ? metadata.url : url;
            const thumbnail = await xPostThumbnail(postUrl);
            if (thumbnail) {
               return {
                  ...metadata,
                  thumbnail_url: thumbnail.url,
                  thumbnail_width: thumbnail.width,
                  thumbnail_height: thumbnail.height,
               };
            }
         }
         return metadata;
      });

      const xPost = site.type === "x" ? xPostContent(metadata) : undefined;

      return {
         type: "rich",
         provider: { name: metadata.provider_name, url: metadata.provider_url },
         author: toAuthor(metadata, xPost?.authorName),
         url: site.url,
         title: typeof metadata.title === "string" ? metadata.title : undefined,
         description: xPost?.text,
         timestamp: xPost?.timestamp,
         thumbnail: toThumbnail(metadata),
      };
   } catch (error) {
      logger.warn({ error, site: site.type }, "fetching site embed failed");
   }
}

export async function generateEmbedsFromContent(tokens: MarkedToken[], webOrigin: string | undefined) {
   const embeds: DBEmbed[] = [];
   const linkTokens = tokens.filter((token) => token.type === "link" && token.link?.href);

   for (const token of linkTokens) {
      try {
         if (webOrigin && parseMessageLink(token.link!.href, webOrigin)) continue;
         if (parseGuildInviteUrl(token.link!.href)) continue;

         // handle gifs from klipy.com
         if (token.link?.href.startsWith("https://klipy.com/gifs/")) {
            const slug = token.link.href.split("/").pop();
            const gif = filterGifs((await fetchGifItems([slug!])).data, { format: "webm", quality: "md" })[0];

            embeds.push({
               type: "gif",
               title: gif.title,
               url: gif.url,
               video: { url: gif.src, width: gif.width, height: gif.height },

               // thumbnail: { url: gif.preview, width: gif.width, height: gif.height },
            });
            continue;
         }

         const siteEmbed = await generateSiteEmbed(token.link!.href);
         if (siteEmbed) {
            embeds.push(siteEmbed);
            continue;
         }
         // Keep the original link when X cannot provide the post through oEmbed.
         if (resolveSiteEmbed(token.link!.href)?.type === "x") continue;

         const { contentType, response } = await userAgentFetch(token.link!.href);

         if (contentType && isImageMediaType(contentType)) {
            const thumbnailData = await getImageData(await response.arrayBuffer());
            embeds.push({
               type: contentType === "image/gif" ? "gif" : "image",
               url: response.url,
               thumbnail: {
                  width: thumbnailData?.width ?? 0,
                  height: thumbnailData?.height ?? 0,
                  url: response.url,
               },
            });
            continue;
         }

         if (contentType && isVideoMediaType(contentType)) {
            const videoData = await getVideoData(await response.arrayBuffer());
            embeds.push({
               type: "video",
               url: response.url,
               video: {
                  width: videoData?.width ?? 0,
                  height: videoData?.height ?? 0,
                  url: response.url,
               },
            });
            continue;
         }

         const metadata = await extractEmbedTags(response);
         const keys = Object.keys(metadata);

         // If we only have a url, don't do anything
         if (keys.length === 0 || (metadata.url && keys.length === 1)) {
            continue;
         }

         if (keys.length > 0) {
            // Fetch image data from embed
            let thumbnailData: { width: number; height: number } | undefined;
            if (metadata.image) {
               thumbnailData = await getImageData(metadata.image);
            }

            const provider: DBEmbed["provider"] = {};
            if (metadata.site_name) provider.name = metadata.site_name;

            embeds.push({
               type: "rich",
               provider,
               title: metadata.title,
               url: metadata.url,
               description: metadata.description,
               thumbnail: thumbnailData
                  ? {
                       url: metadata.image,
                       width: thumbnailData.width ?? 0,
                       height: thumbnailData.height ?? 0,
                    }
                  : undefined,
            });
         }
      } catch (error) {
         logger.warn({ error }, "generating link embed failed");
      }
   }

   return embeds;
}

const metaTagsMap = {
   description: "description",
   title: "title",
   "og:url": "url",
   "og:description": "description",
   "og:title": "title",
   "og:image": "image",
   "og:image:secure_url": "image",
   "og:image:width": "image_width",
   "og:image:height": "image_height",
   "og:site_name": "site_name",
   "twitter:url": "url",
   "twitter:description": "description",
   "twitter:title": "title",
   "twitter:image": "image",
   "twitter:image:src": "image",
};

export async function extractEmbedTags(response: Response): Promise<Record<string, string>> {
   try {
      // Fetch the HTML of the page
      if (!response.ok) {
         throw new Error(`HTTP error! Status: ${response.status}`);
      }

      const html = await response.text();

      // Parse the HTML
      const dom = new JSDOM(html);
      const metaTags = dom.window.document.querySelectorAll("meta");

      const metadata: Record<string, string> = {};

      for (const tag of metaTags) {
         if (!tag) {
            continue;
         }

         const tagName = tag.getAttribute("name") ?? tag.getAttribute("property");
         const tagValue = tag.getAttribute("content");
         if (!tagName || !tagValue || !Object.keys(metaTagsMap).includes(tagName)) {
            continue;
         }

         const foundKey = Object.keys(metaTagsMap).find((x) => x === tagName);
         if (!foundKey) {
            continue;
         }

         const tagEmbedName = metaTagsMap[foundKey as keyof typeof metaTagsMap];

         metadata[tagEmbedName] = tagValue;
      }

      console.log(metadata);

      if (!metadata.title) {
         const title = dom.window.document.querySelector("title");
         if (title?.text) {
            metadata.title = title.text;
         }
      }

      if (!metadata.url) {
         metadata.url = response.url;
      }

      if (metadata.image && !metadata.image.startsWith("http")) {
         metadata.image = new URL(metadata.image, response.url).toString();
      }

      return metadata;
   } catch (error) {
      logger.error(error, "fetching embed info failed");
      return {};
   }
}

export async function userAgentFetch(url: string | URL) {
   const response = await fetch(url, {
      headers: {
         "user-agent": "Mozilla/5.0 (compatible; Huginn/1.0; +https://huginn.dev)",
         "accept-language": "en",
      },
      signal: AbortSignal.timeout(10000),
   });
   const contentType = response.headers.get("Content-Type");
   return { response, contentType };
}
