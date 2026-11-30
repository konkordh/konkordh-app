import { Show } from "solid-js";

import { css, cva } from "styled-system/css";

import { Slider } from "@revolt/ui/components/design/Slider";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

/**
 * Konkord: one line to mute and set the volume of a person, a stream or a
 * program. Moving the slider unmutes, bringing it to zero mutes. The volume
 * itself is never set to zero, so unmuting brings back the volume from before
 * (the slider shows 0 while muted, and that 0 used to be saved).
 */
export function VolumeRow(props: {
  label?: string;
  /** Konkord: a picture before the name (a game's icon) */
  icon?: string;
  /** Konkord: or a symbol (a browser, a music player), when no picture */
  symbol?: string;
  max: number;
  muted: boolean;
  volume: number;
  onMute: (muted: boolean) => void;
  onVolume: (volume: number) => void;
}) {
  function setVolume(volume: number) {
    if (volume <= 0) {
      if (!props.muted) props.onMute(true);
      return;
    }
    props.onVolume(volume);
    if (props.muted) props.onMute(false);
  }

  function toggleMute() {
    // a zero saved by older versions comes back at 100%
    if (props.muted && props.volume <= 0) props.onVolume(1);
    props.onMute(!props.muted);
  }

  return (
    <div class={row}>
      {/* plain elements: the tooltip directive doesn't run on styled ones */}
      <button
        type="button"
        class={mute({ muted: props.muted })}
        onClick={toggleMute}
        use:floating={{
          tooltip: {
            placement: "top",
            content: props.muted ? "Ativar som" : "Silenciar",
          },
        }}
      >
        <Symbol size={18}>{props.muted ? "volume_off" : "volume_up"}</Symbol>
      </button>
      <Show when={props.icon}>
        <img class={picture} src={props.icon} alt="" />
      </Show>
      <Show when={!props.icon && props.symbol}>
        <Symbol size={16}>{props.symbol!}</Symbol>
      </Show>
      <Show when={props.label}>
        <span
          class={name}
          use:floating={{
            tooltip: { placement: "top", content: props.label! },
          }}
        >
          {props.label}
        </span>
      </Show>
      <Slider
        style={{ flex: 1, "min-width": "100px" }}
        min={0}
        max={props.max}
        step={0.05}
        value={props.muted ? 0 : props.volume}
        labelFormatter={(value) => `${Math.round(value * 100)}%`}
        onInput={(event) => setVolume(event.currentTarget.value)}
      />
      <span class={percent}>
        {props.muted ? "mudo" : `${Math.round(props.volume * 100)}%`}
      </span>
    </div>
  );
}

const row = css({
  display: "flex",
  alignItems: "center",
  gap: "var(--gap-sm)",
});

const name = css({
  width: "88px",
  flexShrink: 0,
  fontSize: "12px",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

/** Konkord: a program's icon, the size of the line's symbols */
const picture = css({
  // (a game's Steam capsule is wide: shown at its own shape, small)
  maxWidth: "34px",
  width: "auto",
  height: "16px",
  flexShrink: 0,
  borderRadius: "3px",
  objectFit: "cover",
});

const percent = css({
  width: "38px",
  flexShrink: 0,
  textAlign: "right",
  fontSize: "12px",
  fontVariantNumeric: "tabular-nums",
  color: "var(--md-sys-color-on-surface-variant)",
});

const mute = cva({
  base: {
    display: "inline-flex",
    flexShrink: 0,
    padding: "4px",
    border: "none",
    borderRadius: "var(--borderRadius-full)",
    background: "transparent",
    color: "inherit",
    cursor: "pointer",
    transition: "background-color .15s ease-out",
    "&:hover": {
      background: "var(--md-sys-color-surface-container-high)",
    },
  },
  variants: {
    muted: {
      true: { color: "var(--md-sys-color-error)" },
    },
  },
});
