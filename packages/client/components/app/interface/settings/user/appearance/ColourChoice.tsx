import { createSignal, For, Show } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import { css, cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { ColourWheel } from "@revolt/ui/components/design/ColourWheel";

/**
 * Konkord: colours offered for buttons and highlights
 */
export const ACCENTS = [
  "#8b5cf6",
  "#5865f2",
  "#3b82f6",
  "#06b6d4",
  "#10b981",
  "#84cc16",
  "#eab308",
  "#f97316",
  "#ef4444",
  "#ec4899",
  "#d946ef",
  "#94a3b8",
];

/**
 * Konkord: background colours (dark mode turns them into very dark tones,
 * light mode into very light ones)
 */
export const BACKGROUNDS = [
  "#1e1b4b",
  "#172554",
  "#0c4a6e",
  "#134e4a",
  "#14532d",
  "#3f2a14",
  "#4c0519",
  "#3b0764",
  "#27272a",
];

/**
 * Konkord: text colours that read well on dark backgrounds
 */
export const TEXTS = [
  "#ffffff",
  "#e5e7eb",
  "#f5f0e6",
  "#e0f2fe",
  "#ecfccb",
  "#fce7f3",
  "#fde68a",
];

/**
 * Konkord: a colour option: swatches, "automatic" when allowed, and a colour
 * wheel for any other colour
 */
export function ColourChoice(props: {
  label: string;
  value: string | null;
  swatches: string[];
  /** offer "automatic" (null) */
  automatic?: boolean;
  onChange: (colour: string | null) => void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = createSignal(false);

  const same = (colour: string) =>
    props.value?.toLowerCase() === colour.toLowerCase();
  const custom = () =>
    !!props.value && !props.swatches.some((colour) => same(colour));

  return (
    <div class={block}>
      <span class={label}>{props.label}</span>
      <div class={row}>
        <Show when={props.automatic}>
          <button
            type="button"
            class={chip({ on: props.value === null })}
            onClick={() => props.onChange(null)}
          >
            <Trans>Automatic</Trans>
          </button>
        </Show>
        <For each={props.swatches}>
          {(colour) => (
            <button
              type="button"
              class={swatch({ on: same(colour) })}
              style={{ background: colour }}
              title={colour}
              aria-label={colour}
              aria-pressed={same(colour)}
              onClick={() => props.onChange(colour)}
            />
          )}
        </For>
        <button
          type="button"
          class={swatch({ on: custom() || open(), wheel: true })}
          style={custom() ? { background: props.value! } : undefined}
          title={t`Any colour`}
          aria-label={t`Any colour`}
          aria-expanded={open()}
          onClick={() => setOpen(!open())}
        />
      </div>
      <Show when={open()}>
        <div
          class={wheelBox}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setOpen(false);
            }
          }}
        >
          <ColourWheel
            value={props.value ?? props.swatches[0]}
            onChange={props.onChange}
          />
        </div>
      </Show>
    </div>
  );
}

/**
 * Konkord: small outlined "restore default" button next to a section title
 */
export const ResetButton = styled("button", {
  base: {
    marginInlineStart: "auto",
    padding: "4px 12px",
    border: "1px solid var(--md-sys-color-outline-variant)",
    borderRadius: "var(--borderRadius-full)",
    background: "transparent",
    color: "var(--md-sys-color-on-surface-variant)",
    fontSize: "0.8125rem",
    cursor: "pointer",
    transition: "background-color 150ms ease-out, color 150ms ease-out",
    _hover: {
      background: "var(--md-sys-color-surface-container-high)",
      color: "var(--md-sys-color-on-surface)",
    },
  },
});

const block = css({
  display: "flex",
  flexDirection: "column",
  gap: "8px",
  marginTop: "var(--gap-sm)",
});

const label = css({
  fontSize: "0.875rem",
  fontWeight: 500,
});

const row = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "8px",
});

const chip = cva({
  base: {
    height: "32px",
    padding: "0 12px",
    border: "1px solid var(--md-sys-color-outline-variant)",
    borderRadius: "var(--borderRadius-full)",
    background: "transparent",
    color: "inherit",
    fontSize: "0.8125rem",
    cursor: "pointer",
    transition: "background-color 150ms ease-out",
    _hover: { background: "var(--md-sys-color-surface-container-high)" },
  },
  variants: {
    on: {
      true: {
        borderColor: "var(--md-sys-color-primary)",
        background: "var(--md-sys-color-primary-container)",
        color: "var(--md-sys-color-on-primary-container)",
      },
    },
  },
});

const swatch = cva({
  base: {
    width: "32px",
    height: "32px",
    padding: 0,
    border: 0,
    borderRadius: "50%",
    cursor: "pointer",
    boxShadow: "inset 0 0 0 1px rgba(128,128,128,.35)",
    outline: "2px solid transparent",
    outlineOffset: "2px",
    transition:
      "border-radius 150ms ease-out, outline-color 150ms ease-out, transform 150ms ease-out",
    _hover: { transform: "scale(1.08)" },
    _focusVisible: { outlineColor: "var(--md-sys-color-on-surface)" },
  },
  variants: {
    on: {
      true: {
        borderRadius: "10px",
        outlineColor: "var(--md-sys-color-on-surface)",
      },
    },
    wheel: {
      true: {
        // a small colour wheel as the "any colour" button
        background:
          "radial-gradient(circle closest-side, #fff, transparent), conic-gradient(red, yellow, lime, cyan, blue, magenta, red)",
      },
    },
  },
});

const wheelBox = css({
  alignSelf: "flex-start",
  padding: "16px",
  borderRadius: "var(--borderRadius-lg)",
  background: "var(--md-sys-color-surface-container)",
  border: "1px solid var(--md-sys-color-outline-variant)",
});
