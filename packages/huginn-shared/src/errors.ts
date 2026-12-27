import type { RawFile } from "./rest-types";
import type { Snowflake } from "./snowflake";

export type HuginnErrorFieldInformation = {
   code: string;
   message: string;
};

export type HuginnErrorGroupWrapper = {
   _errors: HuginnErrorFieldInformation[];
};

export type HuginnError = { [k: string]: HuginnErrorGroupWrapper | HuginnError };

export type HuginnErrorData = {
   code: number;
   errors?: HuginnError;
   message: string;
};

export type RequestBody = {
   files: RawFile[] | undefined;
   json: unknown | undefined;
};

export function isErrorResponse(error: unknown): error is HuginnErrorFieldInformation {
   return typeof Reflect.get(error as Record<string, unknown>, "message") === "string";
}

export function isErrorGroupWrapper(error: unknown): error is HuginnErrorGroupWrapper {
   return Reflect.has(error as Record<string, unknown>, "_errors");
}

export enum HttpCode {
   OK = 200,
   CREATED = 201,
   NO_CONTENT = 204,
   PARTIAL_CONTENT = 206,
   NOT_MODIFIED = 304,
   FOUND = 302,
   BAD_REQUEST = 400,
   UNAUTHORIZED = 401,
   FORBIDDEN = 403,
   NOT_FOUND = 404,
   METHOD_NOT_ALLOWED = 405,
   TOO_MANY_REQUESTS = 429,
   GATEWAY_UNAVAILABLE = 502,
   NOT_IMPLEMENTED = 501,
   SERVER_ERROR = 500,
}

// 1001 - 1999 > Unknown Things
// 2000 - 2999 > Permission & Validation Things
// 3000 - 3999 > Request Related
export enum JsonCode {
   NONE = 0,
   UNKNOWN_ACCOUNT = 1001,
   UNKNOWN_MESSAGE = 1002,
   UNKNOWN_GUILD_MEMBER = 1003,
   UNKNOWN_USER = 1004,
   UNKNOWN_CHANNEL = 1005,
   UNKNOWN_RELATIONSHIP = 1006,
   UNKNOWN_MESSAGE_PIN = 1007,
   UNKNOWN_READ_STATE = 1008,
   UNKNOWN_EMOJI = 1009,
   UNKNOWN_KNOWN_APPLICATION = 1010,
   UNKNOWN_GUILD = 1011,
   UNKNOWN_ROLE = 1012,
   UNKNOWN_BAN = 1013,
   INVALID_FORM_BODY = 2001,
   MISSING_ACCESS = 2002,
   MISSING_PERMISSION = 2003,
   INVALID_CHANNEL_TYPE = 2004,
   INVALID_RECIPIENT = 2005,
   INVALID_ID = 2006,
   REAUTHENTICATION_REQUIRED = 2007,
   FILE_TOO_LARGE = 2008,
   INVALID_URL_PROTOCOL = 2009,
   HOST_NOT_ALLOWED = 2010,
   UNSUPPORTED_CONTENT_TYPE = 2011,
   DUPLICATE_CONTRIBUTION = 2012,
   INVALID_PERMISSION = 2013,
   MULTIPLE_CHANNEL_PARENT_CHANGES = 2014,
   USERNAME_NOT_FOUND = 3001,
   RELATION_SELF_REQUEST = 3002,
   RELATION_EXISTS = 3003,
   KNOWN_APPLICATION_EXISTS = 3004,
   EMAIL_VERIFICATION_EXPIRED = 3005,
   EMAIL_VERIFICATION_INVALID = 3006,
   EMAIL_VERIFICATION_NOT_FOUND = 3007,
   UPSTREAM_FETCH_FAILED = 3008,
   PASSWORD_RESET_INVALID = 3009,
}

export enum GatewayCode {
   GOING_AWAY = 1001,
   UNKNOWN = 4000,
   UNKNOWN_OPCODE = 4001,
   DECODE_ERROR = 4002,
   NOT_AUTHENTICATED = 4003,
   AUTHENTICATION_FAILED = 4004,
   ALREADY_AUTHENTICATED = 4005,
   INVALID_SEQ = 4006,
   SESSION_TIMEOUT = 4007,
   INVALID_INTENTS = 4008,
   INVALID_SESSION = 4009,
   INTENTIONAL_CLOSE = 4010,
   NOT_AUTHORIZED = 4011,
}

export enum FieldCode {
   REQUIRED = "REQUIRED",
   SOFT_REQUIRED = "SOFT_REQUIRED",
   INVALID_LOGIN = "INVALID_LOGIN",
   WRONG_LENGTH = "INCORRECT_LENGTH",
   USERNAME_TAKEN = "USERNAME_TAKEN",
   EMAIL_IN_USE = "EMAIL_IN_USE",
   EMAIL_INVALID = "EMAIL_INVALID",
   USERNAME_INVALID = "INVALID_USERNAME",
   PASSWORD_INCORRECT = "PASSWORD_INCORRECT",
}

export enum VoiceSignallingErrorCode {
   UNKNOWN_ERROR = 0,
   UNKNOWN_PRODUCER = 1001,
   UNKNOWN_CONSUMER = 1002,
   UNKNOWN_TRANSPORT = 1003,
   UNKNOWN_MEDIA_KIND = 1004,
   WRONG_TRANSPORT_DIRECTION = 2001,
   ROUTER_CANT_CONSUME = 2002,
   WRONG_STATE = 2003,
   COMMAND_TIMEOUT = 2004,
}

export enum VoiceTransportErrorCode {
   DEVICE_NOT_INITIALIZED = 5001,
   SEND_TRANSPORT_NOT_INITIALIZED = 5002,
   RECV_TRANSPORT_NOT_INITIALIZED = 5003,
   TURN_CREDENTIAL_REQUEST_TIMEOUT = 5004,
   RELAY_NOT_CONFIGURED = 5005,
   RELAY_CREDENTIALS_UNAVAILABLE = 5006,
   PRODUCER_ALREADY_EXISTS = 5007,
   PRODUCER_NOT_FOUND = 508,
   REMOTE_PRODUCER_NOT_FOUND = 509,
   REMOTE_PRODUCER_DELETED = 5010,
   CONSUMER_NOT_FOUND = 5011,
   CONSUMER_ALREADY_EXISTS = 5012,
}

export enum OAuthCode {
   CANCELLED = "CANCELLED",
   ACCOUNT_ALREADY_CONNECTED = "ACCOUNT_ALREADY_CONNECTED",
   PROVIDER_ALREADY_CONNECTED = "PROVIDER_ALREADY_CONNECTED",
   LINK_EXPIRED = "LINK_EXPIRED",
}

// Detailed errors that happen to a normal user
export const Fields = {
   required(): [string, string] {
      return ["This field is required", FieldCode.REQUIRED];
   },
   softRequired(): [string, string] {
      return ["This field or one of the other fields is required", FieldCode.SOFT_REQUIRED];
   },
   invalidLogin(): [string, string] {
      return ["Login or password is invalid", FieldCode.INVALID_LOGIN];
   },
   wrongLength(min?: number, max?: number): [string, string] {
      let text = "";
      if (max && min) text = `This should be between ${min}-${max} characters`;
      else if (min) text = text = `This must be at least ${min} characters long`;
      else if (max) text = `This must be at most ${max} characters long`;
      else text = "This is invalid";
      return [text, FieldCode.WRONG_LENGTH];
   },
   emailInvalid(): [string, string] {
      return ["Email is invalid", FieldCode.EMAIL_INVALID];
   },
   emailInUse(): [string, string] {
      return ["Email is already registered", FieldCode.EMAIL_IN_USE];
   },
   usernameInvalid(): [string, string] {
      return ["Username can only include numbers, letters, underlines _ and fullstops .", FieldCode.USERNAME_INVALID];
   },
   usernameTaken(): [string, string] {
      return ["Username is already taken", FieldCode.USERNAME_TAKEN];
   },
   passwordIncorrect(): [string, string] {
      return ["Password is incorrect", FieldCode.PASSWORD_INCORRECT];
   },
};

// Mostly api related errors. Users will very rarely see these
export const Errors = {
   oauthProviderAlreadyConnected(): [string, JsonCode] {
      return ["This provider is already connected", JsonCode.NONE];
   },
   oauthProviderNotConnected(): [string, JsonCode] {
      return ["This provider is not connected", JsonCode.NONE];
   },
   cannotRemoveLastAuthMethod(): [string, JsonCode] {
      return ["Cannot remove the last sign-in method", JsonCode.NONE];
   },
   unauthorized(): [string, JsonCode] {
      return ["Unauthorized", JsonCode.NONE];
   },
   forbidden(): [string, JsonCode] {
      return ["Forbidden", JsonCode.NONE];
   },
   serverError(): [string, JsonCode] {
      return ["Server Error", JsonCode.NONE];
   },
   fileNotFound(): [string, JsonCode] {
      return ["File Not Found", JsonCode.NONE];
   },
   invalidFileFormat(): [string, JsonCode] {
      return ["Invalid File Format", JsonCode.NONE];
   },
   malformedBody(): [string, JsonCode] {
      return ["Malformed Body", JsonCode.NONE];
   },
   websocketFail(): [string, JsonCode] {
      return ["Websocket Upgrade Failed", JsonCode.NONE];
   },
   invalidFormBody(): [string, JsonCode] {
      return ["Invalid Form Body", JsonCode.INVALID_FORM_BODY];
   },
   unknownUser(userId?: Snowflake | Snowflake[]): [string, JsonCode] {
      return [`Unknown User (${userId})`, JsonCode.UNKNOWN_USER];
   },
   unknownChannel(channelId?: Snowflake): [string, JsonCode] {
      return [`Unknown Channel (${channelId})`, JsonCode.UNKNOWN_CHANNEL];
   },
   unknownGuild(guildId?: Snowflake): [string, JsonCode] {
      return [`Unknown Guild (${guildId})`, JsonCode.UNKNOWN_GUILD];
   },
   unknownRole(roleId?: Snowflake): [string, JsonCode] {
      return [`Unknown Role (${roleId})`, JsonCode.UNKNOWN_ROLE];
   },
   unknownBan(userId?: Snowflake): [string, JsonCode] {
      return [`Unknown Ban (${userId})`, JsonCode.UNKNOWN_BAN];
   },
   unknownMessage(messageId?: Snowflake): [string, JsonCode] {
      return [`Unknown Message (${messageId})`, JsonCode.UNKNOWN_MESSAGE];
   },
   unknownMessagePin(messageId?: Snowflake): [string, JsonCode] {
      return [`Unknown Message Pin (${messageId})`, JsonCode.UNKNOWN_MESSAGE_PIN];
   },
   unknownRelationship(relationshipId?: Snowflake): [string, JsonCode] {
      return [`Unknown Relationship (${relationshipId})`, JsonCode.UNKNOWN_RELATIONSHIP];
   },
   unknownEmoji(emojiKey?: string): [string, JsonCode] {
      return [`Unknown Emoji (${emojiKey})`, JsonCode.UNKNOWN_EMOJI];
   },
   unknownGuildMember(guildMemberId?: Snowflake): [string, JsonCode] {
      return [`Unknown Guild Member (${guildMemberId})`, JsonCode.UNKNOWN_GUILD_MEMBER];
   },
   noUserWithUsername(): [string, JsonCode] {
      return ["No user with specified username was found", JsonCode.USERNAME_NOT_FOUND];
   },
   relationshipSelfRequest(): [string, JsonCode] {
      return ["Cannot send friend request to self", JsonCode.RELATION_SELF_REQUEST];
   },
   relationshipExists(): [string, JsonCode] {
      return ["You are already friends with this user", JsonCode.RELATION_EXISTS];
   },
   missingPermission(): [string, JsonCode] {
      return ["Missing Permissions", JsonCode.MISSING_PERMISSION];
   },
   missingAccess(): [string, JsonCode] {
      return ["Missing Access", JsonCode.MISSING_ACCESS];
   },
   multipleChannelParentChanges(): [string, JsonCode] {
      return ["Only one channel's parent can be changed at a time", JsonCode.MULTIPLE_CHANNEL_PARENT_CHANGES];
   },
   invalidChannelType(): [string, JsonCode] {
      return ["Invalid Channel Type", JsonCode.INVALID_CHANNEL_TYPE];
   },
   invalidRecipient(recipientId: Snowflake): [string, JsonCode] {
      return [`Invalid Recipient (${recipientId})`, JsonCode.INVALID_RECIPIENT];
   },
   invalidId(id?: string): [string, JsonCode] {
      return [`'${id}' is not a valid Snowflake`, JsonCode.INVALID_ID];
   },
   invalidPermission(permission?: string): [string, JsonCode] {
      return [`'${permission}' is not a valid bitwise permission`, JsonCode.INVALID_PERMISSION];
   },
   knownApplicationExists(): [string, JsonCode] {
      return ["Known application with the specified name already exists", JsonCode.KNOWN_APPLICATION_EXISTS];
   },
   requireReauthentication(): [string, JsonCode] {
      return ["This action requires recent authentication. Please log in again.", JsonCode.REAUTHENTICATION_REQUIRED];
   },
   emailVerificationExpired(): [string, JsonCode] {
      return ["Verification is expired", JsonCode.EMAIL_VERIFICATION_EXPIRED];
   },
   emailVerificationInvalid(): [string, JsonCode] {
      return ["Verification code is invalid", JsonCode.EMAIL_VERIFICATION_INVALID];
   },
   emailVerificationNotFound(): [string, JsonCode] {
      return ["No pending email verification found", JsonCode.EMAIL_VERIFICATION_NOT_FOUND];
   },
   passwordResetInvalid(): [string, JsonCode] {
      return ["The password reset code is invalid or expired", JsonCode.PASSWORD_RESET_INVALID];
   },
   fileTooLarge(uploadedSize: number, maxSize: number): [string, JsonCode] {
      const uploadedMB = (uploadedSize / (1024 * 1024)).toFixed(2);
      const maxMB = (maxSize / (1024 * 1024)).toFixed(2);
      return [`File size (${uploadedMB}MB) exceeds the maximum allowed size of ${maxMB}MB`, JsonCode.FILE_TOO_LARGE];
   },
   invalidUrlProtocol(): [string, JsonCode] {
      return ["Invalid URL protocol", JsonCode.INVALID_URL_PROTOCOL];
   },
   hostNotAllowed(): [string, JsonCode] {
      return ["Host is not allowed", JsonCode.HOST_NOT_ALLOWED];
   },
   upstreamFetchFailed(): [string, JsonCode] {
      return ["Upstream fetch failed", JsonCode.UPSTREAM_FETCH_FAILED];
   },
   unsupportedContentType(): [string, JsonCode] {
      return ["Unsupported content type", JsonCode.UNSUPPORTED_CONTENT_TYPE];
   },
   duplicateContribution(): [string, JsonCode] {
      return ["Duplicate contribution", JsonCode.DUPLICATE_CONTRIBUTION];
   },
};
