import { Trans, useLingui } from "@lingui/solid/macro";
import { createFormControl, createFormGroup } from "solid-forms";

import { useState } from "@revolt/state";
import { ScreenShareQualityName, startsAt30 } from "@revolt/state/stores/Voice";
import { Column, Dialog, DialogProps, Form2 } from "@revolt/ui";
import { VideoTrack } from "solid-livekit-components";

import { Show } from "solid-js";
import { Modals } from "../types";

import { openVipScreen } from "@revolt/ui/components/features/voice/callCard/StreamQualityMenu";
import { StreamQualityChoice } from "./StreamQualityChoice";

export function ScreenShareSettingsModal(
  props: DialogProps & Modals & { type: "screen_share_settings" },
) {
  const { voice } = useState();
  const { t } = useLingui();

  const group = createFormGroup({
    qualityName: createFormControl<ScreenShareQualityName>(
      props.defaultQuality ?? startsAt30(voice.screenShareQuality || "low"),
      { required: true },
    ),
    audio: createFormControl(props.audio && voice.screenShareAudio, {
      disabled: !props.audio,
    }),
    dontAsk: createFormControl(false),
  });

  async function onSubmit() {
    if (group.controls.dontAsk.value) {
      voice.screenShareQuality = group.controls.qualityName.value;
      voice.screenShareQualityAsk = false;
      voice.screenShareAudio = group.controls.audio.value;
    }

    props.callback(
      group.controls.qualityName.value,
      group.controls.audio.value && props.audio,
    );
    props.onClose();
  }

  const submit = Form2.useSubmitHandler(group, onSubmit);

  return (
    <Dialog
      minWidth={420}
      show={props.show}
      onClose={() => {
        props.onCancel();
        props.onClose();
      }}
      title={t`Screen Share Settings`}
      actions={[
        { text: <Trans>Cancel</Trans> },
        {
          text: <Trans>Go</Trans>,
          onClick: () => {
            onSubmit();
            return false;
          },
        },
      ]}
    >
      {/* Konkord: no preview when asked before the screen is picked */}
      <Show when={props.trackReference}>
        {(trackReference) => (
          <VideoTrack
            trackRef={trackReference()}
            style={{
              padding: "var(--gap-md)",
              "border-radius": "var(--borderRadius-lg)",
              "max-height": "400px",
              "justify-self": "center",
            }}
          />
        )}
      </Show>
      <form onSubmit={submit}>
        <Column>
          {/* Konkord: resolution and frame rate in two rows when the
              options have them (our voice server: all six) */}
          <Show
            when={props.qualities.some((quality) => quality.height)}
            fallback={
              <Form2.ButtonGroup
                control={group.controls.qualityName}
                buttonDefinitions={props.qualities.map((quality) => {
                  return {
                    children: quality.fullName,
                    value: quality.name,
                  };
                })}
              />
            }
          >
            <StreamQualityChoice
              qualities={props.qualities}
              value={group.controls.qualityName.value}
              onChange={(name) => group.controls.qualityName.setValue(name)}
              onVip={() => {
                // Konkord: going to buy VIP cancels this stream's start
                props.onCancel();
                props.onClose();
                openVipScreen();
              }}
            />
          </Show>
          <Show when={props.audio}>
            <Form2.Checkbox control={group.controls.audio}>
              <Trans>Share audio</Trans>
            </Form2.Checkbox>
          </Show>
          <Form2.Checkbox control={group.controls.dontAsk}>
            <Trans>Don't ask me again</Trans>
          </Form2.Checkbox>
          <Show when={!props.audio}>
            <small>
              <Trans>Audio disabled by browser</Trans>
            </small>
          </Show>
        </Column>
      </form>
    </Dialog>
  );
}
