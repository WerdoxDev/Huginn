import { recordSpanError, type Snowflake } from "@huginnjs/shared";

import { Prisma, type BaseExtensions } from "#database";
import { DBError, isDBError } from "#elysia-errors";
import { DBErrorType } from "#types";

export function assertError(error: Error | null, type: DBErrorType) {
   // let actualError = error;
   // if (error instanceof Error) {
   // 	actualError = error.cause as DBError;
   // }

   return error && isDBError(error) && error.isErrorType(type);
}

export function isValidId(id: unknown): id is Snowflake {
   // Snowflakes must fit in a nonnegative PostgreSQL BIGINT.
   return typeof id === "string" && /^\d{1,19}$/.test(id) && BigInt(id) < 1n << 63n;
}

export function assertId(methodName: string, ...ids: (Snowflake | undefined)[]) {
   for (const id of ids) {
      assertCondition(methodName, !isValidId(id), DBErrorType.INVALID_ID, id);
   }
}

export function assertPermission(methodName: string, ...permissions: (Snowflake | undefined)[]) {
   let lastValidIndex = -1;
   try {
      for (const [i, id] of permissions.entries()) {
         BigInt(id!);
         lastValidIndex = i;
      }
      // oxlint-disable-next-line no-unused-vars
   } catch (e) {
      const error = new DBError(methodName, DBErrorType.INVALID_PERMISSION, permissions[lastValidIndex + 1]);
      recordSpanError(error);
      throw error;
   }
}

export function assertObj<T>(methodName: string, obj: T, errorType: DBErrorType, cause?: string): asserts obj is NonNullable<T> {
   if (obj === null || typeof obj !== "object") {
      const error = new DBError(methodName, errorType, cause);
      recordSpanError(error);
      throw error;
   }
}

export function assertCondition(methodName: string, shouldThrow: boolean, errorType: DBErrorType, cause?: string) {
   if (shouldThrow) {
      const error = new DBError(methodName, errorType, cause);
      recordSpanError(error);
      throw error;
   }
}

type ExtensionModels = Record<Uncapitalize<Prisma.ModelName>, object>;
type ReadStateId = { userId: Snowflake; channelId: Snowflake };
type ReactionId = { channelId: Snowflake; messageId: Snowflake; userId: Snowflake; emojiKey: string };
type ReactionAggregateId = { messageId: Snowflake; emojiKey: string };
type RoleId = { guildId: Snowflake; roleId: Snowflake };
type GuildMemberId = { guildId: Snowflake; userId: Snowflake };

// Normal ID error types
export async function assertExists(
   client: ExtensionModels,
   methodName: string,
   errorType:
      | DBErrorType.NULL_USER
      | DBErrorType.NULL_CHANNEL
      | DBErrorType.NULL_MESSAGE
      | DBErrorType.NULL_MESSAGE_PIN
      | DBErrorType.NULL_RELATIONSHIP
      | DBErrorType.NULL_EMOJI
      | DBErrorType.NULL_GUILD,
   ids: (Snowflake | undefined)[],
): Promise<void>;

// Compound ID error types
export async function assertExists(client: ExtensionModels, methodName: string, errorType: DBErrorType.NULL_READ_STATE, ids: ReadStateId[]): Promise<void>;
export async function assertExists(client: ExtensionModels, methodName: string, errorType: DBErrorType.NULL_REACTION, ids: ReactionId[]): Promise<void>;
export async function assertExists(client: ExtensionModels, methodName: string, errorType: DBErrorType.NULL_ROLE, ids: RoleId[]): Promise<void>;
export async function assertExists(client: ExtensionModels, methodName: string, errorType: DBErrorType.NULL_GUILD_MEMBER, ids: GuildMemberId[]): Promise<void>;
export async function assertExists(
   client: ExtensionModels,
   methodName: string,
   errorType: DBErrorType.NULL_REACTION_AGGREGATE,
   ids: ReactionAggregateId[],
): Promise<void>;
// Implementation signature (not visible to callers)
export async function assertExists(
   client: ExtensionModels,
   methodName: string,
   errorType: DBErrorType,
   ids: Array<Snowflake | undefined> | number[] | ReadStateId[] | ReactionId[] | ReactionAggregateId[] | RoleId[] | GuildMemberId[],
): Promise<void> {
   const db = client as BaseExtensions;

   if (errorType === DBErrorType.NULL_USER) {
      await db.user.assertUsersExist(methodName, ids as Snowflake[]);
   } else if (errorType === DBErrorType.NULL_CHANNEL) {
      await db.channel.assertChannelsExist(methodName, ids as Snowflake[]);
   } else if (errorType === DBErrorType.NULL_MESSAGE) {
      await db.message.assertMessagesExist(methodName, ids as Snowflake[]);
   } else if (errorType === DBErrorType.NULL_MESSAGE_PIN) {
      await db.messagePin.assertMessagePinExist(methodName, ids as Snowflake[]);
   } else if (errorType === DBErrorType.NULL_RELATIONSHIP) {
      await db.relationship.assertRelationshipsExist(methodName, ids as Snowflake[]);
   } else if (errorType === DBErrorType.NULL_READ_STATE) {
      await db.readState.assertReadStatesExist(methodName, ids as ReadStateId[]);
   } else if (errorType === DBErrorType.NULL_REACTION) {
      await db.reaction.assertReactionsExist(methodName, ids as ReactionId[]);
   } else if (errorType === DBErrorType.NULL_REACTION_AGGREGATE) {
      await db.reactionAggregate.assertReactionAggregatesExist(methodName, ids as ReactionAggregateId[]);
   } else if (errorType === DBErrorType.NULL_ROLE) {
      await db.guildRole.assertRolesExist(methodName, ids as RoleId[]);
   } else if (errorType === DBErrorType.NULL_GUILD) {
      await db.guild.assertGuildsExist(methodName, ids as Snowflake[]);
   } else if (errorType === DBErrorType.NULL_GUILD_MEMBER) {
      await db.guildMember.assertGuildMembersExist(methodName, ids as GuildMemberId[]);
   }
}

export function isPrismaError(object: unknown): object is (
   | Prisma.PrismaClientKnownRequestError
   | Prisma.PrismaClientUnknownRequestError
   | Prisma.PrismaClientValidationError
) & {
   cause: string;
} {
   if (
      object !== null &&
      typeof object === "object" &&
      (object instanceof Prisma.PrismaClientKnownRequestError ||
         object instanceof Prisma.PrismaClientUnknownRequestError ||
         object instanceof Prisma.PrismaClientValidationError)
   ) {
      return true;
   }

   return false;
}
