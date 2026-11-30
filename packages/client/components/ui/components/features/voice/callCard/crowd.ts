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
