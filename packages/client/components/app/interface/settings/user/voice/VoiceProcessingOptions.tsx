import { Show } from "solid-js";

import { Trans } from "@lingui/solid/macro";

import { useState } from "@revolt/state";
import { weakComputer } from "@revolt/state/stores/Voice";
import { CategoryButton, Checkbox, Column, Text } from "@revolt/ui";

/**
 * Voice processing options
 */
export function VoiceProcessingOptions() {
  const { voice } = useState();

  return (
    <Column>
      <Text class="title">
        <Trans>Voice Processing</Trans>
      </Text>
      <CategoryButton.Group>
        <CategoryButton.Select
          icon={"blank"}
          title={<Trans>Select noise suppression</Trans>}
          options={{
            disabled: { title: <Trans>Disabled</Trans> },
            browser: { title: <Trans>Browser</Trans> },
            // Konkord: two machine learning tiers, picked from our tests
            enhanced: {
              title: <Trans>Lightweight</Trans>,
              description: (
                <Trans>RNNoise: good, and almost no CPU (any computer)</Trans>
              ),
              shortDesc: <Trans>Light (RNNoise)</Trans>,
            },
            dpdfnet: {
              title: <Trans>AI max</Trans>,
              description: (
                <>
                  <Trans>
                    DPDFNet2: the best quality, uses more CPU. Switches to Light
                    by itself if the computer can't keep up
                  </Trans>
                  {/* Konkord: said before it gets heavy */}
                  <Show when={weakComputer()}>
                    {" "}
                    Este computador parece modesto para a IA: o Leve deve ficar
                    melhor.
                  </Show>
                </>
              ),
              shortDesc: <Trans>AI max (DPDFNet2)</Trans>,
            },
          }}
          value={
            voice.noiseSupression === "deepfilter"
              ? "dpdfnet"
              : voice.noiseSupression
          }
          onUpdate={(ns) => (voice.noiseSupression = ns)}
        />
        <CategoryButton
          icon="blank"
          action={<Checkbox checked={voice.echoCancellation} />}
          onClick={() => (voice.echoCancellation = !voice.echoCancellation)}
        >
          <Trans>Browser Echo Cancellation</Trans>
        </CategoryButton>
        <CategoryButton
          icon="blank"
          action={<Checkbox checked={voice.autoGainControl} />}
          onClick={() => (voice.autoGainControl = !voice.autoGainControl)}
        >
          <Trans>Automatic Gain Control</Trans>
        </CategoryButton>
      </CategoryButton.Group>
      {/* Konkord */}
      <Show
        when={
          voice.noiseSupression === "dpdfnet" ||
          voice.noiseSupression === "deepfilter" ||
          voice.noiseSupression === "enhanced"
        }
      >
        <CategoryButton.Group>
          <CategoryButton
            icon="blank"
            action={<Checkbox checked={voice.noiseGate} />}
            onClick={() => (voice.noiseGate = !voice.noiseGate)}
            description={
              <Trans>
                Closes the microphone a moment after you stop talking, so
                leftover hiss doesn't come through between words.
              </Trans>
            }
          >
            <Trans>Silence between words (noise gate)</Trans>
          </CategoryButton>
        </CategoryButton.Group>
      </Show>
    </Column>
  );
}
