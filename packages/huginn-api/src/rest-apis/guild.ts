import type { APIGetGuildsResult, APIGuildChannelInput, APIPostGuildResult, ChannelType, Snowflake } from "@huginnjs/shared";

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
      await this.rest.delete(`/guilds/${guildId}/members/@me`, { auth: true });
   }

   public async createChannel(guildId: Snowflake, type: ChannelType.GUILD_TEXT | ChannelType.GUILD_CATEGORY, body: APIGuildChannelInput): Promise<void> {
      await this.rest.post(`/guilds/${guildId}/channels`, { auth: true, body: { ...body, type } });
   }

   public async revokeInvite(guildId: Snowflake, code: string): Promise<void> {
      await this.rest.delete(`/guilds/${guildId}/invites/${encodeURIComponent(code)}`, { auth: true });
   }
}
