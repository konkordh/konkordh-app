/**
 * Konkord: what the file that turns the capture on the graphics card off
 * says, and which ones are given a second chance (no Electron here: tested
 * by scripts/test-gpu-capture-flag.mjs).
 *
 * Until 20/11/2026 a window of odd size (1080 tall on a 125% screen is
 * 2418x1359) captured on the graphics card took the page down a second after
 * the first viewer came, every time, on any graphics card: the frame went to
 * the card's H.264 encoder as it came. The app blamed the capture and turned
 * it off on that computer for good, which costs about four times the
 * processor while streaming. The page now sends even frames
 * (packages/client/components/rtc/evenFrames.ts), so a file written before
 * that is forgotten once. A computer whose graphics card really can't do it
 * dies once more, and the file written then stays.
 *
 * Which file is an old one is told by what it says, never by its date: until
 * 0.3.19 the app wrote the date alone, from 0.3.20 on the date and the
 * reason. (By the date, a computer that dies again on the day of the update,
 * or one with its clock behind, would be forgiven at every start.)
 */

/** Why the capture on the graphics card was turned off */
export type CaptureOffReason = "died" | "ended-early";

/** What goes in the file: when and why */
export function flagText(now: number, reason: CaptureOffReason) {
  return `${new Date(now).toISOString()} ${reason}`;
}

/**
 * Whether a file with this text is forgotten: one written by an app that
 * didn't say why yet (a date and nothing else). One that can't be read as a
 * date stays (nothing says it is an old one)
 */
export function isForgiven(text: string) {
  return OLD_FILE.test(text.trim());
}

/**
 * Konkord: whether this Windows gets the capture on the graphics card at all.
 * Not on Windows 10 (build below 22000): the capture it rides on (Windows
 * Graphics Capture with textures) is off by default in Chromium itself and its
 * zero-copy part was turned off for Windows (b/523190052); Windows 10's
 * capture is the oldest version of it, and the friends whose stream died at
 * the start cost a broken first stream each before the app
 * learned. A release it can't read: on, as before.
 * @param release os.release(), e.g. "10.0.19045"
 */
export function windowsSuitsCardCapture(release: string) {
  const build = Number(release.split(".")[2]);
  return !Number.isFinite(build) || build === 0 || build >= 22000;
}

/** Exactly what the app wrote until 0.3.19 (a file cut short doesn't pass) */
const OLD_FILE =
  /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$/;
