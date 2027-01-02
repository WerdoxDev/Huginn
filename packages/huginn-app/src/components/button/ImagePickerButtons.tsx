import clsx from "clsx";

const COLORS = {
   surface: "bg-surface hover:bg-surface-alt",
   "surface-alt": "bg-surface-alt hover:bg-surface-deep",
};

export function ImagePickerEditButton(props: {
   id?: string;
   label?: string;
   onClick?: () => void;
   className?: string;
   color?: "surface" | "surface-alt";
}) {
   const color = props.color ?? "surface";

   return (
      <button
         id={props.id}
         aria-label={props.label ?? "Edit image"}
         onClick={props.onClick}
         className={clsx("cursor-pointer rounded-full p-2", COLORS[color], props.className)}
         type="button"
      >
         <IconMingcuteEdit2Fill className="size-4 text-white" />
      </button>
   );
}

export function ImagePickerDeleteButton(props: { label?: string; onClick?: () => void; className?: string }) {
   return (
      <button
         aria-label={props.label ?? "Remove image"}
         onClick={props.onClick}
         className={clsx("bg-negative-500 hover:bg-negative-700 cursor-pointer rounded-full p-2", props.className)}
         type="button"
      >
         <IconMingcuteDelete3Fill className="size-4 text-white" />
      </button>
   );
}
