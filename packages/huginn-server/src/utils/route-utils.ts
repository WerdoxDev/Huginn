import type { Endpoints } from "@octokit/types";

import { type DBAttachment, type DBEmbed, getAudioData, getImageData, getVideoData } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database/index";
import { logger } from "@huginn/backend-shared/logger";
import {
   type APIBadge,
   type APIEmbed,
   type APIPostAttachmentJSONBody,
   BADGES,
   CDNRoutes,
   CacheStorage,
   FLAG_BADGE_MAP,
   type MarkedToken,
   type Snowflake,
   type Unpacked,
   UserFlags,
   analytics,
   hasFlag,
   isAudioMediaType,
   isImageMediaType,
   isVideoMediaType,
   marked,
   organizeMarkedTokens,
   recordSpanError,
} from "@huginnjs/shared";
import { getMessaging } from "firebase-admin/messaging";
import * as semver from "semver";

import { octokit, resend } from "#server";
import { env } from "#setup";

import { cdnUpload } from "./server-request";

export function getWindowsAssetUrl(release?: Unpacked<Endpoints["GET /repos/{owner}/{repo}/releases"]["response"]["data"]>) {
   return release?.assets.find((x) => x.name.endsWith("setup.exe"))?.browser_download_url;
}

export function getLinuxAssetUrl(release?: Unpacked<Endpoints["GET /repos/{owner}/{repo}/releases"]["response"]["data"]>) {
   return release?.assets.find((x) => x.name.endsWith("tar.zst"))?.browser_download_url;
}

export function getAndroidAssetUrl(release?: Unpacked<Endpoints["GET /repos/{owner}/{repo}/releases"]["response"]["data"]>) {
   return release?.assets.find((x) => x.name.endsWith(".apk"))?.browser_download_url;
}

export function getAppPackageVersion(tagName: string) {
   return tagName.replace("app@", "");
}

const allReleasesCache = new CacheStorage<string, Endpoints["GET /repos/{owner}/{repo}/releases"]["response"]["data"]>(60 * 60); // Cache for 1 hour

export async function getAllAppReleases() {
   const releases = await allReleasesCache.cacheOrGet("releases", async () => {
      const fetchedReleases = (await octokit.rest.repos.listReleases({ owner: env.REPO_OWNER, repo: env.REPO })).data
         .filter((x) => x.tag_name.includes("app@"))
         .sort((v1, v2) => semver.rcompare(getAppPackageVersion(v1.tag_name), getAppPackageVersion(v2.tag_name)));
      return fetchedReleases;
   });
   return releases;
}

const tagsCache = new CacheStorage<string, Endpoints["GET /repos/{owner}/{repo}/tags"]["response"]["data"]>(60 * 60); // Cache for 1 hour

export async function getAllTags() {
   let page = 1;
   let allTags: Array<{ name: string }> = [];
   let hasNextPage = true;

   while (hasNextPage) {
      const response = await tagsCache.cacheOrGet(`page-${page}`, async () => {
         return (
            await octokit.rest.repos.listTags({
               owner: env.REPO_OWNER,
               repo: env.REPO,
               per_page: 100,
               page,
            })
         ).data;
      });

      allTags = allTags.concat(response);

      // Check if we received 100 tags—if so, there might be another page
      hasNextPage = response.length === 100;
      page++;
   }

   return allTags;
}

const releaseCache = new CacheStorage<string, Endpoints["GET /repos/{owner}/{repo}/releases/tags/{tag}"]["response"]["data"]>(60 * 60); // Cache for 1 hour

export async function getReleaseByTag(tag: string) {
   const release = await releaseCache.cacheOrGet(tag, async () => {
      const response = await octokit.rest.repos.getReleaseByTag({
         owner: env.REPO_OWNER,
         repo: env.REPO,
         tag,
      });
      return response.data;
   });
   return release;
}

export function getMessageTokens(content: string): MarkedToken[] {
   const tokens = marked.lexer(content);
   const organizedTokens = organizeMarkedTokens(tokens);
   return organizedTokens;
}

// export function extractLinks(input?: string): string[] {
//    const md = new markdownit({ linkify: true });
//    const tokens = md.parse(input ?? "", {});
//    const links: string[] = [];

//    for (const token of tokens) {
//       if (token.type === "inline" && token.children) {
//          for (const childToken of token.children) {
//             if (childToken.type === "link_open") {
//                links.push(childToken.attrs?.[0]?.[1] ?? "");
//             }
//          }
//       }
//    }

//    return links;
// }

export async function processEmbeds(embeds?: APIEmbed[]) {
   // Fetch image data from embeds
   const processedEmbeds: DBEmbed[] = [];
   if (embeds) {
      for (const embed of embeds) {
         let thumbnailData: { width: number; height: number } | undefined;
         if (embed.thumbnail && (!embed.thumbnail.width || !embed.thumbnail.height)) {
            thumbnailData = await getImageData(embed.thumbnail.url);
         }

         processedEmbeds.push({
            title: embed.title,
            url: embed.url,
            provider: embed.provider,
            author: embed.author,
            footer: embed.footer,
            description: embed.description,
            timestamp: embed.timestamp,
            type: embed.type,
            thumbnail: thumbnailData
               ? {
                    url: embed.thumbnail?.url ?? "",
                    width: embed.thumbnail?.width ?? thumbnailData.width ?? 0,
                    height: embed.thumbnail?.height ?? thumbnailData.height ?? 0,
                 }
               : undefined,
         });
      }
   }

   return processedEmbeds;
}

export async function processAttachments(
   attachments: APIPostAttachmentJSONBody[] | undefined,
   files: File[] | undefined | null,
   channelId: Snowflake,
   messageId: Snowflake,
) {
   const processedAttachments: DBAttachment[] = [];
   if (attachments && files) {
      for (const attachment of attachments) {
         const file = files[attachment.id];
         const fileArrayBuffer = await file.arrayBuffer();

         const name = (await cdnUpload(CDNRoutes.uploadAttachment(channelId, messageId), {
            files: [{ data: fileArrayBuffer, name: file.name, contentType: file.type }],
         })) as string;

         let dimensions: { width: number; height: number } | undefined;
         let duration: number | undefined;
         if (isImageMediaType(file.type)) {
            dimensions = await getImageData(fileArrayBuffer);
         }
         if (isVideoMediaType(file.type)) {
            const videoData = await getVideoData(fileArrayBuffer);
            if (videoData) {
               dimensions = { width: videoData.width, height: videoData.height };
               duration = videoData.duration;
            }
         }
         if (isAudioMediaType(file.type)) {
            const audioData = await getAudioData(fileArrayBuffer);
            if (audioData) {
               duration = audioData.duration;
            }
         }

         processedAttachments.push({
            contentType: file.type,
            description: attachment.description,
            size: file.size,
            filename: file.name,
            flags: 0,
            waveform: isAudioMediaType(file.type) ? attachment.waveform : undefined,
            duration: duration,
            width: dimensions?.width,
            height: dimensions?.height,
            url: `attachments/${channelId}/${messageId}/${name}`,
         });
      }
   }

   return processedAttachments;
}

export async function processRoleMentions(tokens: MarkedToken[], guildId?: Snowflake) {
   if (!guildId) return [];

   const ids = new Set<Snowflake>();
   for (const token of tokens) {
      if (token.type === "internal-mention" && token.internalMention?.type === "role") ids.add(token.internalMention.text);
   }
   if (!ids.size) return [];

   const roles = await prisma.guildRole.getRoles(guildId, { select: { id: true, name: true, mentionable: true } });
   return roles.filter((role) => role.id !== guildId && role.mentionable && ids.has(role.id));
}

function hasAudienceMention(tokens: MarkedToken[], type: "everyone" | "owner" | "here") {
   return tokens.some((token) => token.type === "internal-mention" && token.internalMention?.type === type);
}

export function getChannelAudience(tokens: MarkedToken[], guildId?: Snowflake) {
   if (hasAudienceMention(tokens, "everyone")) return "everyone";
   if (guildId && hasAudienceMention(tokens, "here")) return "here";
}

export async function processMentions(tokens: MarkedToken[], guildId?: Snowflake) {
   const userMentionTexts = tokens
      .filter((x) => x.type === "internal-mention" && x.internalMention?.type === "user")
      .map((x) => x.internalMention?.text)
      .filter((x): x is string => !!x);

   const existsFlags = await Promise.all(
      userMentionTexts.map(async (x) => {
         const exists = await prisma.user.exists({ id: BigInt(x) });
         console.log(`User mention ${x} exists: ${exists}`);
         return exists === true;
      }),
   );

   const userMentions = userMentionTexts.filter((_, i) => existsFlags[i]);

   return { userMentions, audience: getChannelAudience(tokens, guildId), mentionOwner: hasAudienceMention(tokens, "owner") };
}

export async function sendEmailVerificationEmail(receiverEmail: string, code: string) {
   if (process.env.TEST) return;

   await resend.emails.send({
      to: receiverEmail,
      from: "Huginn <noreply@mail.huginn.dev>",
      subject: "Email Verification",
      template: { id: "email-verification", variables: { VERIFICATION_CODE: code } },
   });
}

export async function sendPasswordResetEmail(receiverEmail: string, code: string) {
   if (process.env.TEST) return;

   const result = await resend.emails.send({
      to: receiverEmail,
      from: "Huginn <noreply@mail.huginn.dev>",
      subject: "Password Reset",
      template: { id: "password-reset", variables: { RESET_CODE: code } },
   });
   if (result.error) throw result.error;
}

export async function sendPasswordResetConfirmationEmail(receiverEmail: string) {
   if (process.env.TEST) return;
   const result = await resend.emails.send({
      to: receiverEmail,
      from: "Huginn <noreply@mail.huginn.dev>",
      subject: "Your Huginn password was changed",
      template: { id: "password-reset-confirmation" },
   });
   if (result.error) throw result.error;
}

export async function getUserBadges(userId: Snowflake): Promise<APIBadge[]> {
   const user = await prisma.user.getById(userId, { select: { flags: true } });
   const badges: APIBadge[] = [];

   for (const flag of Object.values(UserFlags)) {
      if (hasFlag(user.flags, flag as number)) {
         const flagBadgeType = FLAG_BADGE_MAP[flag as UserFlags];
         if (flagBadgeType) {
            badges.push(BADGES.find((x) => x.id === flagBadgeType)!);
         }
      }
   }

   return badges;
}

export async function sendPushNotification(
   userId: Snowflake,
   type: "add_message" | "ack_message",
   options: { data?: Record<string, unknown>; notificationChannelId?: string; tokens?: string[]; onlineOnly?: boolean },
) {
   return analytics.startActiveSpan("sendPushNotification", async (span) => {
      try {
         span.setAttributes({
            "params.user.id": userId,
         });

         const tokens = options.tokens ?? (await prisma.notificationToken.getByUserId(userId)).map((x) => x.token);
         span.setAttribute("tokens.count", tokens.length);

         logger.info(`sending push notification to user ${userId} with ${tokens.length} tokens`);

         if (tokens.length === 0) {
            logger.debug(`no tokens found for user ${userId}, skipping push notification`);
            span.setAttribute("skipped", true);
            return;
         }

         const data: Record<string, string> = {};
         for (const [key, value] of Object.entries({
            ...options.data,
            type,
            userId,
            // iconUrl: options.iconUrl,
            // imageUrl: options.imageUrl,
            notificationChannelId: options.notificationChannelId,
         })) {
            if (value != null) {
               data[key] = typeof value === "string" ? value : JSON.stringify(value);
            }
         }

         // Data-only Android messages are handled by MessagingService even when
         // the app is backgrounded, allowing the app to render the notification.
         const response = await getMessaging().sendEachForMulticast({
            tokens,
            android: { priority: "high", ...(options.onlineOnly && { ttl: 0 }) },
            data,
         });

         span.setAttribute("success_count", response.successCount);
         span.setAttribute("failure_count", response.failureCount);
      } catch (e) {
         recordSpanError(e);
      } finally {
         span.end();
      }
   });
}
