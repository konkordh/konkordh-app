/**
 * Konkord: what the call's grid shows when there are more tiles than the
 * space takes comfortably (no stream or camera focused). It follows the size
 * of the call area, so a bigger window, or the same window reshaped, brings
 * people back.
 *
 * - 0: everything: each stream, each camera, each person without video
 * - 1: someone streaming is their stream (it lights up as they talk); their
 *   picture has no tile of its own
 * - 2: also the people without video leave the grid, for the row of small
 *   pictures below it (who talks lights up, the rest behind "+N")
 */
export type CrowdLevel = 0 | 1 | 2;

/** A tile narrower than this share of the call area is a crowd... */
export const CROWD_TILE_SHARE = 0.28;
/** ...and so is one narrower than this, however small the window (px) */
export const CROWD_TILE_MIN = 280;
/** Height the row of small pictures takes from the grid at level 2 (px) */
export const CROWD_MEMBERS_ROW = 112;
/** The grid needs this much height left above that row to give it up (px) */
export const CROWD_GRID_MIN_HEIGHT = 160;
/** Smallest tile of a crowded grid (px wide); under it the grid scrolls */
export const CROWD_TILE_FLOOR = 120;
/** Smallest tile of a grid that isn't crowded (px wide) */
export const TILE_FLOOR = 250;

/**
 * Konkord: smallest tile of the grid. 250 px, so a few people on a
 * big screen don't shrink into small tiles; but where two of those don't fit
 * side by side (a phone) two still go side by side. With 250 px each went on
 * its own row, and a phone in a call of two showed one person, the other one
 * out of sight below (the Android app, seen in the emulator)
 * @param width Area width (px)
 * @param gap Space between tiles (px)
 * @param crowded The grid is crowded (see crowdLevel)
 */
export function tileFloor(width: number, gap: number, crowded: boolean) {
  if (crowded) return CROWD_TILE_FLOOR;
  return Math.max(
    CROWD_TILE_FLOOR,
    Math.min(TILE_FLOOR, Math.floor((width - gap) / 2)),
  );
}

/**
 * Width of the biggest 16:9 tiles that fit `count` of them in the area
 * @param count Tiles to place
 * @param width Area width (px)
 * @param height Area height (px)
 * @param gap Space between tiles (px)
 */
export function bestTileWidth(
  count: number,
  width: number,
  height: number,
  gap: number,
) {
  let best = 0;
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const fit = Math.min(
      (width - gap * (columns - 1)) / columns,
      ((height - gap * (rows - 1)) / rows) * (16 / 9),
    );
    best = Math.max(best, fit);
  }
  return Math.max(0, best);
}

/**
 * Empty tiles to fill the grid with, for testing a crowded call without the
 * crowd. Nobody else sees them
 * @returns how many, from localStorage "konkord:test-tiles" (0 to 40)
 */
export function testTiles() {
  try {
    const count = Number(localStorage.getItem("konkord:test-tiles"));
    return Number.isInteger(count) ? Math.min(40, Math.max(0, count)) : 0;
  } catch {
    return 0;
  }
}

export type CrowdInput = {
  /** Call area (px); unknown yet = 0 */
  width: number;
  height: number;
  gap: number;
  /** Tiles with pictures in them: streams, cameras that are on, games */
  video: number;
  /** People without camera who are streaming (their stream is in `video`) */
  streamersWithoutCamera: number;
  /** People without camera who are not streaming */
  others: number;
};

/**
 * @returns how much the grid leaves out for this many tiles in this space
 */
export function crowdLevel(input: CrowdInput): CrowdLevel {
  const { width, height, gap, video, streamersWithoutCamera, others } = input;
  if (!width || !height) return 0;
  const comfortable = Math.max(CROWD_TILE_MIN, width * CROWD_TILE_SHARE);
  const crowded = (count: number, room = height) =>
    count > 1 && bestTileWidth(count, width, room, gap) < comfortable;

  if (!crowded(video + streamersWithoutCamera + others)) return 0;
  // nothing with pictures in it: the people are all there is to show
  if (!video) return 0;
  if (streamersWithoutCamera && !crowded(video + others)) return 1;
  // no people to move below, or no height for the row they'd go to
  if (!others || height < CROWD_MEMBERS_ROW + CROWD_GRID_MIN_HEIGHT)
    return streamersWithoutCamera ? 1 : 0;
  return 2;
}

/** Konkord: width of the column beside a focused stream, with video in it */
export const SIDE_VIDEO_WIDTH = 240;
/** ...and with only people's pictures in it (px) */
export const SIDE_MEMBERS_WIDTH = 104;
/** Height the row of pictures takes below a focused stream (px) */
export const FOCUS_MEMBERS_ROW = 120;
/** Smallest height of the strip of other video below a focused stream (px) */
export const FOCUS_STRIP_MIN = 100;

export type FocusInput = {
  /** Call area (px); unknown yet = 0 */
  width: number;
  height: number;
  gap: number;
  /** Other streams, cameras and games shown beside the focused one */
  strip: number;
  /** People without video shown as pictures */
  members: number;
};

export type FocusPlace = {
  /** the other video: in the strip below, or in the column beside */
  strip: "below" | "beside";
  /** the people's pictures: in the row below, or in the column beside */
  members: "below" | "beside";
};

/**
 * Width a focused 16:9 stream gets with things placed so (px)
 */
export function focusedWidth(input: FocusInput, place: FocusPlace) {
  const { width, height, gap, strip, members } = input;
  const below =
    (strip && place.strip === "below"
      ? Math.max(height * 0.2, FOCUS_STRIP_MIN) + gap
      : 0) +
    // (with a strip below, the pictures go in its row: no row of their own)
    (members && place.members === "below" && !(strip && place.strip === "below")
      ? FOCUS_MEMBERS_ROW + gap
      : 0);
  const beside =
    strip && place.strip === "beside"
      ? SIDE_VIDEO_WIDTH + gap
      : members && place.members === "beside"
        ? SIDE_MEMBERS_WIDTH + gap
        : 0;
  return Math.max(0, Math.min(width - beside, (height - below) * (16 / 9)));
}

/**
 * Konkord: with a stream focused, the people's pictures (and
 * the other video, if that pays) go in a column beside it, top to bottom,
 * when that leaves the stream bigger than with them below it: a wide window.
 * A tall one, like a phone's, keeps them below
 * @returns where each goes
 */
export function focusPlace(input: FocusInput): FocusPlace {
  const all: FocusPlace = { strip: "below", members: "below" };
  // Konkord: with other video (your own stream's preview, a
  // camera) the pictures go below with it, in its row, never split between
  // the strip below and a column on the right
  if (!input.width || !input.height || input.strip) return all;
  let best = all;
  let bestWidth = focusedWidth(input, all);
  for (const place of [
    { strip: "below", members: "beside" },
    { strip: "beside", members: "beside" },
  ] as FocusPlace[]) {
    const width = focusedWidth(input, place);
    // a real gain, not a pixel: below is how it always was
    if (width > bestWidth * 1.02 + 4) {
      best = place;
      bestWidth = width;
    }
  }
  return best;
}
