import { createUniqueId } from "solid-js";

import { KONKORD_CAT, KONKORD_CAT_FACE } from "./konkordCat";

/**
 * Konkord: the symbol's cat in a single tone, small (badges): gold for
 * Premium, grey without it
 */
export function KonkordGlyph(props: { size?: number; tone: "gold" | "grey" }) {
  const id = createUniqueId();
  const cut = `konkord-glyph-cut-${id}`;
  const gold = `konkord-glyph-gold-${id}`;

  return (
    <svg
      width={props.size ?? 16}
      height={props.size ?? 16}
      viewBox="0 0 512 512"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gold} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#ffe08a" />
          <stop offset="0.55" stop-color="#f2b632" />
          <stop offset="1" stop-color="#c8871a" />
        </linearGradient>
        {/* the cat with the sound bars cut out of its face */}
        <mask
          id={cut}
          maskUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="512"
          height="512"
        >
          <path d={KONKORD_CAT} fill="#fff" />
          <g
            transform={`translate(${KONKORD_CAT_FACE.x} ${KONKORD_CAT_FACE.y})`}
            fill="#000"
          >
            <rect x="-66" y="-36" width="30" height="72" rx="15" />
            <rect x="-15" y="-68" width="30" height="136" rx="15" />
            <rect x="36" y="-48" width="30" height="96" rx="15" />
          </g>
        </mask>
      </defs>
      <rect
        width="512"
        height="512"
        mask={`url(#${cut})`}
        fill={
          props.tone === "gold"
            ? `url(#${gold})`
            : "var(--md-sys-color-outline)"
        }
      />
    </svg>
  );
}
