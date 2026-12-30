import { WorkerID, analytics, recordSpanError, snowflake } from "@huginnjs/shared";

import type { DBEmbed } from "#types";

import { Prisma } from "#database";

export const embedExtension = Prisma.defineExtension({
   model: {
      embed: {
         async createOne({ type, title, description, url, timestamp, thumbnail, video, provider, author, footer }: DBEmbed) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.embed.createOne", async (span) => {
               span.setAttributes({
                  "query.type": type,
                  "query.has_title": !!title,
                  "query.has_url": !!url,
                  "query.has_timestamp": !!timestamp,
                  "query.has_thumbnail": !!thumbnail,
                  "query.has_video": !!video,
                  "query.has_description": !!description,
                  "query.has_footer": !!footer,
               });

               try {
                  const embed = await ctx.create({
                     data: {
                        id: snowflake.generate(WorkerID.EMBED),
                        title,
                        description,
                        url,
                        type,
                        timestamp,
                        providerName: provider?.name,
                        providerUrl: provider?.url,
                        author: author
                           ? {
                                create: {
                                   id: snowflake.generate(WorkerID.EMBED_AUTHOR),
                                   name: author.name,
                                   url: author.url,
                                   iconUrl: author.iconUrl,
                                },
                             }
                           : undefined,
                     },
                  });

                  span.setAttribute("embed.id", embed.id.toString());

                  if (thumbnail) {
                     const createdThumbnail = await ctx.$parent.thumbnail.create({
                        data: {
                           id: snowflake.generate(WorkerID.THUMBNAIL),
                           url: thumbnail.url,
                           height: thumbnail.height,
                           width: thumbnail.width,
                           embed: { connect: { id: embed.id } },
                        },
                     });

                     span.setAttribute("embed.thumbnail.id", createdThumbnail.id.toString());
                  }

                  if (video) {
                     const createdVideo = await ctx.$parent.video.create({
                        data: {
                           id: snowflake.generate(WorkerID.VIDEO),
                           url: video.url,
                           height: video.height,
                           width: video.width,
                           embed: { connect: { id: embed.id } },
                        },
                     });
                     span.setAttribute("embed.video.id", createdVideo.id.toString());
                  }

                  if (footer) {
                     const createdFooter = await ctx.$parent.embedFooter.create({
                        data: {
                           id: snowflake.generate(WorkerID.EMBED_FOOTER),
                           text: footer.text,
                           iconUrl: footer.iconUrl,
                           embedId: embed.id,
                        },
                     });
                     span.setAttribute("embed.footer.id", createdFooter.id.toString());
                  }

                  return embed;
               } catch (e) {
                  recordSpanError(e);
                  throw e;
               }
            });
         },
      },
   },
});
