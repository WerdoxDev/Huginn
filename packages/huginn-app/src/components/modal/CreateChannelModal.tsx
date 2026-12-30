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
   HuginnRadioGroup,
   ModalCloseButton,
} from "@huginn/frontend-shared";
import { ChannelType } from "@huginnjs/shared";
import { getGuildsOptions } from "@lib/queries";
import { useClient } from "@stores/clientStore";
import { useModals } from "@stores/modalsStore";
import { useQuery } from "@tanstack/react-query";

const channelTypes = [
   {
      value: ChannelType.GUILD_TEXT,
      icon: <IconMingcuteHashtagFill className="size-6 shrink-0" />,
      text: "Text",
      description: "Share messages and files.",
   },
   {
      value: ChannelType.GUILD_VOICE,
      icon: <IconMingcuteVolumeFill className="size-6 shrink-0" />,
      text: "Voice",
      description: "Talk with others in real time.",
   },
] as const;

type Input = { type: (typeof channelTypes)[number]["value"]; name: string };

export default function CreateChannelModal() {
   const client = useClient();
   const { createChannel: modal, updateModals } = useModals();
   const { data: category } = useQuery({
      ...getGuildsOptions(),
      enabled: false,
      select: (guilds) => guilds.find((guild) => guild.id === modal.guildId)?.channels?.find((channel) => channel.id === modal.parentId),
   });

   const label = modal.isCategory ? "Category" : "Channel";
   const title = `Create ${label}`;

   const { register, handleSubmit, handleErrors, values, setValue } = useHuginnForm<Input>({
      defaultValues: { type: ChannelType.GUILD_TEXT },
   });
   const createChannel = useHuginnMutation(
      {
         mutationFn: ({ type, name }: Input) =>
            client!.guilds.createChannel(modal.guildId, modal.isCategory ? ChannelType.GUILD_CATEGORY : type, {
               name: name.trim(),
               parentId: modal.parentId,
            }),
      },
      handleErrors,
   );

   function close() {
      updateModals({ createChannel: { isOpen: false } });
   }

   function create(input: Input) {
      if (!client || createChannel.isPending) return;

      createChannel.mutate(input, { onSuccess: close });
   }

   return (
      <HuginnDialogPanel className="flex max-h-full flex-col lg:max-w-md">
         <form className="flex min-h-0 flex-col" onSubmit={handleSubmit(create)}>
            <DialogBody className="scroll-thin relative overflow-y-auto">
               <HuginnDialogTitle title={title} description={category && `In "${category.name}" category`} className="pr-6 wrap-anywhere" />
               {!modal.isCategory && (
                  <HuginnRadioGroup
                     label="Channel Type"
                     options={channelTypes}
                     value={values.type}
                     onChange={(type) => setValue("type", type)}
                     disabled={createChannel.isPending}
                  />
               )}
               <HuginnInput
                  {...register("name", { required: true, validate: (name) => !!name.trim() || `Enter a ${label.toLowerCase()} name.` })}
                  placeholder={`new ${label.toLowerCase()}`}
                  disabled={createChannel.isPending}
               >
                  <HuginnInput.Label>{label} Name</HuginnInput.Label>
                  <HuginnInput.Wrapper>
                     <HuginnInput.Input autoComplete="off" />
                  </HuginnInput.Wrapper>
               </HuginnInput>
               <ModalCloseButton aria-label="Close" onClick={close} disabled={createChannel.isPending} />
            </DialogBody>
            <DialogActions>
               <HuginnButton className="h-10 w-full" color="surface" type="button" onClick={close} disabled={createChannel.isPending}>
                  Cancel
               </HuginnButton>
               <HuginnLoadingButton className="h-10 w-full" color="primary" type="submit" isLoading={createChannel.isPending} disabled={!client}>
                  {title}
               </HuginnLoadingButton>
            </DialogActions>
         </form>
      </HuginnDialogPanel>
   );
}
