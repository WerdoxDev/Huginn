import { useGuildRoles } from "@hooks/useGuildRoles";
import { hasPermission, P } from "@huginnjs/shared";
import { useModals } from "@stores/modalsStore";

import type { SettingsTabType } from "@/types";

import GuildOverviewTab from "./settings/GuildOverviewTab";
import GuildRolesTab from "./settings/GuildRolesTab";
import SettingsModalLayout from "./SettingsModalLayout";

export default function GuildSettingsModal() {
   const { guildSettings: modal, updateModals } = useModals();

   const { actor } = useGuildRoles(modal.guildId);
   const canManage = !!actor && hasPermission(actor.permissions, P.MANAGE_GUILD);

   const tabs: SettingsTabType[] = [
      {
         name: "general",
         text: "General",
         condition: canManage,
         children: [
            {
               name: "overview",
               text: "Overview",
               icon: <IconMingcuteSettings5Fill />,
               component: GuildOverviewTab,
               panelClassName: "relative min-h-0",
            },
         ],
      },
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

   return (
      <SettingsModalLayout
         key={String(canManage)}
         title="Guild Settings"
         tabs={tabs.filter((tab) => tab.condition !== false)}
         renderPanel={(tab) => tab.component && <tab.component key={modal.guildId} />}
         onClose={() => updateModals({ guildSettings: { isOpen: false } })}
      />
   );
}
