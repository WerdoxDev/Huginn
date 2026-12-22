import { CONSTANTS, resolveCdnUrl, type ImageFormats, type ImageURLOptions, type Snowflake } from "@huginnjs/shared";

import type { CDNOptions } from "./types";

import { defaultClientOptions } from "./utils";

export class CDN {
   private readonly options: CDNOptions;

   public constructor(options?: Partial<CDNOptions>) {
      this.options = { ...defaultClientOptions.cdn, ...options };
   }

   public avatar(id: Snowflake, hash: string, options?: Readonly<ImageURLOptions>): string {
      return this.dynamicMakeURL(`/avatars/${id}/${hash}`, hash, options);
   }

   public banner(id: Snowflake, hash: string, options?: Readonly<ImageURLOptions>): string {
      return this.dynamicMakeURL(`/banners/${id}/${hash}`, hash, options);
   }

   public guildIcon(id: Snowflake, hash: string, options?: Readonly<ImageURLOptions>): string {
      return this.dynamicMakeURL(`/icons/${id}/${hash}`, hash, options);
   }

   public guildBanner(id: Snowflake, hash: string, options?: Readonly<ImageURLOptions>): string {
      return this.banner(id, hash, options);
   }

   public channelIcon(id: Snowflake, hash: string, options?: Readonly<ImageURLOptions>): string {
      return this.dynamicMakeURL(`/channel-icons/${id}/${hash}`, hash, options);
   }

   public applicationIcon(id: Snowflake | number, hash: string, options?: Readonly<ImageURLOptions>): string {
      return this.makeURL(`/application-icons/${id}/${hash}`, options);
   }

   public emoji(id: string): string {
      return this.makeURL(`/emoji/${id}`, { format: "svg" });
   }

   public sticker(id: string, ex: number, hm: string): string {
      return this.asset(`stickers/${id}.webp?${new URLSearchParams({ ex: String(ex), hm })}`);
   }

   public gif(id: string, ex: number, hm: string): string {
      return this.asset(`gifs/${id}.gif?${new URLSearchParams({ ex: String(ex), hm })}`);
   }

   /** Resolve an asset path or rebase a CDN URL, preserving its signature. */
   public asset(path: string): string {
      return resolveCdnUrl(path, this.options.url);
   }

   public channelBackground(scope: Snowflake | "global", userId: Snowflake, hash: string, options?: Readonly<ImageURLOptions>): string {
      return this.dynamicMakeURL(`/channel-backgrounds/${scope}/${userId}/${hash}`, hash, options);
   }

   /**
    * Constructs the URL for the resource, checking whether or not `hash` starts with `a_` if `dynamic` is set to `true`.
    *
    * @param route - The base cdn route
    * @param hash - The hash provided by Discord for this icon
    * @param options - Optional options for the link
    */
   public dynamicMakeURL(route: string, hash: string, { forceStatic = false, ...options }: Readonly<ImageURLOptions> = {}): string {
      return this.makeURL(route, !forceStatic && hash.startsWith("a_") ? { ...options, format: "gif" } : options);
   }

   /**
    * Constructs the URL for the resource
    *
    * @param route - The base cdn route
    * @param options - The format/size options for the link
    */
   public makeURL(route: string, { format = "webp", size }: Readonly<ImageURLOptions> = {}): string {
      format = String(format).toLowerCase() as ImageFormats;

      if (CONSTANTS.ALLOWED_IMAGE_FORMATS.indexOf(format) === -1) {
         throw new RangeError(`Invalid format provided: ${format}\nMust be one of: ${CONSTANTS.ALLOWED_IMAGE_FORMATS.join(", ")}`);
      }
      if (size && CONSTANTS.ALLOWED_IMAGE_SIZES.indexOf(size) === -1) {
         throw new RangeError(`Invalid size provided: ${size}\nMust be one of: ${CONSTANTS.ALLOWED_IMAGE_SIZES.join(", ")}`);
      }

      const url = new URL(this.asset(`${route}.${format}`));
      if (size) {
         url.searchParams.set("size", String(size));
      }

      return url.toString();
   }
}
