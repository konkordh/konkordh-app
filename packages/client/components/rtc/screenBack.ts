/**
 * Konkord: Windows ends the capture of a whole screen when the screens change
 * (another one turned on or off), even one that has nothing to do with it, and
 * the stream closed (reported). In the desktop app the same screen is
 * asked for again, by itself, before anyone hears that the capture ended.
 */

/** What the desktop app's picker says of each screen or window */
type Source = { id?: string; displayId?: string };

/**
 * The screen or window picked before, among the ones there are now. A screen
 * by its own id where the app gives one (0.3.35): their numbers may change
 * when another is turned on, and the wrong screen must never be shown
 */
export function sameSource<S extends Source>(
  sources: S[],
  picked: { source: string; display?: string },
) {
  return sources.find((one) =>
    picked.display
      ? one.displayId === picked.display
      : one.id === picked.source,
  );
}

/** Starts this capture again; false: it can't, the stream ends as before */
type Back = (ended: MediaStreamTrack) => Promise<boolean>;
let bringBack: Back | undefined;

/** Who starts a screen's capture again (the call) */
export function onScreenLost(back: Back) {
  bringBack = back;
}

/**
 * A capture just given by the browser: when it is a whole screen's in the
 * Windows app, its end is heard here first (before livekit, which takes the
 * stream down at once), and by the others only if it doesn't come back
 */
export function keepScreen(stream: MediaStream) {
  const native = (window as { native?: { onceScreenPicker?: unknown } }).native;
  // (on a Mac the system itself has a button that ends the capture)
  if (!native?.onceScreenPicker || !/Windows/.test(navigator.userAgent)) return;
  const [capture] = stream.getVideoTracks();
  const surface = (
    capture?.getSettings() as { displaySurface?: string } | undefined
  )?.displaySurface;
  if (surface !== "monitor") return;
  let heard = false;
  capture.addEventListener("ended", (event) => {
    if (heard || !bringBack) return;
    heard = true;
    event.stopImmediatePropagation();
    void bringBack(capture)
      .catch(() => false)
      .then((back) => {
        if (!back) capture.dispatchEvent(new Event("ended"));
      });
  });
}
