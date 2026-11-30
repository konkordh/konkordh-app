/**
 * Konkord: what the Home page shows, in which order, and what is pinned to
 * it. Chosen by each person ("Customise") and kept with the account's options
 */

/**
 * Blocks of the main column, in their default order: what was played this
 * week first, then ourselves
 */
export const HOME_BLOCKS = [
  "games",
  "you",
  "myWeek",
  "favorites",
  "online",
  "shortcuts",
] as const;

/**
 * Orders saved before this version go back to the default once (hidden blocks
 * and pins stay)
 */
export const LAYOUT_VERSION = 2;

/** The side panel: shown or hidden, it has no place in the order */
export const SIDE_BLOCK = "activeNow";

export type HomeBlock = (typeof HOME_BLOCKS)[number];
export type HomeBlockOrSide = HomeBlock | typeof SIDE_BLOCK;

export type HomeLayout = {
  v: number;
  /** every block of the main column, each once */
  order: HomeBlock[];
  hidden: HomeBlockOrSide[];
  /** "user:<id>", "server:<id>" or "channel:<id>" */
  pins: string[];
};

export const MAX_PINS = 12;

const PIN = /^(user|server|channel):[0-9A-HJKMNP-TV-Z]{26}$/;

const unique = <T>(list: T[]) => [...new Set(list)];

const strings = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];

/**
 * A layout that is always complete, whatever was saved (nothing, an older
 * shape, a block that no longer exists): unknown blocks drop out and new
 * ones come in at their default place
 * @param input What was saved
 * @returns Layout
 */
export function homeLayout(input?: unknown): HomeLayout {
  const saved = (input && typeof input === "object" ? input : {}) as Record<
    string,
    unknown
  >;
  const order = unique(
    saved.v === LAYOUT_VERSION ? strings(saved.order) : [],
  ).filter((id): id is HomeBlock =>
    (HOME_BLOCKS as readonly string[]).includes(id),
  );
  for (const [index, id] of HOME_BLOCKS.entries()) {
    if (order.includes(id)) continue;
    // right after the block that comes before it by default
    const before = HOME_BLOCKS.slice(0, index)
      .reverse()
      .find((other) => order.includes(other));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, id);
  }
  return {
    v: LAYOUT_VERSION,
    order,
    hidden: unique(strings(saved.hidden)).filter(
      (id): id is HomeBlockOrSide =>
        id === SIDE_BLOCK || (HOME_BLOCKS as readonly string[]).includes(id),
    ),
    pins: unique(strings(saved.pins))
      .filter((pin) => PIN.test(pin))
      .slice(0, MAX_PINS),
  };
}

/**
 * Move a block one place up (-1) or down (1); at the edge nothing changes
 */
export function moveBlock(
  layout: HomeLayout,
  id: HomeBlock,
  by: -1 | 1,
): HomeLayout {
  const from = layout.order.indexOf(id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= layout.order.length) return layout;
  const order = [...layout.order];
  [order[from], order[to]] = [order[to], order[from]];
  return { ...layout, order };
}

/**
 * Show or hide a block
 */
export function showBlock(
  layout: HomeLayout,
  id: HomeBlockOrSide,
  shown: boolean,
): HomeLayout {
  const hidden = layout.hidden.filter((other) => other !== id);
  return { ...layout, hidden: shown ? hidden : [...hidden, id] };
}

/**
 * Pin something to the Home page (at the end; full or already there: no change)
 */
export function addPin(layout: HomeLayout, pin: string): HomeLayout {
  if (
    !PIN.test(pin) ||
    layout.pins.includes(pin) ||
    layout.pins.length >= MAX_PINS
  )
    return layout;
  return { ...layout, pins: [...layout.pins, pin] };
}

/**
 * Take a pin off the Home page
 */
export function removePin(layout: HomeLayout, pin: string): HomeLayout {
  return { ...layout, pins: layout.pins.filter((other) => other !== pin) };
}

/**
 * Bars of our week, one per day: height from 0 to 1 against the longest day
 * @param days Playtime per day (ms)
 * @returns Heights
 */
export function barHeights(days: number[]) {
  const longest = Math.max(0, ...days);
  return days.map((ms) => (longest > 0 && ms > 0 ? ms / longest : 0));
}
