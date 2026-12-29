import { Transition } from "@headlessui/react";
import { HuginnButton, HuginnLoadingButton } from "@huginn/frontend-shared";

export default function UnsavedChangesBar(props: {
   hasChanges: boolean;
   isSaving: boolean;
   disabled: boolean;
   onReset: () => void;
   onSave: () => void;
}) {
   return (
      <Transition show={props.hasChanges}>
         <div
            inert={!props.hasChanges}
            className="bg-surface-alt absolute right-4 bottom-4 left-4 flex items-center gap-4 rounded-xl border border-white/10 p-3 text-sm shadow-lg transition-[translate,opacity] duration-200 data-closed:translate-y-4 data-closed:opacity-0 motion-reduce:transition-none"
         >
            <div className="text-white">You have unsaved changes!</div>
            <div className="ml-auto flex shrink-0 gap-x-4">
               <HuginnButton color="ghost" className="cursor-pointer" disabled={props.isSaving} onClick={props.isSaving ? undefined : props.onReset}>
                  Reset
               </HuginnButton>
               <HuginnLoadingButton
                  color="primary"
                  className="h-9 w-36 shrink-0 font-medium"
                  disabled={props.disabled}
                  aria-disabled={props.disabled || props.isSaving}
                  isLoading={props.isSaving}
                  onClick={props.isSaving ? undefined : props.onSave}
               >
                  Save Changes
               </HuginnLoadingButton>
            </div>
         </div>
      </Transition>
   );
}
