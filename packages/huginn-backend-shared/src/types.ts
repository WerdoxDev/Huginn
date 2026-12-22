import type { APIEmbed, APIPostAttachmentJSONBody, APIThumbnail, APIVideo, Snowflake, UserPresence, WorkerID } from "@huginnjs/shared";

export enum DBErrorType {
   INVALID_ID = "INVALID_ID",
   INVALID_PERMISSION = "INVALID_PERMISSION",
   NULL_USER = "NULL_USER",
   NULL_CHANNEL = "NULL_CHANNEL",
   NULL_MESSAGE = "NULL_MESSAGE",
   NULL_MESSAGE_PIN = "NULL_MESSAGE_PIN",
   NULL_RELATIONSHIP = "NULL_RELATIONSHIP",
   NULL_READ_STATE = "NULL_READ_STATE",
   NULL_SETTINGS = "NULL_SETTINGS",
   NULL_EMAIL_VERIFICATION = "NULL_EMAIL_VERIFICATION",
   NULL_EMOJI = "NULL_EMOJI",
   NULL_REACTION = "NULL_REACTION",
   NULL_REACTION_AGGREGATE = "NULL_REACTION_AGGREGATE",
   NULL_ROLE = "NULL_ROLE",
   NULL_GUILD = "NULL_GUILD",
   NULL_GUILD_MEMBER = "NULL_GUILD_MEMBER",
}

export enum CDNErrorType {
   FILE_NOT_FOUND = "FILE_NOT_FOUND",
   INVALID_FILE_FORMAT = "INVALID_FILE_FORMAT",
}

export type DBEmbed = Omit<APIEmbed, "thumbnail" | "video"> & {
   thumbnail?: DBThumbnail;
   video?: DBVideo;
};
export type DBThumbnail = Required<APIThumbnail>;
export type DBVideo = Required<APIVideo>;

export type DBAttachment = Omit<APIPostAttachmentJSONBody, "id"> & {
   contentType: string;
   size: number;
   url: string;
   duration?: number;
   height?: number;
   width?: number;
   flags: number;
};

export type ServerUserPresence = Omit<UserPresence, "user"> & { userId: Snowflake };

export type DBCall = { endedTimestamp?: Date; participants: Snowflake[] };

export type WebsocketOptions = {
   workerId: WorkerID;
   sessionDeleteTimeout: number;
   sessionSentMessagesLimit: number;
};

export type CommonPayload = {
   op: number;
   d?: unknown;
   t?: string;
   s?: number;
};

declare module "crossws" {
   interface PeerContext {
      sessionId: Snowflake;
      connectionEpoch: number;
   }
}

export type VideoData = {
   width: number;
   height: number;
   duration: number;
};

export type ImageData = {
   width: number;
   height: number;
};

export type AudioData = {
   duration: number;
};
