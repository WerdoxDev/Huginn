import { useClient } from "@stores/clientStore";
import { useModals } from "@stores/modalsStore";
import { useStorage, useStorageStore } from "@stores/storageStore";
import { useThrottledCallback } from "@tanstack/react-pacer";
import { memo } from "react";

import type { AppSettings, SettingsTabType, SettingsTabProps } from "@/types";

import SettingsAboutTab from "./settings/SettingsAboutTab";
import SettingsAudioVideoTab from "./settings/SettingsAudioVideoTab";
import SettingsContributionTab from "./settings/SettingsContributionTab";
import SettingsDevicesTab from "./settings/SettingsDevicesTab";
import SettingsInstancesTab from "./settings/SettingsInstancesTab";
import SettingsKeybindsTab from "./settings/SettingsKeybindsTab";
import SettingsNotificationTab from "./settings/SettingsNotificationTab";
import SettingsOverlayTab from "./settings/SettingsOverlayTab";
import SettingsProfileTab from "./settings/SettingsProfileTab";
import SettingsRegisterTab from "./settings/SettingsRegisterTab";
import SettingsSecurityTab from "./settings/SettingsSecurityTab";
import SettingsSystemTab from "./settings/SettingsSystemTab";
import SettingsThemeTab from "./settings/SettingsThemeTab";
import SettingsModalLayout from "./SettingsModalLayout";

const tabs: SettingsTabType[] = [
   {
      name: "profile",
      text: "Profile",
      auth: true,
      children: [
         {
            name: "my-profile",
            text: "My Profile",
            auth: true,
            icon: <IconMingcuteUser3Fill />,
            component: SettingsProfileTab,
         },
         {
            name: "security",
            text: "Security",
            auth: true,
            icon: <IconMingcuteKey2Fill />,
            component: SettingsSecurityTab,
         },
         {
            name: "devices",
            text: "Devices",
            auth: true,
            icon: <IconMingcuteMonitorFill />,
            component: SettingsDevicesTab,
         },
      ],
   },
   {
      name: "app-settings",
      text: "App Settings",
      children: [
         {
            name: "theme",
            text: "Theme",
            icon: <IconMingcuteColorPickerFill />,
            component: SettingsThemeTab,
         },
         { name: "notification", text: "Notification", icon: <IconMingcuteNotificationFill />, component: SettingsNotificationTab },
         {
            name: "voice",
            text: "Audio & Video",
            icon: <IconMingcuteSpeakerFill />,
            component: SettingsAudioVideoTab,
         },
         { name: "keybind", text: "Keybinds", icon: <IconMingcuteHotkeyFill />, component: SettingsKeybindsTab, condition: __IS_ELECTRON__ },
         {
            name: "overlay",
            text: "Overlay",
            icon: <IconMingcuteEyeLine />,
            component: SettingsOverlayTab,
            condition: __IS_ELECTRON__,
         },
         {
            name: "system",
            text: "System",
            icon: <IconMingcuteSettings5Fill />,
            component: SettingsSystemTab,
            condition: __IS_ELECTRON__,
         },
         {
            name: "instances",
            text: "Instances",
            icon: <IconMingcuteServerFill />,
            component: SettingsInstancesTab,
         },
      ],
   },
   {
      name: "activity",
      text: "Activity",
      auth: true,
      children: [
         {
            name: "registered-apps",
            text: "Registered Apps",
            icon: <IconMingcuteEmptyBoxFill />,
            component: SettingsRegisterTab,
         },
         {
            name: "contributions",
            text: "Contributions",
            icon: <IconMingcuteChecksFill />,
            component: SettingsContributionTab,
         },
      ],
   },
   {
      name: "miscellaneous",
      text: "Miscellaneous",
      children: [
         {
            name: "about",
            text: "About",
            icon: <IconMingcuteBook2Fill />,
            component: SettingsAboutTab,
         },
      ],
   },
];

export default function SettingsModal() {
   const { settings: modal, updateModals } = useModals();
   const client = useClient();
   const visibleTabs = tabs.filter((tab) => !tab.auth || client?.gateway.status === "authenticated");

   const settings = useStorage("settings");
   const { setValue: setStorageValue, setCachedValue } = useStorageStore();
   const updateSettings = useThrottledCallback(
      async (value: Partial<AppSettings>) => {
         await setStorageValue("settings", { ...settings, ...value });
      },
      { wait: 1000 },
   );

   function handleSettingsChanged(value: Partial<AppSettings>) {
      setCachedValue("settings", { ...settings, ...value });
      updateSettings(value);
   }

   return (
      <SettingsModalLayout
         isOpen={modal.isOpen}
         title="Settings"
         tabs={visibleTabs}
         onClose={() => updateModals({ settings: { isOpen: false } })}
         renderPanel={(tab) => tab.component && <TabComponent onChange={handleSettingsChanged} component={tab.component} />}
      />
   );
}

const TabComponent = memo(
   (props: { component: (props: SettingsTabProps) => React.JSX.Element | undefined; onChange: (value: Partial<AppSettings>) => void }) => {
      if (!props.component) return;
      return <props.component onChange={props.onChange} />;
   },
);
