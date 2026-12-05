import { Trans, useLingui } from "@lingui/solid/macro";
import { createFormControl, createFormGroup } from "solid-forms";

import { useState } from "@revolt/state";
import { ScreenShareQualityName, startsAt30 } from "@revolt/state/stores/Voice";
import { Avatar, Column, Dialog, DialogProps, Form2, Ripple } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { For, Show, createMemo, createSignal } from "solid-js";
import { styled } from "styled-system/jsx";
import { Modals } from "../types";

import { openVipScreen } from "@revolt/ui/components/features/voice/callCard/StreamQualityMenu";
import { StreamQualityChoice } from "./StreamQualityChoice";

export function ScreenSharePickerModal(
  props: DialogProps & Modals & { type: "screen_share_picker" },
) {
  const { voice } = useState();
  const { t } = useLingui();

  const group = createFormGroup({
    // Konkord: a new stream starts at 30 FPS
    qualityName: createFormControl<ScreenShareQualityName>(
      startsAt30(voice.screenShareQuality || "low"),
    ),
    audio: createFormControl(voice.screenShareAudio),
    idx: createFormControl([0], { required: true }),
  });

  async function onSubmit() {
    props.callback(
      group.controls.idx.value[0],
      group.controls.qualityName.value,
      group.controls.audio.value,
    );
    props.onClose();
  }

  const submit = Form2.useSubmitHandler(group, onSubmit);

  // Konkord: screens and windows as preview cards, screens first
  const [tab, setTab] = createSignal<"screens" | "windows">(
    props.sources.some((source) => source.isFullScreen) ? "screens" : "windows",
  );
  const shown = createMemo(() =>
    props.sources.filter(
      (source) => source.isFullScreen === (tab() === "screens"),
    ),
  );
  const selected = () => group.controls.idx.value[0];
  const select = (idx: number) => group.controls.idx.setValue([idx]);
  // keep a selection that is visible on the current tab
  const pickFirst = () => {
    if (!shown().some((source) => source.idx === selected()))
      select(shown()[0]?.idx ?? 0);
  };
  pickFirst();

  return (
    <Dialog
      minWidth={640}
      show={props.show}
      onClose={() => {
        props.onCancel();
        props.onClose();
      }}
      title={t`Pick a Screen to Share`}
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
      <form onSubmit={submit}>
        <Column>
          <Tabs>
            <Show when={props.sources.some((source) => source.isFullScreen)}>
              <Tab
                type="button"
                active={tab() === "screens"}
                onClick={() => {
                  setTab("screens");
                  pickFirst();
                }}
              >
                <Symbol size={18}>desktop_windows</Symbol>
                <Trans>Screens</Trans>
              </Tab>
            </Show>
            <Show when={props.sources.some((source) => !source.isFullScreen)}>
              <Tab
                type="button"
                active={tab() === "windows"}
                onClick={() => {
                  setTab("windows");
                  pickFirst();
                }}
              >
                <Symbol size={18}>web_asset</Symbol>
                <Trans>Windows</Trans>
              </Tab>
            </Show>
          </Tabs>
          <Grid>
            <For each={shown()}>
              {(source) => (
                <Card
                  type="button"
                  selected={selected() === source.idx}
                  onClick={() => select(source.idx)}
                  // double click shares right away
                  onDblClick={() => {
                    select(source.idx);
                    onSubmit();
                  }}
                  title={source.name}
                >
                  <Ripple />
                  <Preview>
                    <Show
                      when={source.thumbnail}
                      fallback={
                        <Avatar
                          src={source.image}
                          fallback={source.name}
                          size={48}
                          shape="rounded-square"
                        />
                      }
                    >
                      <img src={source.thumbnail} alt="" draggable={false} />
                    </Show>
                  </Preview>
                  <Label>
                    <Show when={source.image && source.thumbnail}>
                      <img src={source.image} alt="" draggable={false} />
                    </Show>
                    <span>{source.name}</span>
                  </Label>
                </Card>
              )}
            </For>
          </Grid>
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
          <Form2.Checkbox control={group.controls.audio}>
            <Trans>Share audio</Trans>
          </Form2.Checkbox>
        </Column>
      </form>
    </Dialog>
  );
}

const Tabs = styled("div", {
  base: {
    display: "flex",
    gap: "var(--gap-sm)",
  },
});

const Tab = styled("button", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-sm)",
    padding: "var(--gap-sm) var(--gap-lg)",
    border: "none",
    cursor: "pointer",
    borderRadius: "var(--borderRadius-full)",
    background: "transparent",
    color: "var(--md-sys-color-on-surface-variant)",
    font: "inherit",
    transition: "background .15s ease-out, color .15s ease-out",

    "&:hover": {
      background:
        "color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent)",
    },
  },
  variants: {
    active: {
      true: {
        color: "var(--md-sys-color-on-secondary-container)",
        background: "var(--md-sys-color-secondary-container)",
      },
    },
  },
});

const Grid = styled("div", {
  base: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
    gap: "var(--gap-md)",
    maxHeight: "max(40vh, 260px)",
    overflowY: "auto",
    padding: "2px",
  },
});

const Card = styled("button", {
  base: {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-sm)",
    padding: "var(--gap-sm)",
    border: "none",
    cursor: "pointer",
    textAlign: "start",
    font: "inherit",
    borderRadius: "var(--borderRadius-md)",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-high)",
    outline: "2px solid transparent",
    transition: "outline-color .15s ease-out, background .15s ease-out",

    "&:hover": {
      background: "var(--md-sys-color-surface-container-highest)",
    },
  },
  variants: {
    selected: {
      true: {
        outlineColor: "var(--md-sys-color-primary)",
      },
    },
  },
});

const Preview = styled("div", {
  base: {
    aspectRatio: "16/9",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderRadius: "var(--borderRadius-sm)",
    background: "var(--md-sys-color-surface-container-lowest)",

    "& img": {
      width: "100%",
      height: "100%",
      objectFit: "contain",
    },
  },
});

const Label = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-sm)",
    minWidth: 0,
    fontSize: "13px",

    "& img": {
      width: "16px",
      height: "16px",
      flexShrink: 0,
    },
    "& span": {
      overflow: "hidden",
      textOverflow: "ellipsis",
      whiteSpace: "nowrap",
    },
  },
});
