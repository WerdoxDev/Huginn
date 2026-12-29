import clsx from "clsx";
import { useId } from "react";

import type { HuginnSelectItem } from "../../types";

import { huginnLabelClass } from "../HuginnLabel";

export type HuginnRadioGroupProps<T extends string | number = string> = {
   label: string;
   options: readonly (HuginnSelectItem<T> & { description?: string })[];
   value: T;
   onChange: (value: T) => void;
   disabled?: boolean;
   className?: string;
};

export default function HuginnRadioGroup<T extends string | number>(props: HuginnRadioGroupProps<T>) {
   const name = useId();

   return (
      <fieldset disabled={props.disabled} className={clsx("min-w-0 disabled:opacity-50", props.className)}>
         <legend className={huginnLabelClass}>{props.label}</legend>
         <div className="flex flex-col gap-3">
            {props.options.map((option) => (
               <label
                  key={option.value}
                  className={clsx(
                     "grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 wrap-anywhere text-white select-none",
                     props.disabled ? "cursor-not-allowed" : "cursor-pointer",
                  )}
               >
                  <input
                     type="radio"
                     name={name}
                     value={option.value}
                     checked={props.value === option.value}
                     onChange={() => props.onChange(option.value)}
                     className="checked:border-primary-500 checked:bg-primary-500 size-5 shrink-0 cursor-[inherit] appearance-none rounded-full border-2 border-white/50 bg-clip-content p-0.5 transition-colors outline-none"
                  />
                  <span className="flex items-center gap-1 font-medium">
                     {option.icon}
                     {option.text}
                  </span>
                  {option.description && <span className="text-text/70 col-start-2 text-sm">{option.description}</span>}
               </label>
            ))}
         </div>
      </fieldset>
   );
}
