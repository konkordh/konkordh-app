import { ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

import {
  MessageChannelMain,
  UtilityProcess,
  WebContents,
  app,
  ipcMain,
  utilityProcess,
} from "electron";

import { captureGain } from "./captureGain";

/**
 * Konkord: audio of single programs for streams (Windows 10 2004+ only).
 *
 * - konkord-audio-helper.exe (native/audio-helper, C#) lists the programs
 *   playing audio, with their process ids, and finds the process of a window
 * - the appAudioWorker utility process captures them (loopback-capture) and
 *   sends PCM to the page through a MessagePort per program
 *
 * The page may only capture programs the helper reported, or everything but
 * Konkord, and only after the user picked something to share.
 */

export type AudioSession = {
  pid: number;
  name: string;
  exe: string | null;
  active: boolean;
  peak: number;
  /** parent, grandparent... (a capture includes the programs a program started) */
  parents?: number[];
};

const supportedBuild =
  process.platform === "win32" &&
  // process loopback needs Windows 10 2004 (build 19041) or newer
  Number(process.getSystemVersion().split(".")[2] ?? 0) >= 19041;

/**
 * A helper request taking longer than this (stuck audio driver) restarts it
 */
const HELPER_TIMEOUT_MS = 3000;
const WORKER_READY_TIMEOUT_MS = 5000;

let helper: ChildProcessWithoutNullStreams | undefined;
let helperQueue: {
  resolve: (line: string) => void;
  timer: ReturnType<typeof setTimeout>;
}[] = [];
let helperBuffer = "";

function helperPath() {
  return app.isPackaged
    ? join(process.resourcesPath, "konkord-audio-helper.exe")
    : join(
        app.getAppPath(),
        "native",
        "audio-helper",
        "konkord-audio-helper.exe",
      );
}

/**
 * Drop the helper and answer everything still waiting with an error
 */
function resetHelper(reason: string) {
  const dead = helper;
  helper = undefined;
  helperBuffer = "";
  const waiting = helperQueue;
  helperQueue = [];
  for (const request of waiting) {
    clearTimeout(request.timer);
    request.resolve(JSON.stringify({ error: reason }));
  }
  try {
    dead?.kill();
  } catch {
    // already gone
  }
}

/** one command, one JSON line back */
function ask(command: string): Promise<string> {
  if (!helper) {
    const path = helperPath();
    if (!existsSync(path)) {
      return Promise.resolve(JSON.stringify({ error: "helper missing" }));
    }
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(path, [], { windowsHide: true });
    } catch {
      return Promise.resolve(JSON.stringify({ error: "helper failed" }));
    }
    helper = child;
    child.on("error", () => helper === child && resetHelper("helper failed"));
    child.stdin.on(
      "error",
      () => helper === child && resetHelper("helper pipe closed"),
    );
    child.on("exit", () => helper === child && resetHelper("helper exited"));
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (data: string) => {
      if (helper !== child) return;
      helperBuffer += data;
      let newline: number;
      while ((newline = helperBuffer.indexOf("\n")) >= 0) {
        const line = helperBuffer.slice(0, newline).trim();
        helperBuffer = helperBuffer.slice(newline + 1);
        const request = helperQueue.shift();
        if (request) {
          clearTimeout(request.timer);
          request.resolve(line);
        }
      }
    });
  }

  const child = helper;
  return new Promise((resolve) => {
    const timer = setTimeout(
      () => helper === child && resetHelper("helper timeout"),
      HELPER_TIMEOUT_MS,
    );
    helperQueue.push({ resolve, timer });
    child.stdin.write(command + "\n");
  });
}

/**
 * Konkord: every program with an audio session (game detection, activity.ts),
 * null when the helper is missing or failed. Lists only: nothing here lets a
 * page capture a program.
 */
export async function listAudioSessions(): Promise<AudioSession[] | null> {
  if (process.platform !== "win32") return null;
  try {
    const list = JSON.parse(await ask("sessions")) as AudioSession[];
    return Array.isArray(list) ? list : null;
  } catch {
    return null;
  }
}

let worker: UtilityProcess | undefined;
let workerReady: Promise<boolean> | undefined;

/**
 * Capture id → the page receiving it
 */
const owners = new Map<string, WebContents>();

/**
 * Tell the page a capture stopped by itself (it falls back to the PC's sound)
 */
function ended(id: unknown, reason: unknown) {
  if (typeof id !== "string") return;
  const owner = owners.get(id);
  owners.delete(id);
  restWorker();
  if (owner && !owner.isDestroyed()) {
    owner.send("appAudio:ended", id, typeof reason === "string" ? reason : "");
  }
}

function getWorker() {
  // (in use: not the moment to rest, see restWorker)
  clearTimeout(workerIdle);
  if (!worker) {
    const child = utilityProcess.fork(
      join(__dirname, "appAudioWorker.js"),
      [],
      { serviceName: "Konkord audio capture" },
    );
    worker = child;
    // (a capture that started it looked at the mixer before it was running)
    child.once("spawn", lookAtMixer);
    workerReady = new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), WORKER_READY_TIMEOUT_MS);
      child.on("message", (message: { type?: string; ok?: boolean }) => {
        if (message?.type !== "ready") return;
        clearTimeout(timer);
        resolve(message.ok === true);
      });
      child.on("exit", () => {
        clearTimeout(timer);
        resolve(false);
      });
    });
    child.on(
      "message",
      (message: { type?: string; id?: unknown; message?: unknown }) => {
        if (message?.type === "error" || message?.type === "ended") {
          ended(message.id, message.message);
        }
      },
    );
    child.on("exit", () => {
      // (put to rest, see restWorker: the captures now belong to another one)
      if (worker !== child) return;
      forgetWorker();
      // every capture ended with it
      for (const id of [...owners.keys()]) ended(id, "capture stopped");
    });
  }
  return worker;
}

/**
 * Konkord: the capture process (25 MB) was started by the question "does this
 * PC do it?", asked in every call, and stayed for good. With nothing being
 * captured it goes away after a while; the next capture starts it again
 */
const WORKER_IDLE_MS = 30_000;
let workerIdle: ReturnType<typeof setTimeout> | undefined;

function forgetWorker() {
  worker = undefined;
  workerReady = undefined;
  // (a new worker starts with no gain)
  sentGain = 1;
}

function restWorker() {
  clearTimeout(workerIdle);
  if (owners.size) return;
  workerIdle = setTimeout(() => {
    if (owners.size) return;
    // forgotten first: a capture asked while it ends gets a new one
    const child = worker;
    forgetWorker();
    child?.kill();
  }, WORKER_IDLE_MS);
  workerIdle.unref();
}

/** What Windows' volume mixer calls the capture's audio session */
const CAPTURE_LABEL = "Konkordh (som da live)";
/**
 * how often, while capturing, the mixer is looked at
 */
const MIXER_EVERY_MS = 250;

let mixerTimer: ReturnType<typeof setInterval> | undefined;
let mixerBusy = false;
let sentGain = 1;

/** one look at the mixer: the capture joins the app's entry, the gain follows */
function lookAtMixer() {
  if (owners.size === 0) return watchMixer();
  const pid = worker?.pid;
  if (!pid || mixerBusy) return;
  mixerBusy = true;
  void ask(`merge ${pid} ${process.pid} ${CAPTURE_LABEL}`)
    .then((line) => {
      const answer = JSON.parse(line) as { volume?: unknown; muted?: unknown };
      const gain = captureGain(answer.volume, answer.muted);
      // (no volume in the answer: an error of the helper, the gain stays)
      if (gain !== undefined && gain !== sentGain && worker?.pid === pid) {
        sentGain = gain;
        worker.postMessage({ type: "gain", value: gain });
      }
    })
    .catch(() => {})
    .finally(() => (mixerBusy = false));
}

/**
 * Konkord: capturing other programs' sound opens audio sessions of ours,
 * which Windows' volume mixer listed as a second "Konkordh". While a capture runs they
 * join the app's own entry (one "Konkordh"; helper "merge",
 * again and again: the sessions only exist once the capture is running,
 * and the app's own may come later), and that entry's volume is undone on
 * what is captured (captureGain.ts): the stream sounds the same whatever
 * the mixer says. With no session of the app yet, or the app muted there,
 * the capture keeps a name of its own (and is never muted). A capture
 * starting looks at once (the gain of the last one may not fit it)
 */
function watchMixer(starting = false) {
  if (owners.size === 0) {
    if (mixerTimer) clearInterval(mixerTimer);
    mixerTimer = undefined;
    return;
  }
  if (starting) lookAtMixer();
  if (mixerTimer) return;
  mixerTimer = setInterval(lookAtMixer, MIXER_EVERY_MS);
  mixerTimer.unref();
}

let supportCheck: Promise<boolean> | undefined;

/**
 * The helper answers and the capture addon loads (checked once)
 */
function checkSupported() {
  if (!supportedBuild) return Promise.resolve(false);
  supportCheck ??= (async () => {
    getWorker();
    const [sessions, ready] = await Promise.all([ask("sessions"), workerReady]);
    restWorker();
    try {
      return ready === true && Array.isArray(JSON.parse(sessions));
    } catch {
      return false;
    }
  })();
  return supportCheck;
}

/**
 * Programs the helper reported (only these may be captured)
 */
const knownPids = new Set<number>();

/**
 * Pages where the user picked a screen or window to share since they loaded
 */
const granted = new Set<number>();
const watched = new WeakSet<WebContents>();

/**
 * Stop every capture of a page (reloaded, crashed or closed)
 */
function releasePage(contents: WebContents) {
  granted.delete(contents.id);
  for (const [id, owner] of [...owners]) {
    if (owner !== contents) continue;
    owners.delete(id);
    worker?.postMessage({ type: "stop", id });
  }
  restWorker();
}

function watchPage(contents: WebContents) {
  if (watched.has(contents)) return;
  watched.add(contents);
  const release = () => releasePage(contents);
  contents.on("did-navigate", release);
  contents.on("render-process-gone", release);
  contents.on("destroyed", release);
}

/**
 * Konkord: the user picked a screen or window to share on this page
 */
export function allowAppAudio(contents: WebContents) {
  watchPage(contents);
  granted.add(contents.id);
}

let initialized = false;

export function initAppAudio() {
  // the main window can be created again (macOS), handlers only once
  if (initialized) return;
  initialized = true;

  ipcMain.handle("appAudio:supported", () => checkSupported());

  ipcMain.handle("appAudio:sessions", async (): Promise<AudioSession[]> => {
    if (!(await checkSupported())) return [];
    try {
      const list = JSON.parse(await ask("sessions")) as AudioSession[];
      if (!Array.isArray(list)) return [];
      // our own sound (the call itself) never goes into a stream
      const others = list.filter((session) => session.exe !== process.execPath);
      others.forEach((session) => knownPids.add(session.pid));
      return others;
    } catch {
      return [];
    }
  });

  // the program behind a shared window (its sound goes with the window)
  ipcMain.handle("appAudio:windowProcess", async (_, hwnd: unknown) => {
    if (typeof hwnd !== "number" || hwnd <= 0) return null;
    if (!(await checkSupported())) return null;
    try {
      const { pid, name } = JSON.parse(
        await ask(`window ${Math.floor(hwnd)}`),
      ) as { pid?: number; name?: string | null };
      if (!pid || pid === process.pid) return null;
      knownPids.add(pid);
      return { pid, name: name ?? null };
    } catch {
      return null;
    }
  });

  // "include": a program the helper reported · "exclude": everything but Konkord
  ipcMain.on(
    "appAudio:start",
    async (event, id: unknown, mode: unknown, pid: unknown) => {
      if (typeof id !== "string" || id.length > 64) return;
      const allowed =
        granted.has(event.sender.id) &&
        ((mode === "include" &&
          typeof pid === "number" &&
          knownPids.has(pid)) ||
          mode === "exclude");
      if (!allowed || !(await checkSupported())) {
        event.sender.send("appAudio:ended", id, "not allowed");
        return;
      }

      watchPage(event.sender);
      const { port1, port2 } = new MessageChannelMain();
      owners.set(id, event.sender);
      getWorker().postMessage(
        {
          type: "start",
          id,
          mode,
          pid: mode === "include" ? pid : process.pid,
        },
        [port1],
      );
      event.sender.postMessage("appAudio:port", { id }, [port2]);
      watchMixer(true);
    },
  );

  ipcMain.on("appAudio:stop", (event, id: unknown) => {
    if (typeof id !== "string" || owners.get(id) !== event.sender) return;
    owners.delete(id);
    worker?.postMessage({ type: "stop", id });
    restWorker();
  });

  app.on("will-quit", () => {
    helper?.stdin.write("quit\n");
    worker?.kill();
  });
}
