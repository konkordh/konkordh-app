import { For, Show } from "solid-js";
import { styled } from "styled-system/jsx";

import { useVoice } from "@revolt/rtc";
import { HIGH_FPS, ScreenShareQualityName } from "@revolt/state/stores/Voice";
import {
  HEIGHT_LABELS,
  VipMark,
  chip,
  openVipScreen,
} from "@revolt/ui/components/features/voice/callCard/StreamQualityMenu";

import type { StreamQualityOption } from "../types";

/**
 * Konkord: the quality of a new stream as resolution and frame rate, the
 * same choices as the running stream's menu, plus the text mode if offered
 */
export function StreamQualityChoice(props: {
  qualities: StreamQualityOption[];
  value: ScreenShareQualityName;
  onChange: (name: ScreenShareQualityName) => void;
  /** Konkord: a VIP option clicked without VIP (closes this, opens VIP) */
  onVip?: () => void;
}) {
  const grid = () => props.qualities.filter((q) => q.height && q.fps);
  const heights = () =>
    [...new Set(grid().map((q) => q.height!))].sort((a, b) => a - b);
  const rates = () =>
    [...new Set(grid().map((q) => q.fps!))].sort((a, b) => a - b);
  const selected = () => grid().find((q) => q.name === props.value);
  const text = () => props.qualities.find((q) => q.name === "text");

  // Konkord: 1440p and 60 FPS shown to everyone, with a VIP mark; without
  // VIP a click opens the VIP screen to buy it
  const voice = useVoice();
  const locked = () =>
    voice.provider() === "konkord" &&
    !voice.streamFormatOptions().fps.includes(HIGH_FPS);
  const goVip = () => (props.onVip ? props.onVip() : openVipScreen());

  /**
   * The offered option with this resolution / frame rate, keeping the other
   * one (or the closest there is)
   */
  function pick(change: { height?: number; fps?: number }) {
    const base = selected() ?? grid()[grid().length - 1];
    const height = change.height ?? base?.height;
    const fps = change.fps ?? base?.fps;
    const match =
      grid().find((q) => q.height === height && q.fps === fps) ??
      grid().find((q) => (change.height ? q.height === height : q.fps === fps));
    if (match) props.onChange(match.name as ScreenShareQualityName);
  }

  return (
    <Choices>
      <Label>Resolução</Label>
      <Row>
        <For each={heights()}>
          {(height) => (
            <button
              type="button"
              class={chip({ active: selected()?.height === height })}
              onClick={() => pick({ height })}
            >
              {HEIGHT_LABELS[height] ?? `${height}p`}
            </button>
          )}
        </For>
        <Show when={locked() && !heights().includes(1440)}>
          <button type="button" class={chip()} onClick={goVip}>
            {HEIGHT_LABELS[1440]} <VipMark>VIP</VipMark>
          </button>
        </Show>
      </Row>
      <Label>Quadros por segundo</Label>
      <Row>
        <For each={rates()}>
          {(fps) => (
            <button
              type="button"
              class={chip({ active: selected()?.fps === fps })}
              onClick={() => pick({ fps })}
            >
              {fps} FPS
            </button>
          )}
        </For>
        <Show when={locked() && !rates().includes(HIGH_FPS)}>
          <button type="button" class={chip()} onClick={goVip}>
            {HIGH_FPS} FPS <VipMark>VIP</VipMark>
          </button>
        </Show>
      </Row>
      <Show when={locked()}>
        <Hint>1440p e 60 FPS são do VIP: clique neles para ver os planos.</Hint>
      </Show>
      {/* Konkord */}
      <Show when={selected()?.fps === HIGH_FPS}>
        <Hint data-fps-hint>
          60 FPS fica mais fluido, mas pesa mais no PC e na internet. Para a
          maioria das lives, 30 basta.
        </Hint>
      </Show>
      <Show when={text()}>
        {(mode) => (
          <button
            type="button"
            class={chip({ active: props.value === "text" })}
            onClick={() => props.onChange("text")}
          >
            {mode().fullName}
          </button>
        )}
      </Show>
    </Choices>
  );
}

const Choices = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-sm)",
  },
});

const Label = styled("div", {
  base: {
    fontSize: "12px",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const Hint = styled("div", {
  base: {
    fontSize: "12px",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const Row = styled("div", {
  base: {
    display: "flex",
    gap: "var(--gap-sm)",
  },
});
