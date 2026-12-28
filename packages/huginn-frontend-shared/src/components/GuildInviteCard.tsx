import type { APIGetInviteResult } from "@huginnjs/shared";
import type { ReactNode } from "react";

import DialogActions from "./dialog/DialogActions";
import GuildIconImage from "./GuildIconImage";
import HuginnIcon, { type HuginnIconTheme } from "./HuginnIcon";

export default function GuildInviteCard(props: {
   invite?: APIGetInviteResult | null;
   cdn: string;
   themeType: HuginnIconTheme;
   message?: string;
   children?: ReactNode;
   footer?: ReactNode;
}) {
   const invite = props.invite;
   const guild = invite?.guild;

   return (
      <div className="text-text bg-surface-alt flex h-full flex-1 overflow-y-auto px-4 py-8">
         <div className="bg-surface m-auto flex w-full max-w-96 flex-col items-center overflow-hidden rounded-lg text-center shadow-xl">
            <div className="flex w-full flex-col items-center p-5">
               {guild?.banner && (
                  <img
                     className="-mx-5 -mt-5 -mb-9 h-32 w-[calc(100%+2.5rem)] max-w-none object-cover"
                     alt=""
                     src={`${props.cdn}/banners/${guild.id}/${guild.banner}.webp`}
                  />
               )}
               <GuildIconImage
                  src={guild?.icon ? `${props.cdn}/icons/${guild.id}/${guild.icon}.webp` : undefined}
                  className="ring-surface size-20 rounded-2xl object-cover ring-4"
                  fallback={<HuginnIcon className="size-20" themeType={props.themeType} thickOutlined />}
               />

               {invite && guild ? (
                  <>
                     <p className="text-text/70 mt-4 text-sm wrap-anywhere">{invite.inviter.displayName || invite.inviter.username} invited you to</p>
                     <h1 className="mt-1 text-2xl font-medium wrap-anywhere">{guild.name}</h1>
                     <div className="text-text mt-2 flex flex-wrap justify-center gap-x-4 text-sm">
                        <div className="flex items-center gap-1.5">
                           <div className="bg-positive-300 size-2 rounded-full" />
                           {invite.onlineCount.toLocaleString()} Online
                        </div>
                        <div className="flex items-center gap-1.5">
                           <div className="bg-text size-2 rounded-full" />
                           {invite.memberCount.toLocaleString()} {invite.memberCount === 1 ? "Member" : "Members"}
                        </div>
                     </div>
                     {guild.description && <p className="text-text/80 mt-4 text-sm wrap-anywhere whitespace-pre-wrap">{guild.description}</p>}
                  </>
               ) : (
                  <p role="status" className="mt-4 text-lg font-medium wrap-anywhere">
                     {props.message ?? "This invite is invalid or has expired."}
                  </p>
               )}
            </div>
            {props.children && (
               <DialogActions className="flex-col gap-y-3">
                  <div className="flex w-full gap-x-2">{props.children}</div>
                  {props.footer}
               </DialogActions>
            )}
         </div>
      </div>
   );
}
