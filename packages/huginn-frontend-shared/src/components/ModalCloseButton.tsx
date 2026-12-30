import type { ComponentPropsWithRef, MouseEventHandler } from "react";

import clsx from "clsx";
import CloseIcon from "~icons/mingcute/close-fill.jsx";

export type ModalCloseButtonProps = Omit<ComponentPropsWithRef<"button">, "onClick"> & {
   iconClassName?: string;
   onClick: MouseEventHandler<HTMLButtonElement>;
};

export default function ModalCloseButton({ children, className, iconClassName, type = "button", ...props }: ModalCloseButtonProps) {
   return (
      <button
         {...props}
         className={clsx(
            "group bg-surface hover:bg-surface-alt absolute top-2 right-2 flex size-7 cursor-pointer items-center justify-center rounded-md text-white/70 transition-colors outline-none hover:text-white disabled:cursor-not-allowed disabled:opacity-50",
            className,
         )}
         type={type}
      >
         <CloseIcon className={clsx("size-4", iconClassName)} />
         {children}
      </button>
   );
}
