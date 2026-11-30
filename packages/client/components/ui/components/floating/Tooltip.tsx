import { JSX, splitProps } from "solid-js";

import { styled } from "styled-system/jsx";

import { typography } from "../design";

/**
 * Base element for the tooltip
 */
export const TooltipBase = styled("div", {
  base: {
    // Konkord: a lifted grey card with an edge and a shadow; plain black
    // vanished against the all black app background
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-high)",
    border:
      "1px solid color-mix(in srgb, var(--md-sys-color-on-surface) 14%, transparent)",
    boxShadow: "0 6px 20px rgba(0, 0, 0, 0.55)",
    padding: "var(--gap-md)",
    borderRadius: "var(--borderRadius-md)",

    ...typography.raw({
      class: "label",
      size: "small",
    }),
  },
});

type Props = {
  /**
   * Tooltip trigger area
   */
  children: JSX.Element;
} & (JSX.Directives["floating"] & object)["tooltip"];

/**
 * Tooltip component
 */
export function Tooltip(props: Props) {
  const [local, remote] = splitProps(props, ["children"]);

  return (
    <div use:floating={{ tooltip: remote as never }}>{local.children}</div>
  );
}
