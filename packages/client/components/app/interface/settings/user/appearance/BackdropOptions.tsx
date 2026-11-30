import { For, Show } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import { css, cva } from "styled-system/css";

import { useState } from "@revolt/state";
import type { TypeTheme } from "@revolt/state/stores/Theme";
import { Checkbox, Column, Slider, Text } from "@revolt/ui";
import { konkordBackdrop } from "@revolt/ui/themes/backdrop";

import { ACCENTS, ColourChoice } from "./ColourChoice";

/**
 * Konkord: gradient and stars behind the whole app
 */
export function BackdropOptions() {
  const state = useState();
  const { t } = useLingui();
  const options = () => state.theme.options;

  const styles = (): { id: TypeTheme["backdrop"]; name: string }[] => [
    { id: "none", name: t`No gradient` },
    { id: "linear", name: t`Linear` },
    { id: "glow", name: t`Corner glow` },
    { id: "aurora", name: t`Aurora` },
  ];

  const preview = () => {
    const darkMode = state.theme.activeTheme.darkMode;
    const layers = konkordBackdrop(options(), darkMode);
    return layers
      ? `${layers}, var(--md-sys-color-surface-container-lowest)`
      : "var(--md-sys-color-surface-container-lowest)";
  };

  return (
    <Column>
      <Text class="title" size="small">
        <Trans>Background gradient</Trans>
      </Text>

      <div class={chips}>
        <For each={styles()}>
          {(style) => (
            <button
              type="button"
              class={chip({ on: options().backdrop === style.id })}
              aria-pressed={options().backdrop === style.id}
              onClick={() => state.theme.applyColours({ backdrop: style.id })}
            >
              {style.name}
            </button>
          )}
        </For>
      </div>

      <div class={sample} style={{ background: preview() }} />

      <Show when={options().backdrop !== "none"}>
        <div class={pair}>
          <ColourChoice
            label={t`From`}
            value={options().backdropFrom}
            swatches={ACCENTS}
            onChange={(colour) =>
              colour && state.theme.applyColours({ backdropFrom: colour })
            }
          />
          <ColourChoice
            label={t`To`}
            value={options().backdropTo}
            swatches={ACCENTS}
            onChange={(colour) =>
              colour && state.theme.applyColours({ backdropTo: colour })
            }
          />
        </div>

        <Show when={options().backdrop !== "glow"}>
          <Text class="label">
            <Trans>Direction</Trans> · {options().backdropAngle}°
          </Text>
          <Slider
            min={0}
            max={355}
            step={5}
            value={options().backdropAngle}
            onInput={(event) =>
              state.theme.applyColours({
                backdropAngle: event.currentTarget.value,
              })
            }
          />
        </Show>

        <Text class="label">
          <Trans>Strength</Trans> · {options().backdropStrength}%
        </Text>
        <Slider
          min={5}
          max={100}
          step={5}
          value={options().backdropStrength}
          onInput={(event) =>
            state.theme.applyColours({
              backdropStrength: event.currentTarget.value,
            })
          }
        />
      </Show>

      <Show when={state.theme.activeTheme.darkMode}>
        <Checkbox
          checked={options().stars}
          onChange={(event) =>
            state.theme.applyColours({ stars: event.currentTarget.checked })
          }
        >
          <Trans>Stars in the background</Trans>
        </Checkbox>
      </Show>
    </Column>
  );
}

const chips = css({
  display: "flex",
  flexWrap: "wrap",
  gap: "8px",
});

const chip = cva({
  base: {
    height: "34px",
    padding: "0 14px",
    border: "1px solid var(--md-sys-color-outline-variant)",
    borderRadius: "var(--borderRadius-full)",
    background: "transparent",
    color: "inherit",
    fontSize: "0.875rem",
    cursor: "pointer",
    transition: "background-color 150ms ease-out",
    _hover: { background: "var(--md-sys-color-surface-container-high)" },
  },
  variants: {
    on: {
      true: {
        borderColor: "var(--md-sys-color-primary)",
        background: "var(--md-sys-color-primary)",
        color: "var(--md-sys-color-on-primary)",
      },
    },
  },
});

const sample = css({
  height: "72px",
  borderRadius: "var(--borderRadius-lg)",
  border: "1px solid var(--md-sys-color-outline-variant)",
});

const pair = css({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
  gap: "var(--gap-md)",
});
