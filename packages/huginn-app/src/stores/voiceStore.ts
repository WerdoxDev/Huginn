import {
   ChannelType,
   type ResolvedGatewayReadyData,
   recordSpanError,
   type GatewayCallState,
   type GatewayVoiceState,
   type Snowflake,
} from "@huginnjs/shared";
import { playAudio } from "@lib/audio-player";
import { syncZustandStore } from "@lib/sync-zustand";
import { clientStore, isAwaitingSupplemental, subscribeToSupplemental } from "@stores/clientStoreState";
import { produce } from "immer";
import { createStore, useStore } from "zustand";
import { combine, devtools } from "zustand/middleware";

import { storageStore } from "./storageStore";

const initialStore = () => ({
   voiceState: {} as GatewayVoiceState,
   voiceJoinedAt: undefined as number | undefined,
   voiceStates: [] as Array<GatewayVoiceState>,
   callStates: [] as Array<GatewayCallState>,
   speakingStates: [] as Array<{ userId: Snowflake; speaking: boolean }>,
});

type StoreType = ReturnType<typeof initialStore>;

const store = createStore(
   devtools(
      combine(initialStore(), (set) => ({
         updateVoiceState: (options: GatewayVoiceState) =>
            set(
               produce((draft: StoreType) => {
                  const existingIndex = draft.voiceStates.findIndex((x) => x.userId === options.userId);
                  if (existingIndex !== -1) {
                     draft.voiceStates[existingIndex] = { ...options };
                  } else {
                     draft.voiceStates.push({ ...options });
                  }
               }),
            ),
         removeVoiceState: (userId: Snowflake) =>
            set((state) => ({
               voiceStates: state.voiceStates.filter((x) => x.userId !== userId),
            })),
         updateCallState: (channelId: Snowflake, messageId: Snowflake, ringing: Snowflake[]) =>
            set(
               produce((draft: StoreType) => {
                  const existingIndex = draft.callStates.findIndex((x) => x.channelId === channelId);
                  if (existingIndex !== -1) {
                     draft.callStates[existingIndex] = {
                        channelId,
                        messageId,
                        ringing,
                     };
                  } else {
                     draft.callStates.push({ channelId, messageId, ringing });
                  }
               }),
            ),
         removeCallState: (channelId: Snowflake) =>
            set((state) => ({
               callStates: state.callStates.filter((x) => x.channelId !== channelId),
            })),
         updateSpeakingState: (userId: Snowflake, speaking: boolean) =>
            set(
               produce((draft: StoreType) => {
                  const existingIndex = draft.speakingStates.findIndex((x) => x.userId === userId);
                  if (existingIndex !== -1) {
                     draft.speakingStates[existingIndex].speaking = speaking;
                  } else {
                     draft.speakingStates.push({ userId, speaking });
                  }
               }),
            ),
         removeSpeakingState: (userId: Snowflake) =>
            set((state) => ({
               speakingStates: state.speakingStates.filter((x) => x.userId !== userId),
            })),
         clearSpeakingStates: () => set({ speakingStates: [] }),
      })),
      { name: "Voice" },
   ),
);

export async function initVoiceStore() {
   const client = clientStore.getState().client;
   const unlisteners: Array<(() => void) | undefined> = [];

   if (!client) return;

   const settings = storageStore.getState().getCachedValue("settings");
   const isDeafened = settings?.isVoiceDeafened ?? false;
   const isMuted = settings?.isVoiceMuted ?? false;
   const isCameraInverted = settings?.isCameraInverted ?? false;

   function setVoiceState(voiceState: GatewayVoiceState) {
      store.setState((state) => {
         const sameChannel = state.voiceState.channelId === voiceState.channelId && state.voiceState.guildId === voiceState.guildId;
         const joinedAt = sameChannel ? state.voiceJoinedAt : undefined;

         return { voiceState, voiceJoinedAt: voiceState.channelId ? (joinedAt ?? Date.now()) : undefined };
      });
   }

   setVoiceState({
      ...client.voiceManager.voiceState.gatewayVoiceState,
      isAudioMuted: isDeafened ? true : isMuted,
      isAudioDeafened: isDeafened,
      isCameraInverted,
   });

   unlisteners.push(
      storageStore.subscribe(
         (state) => state.cache.settings?.isCameraInverted ?? false,
         (isCameraInverted) => {
            void client.voiceManager.voiceState.updateGatewayVoiceState({ isCameraInverted }).catch(recordSpanError);
         },
      ),
   );

   // A departure or ended call leaves no row to merge against while the snapshot is pending.
   const departed = new Set<Snowflake>();
   const ended = new Set<Snowflake>();
   const deletedChannels = new Set<Snowflake>();
   const changedGuilds = new Set<Snowflake>();

   function resetStartup() {
      departed.clear();
      ended.clear();
      deletedChannels.clear();
      changedGuilds.clear();
      store.setState({ voiceStates: [], callStates: [], speakingStates: [] });
   }

   function hydrate({ guilds, voiceStates, callStates }: ResolvedGatewayReadyData) {
      store.setState((state) => {
         const voices = new Map(state.voiceStates.map((voice) => [voice.userId, voice]));
         const calls = new Map(state.callStates.map((call) => [call.channelId, call]));
         const guildVoices = guilds.flatMap((guild) =>
            changedGuilds.has(guild.id) ? [] : guild.voiceStates.map((voice) => ({ ...voice, guildId: guild.id })),
         );

         for (const voice of [...voiceStates, ...guildVoices]) {
            if (!voice.channelId || deletedChannels.has(voice.channelId) || departed.has(voice.userId)) continue;
            if (!voices.has(voice.userId)) voices.set(voice.userId, voice);
         }

         for (const call of callStates) {
            if (deletedChannels.has(call.channelId) || ended.has(call.channelId)) continue;
            if (!calls.has(call.channelId)) calls.set(call.channelId, call);
         }

         return { voiceStates: [...voices.values()], callStates: [...calls.values()] };
      });
   }

   if (clientStore.getState().readyData) resetStartup();

   unlisteners.push(
      client.gateway.listen("ready", resetStartup),
      subscribeToSupplemental(client, hydrate),
      client.gateway.listen("guild_create", (guild) => {
         if (isAwaitingSupplemental()) changedGuilds.add(guild.id);
         const users = new Set(guild.voiceStates.map((state) => state.userId));
         store.setState((state) => ({
            voiceStates: [...state.voiceStates.filter((s) => s.guildId !== guild.id && !users.has(s.userId)), ...guild.voiceStates],
         }));
      }),
      client.gateway.listen("guild_delete", ({ id }) => {
         if (isAwaitingSupplemental()) changedGuilds.add(id);
         store.setState((state) => ({
            voiceStates: state.voiceStates.filter((s) => s.guildId !== id),
         }));
      }),
      client.gateway.listen("channel_delete", (channel) => {
         if (isAwaitingSupplemental()) deletedChannels.add(channel.id);
         if ("guildId" in channel && channel.type !== ChannelType.GUILD_VOICE) return;

         store.setState((state) => ({
            voiceStates: state.voiceStates.filter((s) => s.channelId !== channel.id),
            callStates: state.callStates.filter((call) => call.channelId !== channel.id),
         }));
      }),
   );

   unlisteners.push(
      client.gateway.listen("call_create", (d) => {
         store.getState().updateCallState(d.channelId, d.messageId, d.ringing);
      }),
   );

   unlisteners.push(
      client.gateway.listen("call_update", (d) => {
         store.getState().updateCallState(d.channelId, d.messageId, d.ringing);
      }),
   );

   unlisteners.push(
      client.gateway.listen("call_delete", (d) => {
         if (isAwaitingSupplemental()) ended.add(d.channelId);
         store.getState().removeCallState(d.channelId);
      }),
   );

   unlisteners.push(
      client.gateway.listen("voice_state_update", (d) => {
         const thisStore = store.getState();
         const lastState = thisStore.voiceStates.find((x) => x.userId === d.userId);
         const currentUserId = client.currentUser?.id;
         const isCurrentUser = d.userId === currentUserId;
         const previousOurChannelId = thisStore.voiceStates.find((x) => x.userId === currentUserId)?.channelId;

         if (d.channelId) {
            thisStore.updateVoiceState(d);
         } else {
            if (isAwaitingSupplemental()) departed.add(d.userId);
            thisStore.removeVoiceState(d.userId);
         }

         const currentStore = voiceStore.getState();
         const currentState = currentStore.voiceStates.find((x) => x.userId === d.userId);
         const currentOurChannelId = currentStore.voiceStates.find((x) => x.userId === currentUserId)?.channelId;
         const joinedChannel = !lastState?.channelId && !!currentState?.channelId;
         const leftChannel = !!lastState?.channelId && !currentState?.channelId;
         const changedChannel = lastState?.channelId !== currentState?.channelId;

         const joinedOurChannel = !isCurrentUser && changedChannel && !!currentOurChannelId && currentState?.channelId === currentOurChannelId;
         const leftOurChannel = !isCurrentUser && changedChannel && !!previousOurChannelId && lastState?.channelId === previousOurChannelId;

         if ((isCurrentUser && joinedChannel) || joinedOurChannel) {
            playAudio("voice-enter");
         } else if ((isCurrentUser && leftChannel) || leftOurChannel) {
            playAudio("voice-leave");
         }
      }),
   );

   unlisteners.push(client.voiceManager.voiceState.listen("gateway_voice_state_updated", setVoiceState));

   function dispose() {
      for (const unlisten of unlisteners) {
         unlisten?.();
      }
   }

   try {
      await client.voiceManager.voiceState.updateGatewayVoiceState({
         isAudioMuted: isDeafened ? true : isMuted,
         isAudioDeafened: isDeafened,
         isCameraInverted,
      });
   } catch (error) {
      dispose();
      throw error;
   }

   return dispose;
}

export function useVoiceStore() {
   return useStore(store);
}

export const voiceStore = store;

syncZustandStore(store, {
   name: "voiceStore",
   partialize: (state) => ({
      voiceState: state.voiceState,
      voiceJoinedAt: state.voiceJoinedAt,
      voiceStates: state.voiceStates,
      callStates: state.callStates,
      speakingStates: state.speakingStates,
   }),
});
