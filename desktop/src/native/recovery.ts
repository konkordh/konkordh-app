import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
} from "node:fs";
import { join } from "node:path";

import {
  BrowserWindow,
  type WebContents,
  app,
  crashReporter,
  ipcMain,
} from "electron";

import {
  NO_GPU_CAPTURE_ARG,
  blameCapture,
  captureEndedEarly,
} from "./gpuCapture";
import { type UnsaidEnd, unsaidEnd } from "./lastEnd";
import { relaunch } from "./relaunch";

/**
 * Konkord: the app's own log, %APPDATA%\Konkord\logs\main.log (rotated at
 * 1 MB to main.old.log): when the page or the graphics process dies, the
 * page stops responding, and the page's errors. The page process
 * died during a stream with a game open, the window stayed grey (its
 * background colour) and nothing said why
 */
const MAX_LOG_BYTES = 1_000_000;
/** Konkord: page errors kept at most this many a minute (a loop can't flood it) */
const MAX_PAGE_ERRORS = 30;
/**
 * Konkord: the page dying makes the app start again; the third time within
 * RELAUNCH_WINDOW_MS it stops (counted in these switches of the new start)
 */
const MAX_RELAUNCHES = 3;
const RELAUNCH_WINDOW_MS = 5 * 60_000;
/** Konkord: how long the page has to say why the app is starting again */
const CAPTURE_RESTART_MS = 5000;
/** Konkord: how often the page is asked whether it is alive, and how many
 * unanswered times in a row mean it is frozen (30 s) */
const PROBE_MS = 10_000;
const PROBE_MISSES = 3;

/** A new page is loading: what the old one left unanswered doesn't count */
function contents_loading(window: BrowserWindow, reset: () => void) {
  window.webContents.on("did-start-loading", reset);
  window.webContents.on("render-process-gone", reset);
}
const CRASHES_SWITCH = "konkord-crashes";
const SINCE_SWITCH = "konkord-crashes-since";

let logFile: string | undefined;

/**
 * Konkord: the end of the app's log, for the person to send us from the
 * settings ("Enviar registro"): the page cleans it and sends it
 * @param maxBytes How much of the end
 */
export function logTail(maxBytes = 60_000) {
  try {
    const file = logFile ?? join(app.getPath("logs"), "main.log");
    const text = readFileSync(file, "utf8");
    // from the start of a line (only a cut one is dropped)
    if (text.length <= maxBytes) return text;
    return text.slice(-maxBytes).replace(/^[^\n]*\n/, "");
  } catch {
    return "";
  }
}

/**
 * Konkord: one line in the app's log (never throws)
 * @param line What happened
 */
export function log(line: string) {
  try {
    if (!logFile) {
      const dir = app.getPath("logs");
      mkdirSync(dir, { recursive: true });
      logFile = join(dir, "main.log");
    }
    try {
      if (statSync(logFile).size > MAX_LOG_BYTES)
        renameSync(logFile, logFile.replace(/\.log$/, ".old.log"));
    } catch {
      // no log yet
    }
    appendFileSync(
      logFile,
      `${new Date().toISOString()} ${app.getVersion()} ${line}\n`,
    );
  } catch {
    // a log that can't be written mustn't break the app
  }
}

/** Konkord: how long a frozen page has to say where it is stuck */
const FROZEN_STACK_MS = 3000;

/** Who is waiting to hear where the page stopped, if anyone */
let frozenAsked: ((where: string) => void) | undefined;

/**
 * Konkord: the debugger is switched on while the page is well, because a
 * frozen page takes no new switch, only the order to stop where it is. A page
 * that stops when nobody asked (a `debugger` line in some library) is told
 * to go on at once.
 * @param contents The page
 */
function watchForFreeze(contents: WebContents) {
  const debug = contents.debugger;
  const arm = () => {
    try {
      if (!debug.isAttached()) debug.attach("1.3");
      debug.sendCommand("Debugger.enable").catch(() => {});
    } catch {
      // the developer tools are open: they are the debugger
    }
  };
  debug.on("message", (_event, method, params) => {
    if (method !== "Debugger.paused") return;
    const asked = frozenAsked;
    frozenAsked = undefined;
    if (!asked) {
      debug.sendCommand("Debugger.resume").catch(() => {});
      return;
    }
    const frames =
      (
        params as {
          callFrames?: {
            functionName?: string;
            url?: string;
            location?: { lineNumber?: number; columnNumber?: number };
          }[];
        }
      ).callFrames ?? [];
    asked(
      frames
        .slice(0, 15)
        .map(
          (frame) =>
            `${frame.functionName || "(anonymous)"} ${(frame.url ?? "").split("/").pop()}:${(frame.location?.lineNumber ?? 0) + 1}:${frame.location?.columnNumber ?? 0}`,
        )
        .join(" < ") || "no functions",
    );
  });
  contents.on("did-finish-load", arm);
  if (!contents.isLoading()) arm();
}

/**
 * Konkord: the functions a frozen page is running, innermost first. A page
 * stuck outside its own code (drawing, the graphics card) has nothing to
 * show
 * @param contents The frozen page
 */
function frozenAt(contents: WebContents) {
  return new Promise<string>((resolve) => {
    const finish = (where: string) => {
      clearTimeout(timer);
      frozenAsked = undefined;
      resolve(where);
    };
    const timer = setTimeout(
      () => finish("not in the page's code (nothing to stop)"),
      FROZEN_STACK_MS,
    );
    frozenAsked = finish;
    if (!contents.debugger.isAttached()) return finish("debugger not attached");
    contents.debugger.sendCommand("Debugger.pause").catch(() => {});
  });
}

let started = false;
/** Konkord: a new start already on its way (the page and the graphics process can die together) */
let relaunching = false;

/**
 * Konkord: crash reports kept on this computer only (nothing is sent), and
 * the main process' own errors in the log. Called once, early
 */
export function initCrashLogging() {
  crashReporter.start({ uploadToServer: false });
  process.on("uncaughtException", (error) =>
    log(`main error: ${error.stack ?? error}`),
  );
  process.on("unhandledRejection", (reason) =>
    log(`main rejection: ${String((reason as Error)?.stack ?? reason)}`),
  );
}

/** Konkord: the previous run, when it stopped without a goodbye line */
let previousEnd: UnsaidEnd | undefined;

/**
 * Konkord: every way out of the app writes a goodbye line, and a previous
 * run that stopped without one is told to the page (it reports it, see
 * lastEnd.ts). Only the copy holding the single instance lock, before it
 * writes anything: a second copy quitting at once would say goodbye for the
 * one still open
 */
export function initEndLogging() {
  previousEnd = unsaidEnd(logTail(20_000));
  if (previousEnd)
    log(
      `the last run stopped without closing (last line ${previousEnd.lastLineAt}: ${previousEnd.lastLine})`,
    );
  ipcMain.handle("app:previousEnd", () => previousEnd);
  app.on("before-quit", () => log("app quitting"));
  process.on("exit", (code) => log(`app exit (code ${code})`));
}

/** Konkord: who closes the window (the X of our title bar hides it instead) */
function logWindowEnd(window: BrowserWindow) {
  window.on("session-end", () => log("windows is ending the session"));
  window.on("closed", () => log("window closed"));
}

/**
 * Konkord: bring the window back by itself when its page or the graphics
 * process dies (it stayed an empty grey window, Ctrl+R included), and log
 * why
 * @param window The main window
 */
export function initRecovery(window: BrowserWindow) {
  let pageErrors: number[] = [];
  /** Konkord 0.3.25: the page's own [konkord] lines, counted apart */
  let ownLines: number[] = [];
  logWindowEnd(window);

  window.webContents.on("render-process-gone", (_event, details) => {
    log(`page gone: ${details.reason} (exit ${details.exitCode})`);
    if (details.reason === "clean-exit" || window.isDestroyed()) return;
    // Konkord: right after asking for a screen, the capture on the graphics
    // card is the suspect: the next start goes without it (see gpuCapture.ts)
    const gpuOff = blameCapture();
    if (gpuOff)
      log("screen capture on the graphics card turned off on this computer");
    // Konkord: the whole app starts again (about 2 s): loading the page
    // again in this window came back without the preload, an empty page.
    // The page brings the
    // call back by itself (SessionRestore). A third crash in a row within
    // a few minutes stops trying, so a broken page can't loop
    const since = Number(app.commandLine.getSwitchValue(SINCE_SWITCH)) || 0;
    const recent = Date.now() - since < RELAUNCH_WINDOW_MS;
    const crashes = recent
      ? Number(app.commandLine.getSwitchValue(CRASHES_SWITCH)) || 0
      : 0;
    if (crashes >= MAX_RELAUNCHES) {
      log("page keeps dying: not starting again by itself");
      return;
    }
    // the window comes back as it was: shown, or hidden in the tray
    const args = process.argv
      .slice(1)
      .filter(
        (arg) =>
          arg !== "--hidden" &&
          !arg.startsWith(`--${CRASHES_SWITCH}=`) &&
          !arg.startsWith(`--${SINCE_SWITCH}=`),
      )
      .concat(
        window.isVisible() ? [] : ["--hidden"],
        gpuOff ? [NO_GPU_CAPTURE_ARG] : [],
        `--${CRASHES_SWITCH}=${crashes + 1}`,
        `--${SINCE_SWITCH}=${recent ? since : Date.now()}`,
      );
    log(`starting the app again (crash ${crashes + 1})`);
    if (relaunching) return;
    relaunching = true;
    setTimeout(() => {
      relaunch(args);
      app.exit(0);
    }, 500);
  });

  // Konkord: a frozen page never comes back by itself and can't ask for
  // help. Found frozen (the probe
  // below), it is ended: that is "render-process-gone" above, the app
  // starts again and the page returns to the call
  watchForFreeze(window.webContents);
  window.webContents.on("unresponsive", () => log("page not responding"));
  window.webContents.on("responsive", () => log("page responding again"));

  // Konkord: the browser only notices a frozen page when someone clicks or
  // types in it, and whoever streams a game is in the game. So the page is
  // asked a trivial question every PROBE_MS: unanswered PROBE_MISSES times
  // in a row (never while it loads), it is frozen
  let pending = false;
  let misses = 0;
  const probe = setInterval(() => {
    if (window.isDestroyed()) return clearInterval(probe);
    const contents = window.webContents;
    if (relaunching || contents.isLoading() || contents.isCrashed()) {
      misses = 0;
      return;
    }
    if (pending) {
      if (++misses < PROBE_MISSES) return;
      misses = 0;
      pending = false;
      log(`page silent for ${(PROBE_MISSES * PROBE_MS) / 1000} s: ending it`);
      // Konkord: where it is stuck goes to the log first
      void frozenAt(contents).then((where) => {
        log(`page was frozen at: ${where}`);
        if (!contents.isDestroyed() && !contents.isCrashed())
          contents.forcefullyCrashRenderer();
      });
      return;
    }
    misses = 0;
    pending = true;
    const done = () => {
      pending = false;
      misses = 0;
    };
    contents.executeJavaScript("1").then(done, done);
  }, PROBE_MS);
  window.on("closed", () => clearInterval(probe));
  contents_loading(window, () => {
    pending = false;
    misses = 0;
  });

  // the page's errors (level 3), a few a minute at most
  window.webContents.on("console-message", (event) => {
    const { level, message, sourceId, lineNumber } = event as unknown as {
      level: number | string;
      message: string;
      sourceId?: string;
      lineNumber?: number;
    };
    if (level !== 3 && level !== "error") return;
    // Konkord 0.3.25: the browser's harmless "ResizeObserver loop" notice
    // came 30 times in 4 s and used up the minute: the page's own
    // "[konkord] update: ..." lines after it were lost. Not kept any more,
    // and the page's own lines have a count of their own
    if (message.startsWith("ResizeObserver loop")) return;
    const ours = message.startsWith("[konkord]");
    const now = Date.now();
    const seen = ours ? ownLines : pageErrors;
    const recent = seen.filter((at) => now - at < 60_000);
    if (ours) ownLines = recent;
    else pageErrors = recent;
    if (recent.length >= MAX_PAGE_ERRORS) return;
    recent.push(now);
    log(
      `page error: ${message.slice(0, 500)}${sourceId ? ` (${sourceId}:${lineNumber})` : ""}`,
    );
  });

  if (started) return;
  started = true;
  app.on("child-process-gone", (_event, details) => {
    log(
      `${details.type} process gone: ${details.reason} (exit ${details.exitCode})${details.name ? ` ${details.name}` : ""}`,
    );
    if (details.type !== "GPU" || window.isDestroyed()) return;
    // Konkord: the graphics process dying right after asking for a screen
    // ends the capture (the stream closes by itself): this computer
    // goes without the capture on the graphics card, which needs a new start
    // (the page brings the call back by itself, SessionRestore)
    if (blameCapture()) {
      log(
        "screen capture on the graphics card turned off on this computer: starting again",
      );
      const args = process.argv
        .slice(1)
        .filter((arg) => arg !== "--hidden")
        .concat(window.isVisible() ? [] : ["--hidden"], NO_GPU_CAPTURE_ARG);
      if (relaunching) return;
      relaunching = true;
      setTimeout(() => {
        relaunch(args);
        app.exit(0);
      }, 500);
      return;
    }
    // Chromium starts a new graphics process: have the window drawn again
    window.webContents.invalidate();
  });
  // Konkord: the page says a whole screen's capture ended by itself right
  // after starting (see captureEndedEarly): without the capture on the
  // graphics card from the next start, which is a few seconds away so the
  // page can say why
  // (the main window can be created again on macOS: a second handler for the
  // same question is an error, the new window's takes the place of the old)
  ipcMain.removeHandler("capture:endedEarly");
  ipcMain.handle("capture:endedEarly", () => {
    const result = captureEndedEarly();
    log(
      `a screen's capture ended right after starting (capture on the graphics card: ${result})`,
    );
    if (result === "turned-off" && !relaunching && !window.isDestroyed()) {
      relaunching = true;
      const args = process.argv
        .slice(1)
        .filter((arg) => arg !== "--hidden")
        .concat(window.isVisible() ? [] : ["--hidden"], NO_GPU_CAPTURE_ARG);
      setTimeout(() => {
        relaunch(args);
        app.exit(0);
      }, CAPTURE_RESTART_MS);
    }
    return result;
  });
  log("app started");
}
