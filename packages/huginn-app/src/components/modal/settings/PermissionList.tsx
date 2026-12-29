import type { PermissionName } from "@huginnjs/shared";

import { HuginnInput } from "@huginn/frontend-shared";
import { Fragment, type ReactNode } from "react";

export function SearchInput(props: { placeholder: string; autoFocus?: boolean; value: string; onChange: (value: string) => void }) {
   return (
      <HuginnInput
         autoFocus={props.autoFocus}
         placeholder={props.placeholder}
         value={props.value}
         onChange={(event) => props.onChange(event.target.value)}
         hideMessage
      >
         <HuginnInput.Wrapper>
            <div className="flex items-center justify-center pl-2">
               <IconMingcuteSearch2Fill className="size-5 shrink-0" />
            </div>
            <HuginnInput.Input aria-label={props.placeholder} className="min-w-0" />
         </HuginnInput.Wrapper>
      </HuginnInput>
   );
}

export default function PermissionList(props: {
   permissions: Partial<Record<PermissionName, [string, string]>>;
   search: string;
   onSearch: (value: string) => void;
   renderInput: (key: PermissionName, label: string) => ReactNode;
}) {
   const query = props.search.trim().toLowerCase();
   const visible = Object.entries(props.permissions).filter(([, texts]) => texts.some((text) => text.toLowerCase().includes(query)));

   return (
      <>
         <div className="shrink-0 px-5">
            <SearchInput placeholder="Search permissions" value={props.search} onChange={props.onSearch} />
         </div>
         <div className="scroll-surface-alt scroll-thin flex min-h-0 flex-1 scroll-pb-24 flex-col gap-5 overflow-y-scroll pr-2.5 pb-24 pl-5">
            {visible.length === 0 && <div className="py-3 text-center text-sm text-white/60">No permissions found</div>}
            {visible.map(([key, [label, description]], index) => (
               <Fragment key={key}>
                  <div>
                     {props.renderInput(key as PermissionName, label)}
                     <div className="text-text/70 max-w-sm text-sm">{description}</div>
                  </div>
                  {index < visible.length - 1 && <div className="bg-surface-alt h-0.5 shrink-0" />}
               </Fragment>
            ))}
         </div>
      </>
   );
}
