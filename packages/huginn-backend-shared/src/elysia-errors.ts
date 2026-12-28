import type { Context, ElysiaCustomStatusResponse, InvertedStatusMap, StatusMap } from "elysia";

import { Errors, JsonCode, type HuginnErrorData } from "@huginnjs/shared";

import { createErrorFactory, type ErrorFactory } from "#error-factory";
import { CDNErrorType, DBErrorType } from "#types";

export class DBError extends Error {
   public constructor(
      public callerName: string,
      public type: DBErrorType,
      public cause?: string,
   ) {
      super(`Database Error => ${callerName} => ${type}: ${cause ? `(${cause})` : ""}`, {
         cause: cause,
      });
   }

   isErrorType(type: DBErrorType): boolean {
      return this.type === type;
   }
}

export class CDNError extends Error {
   public constructor(
      public callerName: string,
      public type: CDNErrorType,
      public cause?: string,
   ) {
      super(`CDN Error => ${callerName} => ${type}: ${cause ? `(${cause})` : ""}`, {
         cause: cause,
      });
   }

   isErrorType(type: CDNErrorType): boolean {
      return this.type === type;
   }
}

export function isDBError(object: unknown): object is DBError {
   if (object !== null && typeof object === "object" && object instanceof DBError) {
      return true;
   }

   return false;
}

export function isCDNError(object: unknown): object is CDNError {
   if (object !== null && typeof object === "object" && object instanceof CDNError) {
      return true;
   }

   return false;
}

export function createHuginnError<Code extends keyof InvertedStatusMap | keyof StatusMap = "Bad Request">(
   errorFactory: ErrorFactory,
   status: Context["status"],
   code?: Code,
) {
   return status(code ?? "Bad Request", errorFactory.toObject()) as ElysiaCustomStatusResponse<Code, HuginnErrorData>;
}

export function serverError(status: Context["status"]) {
   return createHuginnError(createErrorFactory(Errors.serverError()), status, "Internal Server Error");
}

export function invalidBody(status: Context["status"]) {
   return createHuginnError(createErrorFactory(Errors.invalidFormBody()), status, "Bad Request");
}

export function unauthorized(status: Context["status"]) {
   return createHuginnError(createErrorFactory(Errors.unauthorized()), status, "Unauthorized");
}

export function missingAccess(status: Context["status"]) {
   return createHuginnError(createErrorFactory(Errors.missingAccess()), status, "Forbidden");
}

export function missingPermission(status: Context["status"]) {
   return createHuginnError(createErrorFactory(Errors.missingPermission()), status, "Forbidden");
}

export function notFound(status: Context["status"]) {
   return status("Not Found", "Not Found");
}

export function forbidden(status: Context["status"]) {
   return createHuginnError(createErrorFactory(Errors.forbidden()), status, "Forbidden");
}

export function fileNotFound(status: Context["status"]) {
   return createHuginnError(createErrorFactory(Errors.fileNotFound()), status, "Not Found");
}

export function singleError<Code extends keyof InvertedStatusMap | keyof StatusMap = "OK">(error: [string, JsonCode], status: Context["status"], code?: Code) {
   return createHuginnError(createErrorFactory(error), status, code ?? "Bad Request") as ElysiaCustomStatusResponse<Code, HuginnErrorData>;
}

export function serverOnError(error: Readonly<Error>, status: Context["status"]) {
   if (!isDBError(error)) return;

   if (error.isErrorType(DBErrorType.INVALID_ID)) {
      return createHuginnError(createErrorFactory(Errors.invalidId(error.cause)), status, "Bad Request");
   }
   if (error.isErrorType(DBErrorType.INVALID_PERMISSION)) {
      return createHuginnError(createErrorFactory(Errors.invalidPermission(error.cause)), status, "Bad Request");
   }
   if (error.isErrorType(DBErrorType.NULL_USER)) {
      return createHuginnError(createErrorFactory(Errors.unknownUser(error.cause)), status, "Not Found");
   }
   if (error.isErrorType(DBErrorType.NULL_RELATIONSHIP)) {
      return createHuginnError(createErrorFactory(Errors.unknownRelationship(error.cause)), status, "Not Found");
   }
   if (error.isErrorType(DBErrorType.NULL_CHANNEL)) {
      return createHuginnError(createErrorFactory(Errors.unknownChannel(error.cause)), status, "Not Found");
   }
   if (error.isErrorType(DBErrorType.NULL_MESSAGE)) {
      return createHuginnError(createErrorFactory(Errors.unknownMessage(error.cause)), status, "Not Found");
   }
   if (error.isErrorType(DBErrorType.NULL_MESSAGE_PIN)) {
      return createHuginnError(createErrorFactory(Errors.unknownMessagePin(error.cause)), status, "Not Found");
   }
   if (error.isErrorType(DBErrorType.NULL_ROLE)) {
      return createHuginnError(createErrorFactory(Errors.unknownRole(error.cause)), status, "Not Found");
   }
   if (error.isErrorType(DBErrorType.NULL_GUILD)) {
      return createHuginnError(createErrorFactory(Errors.unknownGuild(error.cause)), status, "Not Found");
   }
   if (error.isErrorType(DBErrorType.NULL_GUILD_MEMBER)) {
      return createHuginnError(createErrorFactory(Errors.unknownGuildMember(error.cause)), status, "Not Found");
   }

   return;
}

export function cdnOnError(error: Readonly<Error>, status: Context["status"]) {
   if (!isCDNError(error)) return;

   if (error.isErrorType(CDNErrorType.FILE_NOT_FOUND)) {
      return createHuginnError(createErrorFactory(Errors.fileNotFound()), status, "Not Found");
   }
   if (error.isErrorType(CDNErrorType.INVALID_FILE_FORMAT)) {
      return createHuginnError(createErrorFactory(Errors.invalidFileFormat()), status, "Bad Request");
   }

   return;
}
