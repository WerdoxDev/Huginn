import { UserFlags, type APIBadge, type BadgeType, type UserSettings } from "./api-types";
import { P } from "./permissions";

export const CONSTANTS = {
   USERNAME_MIN_LENGTH: 3,
   USERNAME_MAX_LENGTH: 20,
   DISPLAY_NAME_MIN_LENGTH: 1,
   DISPLAY_NAME_MAX_LENGTH: 32,
   PASSWORD_MIN_LENGTH: 6,
   OAUTH_TOKEN_EXPIRE_TIME: "5mins",
   ACCESS_TOKEN_EXPIRE_TIME: "7d",
   REFRESH_TOKEN_EXPIRE_TIME: "14d",
   REFRESH_TOKEN_EXPIRE_TIME_MS: (14 * 24 * 60 * 60 * 1000) as number,
   TOKEN_REFRESH_RETRY_DELAY_MS: 4_000,
   VOICE_TOKEN_EXPIRE_TIME: "10mins",
   VOICE_TOKEN_EXPIRE_TIME_MS: 600000, // 10 minutes
   OAUTH_HANDOFF_EXPIRE_TIME_MS: (2 * 60 * 1000) as number, // 2 minutes
   CDN_TOKEN_EXPIRE_TIME: "10mins",
   CDN_HMAC_EXPIRE_TIME: 86400,
   GIF_MAX_BYTES: 26_214_400,
   EMAIL_REGEX:
      /^(([^<>()[\]\\.,;:\s@"]+(\.[^<>()[\]\\.,;:\s@"]+)*)|.(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/ as RegExp,
   USERNAME_REGEX: /^[a-zA-Z0-9_.]*$/ as RegExp,
   HEARTBEAT_INTERVAL: 40000,
   HEARTBEAT_TOLERANCE: 15000,
   GATEWAY_SESSION_DELETE_TIMEOUT_MS: 60_000,
   GATEWAY_GUILD_CREATE_MEMBER_LIMIT: 100,
   GATEWAY_GUILD_MEMBER_LOOKUP_LIMIT: 100,
   GATEWAY_GUILD_MEMBERS_CHUNK_SIZE: 100,
   GATEWAY_SUBSCRIPTION_GUILD_LIMIT: 10,
   GATEWAY_MEMBER_LIST_CHANNEL_LIMIT: 10,
   GATEWAY_MEMBER_LIST_RANGE_LIMIT: 3,
   GATEWAY_MEMBER_LIST_RANGE_SIZE: 100,
   GATEWAY_MEMBER_LIST_ROW_LIMIT: 500,
   GATEWAY_MEMBER_LIST_OFFLINE_GUILD_LIMIT: 1_000,
   DEFAULT_EVERYONE_PERMISSIONS: (P.VIEW_CHANNEL | P.READ_MESSAGE_HISTORY | P.SEND_MESSAGES | P.ATTACH_FILES | P.CREATE_INVITE) as bigint,
   VOICE_SESSION_DELETE_TIMEOUT_MS: 60_000,
   WEBSOCKET_SESSION_SENT_MESSAGES_LIMIT: 20,
   ALLOWED_IMAGE_SIZES: [16, 32, 64, 128, 256, 512, 1_024, 2_048, 4_096] as const,
   ALLOWED_IMAGE_FORMATS: ["webp", "png", "jpg", "jpeg", "gif", "svg"] as const,
   ALLOWED_STICKER_FORMATS: ["webp", "png", "jpg", "jpeg", "gif"] as const,
   ALLOWED_VIDEO_FORMATS: ["gifv", "mp4", "webm"] as const,
   ALLOWED_AUDIO_FORMATS: ["mp3", "wav", "ogg"] as const,
   CHANNEL_NAME_MAX_LENGTH: 100,
   ATTACHMENT_MEDIA_MAX_WIDTH: 550,
   ATTACHMENT_MEDIA_MAX_HEIGHT: 350,
   EMBED_MEDIA_MAX_WIDTH: 400,
   EMBED_MEDIA_MAX_HEIGHT: 300,
   STICKER_MEDIA_MAX_WIDTH: 160,
   STICKER_MEDIA_MAX_HEIGHT: 160,
   CALL_RINGING_TIMEOUT: 10000,
   KNOWN_APPLICATION_SIMILARITY_THRESHOLD: 90,
   KNOWN_APPLICATION_IGNORED_SUBTITLES: ["demo", "trailer", "teaser", "preview", "beta", "alpha", "early access", "game", "launcher"] as string[],
   MAX_VIDEO_BITRATE: 4000000,
   MIN_VIDEO_BITRATE: 400000,
   DEFAULT_VIDEO_BITRATE: 3000000,
   MAX_AUDIO_BITRATE: 320000,
   MIN_AUDIO_BITRATE: 10000,
   DEFAULT_AUDIO_BITRATE: 64000,
   OAUTH_SENSITIVE_REAUTH_WINDOW: (60 * 60 * 1000) as number, // 1 hour
   // OAUTH_SENSITIVE_REAUTH_WINDOW: 3000,
   EMAIL_VERIFICATION_WINDOW: (10 * 60 * 1000) as number, // 10 minutes
   PASSWORD_RESET_WINDOW: (10 * 60 * 1000) as number, // 10 minutes
   EMAIL_VERIFICATION_RESEND_COOLDOWN: (30 * 1000) as number, // 30 seconds
   PASSWORD_RESET_RESEND_COOLDOWN: (30 * 1000) as number, // 30 seconds
   STICKER_MAX_BYTES: (10 * 1024 * 1024) as number, // 10MB
   AVATAR_MAX_FILE_SIZE: (8 * 1024 * 1024) as number, // 8MB
   BANNER_MAX_FILE_SIZE: (10 * 1024 * 1024) as number, // 10MB
   BIO_MAX_LENGTH: 190,
   MAX_BIG_EMOJI_COUNT: 20,
   CDN_EXTERNAL_ALLOWED_CONTENT_TYPES: [
      "image/png",
      "image/jpeg",
      "image/webp",
      "image/gif",
      "image/avif",
      "image/svg+xml",
      "video/mp4",
      "video/webm",
      "audio/mpeg",
      "audio/ogg",
      "audio/wav",
   ] as const,
   CDN_EXTERNAL_MAX_FILE_SIZE: (100 * 1024 * 1024) as number, // 100MB
   CDN_EXTERNAL_PRIVATE_HOST_PATTERNS: [
      /^localhost$/i,
      /^127\./,
      /^0\.0\.0\.0$/,
      /^10\./,
      /^172\.(1[6-9]|2\d|3[0-1])\./,
      /^192\.168\./,
      /^169\.254\./,
      /^::1$/,
      /^\[::1\]$/,
   ] as RegExp[],
   HEARTBEAT_ACK_TIMEOUT_MS: 15_000,
   VOICE_TOKEN_TIMEOUT_MS: 15_000,
   VOICE_JOIN_TIMEOUT_MS: 30_000,
   VOICE_COMMAND_TIMEOUT_MS: 15_000,
   VOICE_ICE_DISCONNECT_GRACE_MS: 5_000,
   VOICE_ICE_RETRY_INITIAL_DELAY_MS: 1_000,
   VOICE_ICE_RETRY_MAX_DELAY_MS: 30_000,
   TURN_CREDENTIAL_TIMEOUT_MS: 10_000,
};

export const DEFAULT_SERVER_SETTINGS: UserSettings = {
   status: "online",
   theme: undefined,
   pinnedChannels: [],
   channelBackgrounds: [],
   globalChannelBackground: undefined,
   voicePreferences: undefined,
};

export const FLAG_BADGE_MAP: { [key in UserFlags]?: BadgeType } = {
   [UserFlags.STAFF]: "staff",
   [UserFlags.BUG_HUNTER]: "bug_hunter",
   [UserFlags.EARLY_HUGINN_SUPPORTER]: "early_supporter",
};

export const BADGES: readonly APIBadge[] = [
   { id: "staff", color: "#5865F2", description: "Huginn Staff", icon: "" },
   { id: "bug_hunter", color: "#F04747", description: "Bug Hunter", icon: "" },
   { id: "early_supporter", color: "#FAA61A", description: "Early Huginn Supporter", icon: "" },
];
