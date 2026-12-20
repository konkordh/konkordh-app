import { Show, createUniqueId } from "solid-js";

import { cosmeticsOf } from "@revolt/rtc/cosmetics";

/**
 * Konkord ("selo com estrela" of _preview/selo-vip): a gold
 * seal with a star after the name of whoever is VIP now, in the member
 * list, messages and the profile. Only people on Konkordh see it (it comes
 * from our server with the profile customizations, cosmetics.ts)
 */
export function VipBadge(props: { userId?: string; size?: number }) {
  // (each badge its own gradient: an id shared by many SVGs on a page
  // breaks when the first one leaves)
  const gold = `kn-vip-${createUniqueId()}`;
  const size = () => props.size ?? 16;
  return (
    <Show when={cosmeticsOf(props.userId)?.vip}>
      <svg
        role="img"
        aria-label="Apoiador"
        // (shown by NativeTitles.tsx; a <title> inside is the browser's box)
        ref={(svg) => svg.setAttribute("title", "Apoiador")}
        width={size()}
        height={size()}
        viewBox="0 0 24 24"
        // (inline: the app's base style makes every svg a block, which put
        // the star on a line of its own under the name)
        style={{
          display: "inline-block",
          "flex-shrink": 0,
          "margin-left": "4px",
          "vertical-align": "-0.15em",
        }}
      >
        <defs>
          <linearGradient id={gold} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#ffe08a" />
            <stop offset=".55" stop-color="#f2b632" />
            <stop offset="1" stop-color="#c8871a" />
          </linearGradient>
        </defs>
        <path
          d="M12 1.5l2.4 2 3.1-.4 1 3 2.8 1.4-.6 3.1 1.8 2.6-2.3 2.2.2 3.1-3.1.6-1.5 2.8-2.9-1.2L12 22.5l-2.4-2-3.1.4-1-3-2.8-1.4.6-3.1L1.5 10.8l2.3-2.2-.2-3.1 3.1-.6L8.2 2.1l2.9 1.2z"
          fill={`url(#${gold})`}
        />
        <path
          d="m12 6.5 1.6 3.4 3.7.4-2.8 2.5.8 3.6L12 14.6l-3.3 1.8.8-3.6-2.8-2.5 3.7-.4z"
          fill="#7a4a00"
          opacity=".75"
        />
      </svg>
    </Show>
  );
}
