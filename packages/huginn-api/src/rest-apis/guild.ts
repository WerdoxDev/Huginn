import type {
   APIGetGuildBanResult,
   APIGetGuildBansResult,
   APIGetGuildChannelsResult,
   APIGetGuildInvitesResult,
   APIGetGuildMemberResult,
   APIGetGuildMembersResult,
   APIGetGuildRoleResult,
   APIGetGuildRolesResult,
   APIGetInviteResult,
   APIGetUserGuildsResult,
   APIGuild,
   APIGuildChannelInput,
   APIPatchGuildJSONBody,
   APIPatchGuildResult,
   APIPatchGuildMemberJSONBody,
   APIPatchGuildMemberResult,
   APIPatchGuildRoleJSONBody,
   APIPatchGuildChannelPositionJSONBody,
   APIPatchGuildRolePositionJSONBody,
   APIPatchGuildRolePositionResult,
   APIPatchGuildRoleResult,
   APIPostGuildResult,
   APIPostGuildRoleJSONBody,
   APIPostGuildRoleResult,
   APIPostInviteResult,
   APIPutGuildBanJSONBody,
   ChannelType,
   Snowflake,
} from "@huginnjs/shared";

import { resolveImage, Routes } from "@huginnjs/shared";

import type { REST } from "../rest";

export class GuildAPI {
   public constructor(private readonly rest: REST) {}

   public get(guildId: Snowflake): Promise<APIGuild> {
      return this.rest.get(Routes.guild(guildId), { auth: true }) as Promise<APIGuild>;
   }

   public getAll(): Promise<APIGetUserGuildsResult> {
      return this.rest.get(Routes.userGuilds(), { auth: true }) as Promise<APIGetUserGuildsResult>;
   }

   public create(name: string): Promise<APIPostGuildResult> {
      return this.rest.post(Routes.guilds(), { auth: true, body: { name } }) as Promise<APIPostGuildResult>;
   }

   public async update(guildId: Snowflake, body: APIPatchGuildJSONBody): Promise<APIPatchGuildResult> {
      const icon = body.icon && (await resolveImage(body.icon));
      const banner = body.banner && (await resolveImage(body.banner));

      return this.rest.patch(Routes.guild(guildId), { auth: true, body: { ...body, icon, banner } }) as Promise<APIPatchGuildResult>;
   }

   public async rename(guildId: Snowflake, name: string): Promise<void> {
      await this.update(guildId, { name });
   }

   public async delete(guildId: Snowflake): Promise<void> {
      await this.rest.delete(Routes.guild(guildId), { auth: true });
   }

   public async leave(guildId: Snowflake): Promise<void> {
      await this.rest.delete(Routes.userGuild(guildId), { auth: true });
   }

   public getMember(guildId: Snowflake, userId: Snowflake): Promise<APIGetGuildMemberResult> {
      return this.rest.get(Routes.guildMember(guildId, userId), { auth: true }) as Promise<APIGetGuildMemberResult>;
   }

   public getMembers(guildId: Snowflake, limit?: number, after?: Snowflake): Promise<APIGetGuildMembersResult> {
      return this.rest.get(Routes.guildMembers(guildId), {
         auth: true,
         query: new URLSearchParams({
            ...(limit !== undefined && { limit: String(limit) }),
            ...(after !== undefined && { after }),
         }),
      }) as Promise<APIGetGuildMembersResult>;
   }

   public updateMember(guildId: Snowflake, userId: Snowflake, body: APIPatchGuildMemberJSONBody): Promise<APIPatchGuildMemberResult> {
      return this.rest.patch(Routes.guildMember(guildId, userId), { auth: true, body }) as Promise<APIPatchGuildMemberResult>;
   }

   public async addMemberRole(guildId: Snowflake, userId: Snowflake, roleId: Snowflake): Promise<void> {
      await this.rest.put(Routes.guildMemberRole(guildId, userId, roleId), { auth: true });
   }

   public async removeMemberRole(guildId: Snowflake, userId: Snowflake, roleId: Snowflake): Promise<void> {
      await this.rest.delete(Routes.guildMemberRole(guildId, userId, roleId), { auth: true });
   }

   public getBans(guildId: Snowflake, limit?: number, before?: Snowflake, after?: Snowflake): Promise<APIGetGuildBansResult> {
      return this.rest.get(Routes.guildBans(guildId), {
         auth: true,
         query: new URLSearchParams({
            ...(limit !== undefined && { limit: String(limit) }),
            ...(before !== undefined && { before }),
            ...(after !== undefined && { after }),
         }),
      }) as Promise<APIGetGuildBansResult>;
   }

   public getBan(guildId: Snowflake, userId: Snowflake): Promise<APIGetGuildBanResult> {
      return this.rest.get(Routes.guildBan(guildId, userId), { auth: true }) as Promise<APIGetGuildBanResult>;
   }

   public async ban(guildId: Snowflake, userId: Snowflake, body: APIPutGuildBanJSONBody = {}): Promise<void> {
      await this.rest.put(Routes.guildBan(guildId, userId), { auth: true, body });
   }

   public async unban(guildId: Snowflake, userId: Snowflake): Promise<void> {
      await this.rest.delete(Routes.guildBan(guildId, userId), { auth: true });
   }

   public getRoles(guildId: Snowflake): Promise<APIGetGuildRolesResult> {
      return this.rest.get(Routes.guildRoles(guildId), { auth: true }) as Promise<APIGetGuildRolesResult>;
   }

   public getRole(guildId: Snowflake, roleId: Snowflake): Promise<APIGetGuildRoleResult> {
      return this.rest.get(Routes.guildRole(guildId, roleId), { auth: true }) as Promise<APIGetGuildRoleResult>;
   }

   public createRole(guildId: Snowflake, body: APIPostGuildRoleJSONBody = {}): Promise<APIPostGuildRoleResult> {
      return this.rest.post(Routes.guildRoles(guildId), { auth: true, body }) as Promise<APIPostGuildRoleResult>;
   }

   public updateRole(guildId: Snowflake, roleId: Snowflake, body: APIPatchGuildRoleJSONBody): Promise<APIPatchGuildRoleResult> {
      return this.rest.patch(Routes.guildRole(guildId, roleId), { auth: true, body }) as Promise<APIPatchGuildRoleResult>;
   }

   public reorderRoles(guildId: Snowflake, body: APIPatchGuildRolePositionJSONBody): Promise<APIPatchGuildRolePositionResult> {
      return this.rest.patch(Routes.guildRoles(guildId), { auth: true, body }) as Promise<APIPatchGuildRolePositionResult>;
   }

   public async deleteRole(guildId: Snowflake, roleId: Snowflake): Promise<void> {
      await this.rest.delete(Routes.guildRole(guildId, roleId), { auth: true });
   }

   public getChannels(guildId: Snowflake): Promise<APIGetGuildChannelsResult> {
      return this.rest.get(Routes.guildChannels(guildId), { auth: true }) as Promise<APIGetGuildChannelsResult>;
   }

   public async reorderChannels(guildId: Snowflake, body: APIPatchGuildChannelPositionJSONBody): Promise<void> {
      await this.rest.patch(Routes.guildChannels(guildId), { auth: true, body });
   }

   public async createChannel(
      guildId: Snowflake,
      type: ChannelType.GUILD_TEXT | ChannelType.GUILD_VOICE | ChannelType.GUILD_CATEGORY,
      body: APIGuildChannelInput,
   ): Promise<void> {
      await this.rest.post(Routes.guildChannels(guildId), { auth: true, body: { ...body, type } });
   }

   public getInvites(guildId: Snowflake): Promise<APIGetGuildInvitesResult> {
      return this.rest.get(Routes.guildInvites(guildId), { auth: true }) as Promise<APIGetGuildInvitesResult>;
   }

   public getInvite(code: string): Promise<APIGetInviteResult> {
      return this.rest.get(Routes.invite(code), { auth: true }) as Promise<APIGetInviteResult>;
   }

   public acceptInvite(code: string): Promise<APIPostInviteResult> {
      return this.rest.post(Routes.invite(code), { auth: true }) as Promise<APIPostInviteResult>;
   }

   public async revokeInvite(guildId: Snowflake, code: string): Promise<void> {
      await this.rest.delete(Routes.guildInvite(guildId, code), { auth: true });
   }
}
