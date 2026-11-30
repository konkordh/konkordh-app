/**
 * Konkord: the mini call window's size (it shows over a chat while in a
 * call). It could be dragged, now it can be resized too, by
 * the corner that faces the middle of the screen (the side with room to
 * grow). Width and height keep the video's shape.
 */

/** The size it had before it could be resized */
export const DEFAULT_W = 300;
export const RATIO = 170 / 300;
export const MIN_W = 220;
/** at most this share of the window, either way */
const MAX_SHARE = 0.7;

export type Corner = "tl" | "tr" | "bl" | "br";
export type Box = { x: number; y: number; w: number; h: number };
export type Screen = { width: number; height: number };

/** The widest it may be in this window */
export function maxWidth(screen: Screen) {
  return Math.max(
    MIN_W,
    Math.min(screen.width * MAX_SHARE, (screen.height * MAX_SHARE) / RATIO),
  );
}

/** A width kept between the smallest and the largest allowed */
export function clampWidth(width: number, screen: Screen) {
  if (!Number.isFinite(width)) return DEFAULT_W;
  return Math.round(Math.min(Math.max(width, MIN_W), maxWidth(screen)));
}

export const heightOf = (width: number) => Math.round(width * RATIO);

/**
 * The corner that faces the middle of the screen: a window on the right
 * grows to the left, one at the top grows down
 */
export function cornerToward(box: Box, screen: Screen): Corner {
  const right = box.x + box.w / 2 > screen.width / 2;
  const bottom = box.y + box.h / 2 > screen.height / 2;
  return `${bottom ? "t" : "b"}${right ? "l" : "r"}` as Corner;
}

/**
 * Where the window is and how big while its corner is dragged: the opposite
 * corner stays put
 * @param start the window when the drag began
 * @param corner the corner being dragged
 * @param dx how far the pointer moved across
 * @param dy how far the pointer moved down
 */
export function resizeFrom(
  start: Box,
  corner: Corner,
  dx: number,
  dy: number,
  screen: Screen,
): Box {
  const across = corner[1] === "r" ? dx : -dx;
  const down = (corner[0] === "b" ? dy : -dy) / RATIO;
  const grow = Math.abs(across) >= Math.abs(down) ? across : down;
  const w = clampWidth(start.w + grow, screen);
  const h = heightOf(w);
  return {
    w,
    h,
    x: corner[1] === "l" ? start.x + start.w - w : start.x,
    y: corner[0] === "t" ? start.y + start.h - h : start.y,
  };
}

const SIZE_KEY = "konkord:callWindowWidth";

export function loadWidth(screen: Screen) {
  try {
    const saved = Number(localStorage.getItem(SIZE_KEY));
    return saved ? clampWidth(saved, screen) : DEFAULT_W;
  } catch {
    return DEFAULT_W;
  }
}

export function saveWidth(width: number) {
  try {
    localStorage.setItem(SIZE_KEY, String(Math.round(width)));
  } catch {
    // not remembered, still works
  }
}
