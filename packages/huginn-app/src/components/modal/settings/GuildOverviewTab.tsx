import type { APIPatchGuildJSONBody } from "@huginnjs/shared";

import { ImagePickerDeleteButton, ImagePickerEditButton } from "@components/button/ImagePickerButtons";
import IconPicker from "@components/IconPicker";
import { useErrorHandler } from "@hooks/useErrorHandler";
import { useFileDialog } from "@hooks/useFileDialog";
import { useGuildRoles } from "@hooks/useGuildRoles";
import { HuginnButton, HuginnInput, HuginnLabel } from "@huginn/frontend-shared";
import { updateGuild } from "@lib/query-utils";
import { useClient } from "@stores/clientStore";
import { useModals } from "@stores/modalsStore";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import type { AppGuild } from "@/types";

import UnsavedChangesBar from "./UnsavedChangesBar";

export default function GuildOverviewTab() {
   const { guildSettings } = useModals();
   const { guild } = useGuildRoles(guildSettings.guildId);
   if (!guild) return;

   return <GuildOverviewForm guild={guild} />;
}

function GuildOverviewForm(props: { guild: AppGuild }) {
   const client = useClient();
   const queryClient = useQueryClient();
   const handleError = useErrorHandler();
   const { openFileDialog } = useFileDialog("image");
   const { updateModals } = useModals();
   const [draft, setDraft] = useState<APIPatchGuildJSONBody>({});
   const guild = props.guild;

   const name = draft.name ?? guild.name;
   const description = draft.description ?? guild.description ?? "";
   const icon = draft.icon === undefined && guild.icon ? client?.cdn.guildIcon(guild.id, guild.icon) : draft.icon;
   const banner = draft.banner === undefined && guild.banner ? client?.cdn.guildBanner(guild.id, guild.banner) : draft.banner;

   const changes: APIPatchGuildJSONBody = {};
   if (name.trim() !== guild.name) changes.name = name.trim();
   if (description !== (guild.description ?? "")) changes.description = description.trim() || null;
   if (draft.icon !== undefined && (draft.icon || guild.icon)) changes.icon = draft.icon;
   if (draft.banner !== undefined && (draft.banner || guild.banner)) changes.banner = draft.banner;

   const save = useMutation({
      mutationKey: ["update-guild", guild.id],
      mutationFn: (body: APIPatchGuildJSONBody) => client!.guilds.update(guild.id, body),
      onSuccess(updated) {
         updateGuild(queryClient, updated.id, (current) => {
            current.name = updated.name;
            current.description = updated.description;
            current.icon = updated.icon;
            current.banner = updated.banner;
         });
         setDraft({});
      },
      onError: handleError,
   });

   async function editBanner() {
      const result = await openFileDialog();
      if (!result) return;

      updateModals({
         imageCrop: {
            isOpen: true,
            originalImageData: result.dataUrl,
            mimeType: result.mimeType,
            cropType: "guild-banner",
            callback: (banner) => setDraft((current) => ({ ...current, banner })),
         },
      });
   }

   return (
      <>
         <div className="scroll-thin h-full overflow-y-auto px-3 pb-24 lg:px-5">
            <fieldset disabled={save.isPending} className="mx-auto flex w-full max-w-xl min-w-0 flex-col gap-5">
               <div className="flex items-center gap-5">
                  <IconPicker data={icon} onChange={(icon) => setDraft((current) => ({ ...current, icon }))} />
                  <HuginnInput
                     className="min-w-0 flex-1"
                     value={name}
                     onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                     hideMessage
                  >
                     <HuginnInput.Label>Guild Name</HuginnInput.Label>
                     <HuginnInput.Wrapper>
                        <HuginnInput.Input required />
                     </HuginnInput.Wrapper>
                  </HuginnInput>
               </div>
               <div className="flex flex-col">
                  <HuginnLabel htmlFor="guild-description">Description</HuginnLabel>
                  <textarea
                     id="guild-description"
                     className="bg-surface-alt w-full resize-y rounded-md p-3 text-sm text-white/80 placeholder:text-white/30"
                     rows={3}
                     placeholder="What is your guild about?"
                     value={description}
                     onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                  />
               </div>
               <div className="flex flex-col">
                  <HuginnLabel htmlFor="guild-banner">Guild Banner</HuginnLabel>
                  {banner ? (
                     <div className="bg-surface-alt relative aspect-video w-full overflow-hidden rounded-lg">
                        <img src={banner} alt="Guild banner" className="size-full object-cover" />
                        <div className="absolute inset-0 bg-linear-to-t from-black/20 to-transparent" />
                        <div className="absolute top-2 right-2 flex gap-x-1">
                           <ImagePickerDeleteButton label="Remove guild banner" onClick={() => setDraft({ ...draft, banner: null })} />
                           <ImagePickerEditButton id="guild-banner" label="Change guild banner" onClick={editBanner} />
                        </div>
                     </div>
                  ) : (
                     <div className="bg-surface-alt flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-lg">
                        <HuginnButton
                           id="guild-banner"
                           type="button"
                           color="surface"
                           className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-white/80"
                           onClick={editBanner}
                        >
                           <IconMingcutePicFill className="size-4" />
                           Choose Image
                        </HuginnButton>
                        <div className="text-text/60 text-xs">16:9 recommended</div>
                     </div>
                  )}
               </div>
            </fieldset>
         </div>
         <UnsavedChangesBar
            hasChanges={Object.keys(changes).length > 0}
            isSaving={save.isPending}
            disabled={!name.trim() || !client}
            onReset={() => setDraft({})}
            onSave={() => save.mutate(changes)}
         />
      </>
   );
}
