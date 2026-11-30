import { createMemo, For, Show } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { useState } from "@revolt/state";
import { Ripple, Row, Text } from "@revolt/ui";
import {
  matchThemePreset,
  previewThemePreset,
  THEME_PRESETS,
} from "@revolt/ui/themes/presets";

import { ResetButton } from "./ColourChoice";

/**
 * Konkord: ready-made themes in groups; picking one sets the colour options
 * below, which can still be tweaked afterwards (the selection then reads
 * "Custom")
 */
export function ThemePresets() {
  const state = useState();
  const { t } = useLingui();

  const previews = createMemo(() => {
    const prefersDark = state.theme.prefersDark();
    return THEME_PRESETS.map((preset) => ({
      preset,
      colours: previewThemePreset(preset.colours, prefersDark),
    }));
  });

  const selected = () => matchThemePreset(state.theme.options);

  const groups = () => [
    { id: "basic", name: t`Basic` },
    { id: "colour", name: t`Colourful` },
    { id: "gradient", name: t`Gradients` },
    { id: "light", name: t`Light themes` },
  ];

  return (
    <>
      <Row align>
        <Text class="title" size="small">
          <Trans>Themes</Trans>
        </Text>
        <Show when={!selected()}>
          <CustomBadge>
            <Trans>Custom</Trans>
          </CustomBadge>
        </Show>
        <ResetButton
          type="button"
          title={t`Back to the default colours and background`}
          onClick={() => state.theme.resetColours()}
        >
          <Trans>Restore default</Trans>
        </ResetButton>
      </Row>

      <For each={groups()}>
        {(group) => (
          <>
            <GroupName>{group.name}</GroupName>
            <PresetGrid>
              <For
                each={previews().filter(
                  ({ preset }) => preset.group === group.id,
                )}
              >
                {({ preset, colours }) => (
                  <PresetCard
                    type="button"
                    selected={selected() === preset.id}
                    aria-pressed={selected() === preset.id}
                    onClick={() => state.theme.applyColours(preset.colours)}
                  >
                    <Ripple />
                    <PresetPreview style={{ background: colours.background }}>
                      <PresetSurface style={{ background: colours.surface }}>
                        <PresetLine style={{ background: colours.text }} />
                        <PresetLine
                          short
                          style={{ background: colours.text }}
                        />
                      </PresetSurface>
                      <PresetAccent style={{ background: colours.accent }} />
                    </PresetPreview>
                    <PresetName title={preset.name}>{preset.name}</PresetName>
                  </PresetCard>
                )}
              </For>
            </PresetGrid>
          </>
        )}
      </For>
    </>
  );
}

const GroupName = styled("span", {
  base: {
    marginTop: "var(--gap-sm)",
    fontSize: "0.75rem",
    fontWeight: 600,
    letterSpacing: "0.04em",
    textTransform: "uppercase",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const PresetGrid = styled("div", {
  base: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))",
    gap: "var(--gap-md)",
  },
});

const PresetCard = styled("button", {
  base: {
    position: "relative",
    overflow: "hidden",
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-sm)",
    padding: "var(--gap-sm)",
    border: 0,
    borderRadius: "var(--borderRadius-lg)",
    cursor: "pointer",
    textAlign: "start",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container)",
    outline: "2px solid transparent",
    outlineOffset: "0",
    transition: "box-shadow 150ms ease-out, outline-color 150ms ease-out",

    // Konkord: no move under the pointer (going up 2px took the card from
    // under a pointer resting on its edge, and it shook)
    _hover: {
      boxShadow: "0 4px 12px rgba(0, 0, 0, 0.25)",
    },

    _focusVisible: {
      outlineColor: "var(--md-sys-color-on-surface)",
      outlineOffset: "2px",
    },
  },
  variants: {
    selected: {
      true: {
        outlineColor: "var(--md-sys-color-primary)",
        background: "var(--md-sys-color-secondary-container)",
        color: "var(--md-sys-color-on-secondary-container)",
      },
    },
  },
});

const PresetPreview = styled("div", {
  base: {
    position: "relative",
    height: "56px",
    borderRadius: "var(--borderRadius-md)",
    padding: "8px",
    // keep near-black previews visible on dark settings pages
    boxShadow: "inset 0 0 0 1px rgba(128, 128, 128, 0.25)",
  },
});

const PresetSurface = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    gap: "4px",
    width: "70%",
    height: "100%",
    padding: "0 6px",
    borderRadius: "var(--borderRadius-sm)",
  },
});

const PresetLine = styled("div", {
  base: {
    height: "4px",
    width: "80%",
    borderRadius: "2px",
    opacity: 0.6,
  },
  variants: {
    short: {
      true: {
        width: "50%",
      },
    },
  },
});

const PresetAccent = styled("div", {
  base: {
    position: "absolute",
    right: "8px",
    bottom: "8px",
    width: "20px",
    height: "20px",
    borderRadius: "50%",
  },
});

const PresetName = styled("span", {
  base: {
    fontSize: "0.875rem",
    fontWeight: 500,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
});

const CustomBadge = styled("span", {
  base: {
    padding: "2px 8px",
    borderRadius: "var(--borderRadius-full)",
    fontSize: "0.75rem",
    background: "var(--md-sys-color-tertiary-container)",
    color: "var(--md-sys-color-on-tertiary-container)",
  },
});
