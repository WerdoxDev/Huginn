import { type APIGuildChannel, ChannelType } from "@huginnjs/shared";
import { Link } from "@tanstack/react-router";
import { useMemo } from "react";

import type { AppGuild } from "@/types";

import { HuginnMenu } from "./dropdown/HuginnMenu";
import HuginnAccordion from "./HuginnAccordion";
import VoiceStatus from "./voice/VoiceStatus";

function groupChannels(channels: APIGuildChannel[]) {
   const sorted = channels.toSorted((a, b) => a.position - b.position);
   const categories = sorted.filter((channel) => channel.type === ChannelType.GUILD_CATEGORY);
   const categoryIds = new Set(categories.map((category) => category.id));
   const children = sorted.filter((channel) => channel.type !== ChannelType.GUILD_CATEGORY);
   const groups = Map.groupBy(children, ({ parentId }) => (parentId && categoryIds.has(parentId) ? parentId : null));

   return { categories, groups };
}

export default function GuildSidebar(props: { guild: AppGuild }) {
   const { guild } = props;
   const { categories, groups } = useMemo(() => groupChannels(guild.channels ?? []), [guild.channels]);

   return (
      <nav className="bg-surface-alt flex h-full flex-col overflow-hidden rounded-l-xl">
         <div className="h-topbar flex shrink-0 items-center px-4">
            <HuginnMenu>
               <HuginnMenu.Trigger className="group text-text flex min-w-0 items-center gap-x-2 rounded-md px-2 py-1 transition-colors hover:bg-white/5 aria-expanded:bg-white/5">
                  <div className="truncate text-xl font-bold">{guild.name}</div>
                  <IconMingcuteDownFill className="size-5 shrink-0 transition-transform group-data-popup-open:rotate-180" />
               </HuginnMenu.Trigger>
               <HuginnMenu.Content align="start" className="lg:w-max" side="bottom" sideOffset={8}>
                  <HuginnMenu.Item disabled label="Invite People" endSlot={<IconMingcuteUserAdd2Fill className="size-5" />} />
                  <HuginnMenu.Separator />
                  <HuginnMenu.Item disabled label="Guild Settings" endSlot={<IconMingcuteSettings5Fill className="size-5" />} />
                  <HuginnMenu.Item disabled label="Create Channel" endSlot={<IconMingcuteAddFill className="size-5" />} />
               </HuginnMenu.Content>
            </HuginnMenu>
         </div>
         <div className="bg-surface h-0.5 shrink-0" />
         <div className="scroll-super-thin border-surface h-full overflow-x-hidden overflow-y-scroll border-r-2 py-2 pl-2">
            <ChannelList channels={groups.get(null)} />
            <HuginnAccordion multiple defaultValue={categories.map((category) => category.id)}>
               {categories.map((category) => (
                  <HuginnAccordion.Item key={category.id} value={category.id}>
                     <HuginnAccordion.Header>
                        <HuginnAccordion.Trigger className="group text-text/70 hover:text-text flex w-full cursor-pointer items-center gap-1 py-2 pl-1 text-xs font-semibold uppercase">
                           <div className="truncate">{category.name}</div>
                           <IconMingcuteDownFill className="size-3 shrink-0 -rotate-90 transition-transform group-data-panel-open:rotate-0" />
                        </HuginnAccordion.Trigger>
                     </HuginnAccordion.Header>
                     <HuginnAccordion.Panel>
                        <ChannelList channels={groups.get(category.id)} />
                     </HuginnAccordion.Panel>
                  </HuginnAccordion.Item>
               ))}
            </HuginnAccordion>
         </div>
         <VoiceStatus />
      </nav>
   );
}

function ChannelList(props: { channels?: APIGuildChannel[] }) {
   const { channels } = props;
   if (!channels?.length) return null;

   return (
      <ul className="text-text/70 flex flex-col gap-0.5 pb-2">
         {channels.map((channel) => (
            <li key={channel.id} className="text-sm font-medium">
               {channel.type === ChannelType.GUILD_TEXT ? (
                  <Link
                     preload="intent"
                     draggable={false}
                     to="/channels/$guildId/$channelId"
                     params={{ guildId: channel.guildId, channelId: channel.id }}
                     className="hover:bg-surface hover:text-text flex items-center gap-2 rounded-md px-2 py-1.5"
                     activeProps={{ className: "bg-white/10 text-text" }}
                  >
                     <div className="size-5 shrink-0 text-center text-xl leading-5">#</div>
                     <div className="truncate">{channel.name}</div>
                  </Link>
               ) : (
                  <div className="flex items-center gap-2 px-2 py-1.5">
                     <IconMingcuteVolumeFill aria-label="Voice channel" className="size-5 shrink-0" />
                     <div className="truncate">{channel.name}</div>
                  </div>
               )}
            </li>
         ))}
      </ul>
   );
}
