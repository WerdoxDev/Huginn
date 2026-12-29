import FriendList from "@components/friends/FriendList";
import { useGuildTextChannel } from "@hooks/api-hooks/channelHooks";
import { useUsers } from "@hooks/api-hooks/userHooks";
import { useCreateDMChannel } from "@hooks/mutations/useCreateDMChannel";
import { useCreateInvite } from "@hooks/mutations/useCreateInvite";
import { useErrorHandler } from "@hooks/useErrorHandler";
import { DialogBody, HuginnButton, HuginnDialogPanel, HuginnDialogTitle, HuginnInput, ModalCloseButton } from "@huginn/frontend-shared";
import { createGuildInviteUrl, RelationshipType, type Snowflake } from "@huginnjs/shared";
import { getRelationshipsOptions } from "@lib/queries";
import { useClient, useClientStore } from "@stores/clientStore";
import { useModals } from "@stores/modalsStore";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

export default function GuildInviteModal() {
   const { guildInvite: modal, updateModals } = useModals();
   const channel = useGuildTextChannel(modal.guildId, modal.channelId);

   function close() {
      updateModals({ guildInvite: { isOpen: false } });
   }

   return (
      <HuginnDialogPanel className="lg:max-w-md">
         <DialogBody>
            <HuginnDialogTitle
               title="Invite People"
               description={
                  channel && (
                     <>
                        Invite friends to <IconMingcuteHashtagFill className="inline-block size-4 align-middle" />
                        {channel.name}
                     </>
                  )
               }
            />
            <InviteContent key={modal.channelId} channelId={modal.channelId} />
         </DialogBody>
         <ModalCloseButton onClick={close} />
      </HuginnDialogPanel>
   );
}

const inviteMaxAge = 7 * 24 * 60 * 60 * 1000;

function InviteContent(props: { channelId: Snowflake }) {
   const client = useClient();
   const [search, setSearch] = useState("");

   const { data: relationships } = useSuspenseQuery(getRelationshipsOptions(client!));
   const friends = useUsers(relationships.filter((item) => item.type === RelationshipType.FRIEND).map((item) => item.userId));

   const createDM = useCreateDMChannel("create-dm-channel_other");
   const [sendStatus, setSendStatus] = useState<Partial<Record<Snowflake, "sending" | "sent">>>({});

   const { mutate: createInvite, data: invite, isError } = useCreateInvite();
   const handleError = useErrorHandler();
   const requested = useRef(false);
   const [copied, setCopied] = useState(false);
   const { urls } = useClientStore();
   const expiration = invite && new Date(invite.expiresAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
   const link = invite && urls ? createGuildInviteUrl(urls.webOrigin, invite.code) : "";

   useEffect(() => {
      if (requested.current) return;
      requested.current = true;
      createInvite({ channelId: props.channelId, maxAge: inviteMaxAge });
   }, [createInvite, props.channelId]);

   async function sendInvite(userId: Snowflake) {
      if (!client || !link || sendStatus[userId]) return;

      setSendStatus((current) => ({ ...current, [userId]: "sending" }));
      const dm = await createDM.mutateAsync({ recipients: [userId], skipNavigation: true }).catch(() => undefined);
      if (!dm) {
         setSendStatus((current) => ({ ...current, [userId]: undefined }));
         return;
      }

      try {
         await client.channels.createMessage(dm.id, { content: link });
         setSendStatus((current) => ({ ...current, [userId]: "sent" }));
      } catch (error) {
         setSendStatus((current) => ({ ...current, [userId]: undefined }));
         handleError(error);
      }
   }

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
      <>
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
               renderAction={(user) => (
                  <HuginnButton
                     type="button"
                     color="primary"
                     className="h-8 shrink-0 px-3 text-sm"
                     disabled={!link || !!sendStatus[user.id]}
                     onClick={() => sendInvite(user.id)}
                  >
                     {sendStatus[user.id] === "sent" ? "Sent" : sendStatus[user.id] === "sending" ? "Sending..." : "Send Invite"}
                  </HuginnButton>
               )}
            />
         </HuginnInput>
         <HuginnInput value={link} placeholder={isError ? "Could not create invite" : "Creating invite..."} hideMessage>
            <HuginnInput.Label>Invite link{expiration && ` (expires ${expiration})`}</HuginnInput.Label>
            <HuginnInput.Wrapper>
               <HuginnInput.Input readOnly className="min-w-0" onClick={(event) => event.currentTarget.select()} />
               <HuginnButton type="button" color="primary" className="mr-1 h-8 shrink-0 px-3 text-sm" disabled={!link} onClick={copyLink}>
                  {copied ? "Copied!" : "Copy"}
               </HuginnButton>
            </HuginnInput.Wrapper>
         </HuginnInput>
      </>
   );
}
