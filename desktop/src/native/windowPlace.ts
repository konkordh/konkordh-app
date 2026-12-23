/** the server list, the channel list and the content side by side */
export const MIN_SIZE = { width: 940, height: 560 };

/** how much of the title bar has to be on screen to drag the window by it */
const TITLE_BAR = 40;
const REACH = { width: 100, height: 20 };

type Box = { x: number; y: number; width: number; height: number };

/**
 * Konkord: the window closed on a screen that is gone now opened where nobody
 * could see it, and the tray only showed it there again
 * @param saved Where the window was
 * @param area The nearest screen, without the taskbar
 * @returns its size there, and whether it can be put back where it was
 */
export function placeWindow(saved: Box, area: Box) {
  const width = Math.max(MIN_SIZE.width, Math.min(saved.width, area.width));
  const height = Math.max(MIN_SIZE.height, Math.min(saved.height, area.height));
  const across =
    Math.min(saved.x + width, area.x + area.width) - Math.max(saved.x, area.x);
  const down =
    Math.min(saved.y + TITLE_BAR, area.y + area.height) -
    Math.max(saved.y, area.y);
  return {
    width,
    height,
    reachable: across >= REACH.width && down >= REACH.height,
  };
}
