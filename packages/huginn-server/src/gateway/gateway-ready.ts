import { prisma } from "@huginn/backend-shared/database";
import {
   omitChannelRecipient,
   selectChannelDefaults,
   selectGuildMember,
   selectRelationshipDefaults,
} from "@huginn/backend-shared/database/common";
import {
   type APIPublicUser,
   type APIUser,
   type DirectChannel,
   type GatewayReadyData,
   type GatewayReadySupplementalData,
   idFix,
   merge,
   RelationshipType,
   type Snowflake,
} from "@huginnjs/shared";

import { filterChannel, filterGuild, filterGuildChannel, filterGuildMember } from "#utils/helpers";
import { getVisibleChannels } from "#utils/permissions";

import type { ClientSession } from "./client-session";
import type { PresenceManager } from "./presence-manager";
import type { VoiceManager } from "./voice-manager";

export async function createReadyData(user: APIUser, session: ClientSession, presenceManager: PresenceManager): Promise<GatewayReadyData> {
   const [relationships, channels, readStates, userSettings, memberships] = await Promise.all([
      prisma.relationship.getUserRelationships(user.id, { select: selectRelationshipDefaults }),
      prisma.channel.getUserChannels(user.id, false, { select: merge(selectChannelDefaults, omitChannelRecipient(user.id)) }),
      prisma.readState.getUserStatesWithUnreadCounts(user.id),
      prisma.settings.getOrCreateSettings(user.id),
      prisma.guild.getUserMemberships(user.id),
   ]);

   const visibleChannels = await Promise.all(memberships.map(({ guild }) => getVisibleChannels(user.id, guild.id)));
   const guilds: GatewayReadyData["guilds"] = [];
   const mergedMembers: GatewayReadyData["mergedMembers"] = [];

   for (const [index, { guild, ...membership }] of memberships.entries()) {
      const channels = visibleChannels[index];
      if (!channels) continue;

      const { user, ...member } = filterGuildMember(membership);
      guilds.push({
         ...filterGuild(guild),
         channels: idFix(channels).map(filterGuildChannel),
         memberCount: guild._count.members,
         joinedAt: member.joinedAt,
      });
      mergedMembers.push([{ ...member, userId: user.id }]);
   }

   const profiles = new Map<Snowflake, APIPublicUser>();
   function reference(profile: APIPublicUser) {
      if (profile.id !== user.id) profiles.set(profile.id, profile);
      return profile.id;
   }

   const readyRelationships = relationships.map(({ user, ...relationship }) => ({ ...relationship, userId: reference(user) }));
   const privateChannels = channels.map((row) => {
      const { recipients, ...channel }: DirectChannel = filterChannel(row);
      return { ...channel, recipientIds: recipients.map(reference) };
   });

   presenceManager.setUserPresence(user.id, session, userSettings);

   return {
      user,
      users: [...profiles.values()],
      relationships: readyRelationships,
      privateChannels,
      userSettings,
      readStates,
      sessions: presenceManager.getUserSessions(user.id)!,
      guilds,
      mergedMembers,
   };
}

async function loadSupplementalMembers(guilds: GatewayReadySupplementalData["guilds"], contacts: Set<Snowflake>, selfId: Snowflake) {
   // Contacts qualify in every shared guild. Voice only qualifies in the guild of the call.
   const selections = guilds.flatMap(({ id, voiceStates }) => {
      const ids = voiceStates.map(({ userId }) => userId).filter((id) => id !== selfId && !contacts.has(id));
      return ids.length ? [{ guildId: BigInt(id), userId: { in: ids.map(BigInt) } }] : [];
   });

   const rows =
      guilds.length && (contacts.size || selections.length)
         ? await prisma.guildMember.findMany({
              where: {
                 OR: [{ guildId: { in: guilds.map(({ id }) => BigInt(id)) }, userId: { in: [...contacts].map(BigInt) } }, ...selections],
              },
              select: { ...selectGuildMember, guildId: true },
              orderBy: { userId: "asc" },
           })
         : [];

   return Map.groupBy(idFix(rows), (row) => row.guildId);
}

export async function createReadySupplementalData(
   ready: GatewayReadyData,
   session: ClientSession,
   presenceManager: PresenceManager,
   voiceManager: VoiceManager,
): Promise<GatewayReadySupplementalData> {
   const friends = new Set(ready.relationships.filter(({ type }) => type === RelationshipType.FRIEND).map(({ userId }) => userId));
   function getContacts(channels: GatewayReadyData["privateChannels"]) {
      const contacts = new Set([...friends, ...channels.flatMap(({ recipientIds }) => recipientIds)]);
      contacts.delete(ready.user.id);
      return contacts;
   }

   const guilds = ready.guilds.map(({ id, channels }) => ({
      id,
      voiceStates: voiceManager.getVoiceStates(channels.map((channel) => channel.id)),
   }));

   const byGuild = await loadSupplementalMembers(guilds, getContacts(ready.privateChannels), ready.user.id);

   // Channel access can change while the membership query is in flight.
   const channels = ready.privateChannels.filter(({ id }) => session.isSubscribed(id));
   const channelIds = channels.map(({ id }) => id);
   const currentContacts = getContacts(channels);

   const knownProfiles = new Set(ready.users.map(({ id }) => id));
   const globalContacts = new Set(currentContacts);
   const mergedMembers: GatewayReadySupplementalData["mergedMembers"] = [];
   const guildPresences: GatewayReadySupplementalData["mergedPresences"]["guilds"] = [];

   for (const guild of guilds) {
      if (!session.canSyncMemberList(guild.id)) {
         guild.voiceStates = [];
         mergedMembers.push([]);
         guildPresences.push([]);
         continue;
      }

      guild.voiceStates = guild.voiceStates.filter(({ channelId }) => channelId && session.isSubscribed(channelId));
      const participants = new Set(guild.voiceStates.map(({ userId }) => userId));
      const members = (byGuild.get(guild.id) ?? [])
         .filter(({ user }) => currentContacts.has(user.id) || participants.has(user.id))
         .map(filterGuildMember);
      const dmContacts = members.map(({ user }) => user.id).filter((id) => currentContacts.has(id) && !friends.has(id));
      for (const id of dmContacts) globalContacts.delete(id);
      guildPresences.push(presenceManager.getGuildMemberPresences(dmContacts));

      mergedMembers.push(
         members.map(({ user, ...member }) => {
            if (knownProfiles.has(user.id)) return { ...member, userId: user.id };

            knownProfiles.add(user.id);
            return { ...member, user };
         }),
      );
   }

   return {
      callStates: voiceManager.getCallStates(channelIds),
      voiceStates: voiceManager.getVoiceStates(channelIds),
      guilds,
      mergedMembers,
      mergedPresences: { friends: presenceManager.getUserPresences(session, globalContacts), guilds: guildPresences },
   };
}
