import { useModals } from "@stores/modalsStore";

import type { SettingsTabType } from "@/types";

import GuildRolesTab from "./settings/GuildRolesTab";
import SettingsModalLayout from "./SettingsModalLayout";

const tabs: SettingsTabType[] = [
   {
      name: "user-management",
      text: "User Management",
      children: [
         {
            name: "roles",
            text: "Roles",
            icon: <IconMingcuteGroup2Fill />,
            component: GuildRolesTab,
            panelClassName: "min-h-0 overflow-hidden",
         },
      ],
   },
];

export default function GuildSettingsModal() {
   const { guildSettings: modal, updateModals } = useModals();

   return (
      <SettingsModalLayout
         isOpen={modal.isOpen}
         title="Guild Settings"
         tabs={tabs}
         renderPanel={(tab) => tab.component && <tab.component key={modal.guildId} />}
         onClose={() => updateModals({ guildSettings: { isOpen: false } })}
      />
   );
}
