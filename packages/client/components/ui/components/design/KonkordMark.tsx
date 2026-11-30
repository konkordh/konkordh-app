import { createUniqueId } from "solid-js";

import { KONKORD_CAT, KONKORD_CAT_FACE } from "./konkordCat";

/**
 * Konkord: the app's symbol, a cat speech bubble with glowing sound bars on a
 * gradient square. With `animated` the cat hops and the bars dance like audio,
 * for the loading screen (styles in components/ui/styles.css).
 *
 * Designed with packages/client/_preview/logo-gato/montar.html; the desktop
 * icons are rendered from the same drawing.
 */
export function KonkordMark(props: { size?: number; animated?: boolean }) {
  // gradients, filter and mask need document unique ids (several marks can be on screen)
  const id = createUniqueId();
  const box = `konkord-mark-box-${id}`;
  const glow = `konkord-mark-glow-${id}`;
  const blur = `konkord-mark-blur-${id}`;
  const cut = `konkord-mark-cut-${id}`;

  return (
    <svg
      width={props.size ?? 32}
      height={props.size ?? 32}
      viewBox="0 0 512 512"
      role="img"
      aria-label="Konkordh"
      class={props.animated ? "konkord-mark-animated" : undefined}
    >
      <defs>
        <linearGradient id={box} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#6d7cff" />
          <stop offset="1" stop-color="#9b3fe6" />
        </linearGradient>
        <linearGradient id={glow} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#7ef0ff" />
          <stop offset="1" stop-color="#8c6bff" />
        </linearGradient>
        <filter id={blur} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="12" />
        </filter>
        {/* the cat, with a gap around the bars */}
        <mask
          id={cut}
          maskUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="512"
          height="512"
        >
          <path d={KONKORD_CAT} fill="#fff" />
          <Bars fill="#000" stroke="#000" />
        </mask>
      </defs>
      <rect
        x="16"
        y="16"
        width="480"
        height="480"
        rx="112"
        fill={`url(#${box})`}
      />
      <svg
        x="71.7"
        y="77.7"
        width="368.6"
        height="368.6"
        viewBox="0 0 512 512"
        overflow="visible"
      >
        <g class="konkord-mark-head">
          <rect width="512" height="512" fill="#fff" mask={`url(#${cut})`} />
          <g filter={`url(#${blur})`} opacity="0.85">
            <Bars fill={`url(#${glow})`} />
          </g>
          <Bars fill={`url(#${glow})`} />
        </g>
      </svg>
    </svg>
  );
}

function Bars(props: { fill: string; stroke?: string }) {
  return (
    <g
      transform={`translate(${KONKORD_CAT_FACE.x} ${KONKORD_CAT_FACE.y})`}
      fill={props.fill}
      stroke={props.stroke}
      stroke-width={props.stroke ? 18 : undefined}
      stroke-linejoin="round"
    >
      <rect
        class="konkord-mark-bar"
        x="-66"
        y="-36"
        width="30"
        height="72"
        rx="15"
      />
      <rect
        class="konkord-mark-bar"
        x="-15"
        y="-68"
        width="30"
        height="136"
        rx="15"
      />
      <rect
        class="konkord-mark-bar"
        x="36"
        y="-48"
        width="30"
        height="96"
        rx="15"
      />
    </g>
  );
}
