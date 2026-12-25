import type { APIGuildMember, APIPublicUser, APIRelationshipWithoutOwner, DirectChannel, UserPresence } from "./api-types";
import type { GatewayGuildCreateData, GatewayReadyData, GatewayReadyMember, GatewayReadySupplementalData } from "./gateway-types";
import type { Snowflake } from "./snowflake";

export type ResolvedGatewayReadyData = Pick<GatewayReadyData, "user" | "userSettings" | "readStates" | "sessions"> &
   Pick<GatewayReadySupplementalData, "callStates" | "voiceStates"> & {
      profiles: ReadonlyMap<Snowflake, APIPublicUser>;
      unresolvedUserIds: ReadonlySet<Snowflake>;
      relationships: APIRelationshipWithoutOwner[];
      privateChannels: DirectChannel[];
      guilds: GatewayGuildCreateData[];
      presences: UserPresence[];
   };

/** Create one resolver per fresh READY. Each result is a startup snapshot, independent of live state. */
export function resolveGatewayReady(data: GatewayReadyData): {
   ready: ResolvedGatewayReadyData;
   resolveSupplemental: (supplemental: GatewayReadySupplementalData) => ResolvedGatewayReadyData;
} {
   const guilds = [...data.guilds];

   function resolve(supplemental?: GatewayReadySupplementalData): ResolvedGatewayReadyData {
      const membersByGuild = guilds.map((_, i) => [...(data.mergedMembers[i] ?? []), ...(supplemental?.mergedMembers[i] ?? [])]);
      const profiles = indexProfiles(data, membersByGuild);
      const unresolvedUserIds = new Set<Snowflake>();

      function lookup(id: Snowflake) {
         const user = profiles.get(id);
         if (!user) unresolvedUserIds.add(id);
         return user;
      }

      function resolvePresences(presences: UserPresence[] = []) {
         return presences.map((presence) => {
            const profile = lookup(presence.user.id);
            return profile ? { ...presence, user: { ...profile, ...presence.user } } : presence;
         });
      }

      const relationships = data.relationships.flatMap(({ userId, ...relationship }) => {
         const user = lookup(userId);
         return user ? [{ ...relationship, user }] : [];
      });
      const privateChannels = data.privateChannels.map(({ recipientIds, ...channel }) => ({
         ...channel,
         recipients: recipientIds.flatMap((id) => lookup(id) ?? []),
      }));

      const voiceByGuild = new Map(supplemental?.guilds.map((guild) => [guild.id, guild.voiceStates]));
      for (const state of supplemental?.voiceStates ?? []) lookup(state.userId);
      for (const states of voiceByGuild.values()) {
         for (const state of states) lookup(state.userId);
      }

      const resolvedGuilds = guilds.map((guild, i) => ({
         ...guild,
         members: resolveMembers(membersByGuild[i], lookup),
         presences: resolvePresences(supplemental?.mergedPresences.guilds[i]),
         voiceStates: voiceByGuild.get(guild.id) ?? [],
      }));

      return {
         user: data.user,
         userSettings: data.userSettings,
         readStates: data.readStates,
         sessions: data.sessions,
         profiles,
         unresolvedUserIds,
         relationships,
         privateChannels,
         guilds: resolvedGuilds,
         presences: resolvePresences(supplemental?.mergedPresences.friends),
         callStates: supplemental?.callStates ?? [],
         voiceStates: supplemental?.voiceStates ?? [],
      };
   }

   return { ready: resolve(), resolveSupplemental: resolve };
}

function indexProfiles(data: GatewayReadyData, membersByGuild: GatewayReadyMember[][]) {
   const profiles = new Map<Snowflake, APIPublicUser>();

   function add(user: APIPublicUser) {
      profiles.set(user.id, { ...profiles.get(user.id), ...user });
   }

   for (const user of data.users) add(user);
   for (const members of membersByGuild) {
      for (const member of members) {
         if ("user" in member) add(member.user);
      }
   }

   const { email: _email, password: _password, system: _system, ...self } = data.user;
   add(self);

   return profiles;
}

function resolveMembers(members: GatewayReadyMember[], lookup: (id: Snowflake) => APIPublicUser | undefined): APIGuildMember[] {
   const resolved = new Map<Snowflake, APIGuildMember>();
   for (const member of members) {
      const user = lookup("userId" in member ? member.userId : member.user.id);
      if (!user) continue;

      const { joinedAt, nick, roles, timedOutUntil } = member;
      resolved.set(user.id, { user, joinedAt, nick, roles, timedOutUntil });
   }

   return [...resolved.values()];
}
