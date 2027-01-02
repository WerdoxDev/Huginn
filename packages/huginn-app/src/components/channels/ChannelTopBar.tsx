import type { MouseEvent } from "react";

import MobileMenuButton from "@components/button/MobileMenuButton";
import TopBarButton from "@components/button/TopBarButton";
import TopBar from "@components/TopBar";
import { useIsMobile } from "@hooks/useIsMobile";
import { type APIGuildVoiceChannel, ChannelType } from "@huginnjs/shared";
import { useModals } from "@stores/modalsStore";
import { usePopover } from "@stores/popoverStore";
import { useSidebarStore } from "@stores/sidebarStore";
import clsx from "clsx";

import type { AppMessageChannel } from "@/types";

import CurrentChannelInfo from "./CurrentChannelInfo";

export default function ChannelTopBar(props: {
   channel: AppMessageChannel | APIGuildVoiceChannel;
   isSidebarVisible?: boolean;
   onMembersClick?: (e: MouseEvent) => void;
   onCallClick?: (e: MouseEvent) => void;
   onSearchClick?: (e: MouseEvent) => void;
}) {
   const { isRightOpen, rightPanel, resetToCenter } = useSidebarStore();
   const { updateModals } = useModals();
   const isMobile = useIsMobile();
   const { toggle } = usePopover("pinned_messages");

   const channel = props.channel;
   const isVoice = channel.type === ChannelType.GUILD_VOICE;
   const isGuild = isVoice || channel.type === ChannelType.GUILD_TEXT;
   const GuildIcon = isVoice ? IconMingcuteVolumeFill : IconMingcuteHashtagFill;

   const channelName = isGuild && (
      <span className={clsx("text-text truncate font-semibold", channel.topic && "max-w-full shrink-0")}>
         <GuildIcon className="text-text/50 mr-2 inline-block size-5 align-middle" />
         {channel.name}
      </span>
   );

   return (
      <TopBar>
         {isMobile &&
            (props.isSidebarVisible ? (
               <TopBarButton onClick={resetToCenter} className="mr-3">
                  <IconMingcuteLeftFill className="size-topbar-icon" />
               </TopBarButton>
            ) : (
               <MobileMenuButton />
            ))}
         {isGuild ? (
            channel.topic ? (
               <button
                  type="button"
                  className="flex h-topbar min-w-0 grow cursor-pointer items-center gap-3 overflow-hidden text-left"
                  aria-haspopup="dialog"
                  onClick={() => updateModals({ channelTopic: { isOpen: true, guildId: channel.guildId, channelId: channel.id } })}
               >
                  {channelName}
                  <span className="bg-surface h-4 w-0.5 shrink-0" />
                  <span className={clsx("text-text/50 truncate text-sm", !isVoice && "mr-8 lg:mr-24")}>{channel.topic}</span>
               </button>
            ) : (
               channelName
            )
         ) : (
            <CurrentChannelInfo channel={channel} iconZoomable onMembersClick={props.onMembersClick} />
         )}
         {!isVoice && (
            <div className="ml-auto flex shrink-0 gap-x-5">
               {!isGuild && (
                  <>
                     <TopBarButton tooltip="Start Call" onClick={props.onCallClick}>
                        <IconMingcutePhoneCallFill className="size-topbar-icon" />
                     </TopBarButton>
                     <TopBarButton tooltip="Pinned Messages" onClick={(e) => toggle(e, { channelId: channel.id })}>
                        <IconMingcutePinFill className="size-topbar-icon" />
                     </TopBarButton>
                     <TopBarButton tooltip="Search Messages" onClick={props.onSearchClick} active={isRightOpen && rightPanel === "search"}>
                        <IconMingcuteSearch2Fill className="size-topbar-icon" />
                     </TopBarButton>
                  </>
               )}
               {channel.type !== ChannelType.DM && (
                  <TopBarButton tooltip="Toggle Members" onClick={props.onMembersClick} active={isRightOpen && (isGuild || rightPanel === "members")}>
                     <IconMingcuteGroup2Fill className="size-topbar-icon" />
                  </TopBarButton>
               )}
            </div>
         )}
      </TopBar>
   );
}
