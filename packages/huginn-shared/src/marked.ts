import { getEmojiCodepoint, getEmojiSlugsFromCodepoint, getEmojiUnicodeFromSlug } from "@huginnjs/shared";
import { marked, type TokenizerExtension } from "marked";
// import emojis from "unicode-emoji-json/data-by-emoji.json";

const spoilerExtension: TokenizerExtension = {
   name: "spoiler",
   level: "inline",
   start(src) {
      return src.indexOf("||");
   },
   tokenizer(src) {
      const match = src.match(/^\|\|([^|]+)\|\|/);
      if (match) {
         const token = {
            type: "spoiler",
            raw: match[0],
            text: match[1],
            tokens: [],
         };
         this.lexer.inlineTokens(token.text, token.tokens);
         return token;
      }
   },
};

const underlineExtension: TokenizerExtension = {
   name: "underline",
   level: "inline",
   start(src) {
      return src.indexOf("__");
   },

   tokenizer(src) {
      const match = src.match(/^__([^_]+)__/);
      if (match) {
         const token = {
            type: "underline",
            raw: match[0],
            text: match[1],
            tokens: [],
         };
         this.lexer.inlineTokens(token.text, token.tokens);
         return token;
      }
   },
};

const UNICODE_PICTOGRAPHIC_RE =
   /(\p{Regional_Indicator}{2}|\p{Extended_Pictographic}|\p{Emoji_Presentation}|[*#0-9]\ufe0f\u20e3|[*#0-9]\u20e3)(?:\u200d[\p{Extended_Pictographic}\p{Emoji_Presentation}]|[\u{1f3fb}-\u{1f3ff}]|\ufe0f|[\u{e0020}-\u{e007e}]+\u{e007f})*/u;
const UNICODE_SLUG_RE = /^:([+\-a-zA-Z0-9_]+):/;
const UNICODE_PICTOGRAPHIC_ANCHORED_RE =
   /^(\p{Regional_Indicator}{2}|\p{Extended_Pictographic}|\p{Emoji_Presentation}|[*#0-9]\ufe0f\u20e3|[*#0-9]\u20e3)(?:\u200d[\p{Extended_Pictographic}\p{Emoji_Presentation}]|[\u{1f3fb}-\u{1f3ff}]|\ufe0f|[\u{e0020}-\u{e007e}]+\u{e007f})*/u;

const anchorEmojiCache = new Map<string, RegExpExecArray | null>();
const slugEmojiCache = new Map<string, RegExpExecArray | null>();

const emojiExtension: TokenizerExtension = {
   name: "emoji",
   level: "inline",
   start(src) {
      const colon = src.indexOf(":");
      const unicodeIdx = src.search(UNICODE_PICTOGRAPHIC_RE);

      if (colon === -1) return unicodeIdx;
      if (unicodeIdx === -1) return colon;
      return Math.min(colon, unicodeIdx);
   },
   tokenizer(src) {
      let slugMatch = slugEmojiCache.get(src);
      if (slugMatch === undefined) {
         slugMatch = UNICODE_SLUG_RE.exec(src);
         slugEmojiCache.set(src, slugMatch);
      }

      let unicodeMatch = anchorEmojiCache.get(src);
      if (unicodeMatch === undefined) {
         unicodeMatch = UNICODE_PICTOGRAPHIC_ANCHORED_RE.exec(src);
         anchorEmojiCache.set(src, unicodeMatch);
      }

      let unicode = unicodeMatch?.[0];
      let slug = slugMatch?.[0];
      const codepoint = unicode ? getEmojiCodepoint(unicode) : undefined;

      const raw = (unicode || slug)!;
      if (unicode && codepoint && !slug) slug = getEmojiSlugsFromCodepoint(codepoint)?.[0];
      if (slug && !unicode) unicode = getEmojiUnicodeFromSlug(slug);

      if (unicode && slug) {
         // TODO: Id is to be used later for custom emojis
         return { type: "emoji", id: undefined, slug, unicode, raw };
      }
   },
};

const idMentionExtension: TokenizerExtension = {
   name: "user-id-mention",
   level: "inline",
   start(src: string) {
      return src.match(/<[@#]/)?.index;
   },
   tokenizer(src: string) {
      const channel = /^<#(\d+)>/.exec(src);
      if (channel) return { type: "channel-id-mention", raw: channel[0], text: channel[1] };

      const role = /^<@&(\d+)>/.exec(src);
      if (role) return { type: "role-id-mention", raw: role[0], text: role[1] };

      const match = /^<@(\d*)>/.exec(src);
      if (match) {
         return { type: "user-id-mention", raw: match[0], text: match[1] };
      }
   },
};

const audienceMentionExtension: TokenizerExtension = {
   name: "user-everyone-mention",
   level: "inline",
   start(src) {
      return src.match(/@(everyone|all|here)\b/i)?.index;
   },
   tokenizer(src, tokens) {
      // An @ inside an email address must not notify a channel.
      if (/[\p{L}\p{N}_.+%-]$/u.test(tokens.at(-1)?.raw ?? "")) return;
      const match = /^@(everyone|all|here)(?![\p{L}\p{N}_])/iu.exec(src);
      if (match) {
         return { type: match[1].toLowerCase() === "here" ? "user-here-mention" : "user-everyone-mention", raw: match[0], text: match[1] };
      }
   },
};

const userOwnerMentionExtension: TokenizerExtension = {
   name: "user-owner-mention",
   level: "inline",
   start(src) {
      return src.match(/@(owner|leader)\b/i)?.index;
   },
   tokenizer(src) {
      const match = /^@(owner|leader)\b/i.exec(src);
      if (match) {
         return { type: "user-owner-mention", raw: match[0], text: match[1] };
      }
   },
};

const userMentionExtension: TokenizerExtension = {
   name: "user-mention",
   level: "inline",
   start(src) {
      return src.indexOf("@");
   },
   tokenizer(src, tokens) {
      if (src.startsWith("<@") || tokens.at(-1)?.raw.endsWith("<")) return;
      const match = /^@([\p{L}\p{M}\p{N}_.-]*)/u.exec(src);
      if (match) {
         return {
            type: "user-mention",
            raw: match[0],
            text: match[1],
            queryIndex: 1, // the index at which the cursor must be placed to start the query for autocomplete. 1 means after the @ symbol.
         };
      }
   },
};

const modifiedMarked: typeof marked = marked.use({
   tokenizer: {
      html: () => undefined,
      tag: () => undefined,
   },
   extensions: [
      spoilerExtension,
      underlineExtension,
      emojiExtension,
      userMentionExtension,
      audienceMentionExtension,
      userOwnerMentionExtension,
      idMentionExtension,
   ],
});

export { modifiedMarked as marked };
