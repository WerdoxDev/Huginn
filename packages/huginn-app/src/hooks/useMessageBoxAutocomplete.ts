import { ChannelType, CONSTANTS, hasPermission, P } from "@huginnjs/shared";
import { canViewGuildChannel, getGuildPermissions } from "@lib/guild-permissions";
import { getGuildsOptions, queryClient } from "@lib/queries";
import { getGuildMember, getUser } from "@lib/query-utils";
import { useThisUser } from "@stores/userStore";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useReducer, useRef, type KeyboardEvent } from "react";

import type {
   AppDirectChannel,
   AppGuildMember,
   AppMessageChannel,
   AppUser,
   AutocompleteItem,
   AutocompleteSpecialItem,
   AutocompleteState,
   AutocompleteType,
} from "@/types";

import { useChannelRecipients } from "./api-hooks/channelHooks";
import { useMaybeGuildMember } from "./api-hooks/userHooks";
import { useGuildMemberSearch } from "./useGuildMemberSearch";
import { useGuildRoleList } from "./useGuildRoles";

const initialState: AutocompleteState = {
   isOpen: false,
   type: null,
   query: "",
   selectedIndex: 0,
};

type AutocompleteAction =
   | { type: "SET"; autocompleteType: AutocompleteType; query: string }
   // | { type: "SET_QUERY"; query: string }
   | { type: "SET_ITEMS"; items: AutocompleteItem[] }
   | { type: "SET_SELECTED"; index: number }
   | { type: "MOVE_SELECTION"; delta: number; itemCount: number }
   | { type: "CLOSE" };

function autocompleteReducer(state: AutocompleteState, action: AutocompleteAction): AutocompleteState {
   switch (action.type) {
      case "SET":
         return { ...initialState, isOpen: true, type: action.autocompleteType, query: action.query };
      case "SET_SELECTED":
         return { ...state, selectedIndex: action.index };
      // case "MOVE_SELECTION":
      //    const length = action.itemCount || 1;
      //    return { ...state, selectedIndex: (state.selectedIndex + action.delta + length) % length };
      case "CLOSE":
         return initialState;
      default:
         return state;
   }
}

const USER_SPECIAL_ITEMS: AutocompleteSpecialItem[] = [
   {
      type: "special",
      ids: ["everyone"],
      channelType: ChannelType.GUILD_TEXT,
      label: "@everyone",
      description: "Mentions everyone in this channel",
   },
   {
      type: "special",
      ids: ["here"],
      channelType: ChannelType.GUILD_TEXT,
      label: "@here",
      description: "Mentions online members in this channel",
   },
   {
      type: "special",
      ids: ["everyone", "all"],
      channelType: ChannelType.GROUP_DM,
      label: "@everyone, @all",
      description: "Mentions everyone",
   },
   {
      type: "special",
      ids: ["owner", "leader"],
      channelType: ChannelType.GROUP_DM,
      label: "@leader, @owner",
      description: "Mentions the channel owner",
   },
];

function specialMentions(query: string, type?: ChannelType) {
   return USER_SPECIAL_ITEMS.filter((item) => item.channelType === type && item.ids.some((id) => id.includes(query)));
}

function userMatcher(query: string, users: AppUser[], channel?: AppDirectChannel): AutocompleteItem[] {
   const q = query.toLowerCase();
   const specials = specialMentions(q, channel?.type);
   const filteredUsers = users
      .filter((user) => user.username!.toLowerCase().includes(q))
      .map((user) => ({
         type: "user" as const,
         id: user.id,
         username: user.username!,
         displayName: user.originalDisplayName,
         avatarHash: user.avatar,
      }));
   return [...filteredUsers, ...specials];
}

function useGuildMentions(channel: AppMessageChannel | undefined, state: AutocompleteState) {
   const guildId = channel?.type === ChannelType.GUILD_TEXT && state.isOpen ? channel.guildId : undefined;
   const { data: guild } = useQuery({ ...getGuildsOptions(), enabled: false, select: (guilds) => guilds.find((item) => item.id === guildId) });
   const roles = useGuildRoleList(guildId);
   const { user } = useThisUser();
   const currentMember = useMaybeGuildMember(guildId, user?.id);
   const ids = useGuildMemberSearch(state.type === "user" ? guildId : undefined, state.query);

   return useMemo(() => {
      if (!guild || !roles || channel?.type !== ChannelType.GUILD_TEXT) return [];

      const query = state.query.toLowerCase();
      if (state.type === "channel") {
         const channels = guild.channels ?? [];
         const categories = channels.filter((item) => item.type === ChannelType.GUILD_CATEGORY);
         const categoryNames = new Map(categories.map((category) => [category.id, category.name]));

         return channels
            .filter((item) => item.type !== ChannelType.GUILD_CATEGORY)
            .filter((item) => item.name.toLowerCase().includes(query))
            .filter((item) => canViewGuildChannel(guild, roles, item, currentMember))
            .sort((a, b) => a.position - b.position)
            .map((item) => ({
               type: "channel" as const,
               channelType: item.type,
               id: item.id,
               name: item.name,
               categoryName: item.parentId ? categoryNames.get(item.parentId) : undefined,
            }));
      }

      // An empty OP 8 query requests the full guild roster and requires moderation permissions.
      const members = state.query
         ? ids?.map((id) => getGuildMember(guild.id, id))
         : queryClient.getQueriesData<AppGuildMember>({ queryKey: ["guild-member", guild.id] }).map(([, member]) => member);

      const items: AutocompleteItem[] = [];
      for (const member of members ?? []) {
         if (!member || !hasPermission(getGuildPermissions(guild, roles, member, channel) ?? 0n, P.VIEW_CHANNEL)) continue;

         const user = getUser(member.userId);
         if (!user?.username) continue;

         items.push({
            type: "user",
            id: member.userId,
            username: user.username,
            displayName: member.nick || user.originalDisplayName,
            avatarHash: user.avatar,
         });
         if (items.length === CONSTANTS.GATEWAY_GUILD_MEMBER_LOOKUP_LIMIT) break;
      }

      const matchingRoles = roles
         .filter((role) => role.id !== guild.id && role.mentionable && role.name.toLowerCase().includes(query))
         .sort((a, b) => b.position - a.position)
         .map((role) => ({ type: "role" as const, role }));

      return [...items, ...specialMentions(query, channel.type), ...matchingRoles];
   }, [guild, roles, channel, state.type, state.query, ids, currentMember]);
}

export function useMessageBoxAutocomplete(options: { channel?: AppMessageChannel; onSelect?: (item: AutocompleteItem) => void }) {
   const [state, dispatch] = useReducer(autocompleteReducer, initialState);
   const containerRef = useRef<HTMLDivElement | null>(null);
   const channel = options.channel;
   const { recipients } = useChannelRecipients(channel?.type === ChannelType.GUILD_TEXT ? undefined : channel?.id, undefined, true);
   const guildItems = useGuildMentions(channel, state);

   const items = channel?.type !== ChannelType.GUILD_TEXT && state.type === "user" ? userMatcher(state.query, recipients, channel) : guildItems;

   function handleSet(type: AutocompleteType, query: string) {
      dispatch({ type: "SET", autocompleteType: type, query });
   }

   function handleClose() {
      dispatch({ type: "CLOSE" });
   }

   function handleSelect(item = items[state.selectedIndex]) {
      if (!item) return;

      options.onSelect?.(item);
      handleClose();
   }

   function handleSelectIndex(index: number) {
      const item = items[index];
      if (!item) return;

      dispatch({ type: "SET_SELECTED", index: index });
   }

   function autocompleteKeyIntercept(event: KeyboardEvent) {
      if (!state.isOpen) return false;
      if (event.key === "Escape") {
         handleClose();
         return true;
      }
      if (items.length === 0) return false;

      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
         const newIndex = (state.selectedIndex + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
         dispatch({ type: "SET_SELECTED", index: newIndex });

         const itemElement = containerRef.current?.querySelector<HTMLButtonElement>(`[data-index="${newIndex}"]`);
         itemElement?.scrollIntoView({ block: "center", behavior: "instant" });

         return true;
      } else if (event.key === "Enter" || event.key === "Tab") {
         handleSelect();
         return true;
      }
      return false;
   }

   return { autocompleteKeyIntercept, state, items, handleSet, handleClose, handleSelectIndex, handleSelect, containerRef };
}
