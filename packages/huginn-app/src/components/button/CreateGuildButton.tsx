import Tooltip from "@components/tooltip/Tooltip";
import { HuginnButton } from "@huginn/frontend-shared";
import { useModals } from "@stores/modalsStore";

export default function CreateGuildButton() {
   const { updateModals } = useModals();

   return (
      <Tooltip>
         <Tooltip.Trigger asChild>
            <HuginnButton
               type="button"
               aria-label="Create Server"
               onClick={() => updateModals({ createGuild: { isOpen: true } })}
               className="group/button border-primary-800 hover:bg-primary-800 active:bg-primary-800 flex size-12 items-center justify-center rounded-3xl! border text-white/70 transition-all! outline-none! hover:rounded-2xl! hover:text-white focus-visible:ring-2 active:translate-y-0.5 active:text-white"
            >
               <span className="bg-primary-800 group-hover/button:bg-primary-700 group-active/button:bg-primary-700 flex size-7 items-center justify-center rounded-full transition-colors">
                  <IconMingcuteAddFill />
               </span>
            </HuginnButton>
         </Tooltip.Trigger>
         <Tooltip.Content side="right">Create Server</Tooltip.Content>
      </Tooltip>
   );
}
