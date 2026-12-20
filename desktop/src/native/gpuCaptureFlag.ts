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
 *
 * One frozen page at a stream's start (Radeon RX
 * 9070 XT, two 4K screens) turned it off for good, and his streams went on
 * the processor with 3 s stalls. A file with its reason gets one more try an
 * hour after it was written (the start that follows a death goes without it,
 * so a card that can't do it doesn't die in a loop); one written after that
 * try says "again" and stays for good.
 */

/** Why the capture on the graphics card was turned off */
export type CaptureOffReason = "died" | "ended-early";

/** How long after it was turned off the second try comes */
export const SECOND_TRY_AFTER_MS = 60 * 60_000;

/**
 * What goes in the file: when and why, and "again" when it was turned off
 * after its second try (that one stays)
 */
export function flagText(
  now: number,
  reason: CaptureOffReason,
  again = false,
) {
  return `${new Date(now).toISOString()} ${reason}${again ? " again" : ""}`;
}

/**
 * Whether a file with this text is forgotten: one written by an app that
 * didn't say why yet (a date and nothing else), or one with its reason
 * written over an hour ago, not after a second try. One that can't be read
 * as a date stays (nothing says it is an old one), and so does one dated
 * after now (a clock gone back)
 */
export function isForgiven(text: string, now: number) {
  const trimmed = text.trim();
  if (OLD_FILE.test(trimmed)) return true;
  const match = WITH_REASON.exec(trimmed);
  if (!match) return false;
  const age = now - Date.parse(match[1]);
  return age >= SECOND_TRY_AFTER_MS;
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
/** What the app writes from 0.3.20 on, not after a second try */
const WITH_REASON =
  /^([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z) (died|ended-early)$/;
