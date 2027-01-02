import GuildIcon from "@components/GuildIcon";
import { useJoinGuild } from "@hooks/mutations/useJoinGuild";
import { HuginnButton } from "@huginn/frontend-shared";
import { getInvitePreviewOptions } from "@lib/queries";
import { useClientStore } from "@stores/clientStore";
import { useQuery } from "@tanstack/react-query";
import { Navigate, useNavigate } from "@tanstack/react-router";
import clsx from "clsx";

export default function GuildInvitePreview(props: { code: string }) {
   const { client, urls } = useClientStore();
   const navigate = useNavigate();

   const invite = useQuery(getInvitePreviewOptions(urls?.api, props.code));
   const guild = invite.data?.guild;
   const { join, isMember, destination } = useJoinGuild(props.code, guild?.id);

   if (destination) return <Navigate to="/channels/$guildId/$channelId" params={destination} />;

   const cardClass = "bg-surface-alt text-text mt-2 w-72 max-w-full overflow-hidden rounded-xl text-sm whitespace-normal";
   if (!urls) return null;

   if (invite.isPending) {
      return (
         <div className={cardClass} role="status" aria-label="Loading guild invitation">
            <div className="flex items-center gap-3 p-3 motion-safe:animate-pulse">
               <div className="bg-text/10 size-12 rounded-xl" />
               <div className="flex-1 space-y-2">
                  <div className="bg-text/10 h-4 w-2/3 rounded" />
                  <div className="bg-text/10 h-3 rounded" />
               </div>
            </div>
            <div className="bg-text/10 mx-3 mb-3 h-9 rounded-lg" />
         </div>
      );
   }

   if (invite.isError) {
      return (
         <div className={cardClass}>
            <div className="flex items-center justify-between gap-2 p-3">
               Couldn’t load the invitation.
               <HuginnButton type="button" color="surface" className="h-9 px-3" onClick={() => invite.refetch()}>
                  Retry
               </HuginnButton>
            </div>
         </div>
      );
   }

   if (!invite.data || !guild) {
      return (
         <div className={clsx(cardClass, "text-text/70 flex items-center gap-x-2 p-3")}>
            <IconMingcuteSadFill className="size-6" />
            <div className="box-exact">This invite is invalid or has expired.</div>
         </div>
      );
   }

   const buttonLabel = {
      idle: isMember ? "Open Guild" : "Join Guild",
      pending: "Joining…",
      success: "Waiting for channels…",
      error: isMember ? "Open Guild" : "Try again",
   }[join.status];

   function handleClick() {
      if (!guild) return;
      if (isMember) {
         void navigate({ to: "/channels/$guildId", params: { guildId: guild.id } });
         return;
      }

      join.mutate();
   }

   return (
      <div className={cardClass}>
         {guild.banner && <img className="h-20 w-full object-cover" alt="" src={client?.cdn.guildBanner(guild.id, guild.banner)} />}
         <div className="p-3">
            <div className="flex items-center gap-3">
               <GuildIcon guild={guild} className="bg-surface rounded-xl text-lg" animatedMode="always" />
               <div className="min-w-0">
                  <div className="font-semibold wrap-anywhere">{guild.name}</div>
                  <div className="text-text flex flex-wrap gap-x-2 text-sm">
                     <div className="flex items-center gap-1.5">
                        <div className="bg-positive-300 size-2 rounded-full" />
                        {invite.data.onlineCount.toLocaleString()} Online
                     </div>
                     <div className="flex items-center gap-1.5">
                        <div className="bg-text size-2 rounded-full" />
                        {invite.data.memberCount.toLocaleString()} {invite.data.memberCount === 1 ? "Member" : "Members"}
                     </div>
                  </div>
               </div>
            </div>
            <HuginnButton type="button" className="mt-3 h-9 w-full" color="primary" disabled={join.isPending || join.isSuccess} onClick={handleClick}>
               {buttonLabel}
            </HuginnButton>
         </div>
      </div>
   );
}
