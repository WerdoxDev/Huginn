import IconPicker from "@components/IconPicker";
import { useHuginnForm } from "@hooks/useHuginnForm";
import { useHuginnMutation } from "@hooks/useHuginnMutation";
import {
   DialogActions,
   DialogBody,
   HuginnButton,
   HuginnDialogPanel,
   HuginnDialogTitle,
   HuginnInput,
   HuginnLoadingButton,
} from "@huginn/frontend-shared";
import { useClient } from "@stores/clientStore";
import { useModals } from "@stores/modalsStore";
import { useState } from "react";

type Input = { name: string };

export default function CreateGuildModal() {
   const client = useClient();
   const { updateModals } = useModals();
   const { handleErrors, register, handleSubmit, formState } = useHuginnForm<Input>();
   const [iconData, setIconData] = useState<string | null>(null);

   const createGuild = useHuginnMutation({ mutationFn: (name: string) => client!.guilds.create(name) }, handleErrors);
   const saveIcon = useHuginnMutation({
      mutationFn: ({ id, icon }: { id: string; icon: string }) => client!.guilds.update(id, { icon }),
   });

   async function create({ name }: Input) {
      if (!client || createGuild.isPending || saveIcon.isPending) return;

      try {
         // Retry only the icon upload if the server was already created.
         const guild = createGuild.data ?? (await createGuild.mutateAsync(name.trim()));
         if (iconData) await saveIcon.mutateAsync({ id: guild.id, icon: iconData });
      } catch {
      } finally {
         close();
      }
   }

   function close() {
      updateModals({ createGuild: { isOpen: false } });
   }

   return (
      <HuginnDialogPanel className="lg:max-w-lg">
         <form onSubmit={handleSubmit(create)}>
            <DialogBody>
               <HuginnDialogTitle title="Create Server" description="Give your server a name and choose an optional icon." />
               <fieldset disabled={formState.isSubmitting} className="flex min-w-0 gap-x-5">
                  <IconPicker data={iconData} onChange={setIconData} />
                  <HuginnInput
                     {...register("name", { required: true, validate: (name) => !!name.trim() || "Enter a server name." })}
                     className="mt-2 w-full min-w-0"
                  >
                     <HuginnInput.Label>Server Name</HuginnInput.Label>
                     <HuginnInput.Wrapper>
                        <HuginnInput.Input readOnly={createGuild.isSuccess} />
                     </HuginnInput.Wrapper>
                  </HuginnInput>
               </fieldset>
               {saveIcon.isError && (
                  <p role="alert" className="text-text/70 text-sm">
                     Your server was created, but the icon could not be saved.
                  </p>
               )}
            </DialogBody>
            <DialogActions>
               <HuginnButton className="h-10 w-full" color="surface" onClick={close} type="button" disabled={formState.isSubmitting}>
                  {createGuild.isSuccess ? "Close" : "Cancel"}
               </HuginnButton>
               <HuginnLoadingButton isLoading={formState.isSubmitting} disabled={!client} className="h-10 w-full" color="primary" type="submit">
                  {saveIcon.isError ? (iconData ? "Retry Upload" : "Done") : "Create"}
               </HuginnLoadingButton>
            </DialogActions>
         </form>
      </HuginnDialogPanel>
   );
}
