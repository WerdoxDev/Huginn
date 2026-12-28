import FriendList from "@components/friends/FriendList";
import { useUsers } from "@hooks/api-hooks/userHooks";
import { useCreateInvite } from "@hooks/mutations/useCreateInvite";
import { useErrorHandler } from "@hooks/useErrorHandler";
import { DialogBody, HuginnButton, HuginnDialogPanel, HuginnDialogTitle, HuginnInput, ModalCloseButton } from "@huginn/frontend-shared";
import { RelationshipType, type Snowflake } from "@huginnjs/shared";
import { getGuildsOptions, getRelationshipsOptions } from "@lib/queries";
import { findGuildTextChannel } from "@lib/query-utils";
import { useClient } from "@stores/clientStore";
import { useModals } from "@stores/modalsStore";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

export default function GuildInviteModal() {
   const { guildInvite: modal, updateModals } = useModals();
   const client = useClient();
   const [search, setSearch] = useState("");

   const { data: guilds } = useSuspenseQuery(getGuildsOptions());
   const channel = findGuildTextChannel(guilds, modal.channelId, modal.guildId);

   const { data: relationships } = useSuspenseQuery(getRelationshipsOptions(client!));
   const friends = useUsers(relationships.filter((item) => item.type === RelationshipType.FRIEND).map((item) => item.userId));

   function close() {
      updateModals({ guildInvite: { isOpen: false } });
   }

   return (
      <HuginnDialogPanel className="lg:max-w-md">
         <DialogBody>
            <HuginnDialogTitle title="Invite People" description={channel && `Invite friends to #${channel.name}`} />
            <HuginnInput placeholder="Search friends..." value={search} onChange={(event) => setSearch(event.target.value)} hideMessage>
               <HuginnInput.Label>Search</HuginnInput.Label>
               <HuginnInput.Wrapper>
                  <div className="flex items-center justify-center pl-2">
                     <IconMingcuteSearch2Fill className="text-text size-5 shrink-0" />
                  </div>
                  <HuginnInput.Input autoComplete="off" className="min-w-0" />
               </HuginnInput.Wrapper>
               <FriendList
                  users={friends}
                  query={search}
                  emptyMessage="No friends to invite yet."
                  renderAction={() => (
                     <HuginnButton type="button" color="primary" className="h-8 shrink-0 px-3 text-sm" disabled>
                        Send Invite
                     </HuginnButton>
                  )}
               />
            </HuginnInput>
            {modal.isOpen && <InviteLink key={modal.channelId} channelId={modal.channelId} />}
         </DialogBody>
         <ModalCloseButton onClick={close} />
      </HuginnDialogPanel>
   );
}

const inviteMaxAge = 7 * 24 * 60 * 60 * 1000;

function InviteLink(props: { channelId: Snowflake }) {
   const { mutate: createInvite, data: invite, isError } = useCreateInvite();
   const handleError = useErrorHandler();
   const requested = useRef(false);
   const [copied, setCopied] = useState(false);
   const link = invite ? `https://huginn.dev/${invite.code}` : "";

   useEffect(() => {
      if (requested.current) return;
      requested.current = true;
      createInvite({ channelId: props.channelId, maxAge: inviteMaxAge });
   }, [createInvite, props.channelId]);

   async function copyLink() {
      try {
         await navigator.clipboard.writeText(link);
         setCopied(true);
         setTimeout(() => setCopied(false), 2000);
      } catch (error) {
         handleError(error);
      }
   }

   return (
      <HuginnInput value={link} placeholder={isError ? "Could not create invite" : "Creating invite..."} hideMessage>
         <HuginnInput.Label>Invite link (expires in 7 days)</HuginnInput.Label>
         <HuginnInput.Wrapper>
            <HuginnInput.Input readOnly className="min-w-0" onClick={(event) => event.currentTarget.select()} />
            <HuginnButton type="button" color="primary" className="mr-1 h-8 shrink-0 px-3 text-sm" disabled={!link} onClick={copyLink}>
               {copied ? "Copied!" : "Copy"}
            </HuginnButton>
         </HuginnInput.Wrapper>
      </HuginnInput>
   );
}
