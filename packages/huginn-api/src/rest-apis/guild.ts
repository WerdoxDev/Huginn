import type {
   APIGetGuildMembersResult,
   APIGetGuildsResult,
   APIGuildChannelInput,
   APIPatchGuildMemberJSONBody,
   APIPatchGuildMemberResult,
   APIPostGuildResult,
   ChannelType,
   Snowflake,
} from "@huginnjs/shared";

import type { REST } from "../rest";

export class GuildAPI {
   public constructor(private readonly rest: REST) {}

   public getAll(): Promise<APIGetGuildsResult> {
      return this.rest.get("/guilds", { auth: true }) as Promise<APIGetGuildsResult>;
   }

   public create(name: string): Promise<APIPostGuildResult> {
      return this.rest.post("/guilds", { auth: true, body: { name } }) as Promise<APIPostGuildResult>;
   }

   public async rename(guildId: Snowflake, name: string): Promise<void> {
      await this.rest.patch(`/guilds/${guildId}`, { auth: true, body: { name } });
   }

   public async delete(guildId: Snowflake): Promise<void> {
      await this.rest.delete(`/guilds/${guildId}`, { auth: true });
   }

   public async leave(guildId: Snowflake): Promise<void> {
      await this.rest.delete(`/users/@me/guilds/${guildId}`, { auth: true });
   }

   public getMembers(guildId: Snowflake, limit?: number, after?: Snowflake): Promise<APIGetGuildMembersResult> {
      return this.rest.get(`/guilds/${guildId}/members`, {
         auth: true,
         query: new URLSearchParams({
            ...(limit !== undefined && { limit: String(limit) }),
            ...(after !== undefined && { after }),
         }),
      }) as Promise<APIGetGuildMembersResult>;
   }

   public updateMember(guildId: Snowflake, userId: Snowflake, body: APIPatchGuildMemberJSONBody): Promise<APIPatchGuildMemberResult> {
      return this.rest.patch(`/guilds/${guildId}/members/${userId}`, { auth: true, body }) as Promise<APIPatchGuildMemberResult>;
   }

   public async addMemberRole(guildId: Snowflake, userId: Snowflake, roleId: Snowflake): Promise<void> {
      await this.rest.put(`/guilds/${guildId}/members/${userId}/roles/${roleId}`, { auth: true });
   }

   public async removeMemberRole(guildId: Snowflake, userId: Snowflake, roleId: Snowflake): Promise<void> {
      await this.rest.delete(`/guilds/${guildId}/members/${userId}/roles/${roleId}`, { auth: true });
   }

   public async createChannel(guildId: Snowflake, type: ChannelType.GUILD_TEXT | ChannelType.GUILD_CATEGORY, body: APIGuildChannelInput): Promise<void> {
      await this.rest.post(`/guilds/${guildId}/channels`, { auth: true, body: { ...body, type } });
   }

   public async revokeInvite(guildId: Snowflake, code: string): Promise<void> {
      await this.rest.delete(`/guilds/${guildId}/invites/${encodeURIComponent(code)}`, { auth: true });
   }
}
