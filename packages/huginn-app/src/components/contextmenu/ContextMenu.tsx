import { Drawer, Menu as BaseMenu } from "@base-ui/react";
import { DrawerBackdrop, DrawerPopup } from "@components/Drawer";
import { HuginnErrorBoundary } from "@components/HuginnErrorBoundary";
import { useErrorHandler } from "@hooks/useErrorHandler";
import { useIsMobile } from "@hooks/useIsMobile";
import { useStackBackHandler } from "@hooks/useStackBackHandler";
import { HuginnLoadingIcon } from "@huginn/frontend-shared";
import { snowflake, WorkerID } from "@huginnjs/shared";
import { useModals } from "@stores/modalsStore";
import { useQueryErrorResetBoundary } from "@tanstack/react-query";
import clsx from "clsx";
import { type ButtonHTMLAttributes, createContext, type MouseEvent, type ReactNode, type RefObject, useContext, useMemo, useState } from "react";

import type { ContextMenuItemProps, ContextMenuProps } from "@/types";

type Tone = "default" | "negative";

const ContextMenuContext = createContext<{ onClose?: () => void; isMobile: boolean } | null>(undefined!);

const popupClass = clsx(
   "bg-surface-void flex min-w-28 flex-col rounded-lg p-2 shadow-lg outline-hidden",
   "transition-opacity duration-100",
   "data-starting-style:opacity-0",
   "data-ending-style:opacity-0",
);

export default function ContextMenu<T>(props: ContextMenuProps<T>) {
   const [id] = useState(() => snowflake.generateString(WorkerID.APP));
   const isMobile = useIsMobile();

   const anchor = useMemo(
      () => ({
         getBoundingClientRect: () =>
            DOMRect.fromRect({
               x: props.contextMenu?.position?.[0] ?? 0,
               y: props.contextMenu?.position?.[1] ?? 0,
               width: 0,
               height: 0,
            }),
      }),
      [props.contextMenu?.position],
   );

   const { updateModals } = useModals();
   const [key, setKey] = useState(0);

   const queryErrorResetBoundary = useQueryErrorResetBoundary();
   const handleError = useErrorHandler({
      cancel: {
         callback() {
            queryErrorResetBoundary.reset();
            setKey((k) => k + 1);
            updateModals({ info: { isOpen: false } });
         },
      },
   });

   useStackBackHandler(`context-menu-${id}`, () => props.onClose?.(), props.contextMenu?.isOpen ?? false);

   function onError(e: unknown) {
      props.onClose?.();
      handleError(e);
   }

   const children = (
      <ContextMenuContext.Provider value={{ onClose: props.onClose, isMobile: isMobile }}>{props.renderChildren}</ContextMenuContext.Provider>
   );

   return (
      <HuginnErrorBoundary onError={onError} resetKey={key}>
         {isMobile ? (
            <Drawer.Root
               open={props.contextMenu?.isOpen ?? false}
               onOpenChange={(open) => {
                  if (!open) props.onClose?.();
               }}
            >
               <Drawer.Portal container={props.contextMenu?.parent ?? undefined}>
                  <DrawerBackdrop forceRender />
                  <DrawerPopup finalFocus={props.contextMenu?.finalFocus}>{children}</DrawerPopup>
               </Drawer.Portal>
            </Drawer.Root>
         ) : (
            // This menu is opened externally at a virtual anchor. Base UI's ContextMenu.Root
            // assumes a Trigger and delays outside-press dismissal when one did not open it.
            <BaseMenu.Root
               open={props.contextMenu?.isOpen ?? false}
               onOpenChange={(open) => {
                  if (!open) props.onClose?.();
               }}
            >
               {/* Base UI needs a trigger to register the parent menu, even when positioning at the pointer. */}
               <BaseMenu.Trigger hidden />
               <BaseMenu.Portal container={props.contextMenu?.parent ?? undefined}>
                  <BaseMenu.Positioner anchor={anchor} sideOffset={2} align="start" className="z-998">
                     <BaseMenu.Popup className={popupClass} finalFocus={props.contextMenu?.finalFocus}>
                        {children}
                     </BaseMenu.Popup>
                  </BaseMenu.Positioner>
               </BaseMenu.Portal>
            </BaseMenu.Root>
         )}
      </HuginnErrorBoundary>
   );
}

function Item(
   props: ContextMenuItemProps &
      ButtonHTMLAttributes<HTMLButtonElement> & {
         ref?: RefObject<HTMLButtonElement>;
         preventClose?: boolean;
         color?: Tone;
      },
) {
   const [isLoading, setIsLoading] = useState(false);
   const context = useContext(ContextMenuContext)!;

   function handleClick(e: MouseEvent<HTMLButtonElement>) {
      const result = props.onClick?.(e) as unknown;

      if (result instanceof Promise && !props.skipLoading) {
         setIsLoading(true);
         result.finally(() => {
            setIsLoading(false);
            if (!props.preventClose) context.onClose?.();
         });
         return;
      }

      if (!props.preventClose) context.onClose?.();
   }

   const itemClass = clsx(
      "flex shrink-0 cursor-pointer items-center justify-between gap-x-5 rounded-sm px-2 py-2 text-start text-sm text-nowrap outline-hidden select-none",
      context.isMobile && "px-3 py-3",
      "data-disabled:cursor-not-allowed",
      !props.color || props.color === "default"
         ? "data-highlighted:bg-surface-alt active:bg-surface-alt text-white/90 disabled:text-white/50 data-disabled:text-white/50"
         : "text-negative-300 data-highlighted:bg-negative-300/10 active:bg-negative-300/10 data-disabled:text-negative-300/50 disabled:text-negative-300/50",
      props.className,
   );

   if (context.isMobile) {
      return (
         <button ref={props.ref} type="button" disabled={props.disabled || isLoading} onClick={handleClick} className={itemClass}>
            {props.label}
            {isLoading ? <HuginnLoadingIcon className="size-5 shrink-0" /> : props.children}
         </button>
      );
   }

   return (
      <BaseMenu.Item
         ref={props.ref}
         label={props.label}
         disabled={props.disabled || isLoading}
         closeOnClick={false}
         onClick={(e) => handleClick(e as unknown as MouseEvent<HTMLButtonElement>)}
         className={itemClass}
      >
         {props.label}
         {isLoading ? <HuginnLoadingIcon className="size-5 shrink-0" /> : props.children}
      </BaseMenu.Item>
   );
}

function CheckboxItem(props: { label: string; checked: boolean; disabled: boolean; onCheckedChange: (checked: boolean) => void }) {
   const context = useContext(ContextMenuContext)!;
   const className = clsx(
      "group flex shrink-0 cursor-pointer items-center justify-between gap-5 rounded-sm text-sm text-white/90 outline-hidden select-none",
      "data-highlighted:bg-surface-alt active:bg-surface-alt",
      props.disabled && "cursor-not-allowed opacity-50",
      context.isMobile ? "p-3" : "p-2",
   );

   if (context.isMobile) {
      return (
         <label className={className}>
            <span className="truncate">{props.label}</span>
            <input
               type="checkbox"
               className="size-4 shrink-0"
               checked={props.checked}
               disabled={props.disabled}
               onChange={(event) => props.onCheckedChange(event.target.checked)}
            />
         </label>
      );
   }

   return (
      <BaseMenu.CheckboxItem {...props} className={className}>
         <div className="truncate">{props.label}</div>
         <div className="group-data-checked:bg-primary-500 flex size-5 shrink-0 items-center justify-center rounded-sm border border-current transition-colors group-data-checked:border-transparent">
            <BaseMenu.CheckboxItemIndicator>
               <IconMingcuteCheckFill className="size-3 text-white" />
            </BaseMenu.CheckboxItemIndicator>
         </div>
      </BaseMenu.CheckboxItem>
   );
}

function SubmenuContent(
   props: BaseMenu.Popup.Props & {
      side?: BaseMenu.Positioner.Props["side"];
      align?: BaseMenu.Positioner.Props["align"];
      sideOffset?: number;
      alignOffset?: number;
   },
) {
   return (
      <BaseMenu.Portal keepMounted={false}>
         <BaseMenu.Positioner side={props.side} align={props.align} sideOffset={props.sideOffset} alignOffset={props.alignOffset}>
            <BaseMenu.Popup className={clsx(popupClass, props.className)}>{props.children}</BaseMenu.Popup>
         </BaseMenu.Positioner>
      </BaseMenu.Portal>
   );
}

function Submenu(props: { label: ReactNode; children?: ReactNode; color?: Tone; disabled?: boolean; endSlot?: ReactNode }) {
   const [id] = useState(() => snowflake.generateString(WorkerID.APP));
   const context = useContext(ContextMenuContext)!;
   const [isOpen, setIsOpen] = useState(false);

   const triggerClass = clsx(
      "flex min-w-28 cursor-pointer items-center justify-between gap-x-5 rounded-sm px-2 py-2 text-start text-sm text-nowrap outline-none select-none",
      context?.isMobile && "px-3 py-3",
      "data-disabled:cursor-not-allowed data-disabled:text-white/50",
      !props.color || props.color === "default"
         ? "data-highlighted:bg-surface-alt active:bg-surface-alt text-white/90 data-disabled:text-white/50"
         : "text-negative-300 data-highlighted:bg-negative-300/10 active:bg-negative-300/10 data-disabled:text-negative-300/50",
   );

   useStackBackHandler(`context-menu-${id}`, () => setIsOpen(false), isOpen);

   function handleClose() {
      setIsOpen(false);
      context?.onClose?.();
   }

   const children = (
      <ContextMenuContext.Provider value={{ onClose: handleClose, isMobile: context.isMobile }}>{props.children}</ContextMenuContext.Provider>
   );

   if (context?.isMobile) {
      return (
         <Drawer.Root open={isOpen} onOpenChange={setIsOpen}>
            <Drawer.Trigger disabled={props.disabled} className={triggerClass}>
               <span className="flex w-full items-center justify-between gap-x-3">
                  <span className="truncate">{props.label}</span>
                  <span className="flex items-center gap-x-1 text-white/70">
                     {props.endSlot}
                     <IconMingcuteRightLine className="size-5 text-white/80" />
                  </span>
               </span>
            </Drawer.Trigger>

            <Drawer.Portal>
               <DrawerBackdrop />
               <DrawerPopup>{children}</DrawerPopup>
            </Drawer.Portal>
         </Drawer.Root>
      );
   }

   return (
      <BaseMenu.SubmenuRoot>
         <BaseMenu.SubmenuTrigger
            openOnHover
            delay={0}
            closeDelay={100}
            disabled={props.disabled}
            label={typeof props.label === "string" ? props.label : undefined}
            className={triggerClass}
         >
            <span className="flex w-full items-center justify-between gap-x-3">
               <span className="truncate">{props.label}</span>
               <span className="flex items-center gap-x-1 text-white/70">
                  {props.endSlot}
                  <IconMingcuteRightLine className="size-5 text-white/80" />
               </span>
            </span>
         </BaseMenu.SubmenuTrigger>

         <SubmenuContent side="right" align="start" sideOffset={12} alignOffset={-8}>
            {children}
         </SubmenuContent>
      </BaseMenu.SubmenuRoot>
   );
}

function Divider(props: { className?: string }) {
   return <BaseMenu.Separator className={clsx("bg-surface mx-1 my-2 h-px shrink-0", props.className)} />;
}

ContextMenu.Item = Item;
ContextMenu.CheckboxItem = CheckboxItem;
ContextMenu.Submenu = Submenu;
ContextMenu.Divider = Divider;
