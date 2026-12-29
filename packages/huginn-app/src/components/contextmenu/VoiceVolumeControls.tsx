import type { Snowflake } from "@huginnjs/shared";

import HuginnSlider from "@components/input/HuginnSlider";
import { useErrorHandler } from "@hooks/useErrorHandler";
import { useVoicePreferences } from "@hooks/useVoicePreferences";

import ContextMenu from "./ContextMenu";

export default function VoiceVolumeControls(props: { userId: Snowflake; stream?: boolean }) {
   const { voicePreferences, setUserPreference } = useVoicePreferences();
   const handleError = useErrorHandler();
   const preference = voicePreferences?.find((item) => item.userId === props.userId);
   const volume = props.stream ? preference?.streamVolume : preference?.microphoneVolume;
   const muted = props.stream ? preference?.isStreamMuted : preference?.isMicrophoneMuted;

   function handleVolumeChange(value: number) {
      setUserPreference(props.userId, props.stream ? { streamVolume: value } : { microphoneVolume: value }).catch(handleError);
   }

   function handleMuteChange(checked: boolean) {
      setUserPreference(props.userId, props.stream ? { isStreamMuted: checked } : { isMicrophoneMuted: checked }).catch(handleError);
   }

   return (
      <>
         <ContextMenu.Divider />
         <ContextMenu.Item label={props.stream ? "Stream Volume" : "Volume"} className="mt-1 min-w-40 flex-col items-start! gap-y-1 px-1" preventClose>
            <HuginnSlider minValue={0} maxValue={200} defaultValue={volume ?? 100} onChange={handleVolumeChange} getTooltipText={(v) => `${v}%`}>
               <HuginnSlider.Input backgroundClassName="bg-surface!" />
            </HuginnSlider>
         </ContextMenu.Item>
         <ContextMenu.CheckboxItem label="Mute" checked={muted ?? false} disabled={false} onCheckedChange={handleMuteChange} />
      </>
   );
}
