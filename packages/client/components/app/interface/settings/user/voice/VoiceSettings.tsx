import { Show } from "solid-js";

import { useDevice } from "@revolt/common";
import { useInstance } from "@revolt/instance";
import { isDoubleClickJoinAvailable } from "@revolt/rtc";
import { Column, Text } from "@revolt/ui";

import { CallSoundsOptions } from "./CallSoundsOptions";
import { CameraAskOptions } from "./CameraAskOptions";
import { MicCompare } from "./MicCompare";

import { NetworkTestOptions } from "./NetworkTestOptions";
import { PeopleAudioOptions } from "./PeopleAudioOptions";
import { PushToTalkOptions } from "./PushToTalkOptions";
import { ScreenShareOptions } from "./ScreenShareOptions";
import { VoiceChannelOptions } from "./VoiceChannelOptions";
import { VoiceInputOptions } from "./VoiceInputOptions";
import { VoiceProcessingOptions } from "./VoiceProcessingOptions";

/**
 * Configure voice options
 */
export function VoiceSettings() {
  const { limits } = useInstance();
  const device = useDevice();

  return (
    <Column gap="lg">
      <VoiceInputOptions />
      {/* Konkord: hear the noise suppressors on your own voice */}
      <Column>
        <Text class="title">Teste de microfone e supressor de ruído</Text>
        <MicCompare />
      </Column>
      <VoiceProcessingOptions />
      {/* Konkord */}
      <PushToTalkOptions />
      {/* Konkord */}
      <CallSoundsOptions />
      {/* Konkord: who you silenced or changed the volume of */}
      <PeopleAudioOptions />
      <Show when={isDoubleClickJoinAvailable(device)}>
        <VoiceChannelOptions />
      </Show>
      <Show when={limits().video}>
        {/* Konkord */}
        <CameraAskOptions />
        <ScreenShareOptions />
        {/* Konkord */}
        <NetworkTestOptions />
      </Show>
    </Column>
  );
}
