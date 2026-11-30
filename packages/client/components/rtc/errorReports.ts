import { createSignal } from "solid-js";

/**
 * Konkord: error reports. When something breaks in the app, only the kind of
 * error, a cleaned message, where in the code and the app's version go to our
 * server. Nothing about the person.
 *
 * The person picks how much goes, in the settings: everything ("full": also
 * how streams and direct links went, in ranges; what goes unless they pick,
 * With only what broke a stream problem couldn't be read), only what
 * broke ("essential") or nothing ("off"). No question is asked.
 * What this app sent since it opened is listed in the settings.
 */

/** Older versions: "off" here meant no reports */
const SETTING_KEY = "konkord.errorReports";
const LEVEL_KEY = "konkord.diagnostics";
/** The same error goes once; this many different ones at most per opening */
const MAX_PER_SESSION = 20;
/** Reports kept to show what was sent */
const MAX_SENT_SHOWN = 30;

export type ReportLevel = "full" | "essential" | "off";

/**
 * Reports that say how something went, not that something broke: only sent
 * with "full"
 */
const USAGE_REPORTS = new Set([
  "StreamHealth",
  "StreamStuck",
  "DirectVoice",
  // how the voice of a call went, when it went bad (voiceHealth.ts)
  "VoiceHealth",
  // a stream that went to 30 FPS by itself (streamEase.ts)
  "StreamEased",
  // a stream the person closed in its first seconds: nothing broke
  "StreamClosedEarly",
  // the computer's graphics cards and screens, once per start
  "Graphics",
  "Computer",
]);

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function store(): Store | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}

/** The level picked on this computer, if any was */
export function chosenReportLevel(storage = store()): ReportLevel | undefined {
  try {
    const level = storage?.getItem(LEVEL_KEY);
    if (level === "full" || level === "essential" || level === "off")
      return level;
    // turned off in an older version (no level kept yet): still off
    if (storage?.getItem(SETTING_KEY) === "off") return "off";
  } catch {
    // no storage: nothing picked
  }
  return undefined;
}

/** What goes when nobody picked */
export const DEFAULT_LEVEL: ReportLevel = "full";

/** The level in force: what was picked, or everything */
export function reportLevel(storage = store()): ReportLevel {
  return chosenReportLevel(storage) ?? DEFAULT_LEVEL;
}

export function setReportLevel(level: ReportLevel, storage = store()) {
  try {
    storage?.setItem(LEVEL_KEY, level);
    // an older version of the app still open only knows this key, and sends
    // everything unless it says "off": it stays quiet unless all may go
    if (level === "full") storage?.removeItem(SETTING_KEY);
    else storage?.setItem(SETTING_KEY, "off");
  } catch {
    // no storage: nothing to remember it in
  }
  setLevelSignal(level);
}

const [levelSignal, setLevelSignal] = createSignal<ReportLevel | undefined>(
  chosenReportLevel(),
);

/** The level picked, for the screen (follows setReportLevel) */
export { levelSignal as pickedReportLevel };

/**
 * Whether a report may leave this computer
 * @param name The report's name ("StreamHealth"), if it has one
 */
export function reportAllowed(name?: string, level = reportLevel()) {
  if (level === "off") return false;
  return level === "full" || !USAGE_REPORTS.has(name ?? "");
}

/** Whether anonymous counts (a direct link worked or not) may be sent */
export function usageReportsOn(level = reportLevel()) {
  return level === "full";
}

export type SentReport = { at: number; text: string };

const [sentReports, setSentReports] = createSignal<SentReport[]>([]);

/** What this app sent since it opened, newest first */
export { sentReports };

/**
 * A report is leaving this computer: kept, whole, to show the person
 * @param body Exactly what goes in the request
 */
export function noteReportSent(body: string) {
  setSentReports((list) =>
    [{ at: Date.now(), text: body }, ...list].slice(0, MAX_SENT_SHOWN),
  );
}

// picked in another tab or window of the app: this one follows
try {
  window.addEventListener("storage", (event) => {
    if (event.key === LEVEL_KEY || event.key === SETTING_KEY || !event.key)
      setLevelSignal(chosenReportLevel());
  });
} catch {
  // no window (tests): nothing to follow
}

export type ErrorReport = {
  kind: "error" | "rejection";
  name: string;
  message: string;
  where: string;
  /** the next places in our code the error came through (" < " between) */
  trail?: string;
};

/** Whether anything at all may be sent */
export function errorReportsOn() {
  return reportLevel() !== "off";
}

/** Anything that could be about a person out, before it leaves the computer */
export function cleanMessage(value: unknown) {
  return String(value ?? "")
    .replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[url]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/[a-zA-Z]:[\\/]\S*/g, "[path]")
    .replace(/\b[0-9A-HJKMNP-TV-Z]{26}\b/g, "[id]")
    .replace(/\b\d{5,}\b/g, "[n]")
    .slice(0, 200);
}

/** How much of the end of the app's log goes when the person sends it */
const LOG_MAX_CHARS = 60_000;

/**
 * The app's log before it leaves the computer (the person asked to send it):
 * addresses, e-mails, folders and ids out, line by line
 */
export function cleanLog(text: string) {
  return text
    .slice(-LOG_MAX_CHARS)
    .split(/\r?\n/)
    .map((line) =>
      line
        // cut first: the patterns below are slow on one endless line
        .slice(0, 800)
        .replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[url]")
        .replace(/[\w.+-]{1,64}@[\w-]{1,64}\.[\w.-]{1,64}/g, "[email]")
        // the person's folder, spaces in the name included
        .replace(
          /\b(Users|home|Documents and Settings)([\\/])[^\\/:*?"<>|\r\n]+/gi,
          "$1$2[user]",
        )
        .replace(/\\\\[^\\\s]+(?:\\\S*)?/g, "[path]")
        .replace(/[a-zA-Z]:[\\/]\S*/g, "[path]")
        .replace(/\b[0-9A-HJKMNP-TV-Z]{26}\b/g, "[id]")
        .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, "[ip]")
        .slice(0, 400),
    )
    .join("\n");
}

/**
 * The places in our own code in a stack, nearest first, each once (a loop
 * shows its turn instead of the same two lines ten times)
 */
function ownPlaces(stack: unknown, max: number) {
  const places: string[] = [];
  for (const match of String(stack ?? "").matchAll(
    /\/assets\/([\w.-]+\.js):(\d+):(\d+)/g,
  )) {
    const place = `${match[1]}:${match[2]}:${match[3]}`;
    if (!places.includes(place)) places.push(place);
    if (places.length === max) break;
  }
  return places;
}

/** The first place in our own code, or undefined when it isn't ours */
export function ownPlace(stack: unknown): string | undefined {
  return ownPlaces(stack, 1)[0];
}

/**
 * What to send for an error of the page, or undefined: errors of browser
 * extensions and other pages' scripts aren't ours to read
 */
export function reportOf(
  kind: ErrorReport["kind"],
  error: unknown,
  fallbackMessage?: string,
  fallbackWhere?: string,
): ErrorReport | undefined {
  const e = error as {
    name?: unknown;
    message?: unknown;
    stack?: unknown;
  } | null;
  // (the server takes the first place and up to five more: reports.mjs)
  const [first, ...rest] = ownPlaces(e?.stack, 6);
  const where = first ?? fallbackWhere ?? "";
  if (e?.stack && !where) return undefined;
  const message = cleanMessage(e?.message ?? fallbackMessage ?? error);
  if (!message) return undefined;
  return {
    kind,
    name: typeof e?.name === "string" ? e.name.slice(0, 40) : "",
    message,
    where,
    ...(rest.length ? { trail: rest.join(" < ") } : {}),
  };
}

/** Pure: the same error once, and a ceiling for an app failing in a loop */
export class ReportFilter {
  #seen = new Set<string>();

  allows(report: ErrorReport) {
    const key = `${report.kind}|${report.name}|${report.message}|${report.where}`;
    if (this.#seen.has(key) || this.#seen.size >= MAX_PER_SESSION) return false;
    this.#seen.add(key);
    return true;
  }
}

/** Messages browsers raise as "errors" with nothing broken */
export function isBrowserNotice(message: string) {
  return /^ResizeObserver loop/.test(message);
}

/**
 * Konkord: which request Stoat answered "too fast" (429), ids folded. Its
 * library rejects with the answer's bare text ({"retry_after":1807}), so an
 * unhandled one was reported with no place at all
 */
export function tooFastPlace(method: string, url: string) {
  try {
    const path = new URL(url, "https://app.invalid").pathname
      .replace(/^\/stoat\/\w+/, "")
      .replace(/[0-9A-HJKMNP-TV-Z]{26}/g, ":id")
      .slice(0, 80);
    return `429 ${method.toUpperCase()} ${path}`;
  } catch {
    return undefined;
  }
}

/** Whether a rejection is one of Stoat's "too fast" answers */
export function isTooFast(reason: unknown) {
  return typeof reason === "string" && /"retry_after"\s*:/.test(reason);
}

/** How recent the "too fast" answer must be to name the rejection */
const TOO_FAST_WINDOW_MS = 10_000;

/** Watches the page for errors and hands them to `send` */
export function installErrorReports(send: (report: ErrorReport) => void) {
  // Konkord: remember the last request Stoat answered "too fast" (the
  // answer itself goes on unchanged)
  let tooFast: { place: string; at: number } | undefined;
  const fetchOriginal = window.fetch;
  window.fetch = async function (input, init) {
    const response = await fetchOriginal.call(window, input, init);
    if (response.status === 429) {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      const method =
        init?.method ?? (input instanceof Request ? input.method : "GET");
      const place = tooFastPlace(method, url);
      if (place) tooFast = { place, at: Date.now() };
    }
    return response;
  };
  const filter = new ReportFilter();
  const pass = (report: ErrorReport | undefined) => {
    if (report && errorReportsOn() && filter.allows(report)) send(report);
  };
  window.addEventListener("error", (event) => {
    // a resource that didn't load, or a script from elsewhere
    if (!event.message) return;
    // a browser notice about layout, not something that broke (it was the
    // one report of 15/11, 184 times)
    if (isBrowserNotice(event.message)) return;
    const local = !event.filename || event.filename.startsWith(location.origin);
    if (!local) return;
    const file = /\/assets\/([\w.-]+\.js)/.exec(event.filename ?? "")?.[1];
    pass(
      reportOf(
        "error",
        event.error,
        event.message,
        file ? `${file}:${event.lineno}:${event.colno}` : undefined,
      ),
    );
  });
  window.addEventListener("unhandledrejection", (event) => {
    const recent =
      isTooFast(event.reason) &&
      tooFast &&
      Date.now() - tooFast.at < TOO_FAST_WINDOW_MS
        ? tooFast.place
        : undefined;
    pass(reportOf("rejection", event.reason, undefined, recent));
  });
}
