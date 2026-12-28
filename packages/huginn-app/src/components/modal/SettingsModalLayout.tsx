import { Dialog } from "@base-ui/react";
import SettingsTab from "@components/SettingsTab";
import { Transition } from "@headlessui/react";
import { useIsMobile } from "@hooks/useIsMobile";
import { useStackBackHandler } from "@hooks/useStackBackHandler";
import { HuginnDialogPanel, ModalCloseButton } from "@huginn/frontend-shared";
import clsx from "clsx";
import { Fragment, type ReactNode, useState } from "react";

import type { SettingsTabType } from "@/types";

export default function SettingsModalLayout(props: {
   title: string;
   isOpen: boolean;
   tabs: SettingsTabType[];
   onClose: () => void;
   renderPanel?: (tab: SettingsTabType) => ReactNode;
}) {
   const isMobile = useIsMobile();
   const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
   const [displayIndex, setDisplayIndex] = useState<number>();
   const activeIndex = selectedIndex ?? (props.isOpen && !isMobile ? 0 : null);

   const tabs = props.tabs.map((tab) => ({
      ...tab,
      children: tab.children?.filter((child) => child.condition !== false),
   }));
   const flatTabs = tabs.flatMap((tab) => tab.children ?? []);
   const currentTab = flatTabs[activeIndex ?? displayIndex ?? 0];

   function handleBackClick() {
      setDisplayIndex(selectedIndex ?? undefined);
      setSelectedIndex(null);
   }

   useStackBackHandler(props.title, handleBackClick, isMobile && selectedIndex !== null);

   return (
      <HuginnDialogPanel className="h-full w-full max-w-6xl lg:mx-10">
         <SettingsTab
            className="flex h-full w-full"
            selectedIndex={activeIndex}
            displayIndex={activeIndex === null ? displayIndex : undefined}
            onChange={setSelectedIndex}
         >
            <div inert={isMobile && activeIndex !== null} className="bg-surface-alt h-full w-full rounded-xl lg:w-auto lg:rounded-r-none">
               <SettingsTab.List className="flex h-full flex-col select-none">
                  <Dialog.Title className="text-text p-5 text-2xl font-bold">{props.title}</Dialog.Title>
                  <SettingsTabs tabs={tabs} />
               </SettingsTab.List>
            </div>

            <Transition show={activeIndex !== null} afterLeave={() => setDisplayIndex(undefined)}>
               <div className="bg-surface absolute inset-0 flex w-full flex-col transition-[transform_opacity] duration-300 data-closed:translate-x-1/2 data-closed:opacity-0 lg:relative lg:flex lg:data-closed:translate-none lg:data-closed:opacity-100">
                  {/* Back button - only visible on mobile when content is shown */}
                  <div className="bg-surface-alt flex items-center gap-x-2 border-b border-white/10 px-3 py-4 lg:hidden">
                     <button onClick={handleBackClick} className="active:bg-surface flex items-center gap-x-2 rounded-md p-1 text-white">
                        <IconMingcuteLeftFill className="size-5" />
                        <span>Back</span>
                     </button>
                  </div>

                  <SettingsTab.Panels className="flex w-full flex-1 flex-col overflow-hidden">
                     <div className="text-text mt-3 ml-3 shrink-0 text-xl select-none lg:mt-5 lg:ml-5">{currentTab?.text}</div>
                     {flatTabs.map((tab) => (
                        <SettingsTab.Panel
                           key={tab.name}
                           className={clsx(
                              "mt-3 h-full lg:mt-5",
                              tab.panelClassName ?? "scroll-surface-deep overflow-y-scroll pb-3 pl-3 lg:pb-5 lg:pl-0",
                           )}
                        >
                           {props.renderPanel?.(tab)}
                        </SettingsTab.Panel>
                     ))}
                  </SettingsTab.Panels>
               </div>
            </Transition>
         </SettingsTab>

         <ModalCloseButton onClick={props.onClose} />
      </HuginnDialogPanel>
   );
}

function SettingsTabs(props: { tabs: SettingsTabType[] }) {
   return (
      <div className="scroll-surface scroll-thin flex h-full w-full flex-col overflow-y-scroll pb-2 lg:w-56">
         {props.tabs.map((tab, i) => (
            <Fragment key={tab.name}>
               {i !== 0 && <div className="bg-surface my-3 mr-0.5 ml-3 hidden h-px shrink-0 lg:my-2 lg:block" />}
               <div className={clsx("pr-2 pb-2 pl-4 text-left text-sm text-white/50 lg:pb-1", i === 0 ? "pt-0" : "pt-4 lg:pt-1.5")}>{tab.text}</div>
               <div className="bg-surface ml-2.5 flex flex-col gap-y-1 rounded-lg p-2.5 lg:bg-transparent lg:p-0">
                  {tab.children?.map((child) => (
                     <div className="w-full" key={child.name}>
                        <SettingsTab.Tab>
                           {({ selected }) => (
                              <button
                                 type="button"
                                 className={clsx(
                                    "text-text flex w-full cursor-pointer items-center gap-x-2 rounded-md p-3 text-left text-base whitespace-nowrap outline-hidden active:bg-white/10 active:text-white lg:p-2 lg:active:bg-white/3",
                                    selected
                                       ? "bg-white/10 text-white transition-colors duration-300"
                                       : "text-white/70 hover:bg-white/3 hover:text-white",
                                 )}
                              >
                                 <div className="shrink-0">{child.icon}</div>
                                 <span>{child.text}</span>
                                 <IconMingcuteRightFill className="ml-auto lg:hidden" />
                              </button>
                           )}
                        </SettingsTab.Tab>
                     </div>
                  ))}
               </div>
            </Fragment>
         ))}
      </div>
   );
}
