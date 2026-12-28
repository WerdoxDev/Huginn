import Tooltip from "@components/tooltip/Tooltip";
import { HuginnLabel } from "@huginn/frontend-shared";
import clsx from "clsx";

import * as palette from "@/assets/palettes.json";

import ColorPicker from "./ColorPicker";

const COLOR_PRESETS = Object.values(palette.primary).map((x) => x["primary-500"]);

export default function ColorSelector(props: {
   onChange?: (color: string) => void;
   color?: string | null;
   disabled?: boolean;
   label: string;
   disabledReason?: string;
}) {
   return (
      <div className="flex w-full items-start gap-2">
         <div className="flex items-center gap-x-1 pt-2">
            <HuginnLabel className={clsx("mb-0!", props.disabled && "opacity-50!")}>
               <span className="box-exact">{props.label}</span>
            </HuginnLabel>
            {props.disabled && props.disabledReason && (
               <Tooltip>
                  <Tooltip.Trigger className="flex size-3.5 items-center justify-center">
                     <IconMingcuteInformationFill className="text-caution-100 size-3.5" />
                  </Tooltip.Trigger>
                  <Tooltip.Content>{props.disabledReason}</Tooltip.Content>
               </Tooltip>
            )}
         </div>
         <div className={clsx("ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2", props.disabled && "opacity-50")}>
            <div className="flex flex-wrap justify-end gap-2">
               {COLOR_PRESETS.map((color) => {
                  const isSelected = color.toLowerCase() === props.color?.toLowerCase();

                  return (
                     <button
                        key={color}
                        aria-label={color}
                        aria-pressed={isSelected}
                        type="button"
                        className={clsx(
                           "size-5 shrink-0 rounded-full transition-transform enabled:cursor-pointer enabled:hover:scale-110",
                           isSelected && "ring-1 ring-white",
                        )}
                        style={{ backgroundColor: color }}
                        onClick={() => props.onChange?.(color)}
                        disabled={props.disabled}
                     />
                  );
               })}
            </div>
            <ColorPicker
               color={props.color}
               label={props.label}
               onChange={props.onChange}
               disabled={props.disabled}
               className={clsx(props.color && !props.disabled && !COLOR_PRESETS.includes(props.color) && "ring-1 ring-white")}
            />
         </div>
      </div>
   );
}
