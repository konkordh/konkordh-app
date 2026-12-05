import { Trans } from "@lingui/solid/macro";

import { useVoice } from "@revolt/rtc";
import { useState } from "@revolt/state";
import { ScreenShareQualityName, startsAt30 } from "@revolt/state/stores/Voice";
import {
  CategoryButton,
  CategorySelectOption,
  Checkbox,
  Column,
  Symbol,
  Text,
} from "@revolt/ui";

export function ScreenShareOptions() {
  const { voice } = useState();
  const voiceContext = useVoice();

  const qualities = voiceContext.getEnabledScreenShareQualities();

  return (
    <Column>
      <Text class="title">
        <Trans>Screen Share Settings</Trans>
      </Text>
      <CategoryButton.Group>
        <CategoryButton.Select
          icon={<Symbol>screen_share</Symbol>}
          title={<Trans>Select screen share quality</Trans>}
          // Konkord: streams start at 30 FPS, 60 is picked
          // for the stream: no 60 here
          options={
            Object.fromEntries(
              (Object.keys(qualities) as ScreenShareQualityName[])
                .filter((name) => startsAt30(name) === name)
                .map((name) => [
                  name,
                  {
                    title: qualities[name as ScreenShareQualityName]!.fullName,
                  },
                ]),
            ) as { [key in ScreenShareQualityName]: CategorySelectOption }
          }
          value={startsAt30(voice.screenShareQuality || "low")}
          onUpdate={(ns) => (voice.screenShareQuality = ns)}
        />
        <CategoryButton
          icon="blank"
          action={<Checkbox checked={voice.screenShareQualityAsk} />}
          onClick={() =>
            (voice.screenShareQualityAsk = !voice.screenShareQualityAsk)
          }
        >
          <Trans>Always Ask for Screen Share Quality</Trans>
        </CategoryButton>
        {/* Konkord */}
        <CategoryButton
          icon="blank"
          action={<Checkbox checked={voice.directStream} />}
          onClick={() => (voice.directStream = !voice.directStream)}
          description={
            <Trans>
              Your stream goes straight from your computer to the first viewers
              (and you watch others the same way), with less delay and no server
              in between. People connected directly can see your IP address.
            </Trans>
          }
        >
          <Trans>Direct streaming (peer to peer)</Trans>
        </CategoryButton>
      </CategoryButton.Group>
    </Column>
  );
}
