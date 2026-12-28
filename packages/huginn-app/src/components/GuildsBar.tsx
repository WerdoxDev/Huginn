import { getChannelsOptions, getGuildsOptions } from "@lib/queries";
import { useReadStates } from "@stores/readStateStore";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion, type Variants } from "motion/react";
import { useMemo } from "react";

import CreateGuildButton from "./button/CreateGuildButton";
import GuildButton from "./button/GuildButton";
import HomeButton from "./button/HomeButton";
import UnreadChannel from "./UnreadChannel";

export default function GuildsBar() {
   const { readStates } = useReadStates();
   const { data: channels } = useQuery(getChannelsOptions("@me"));
   const { data: guilds } = useQuery(getGuildsOptions());

   const sortedReadStates = useMemo(
      () =>
         readStates
            .filter((x) => x.unreadCount > 0 && channels?.some((channel) => channel.id === x.channelId))
            .toSorted((a, b) => {
               const aChannel = channels?.find((x) => x.id === a.channelId);
               const bChannel = channels?.find((x) => x.id === b.channelId);

               if (aChannel?.lastMessageId && bChannel?.lastMessageId) {
                  return BigInt(aChannel.lastMessageId) < BigInt(bChannel.lastMessageId) ? 1 : -1;
               }

               return 0;
            }),
      [readStates, channels],
   );

   const variants: Variants = {
      visible: (i) => ({
         scale: 1,
         opacity: 1,
         transition: { type: "spring", bounce: 0.4, delay: i * 0.1 },
      }),
      hidden: { scale: 0, opacity: 0 },
      exit: { scale: 0, opacity: 0 },
   };

   return (
      <nav className="bg-surface flex h-full w-16 shrink-0 scrollbar-none flex-col overflow-y-auto p-2">
         <div className="shrink-0">
            <HomeButton />
         </div>
         <div className="flex flex-col items-center justify-center">
            <AnimatePresence mode="popLayout">
               {sortedReadStates.map((x, i) => (
                  <motion.div layout custom={i} variants={variants} key={x.channelId} initial="hidden" animate="visible" exit="exit">
                     <UnreadChannel channelId={x.channelId} unreadCount={x.unreadCount} />
                  </motion.div>
               ))}
            </AnimatePresence>
         </div>
         <motion.div layout className="mx-4 my-2 h-0.5 shrink-0 bg-white/20" />
         <div className="relative flex flex-col items-center gap-2">
            <AnimatePresence mode="popLayout">
               {guilds?.map((guild, i) => (
                  <motion.div layout custom={i} variants={variants} key={guild.id} initial="hidden" animate="visible" exit="exit">
                     <GuildButton guild={guild} />
                  </motion.div>
               ))}
            </AnimatePresence>
            <motion.div layout>
               <CreateGuildButton />
            </motion.div>
         </div>
      </nav>
   );
}
