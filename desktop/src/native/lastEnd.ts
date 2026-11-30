/**
 * Konkord: how the app's previous run ended, read from the end of its log
 * before this run writes anything. A user's app vanished a few
 * seconds after the site updated during a stream, with no error from the
 * page, the graphics process or Windows, and no dump; a normal quit left no
 * line either, so the log couldn't tell "closed by itself" from "closed by
 * the person". Since 0.3.27 every way out writes a goodbye line (see
 * recovery.ts); a run that stops without one was killed or crashed hard.
 */

/** Lines a run writes on its way out, on purpose */
const GOODBYE =
  /\b(app exit|app quitting|windows is ending the session|starting the app again|starting again|update: installing|update: restart)/;
/** The line each run writes once its window is about to open */
const STARTED = /^(\S+) (\S+) app started$/;
/** The first version that writes a goodbye line */
const FIRST_SAYING_GOODBYE = [0, 3, 27];

function atLeast(version: string, wanted: number[]) {
  const parts = version.split(".").map(Number);
  for (let i = 0; i < wanted.length; i++) {
    const part = parts[i] ?? 0;
    if (Number.isNaN(part)) return false;
    if (part !== wanted[i]) return part > wanted[i];
  }
  return true;
}

export type UnsaidEnd = {
  /** When the previous run wrote its last line */
  lastLineAt: string;
  /** That line, without its time and version */
  lastLine: string;
  version: string;
};

/**
 * @param tail The end of the log, before this run wrote to it
 * @returns the previous run, when it stopped without a goodbye line;
 * undefined when it said goodbye, or can't be told (older version, no run)
 */
export function unsaidEnd(tail: string): UnsaidEnd | undefined {
  const lines = tail.split("\n").filter((line) => line.trim());
  let last: string | undefined;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    last ??= line;
    if (GOODBYE.test(line)) return undefined;
    const started = STARTED.exec(line);
    if (started) {
      if (!atLeast(started[2], FIRST_SAYING_GOODBYE)) return undefined;
      const [at, version, ...rest] = (last ?? line).split(" ");
      return {
        lastLineAt: at,
        version,
        lastLine: rest.join(" ").slice(0, 160),
      };
    }
  }
  return undefined;
}
