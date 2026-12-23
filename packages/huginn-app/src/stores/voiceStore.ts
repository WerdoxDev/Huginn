import {
   ChannelType,
   type APIGuildVoiceChannel,
   type GatewayChannelCreateData,
   type GatewayChannelUpdateData,
   type GatewayGuildCreateData,
   type GatewayReadyData,
   recordSpanError,
   type GatewayCallState,
   type GatewayVoiceState,
   type Snowflake,
} from "@huginnjs/shared";
import { playAudio } from "@lib/audio-player";
import { syncZustandStore } from "@lib/sync-zustand";
import { clientStore } from "@stores/clientStoreState";
import { produce } from "immer";
import { createStore, useStore } from "zustand";
import { combine, devtools } from "zustand/middleware";

import { storageStore } from "./storageStore";

function voiceGuild({ id, name, channels }: GatewayGuildCreateData) {
   return { id, name, channels: channels.filter((channel): channel is APIGuildVoiceChannel => channel.type === ChannelType.GUILD_VOICE) };
}

const initialStore = () => ({
   voiceState: {} as GatewayVoiceState,
   voiceGuilds: [] as ReturnType<typeof voiceGuild>[],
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
   store.setState({
      voiceState: client.voiceManager.voiceState.gatewayVoiceState,
   });
   store.setState((state) => ({
      voiceState: {
         ...state.voiceState,
         isAudioMuted: isDeafened ? true : isMuted,
         isAudioDeafened: isDeafened,
         isCameraInverted,
      },
   }));
   await client.voiceManager.voiceState.updateGatewayVoiceState({
      isAudioMuted: isDeafened ? true : isMuted,
      isAudioDeafened: isDeafened,
      isCameraInverted,
   });
   store.setState({
      voiceState: client.voiceManager.voiceState.gatewayVoiceState,
   });

   unlisteners.push(
      storageStore.subscribe(
         (state) => state.cache.settings?.isCameraInverted ?? false,
         (isCameraInverted) => {
            void client.voiceManager.voiceState.updateGatewayVoiceState({ isCameraInverted }).catch(recordSpanError);
         },
      ),
   );

   function initialize({ guilds = [], voiceStates, callStates }: GatewayReadyData) {
      store.setState({
         voiceGuilds: guilds.map(voiceGuild),
         voiceStates: [...voiceStates, ...guilds.flatMap((guild) => guild.voiceStates)],
         callStates,
      });
   }

   const ready = clientStore.getState().readyData;
   if (ready) initialize(ready);

   function upsertChannel(channel: GatewayChannelCreateData | GatewayChannelUpdateData) {
      if (channel.type !== ChannelType.GUILD_VOICE) return;

      store.setState(
         produce((draft: StoreType) => {
            const guild = draft.voiceGuilds.find((g) => g.id === channel.guildId);
            if (guild) guild.channels = [...guild.channels.filter((c) => c.id !== channel.id), channel];
         }),
      );
   }

   unlisteners.push(
      client.gateway.listen("ready", initialize),
      client.gateway.listen("guild_create", (guild) => {
         const users = new Set(guild.voiceStates.map((state) => state.userId));
         store.setState((state) => ({
            voiceGuilds: [...state.voiceGuilds.filter((g) => g.id !== guild.id), voiceGuild(guild)],
            voiceStates: [...state.voiceStates.filter((s) => s.guildId !== guild.id && !users.has(s.userId)), ...guild.voiceStates],
         }));
      }),
      client.gateway.listen("guild_update", ({ id, name }) => {
         store.setState(
            produce((draft: StoreType) => {
               const guild = draft.voiceGuilds.find((g) => g.id === id);
               if (guild) guild.name = name;
            }),
         );
      }),
      client.gateway.listen("guild_delete", ({ id }) => {
         store.setState((state) => ({
            voiceGuilds: state.voiceGuilds.filter((g) => g.id !== id),
            voiceStates: state.voiceStates.filter((s) => s.guildId !== id),
         }));
      }),
      client.gateway.listen("channel_create", upsertChannel),
      client.gateway.listen("channel_update", upsertChannel),
      client.gateway.listen("channel_delete", (channel) => {
         if (channel.type !== ChannelType.GUILD_VOICE) return;

         store.setState(
            produce((draft: StoreType) => {
               const guild = draft.voiceGuilds.find((g) => g.id === channel.guildId);
               if (guild) guild.channels = guild.channels.filter((c) => c.id !== channel.id);
               draft.voiceStates = draft.voiceStates.filter((s) => s.channelId !== channel.id);
            }),
         );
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

   unlisteners.push(
      client.voiceManager.voiceState.listen("gateway_voice_state_updated", (d) => {
         store.setState({ voiceState: d });
      }),
   );

   return () => {
      for (const unlisten of unlisteners) {
         unlisten?.();
      }
   };
}

export function useVoiceStore() {
   return useStore(store);
}

export const voiceStore = store;

syncZustandStore(store, {
   name: "voiceStore",
   partialize: (state) => ({
      voiceState: state.voiceState,
      voiceStates: state.voiceStates,
      callStates: state.callStates,
      speakingStates: state.speakingStates,
   }),
});
