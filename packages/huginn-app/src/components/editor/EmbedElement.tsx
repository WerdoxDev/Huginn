import type { APIEmbed } from "@huginnjs/shared";

import ExpressionPlayer from "@components/ExpressionPlayer";
import ImagePreview from "@components/ImagePreview";
import VideoPreview from "@components/VideoPreview";
import { MessageContext } from "@contexts/MessageProvider";
import { useOpen } from "@hooks/useOpen";
import { CDNRoutes, CONSTANTS, ExpressionType, constrainImageSize, resolveCdnUrl, resolveSiteEmbed } from "@huginnjs/shared";
import { useClientStore } from "@stores/clientStore";
import { useContextMenu } from "@stores/contextMenuStore";
import clsx from "clsx";
import { useContext, useMemo, useState, type MouseEvent } from "react";

export default function EmbedElement(props: {
   media?: APIEmbed["media"];
   embedType: APIEmbed["type"];
   provider?: APIEmbed["provider"];
   thumbnail?: APIEmbed["thumbnail"];
   video?: { url: string; width?: number; height?: number };
   title?: string;
   description?: string;
   url?: string;
}) {
   const { open } = useContextMenu("message");
   const { openUrl } = useOpen();
   const { message, options } = useContext(MessageContext);
   const { urls } = useClientStore();
   const media = props.media;
   const isSticker = props.embedType === "sticker";
   const isGif = props.embedType === "gif";
   const isExpression = isGif || isSticker;
   const thumbnail = media ? (media.contentType.startsWith("image/") ? { ...media, url: media.src } : undefined) : props.thumbnail;
   const video = media ? (media.contentType.startsWith("video/") ? { ...media, url: media.src } : undefined) : props.video;
   const width = media?.width ?? thumbnail?.width ?? video?.width ?? 0;
   const height = media?.height ?? thumbnail?.height ?? video?.height ?? 0;
   const maxWidth = isSticker ? CONSTANTS.STICKER_MEDIA_MAX_WIDTH : CONSTANTS.EMBED_MEDIA_MAX_WIDTH;
   const maxHeight = isSticker ? CONSTANTS.STICKER_MEDIA_MAX_HEIGHT : CONSTANTS.EMBED_MEDIA_MAX_HEIGHT;
   const scale = isExpression && width > 0 && height > 0 ? Math.max(1, Math.min(maxWidth / width, maxHeight / height)) : 1;
   const dimensions = constrainImageSize(Math.round(width * scale), Math.round(height * scale), maxWidth, maxHeight);

   const site = useMemo(() => (props.url && !isExpression ? resolveSiteEmbed(props.url) : undefined), [props.url, isExpression]);

   const isSpotify = site?.type === "spotify";
   const barebone =
      isExpression || isSpotify || (!site && props.description === undefined && props.title === undefined && !!(props.thumbnail || props.video));
   const [playingUrl, setPlayingUrl] = useState<string>();
   const playing = !!site && playingUrl === site.playerUrl;
   const playerUrl = site ? new URL(site.playerUrl) : undefined;
   if (site?.type === "youtube" && playing) playerUrl!.searchParams.set("autoplay", "1");
   const spotifyHeight = site?.type === "spotify" && ["track", "episode", "show"].includes(site.contentType) ? 152 : 352;

   function resolveMediaUrl(url: string) {
      return resolveCdnUrl(media?.type === ExpressionType.UPLOADED ? url : CDNRoutes.getExternal(url), urls!.cdn);
   }

   const thumbnailUrl = thumbnail ? resolveMediaUrl(thumbnail.url) : undefined;
   const videoUrl = video ? resolveMediaUrl(video.url) : undefined;
   const isImageGif = !video && (media ? media.contentType === "image/gif" : !!thumbnail && /\.gif(?:[?#]|$)/i.test(thumbnail.url));
   const expression =
      isExpression || isImageGif
         ? (media ?? { url: props.url ?? video?.url ?? thumbnail?.url ?? "", src: video?.url ?? thumbnail?.url ?? "", width, height })
         : undefined;

   function handleMediaContextMenu(event: MouseEvent<HTMLImageElement | HTMLVideoElement>) {
      event.stopPropagation();
      const target = event.currentTarget;
      open(
         {
            message,
            mediaUrl: target instanceof HTMLVideoElement ? videoUrl : thumbnailUrl,
            ...(target instanceof HTMLVideoElement ? { videoElement: target } : { imgElement: target }),
            ...(isSticker ? { sticker: media } : isGif ? { gif: expression } : {}),
         },
         event,
      );
   }

   function handleContextMenu(event: MouseEvent<HTMLElement>) {
      event.stopPropagation();
      open({ message, url: props.url }, event);
   }

   const playerProps = {
      width: dimensions.width,
      height: dimensions.height,
      onContextMenu: options?.disableContextMenu ? undefined : handleMediaContextMenu,
   };
   const expressionProps = {
      ...playerProps,
      originalWidth: width,
      originalHeight: height,
      kind: isSticker ? ("stickers" as const) : ("gifs" as const),
      showSaveButton: !message.isPreview,
      contentType: media?.contentType,
      filename: media?.title,
      origin: "embed" as const,
   };

   return (
      <div
         contentEditable={false}
         onContextMenu={site && !options?.disableContextMenu ? handleContextMenu : undefined}
         style={
            site
               ? { width: CONSTANTS.EMBED_MEDIA_MAX_WIDTH + (barebone ? 0 : 16), maxWidth: "100%" }
               : { maxWidth: barebone ? `${dimensions.width}px` : `${CONSTANTS.EMBED_MEDIA_MAX_WIDTH + 16}px` }
         }
      >
         <div className={clsx("my-1 flex flex-col items-start", !barebone && "bg-surface-deep rounded-lg p-2")}>
            {!isSpotify && props.provider?.name && (
               <button
                  type="button"
                  onClick={() => props.provider?.url && openUrl(props.provider.url)}
                  className={clsx("text-xs opacity-70", props.provider?.url && "cursor-pointer hover:underline")}
               >
                  {props.provider?.name}
               </button>
            )}
            {props.title && !isExpression && !isSpotify && (
               <div
                  onContextMenu={options?.disableContextMenu ? undefined : handleContextMenu}
                  className={clsx(props.url && "text-primary-500 cursor-pointer hover:underline", props.description ? "mb-1" : "mb-2")}
                  onClick={props.url ? () => openUrl(props.url!) : undefined}
               >
                  {props.title}
               </div>
            )}
            {props.description && !isExpression && !isSpotify && (
               <div className={clsx("text-sm wrap-break-word whitespace-pre-line", thumbnail && "mb-2")}>{props.description}</div>
            )}

            {site ? (
               isSpotify || playing ? (
                  <iframe
                     key={site.playerUrl}
                     src={playerUrl!.href}
                     className="block w-full rounded-lg border-0"
                     style={isSpotify ? { height: spotifyHeight } : { aspectRatio: "16 / 9" }}
                     allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                     sandbox="allow-scripts allow-same-origin allow-presentation"
                     allowFullScreen
                     referrerPolicy="strict-origin-when-cross-origin"
                     loading={isSpotify ? "lazy" : "eager"}
                  />
               ) : (
                  <button
                     type="button"
                     onClick={() => setPlayingUrl(site.playerUrl)}
                     className="group relative block aspect-video w-full cursor-pointer overflow-hidden rounded-lg bg-black"
                  >
                     {thumbnailUrl && <img src={thumbnailUrl} alt="" className="h-full w-full object-cover" loading="lazy" />}
                     <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
                        <div className="flex size-16 items-center justify-center rounded-full bg-black/50 text-white">
                           <IconMingcutePlayFill className="size-10" />
                        </div>
                     </div>
                  </button>
               )
            ) : expression && videoUrl ? (
               <ExpressionPlayer {...expressionProps} media={expression} src={videoUrl} />
            ) : expression && thumbnailUrl ? (
               <ExpressionPlayer {...expressionProps} isImage media={expression} src={thumbnailUrl} />
            ) : videoUrl ? (
               <VideoPreview {...playerProps} url={videoUrl} poster={thumbnailUrl} originalWidth={width} originalHeight={height} origin="embed" />
            ) : thumbnailUrl ? (
               <ImagePreview {...playerProps} originalWidth={width} originalHeight={height} url={thumbnailUrl} origin="embed" disableQuery />
            ) : null}
         </div>
      </div>
   );
}
