import type {
   APIDeleteDMChannelResult,
   APIGetChannelByIdResult,
   APIGetChannelMessagesResult,
   APIGetChannelPermissionsResult,
   APIGetChannelPinsResult,
   APIGetChannelInvitesResult,
   APIGetMessageByIdResult,
   APIGetUserChannelsResult,
   APIPatchDMChannelJSONBody,
   APIPatchDMChannelResult,
   APIPatchGuildChannelJSONBody,
   APIPatchMessageJSONBody,
   APIPatchMessageResult,
   APIPostMessageJSONBody,
   APIPostMessageResult,
   APIPostChannelSearchJSONBody,
   APIPostChannelSearchResult,
   APIPutChannelPinResult,
   APIPostDMChannelJSONBody,
   APIPostDMChannelResult,
   APIPostChannelInviteResult,
   RawFile,
   Snowflake,
} from "@huginnjs/shared";

import { Routes, resolveImage } from "@huginnjs/shared";

import type { REST } from "../rest";

export class ChannelAPI {
   private readonly rest: REST;

   public constructor(rest: REST) {
      this.rest = rest;
   }

   public async get(channelId: Snowflake): Promise<APIGetChannelByIdResult> {
      return this.rest.get(Routes.channel(channelId), {
         auth: true,
      }) as Promise<APIGetChannelByIdResult>;
   }

   public async getAll(): Promise<APIGetUserChannelsResult> {
      return this.rest.get(Routes.userChannels(), {
         auth: true,
      }) as Promise<APIGetUserChannelsResult>;
   }

   public getMemberPermissions(channelId: Snowflake, userId: Snowflake): Promise<APIGetChannelPermissionsResult> {
      return this.rest.get(Routes.channelMemberPermissions(channelId, userId), { auth: true }) as Promise<APIGetChannelPermissionsResult>;
   }

   public getRolePermissions(channelId: Snowflake, roleId: Snowflake): Promise<APIGetChannelPermissionsResult> {
      return this.rest.get(Routes.channelRolePermissions(channelId, roleId), { auth: true }) as Promise<APIGetChannelPermissionsResult>;
   }

   public getInvites(channelId: Snowflake): Promise<APIGetChannelInvitesResult> {
      return this.rest.get(Routes.channelInvites(channelId), { auth: true }) as Promise<APIGetChannelInvitesResult>;
   }

   public createInvite(channelId: Snowflake, maxAge: number): Promise<APIPostChannelInviteResult> {
      return this.rest.post(Routes.channelInvites(channelId), { auth: true, body: { maxAge } }) as Promise<APIPostChannelInviteResult>;
   }

   public async getMessage(channelId: Snowflake, messageId: Snowflake): Promise<APIGetMessageByIdResult> {
      return this.rest.get(Routes.channelMessage(channelId, messageId), {
         auth: true,
      }) as Promise<APIGetMessageByIdResult>;
   }

   public async getMessages(
      channelId: Snowflake,
      limit?: number,
      before?: Snowflake,
      after?: Snowflake,
      around?: Snowflake,
   ): Promise<APIGetChannelMessagesResult> {
      return this.rest.get(Routes.channelMessages(channelId), {
         auth: true,
         query: new URLSearchParams({
            ...(limit && { limit: limit.toString() }),
            ...(before && { before: before.toString() }),
            ...(after && { after: after.toString() }),
            ...(around && { around: around.toString() }),
         }),
      }) as Promise<APIGetChannelMessagesResult>;
   }

   public async searchMessages(body: APIPostChannelSearchJSONBody): Promise<APIPostChannelSearchResult> {
      return this.rest.post(Routes.channelSearch(), {
         auth: true,
         body,
      }) as Promise<APIPostChannelSearchResult>;
   }

   public async getPinnedMessages(channelId: Snowflake, limit?: number, before?: Snowflake): Promise<APIGetChannelPinsResult> {
      return this.rest.get(Routes.channelMessagePins(channelId), {
         auth: true,
         query: new URLSearchParams({
            ...(limit && { limit: limit.toString() }),
            ...(before && { before: before.toString() }),
         }),
      }) as Promise<APIGetChannelPinsResult>;
   }

   public async createDM(body: APIPostDMChannelJSONBody): Promise<APIPostDMChannelResult> {
      return this.rest.post(Routes.userChannels(), {
         body,
         auth: true,
      }) as Promise<APIPostDMChannelResult>;
   }

   public async editDM(channelId: Snowflake, body: APIPatchDMChannelJSONBody): Promise<APIPatchDMChannelResult> {
      const resolvedBody: APIPatchDMChannelJSONBody = {
         ...body,
         icon: body.icon && (await resolveImage(body.icon)),
      };

      return this.rest.patch(Routes.channel(channelId), {
         body: resolvedBody,
         auth: true,
      }) as Promise<APIPatchDMChannelResult>;
   }

   public async editGuildChannel(channelId: Snowflake, body: APIPatchGuildChannelJSONBody): Promise<void> {
      await this.rest.patch(Routes.channel(channelId), { body, auth: true });
   }

   public async addRecipient(channelId: Snowflake, recipientId: Snowflake): Promise<unknown> {
      return this.rest.put(Routes.channelRecipient(channelId, recipientId), { auth: true });
   }

   public async removeRecipient(channelId: Snowflake, recipientId: Snowflake): Promise<unknown> {
      return this.rest.delete(Routes.channelRecipient(channelId, recipientId), { auth: true });
   }

   public async deleteDM(channelId: Snowflake): Promise<APIDeleteDMChannelResult> {
      return this.rest.delete(Routes.channel(channelId), {
         auth: true,
      }) as Promise<APIDeleteDMChannelResult>;
   }

   public async deleteGuildChannel(channelId: Snowflake): Promise<void> {
      await this.rest.delete(Routes.channel(channelId), { auth: true });
   }

   public async createMessage(
      channelId: Snowflake,
      body: APIPostMessageJSONBody,
      files?: RawFile[],
      onUploadProgress?: (event: ProgressEvent) => void,
      signal?: AbortSignal,
   ): Promise<APIPostMessageResult> {
      return this.rest.post(Routes.channelMessages(channelId), {
         body,
         auth: true,
         files,
         xhr: { enabled: true, onUploadProgress, signal },
      }) as Promise<APIPostMessageResult>;
   }

   public async editMessage(channelId: Snowflake, messageId: Snowflake, body: APIPatchMessageJSONBody): Promise<APIPatchMessageResult> {
      return this.rest.patch(Routes.channelMessage(channelId, messageId), {
         body,
         auth: true,
      }) as Promise<APIPatchMessageResult>;
   }

   public async deleteMessage(channelId: Snowflake, messageId: Snowflake): Promise<unknown> {
      return this.rest.delete(Routes.channelMessage(channelId, messageId), { auth: true });
   }

   public async pinMessage(channelId: Snowflake, messageId: Snowflake): Promise<APIPutChannelPinResult> {
      return this.rest.put(Routes.channelMessagePin(channelId, messageId), { auth: true }) as Promise<APIPutChannelPinResult>;
   }

   public async unpinMessage(channelId: Snowflake, messageId: Snowflake): Promise<unknown> {
      return this.rest.delete(Routes.channelMessagePin(channelId, messageId), { auth: true });
   }

   public async typing(channelId: Snowflake): Promise<unknown> {
      return this.rest.post(Routes.channelTyping(channelId), { auth: true });
   }

   public async ackMessage(channelId: Snowflake, messageId: Snowflake): Promise<unknown> {
      return this.rest.post(Routes.channelMessageAck(channelId, messageId), { auth: true });
   }

   /**
    * @param recipients the individual recipients to ring. passing `null` will ring all recipients
    */
   public async ring(channelId: Snowflake, recipients: Snowflake[] | null): Promise<unknown> {
      return this.rest.post(Routes.channelRing(channelId), {
         auth: true,
         body: { recipients: recipients ?? null },
      });
   }
}
