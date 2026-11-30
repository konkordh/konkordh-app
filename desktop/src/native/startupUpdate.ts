/**
 * Konkord: what happens before the app opens, kept apart from Electron so it
 * can be tested with a fake updater and a fake clock.
 *
 * - Checking: no answer in CHECK_MS, or the check keeps failing, and the
 *   app opens as it is (it checks again once open). Offline, it waits a few
 *   seconds for the connection before giving up.
 * - Downloading: a real progress bar when the package's size is known. The
 *   connection dropping (an error from Squirrel) waits for it to come back
 *   and downloads again, up to MAX_DOWNLOAD_TRIES; then the app opens as
 *   it is. No growth for a while says so, and longer than that opens the
 *   app (Squirrel may hang on a dead connection instead of failing).
 *   "Abrir agora" opens it at any moment (the download goes on).
 * - Downloaded: installs, and the app opens already updated.
 */

export type Phase =
  | { kind: "checking" }
  | { kind: "offline"; during: "check" | "download" }
  | {
      kind: "downloading";
      /** bytes so far and in all, when known */
      done?: number;
      total?: number;
      /** bytes a second, when known */
      speed?: number;
      /** no growth for a while: the connection may have stopped */
      stalled?: boolean;
    }
  | { kind: "retrying"; attempt: number; of: number; seconds: number }
  | { kind: "installing" }
  | { kind: "opening" };

export interface Updater {
  on(event: string, listener: (...args: never[]) => void): unknown;
  off(event: string, listener: (...args: never[]) => void): unknown;
  quitAndInstall(): void;
}

export interface Clock {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  now(): number;
}

export interface StartupDeps {
  updater: Updater;
  /** set the feed and ask Squirrel; false when there is no feed */
  check: () => Promise<boolean>;
  isOnline: () => boolean;
  show: (phase: Phase) => void;
  /** bytes of the package downloaded so far and its size, when known */
  progress?: () => { done: number; total: number } | undefined;
  log: (line: string) => void;
  clock?: Clock;
}

/** no "there is a new version" by then: open the app as it is */
export const CHECK_MS = 8_000;
/** checks that fail outright are tried this many times */
export const MAX_CHECK_TRIES = 3;
/** offline while checking: wait this long for the connection */
export const OFFLINE_CHECK_WAIT_MS = 6_000;
/** downloads that fail are tried this many times */
export const MAX_DOWNLOAD_TRIES = 4;
/** waits before downloading again, by try */
export const RETRY_WAITS_MS = [3_000, 8_000, 15_000];
/** offline while downloading: wait this long for the connection */
export const OFFLINE_DOWNLOAD_WAIT_MS = 90_000;
/** no size known to show progress: give the download this long */
export const BLIND_DOWNLOAD_MS = 180_000;
/** a download that moves can take this long at most */
export const MAX_DOWNLOAD_MS = 15 * 60_000;
/** no growth this long: say the connection may have stopped */
export const STALL_MS = 15_000;
/** stopped this long: open the app as it is (the download may go on) */
export const STALL_GIVE_UP_MS = 75_000;
/** the package whole: Squirrel installing it can take this long */
export const APPLY_MS = 5 * 60_000;
const POLL_MS = 500;
const ONLINE_POLL_MS = 1_000;

const realClock: Clock = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
  now: () => Date.now(),
};

export interface StartupRun {
  /** "open" when the app should open, "install" when it restarts updated */
  done: Promise<"open" | "install">;
  /** the "Abrir agora" button */
  openNow: () => void;
}

export function runStartupUpdate(deps: StartupDeps): StartupRun {
  const clock = deps.clock ?? realClock;
  const { updater, log } = deps;
  let finish!: (how: "open" | "install") => void;
  const done = new Promise<"open" | "install">((resolve) => (finish = resolve));

  let over = false;
  let phase: "check" | "download" = "check";
  let checkTries = 0;
  let downloadTries = 0;
  let timer: unknown;
  let poll: unknown;
  let downloadStarted = 0;
  let sawProgress = false;
  /** when the package was seen whole (Squirrel installing it) */
  let fullSince = 0;
  let lastGrowth = 0;
  let lastDone = -1;
  let samples: { at: number; done: number }[] = [];

  const stopTimers = () => {
    clock.clearTimeout(timer);
    clock.clearInterval(poll);
    timer = poll = undefined;
  };

  function end(how: "open" | "install") {
    if (over) return;
    over = true;
    stopTimers();
    updater.off("update-available", onAvailable);
    updater.off("update-not-available", onNotAvailable);
    updater.off("update-downloaded", onDownloaded);
    updater.off("error", onError);
    if (how === "open") deps.show({ kind: "opening" });
    finish(how);
  }

  function ask() {
    deps
      .check()
      .then((asked) => {
        if (!asked && !over) {
          log("update: no feed, opening as it is");
          end("open");
        }
      })
      .catch((error: unknown) => onError(error as Error));
  }

  function startCheck() {
    checkTries++;
    phase = "check";
    deps.show({ kind: "checking" });
    stopTimers();
    timer = clock.setTimeout(() => {
      log("update: no answer in time, opening as it is");
      end("open");
    }, CHECK_MS);
    ask();
  }

  /** wait for the connection (up to `ms`), then `then`; `giveUp` if it doesn't come */
  function waitOnline(ms: number, then: () => void, giveUp: () => void) {
    stopTimers();
    const until = clock.now() + ms;
    poll = clock.setInterval(() => {
      if (deps.isOnline()) {
        stopTimers();
        // a moment for the network to settle
        timer = clock.setTimeout(then, 1_500);
      } else if (clock.now() >= until) {
        stopTimers();
        giveUp();
      }
    }, ONLINE_POLL_MS);
  }

  function countdown(
    seconds: number,
    attempt: number,
    of: number,
    then: () => void,
  ) {
    stopTimers();
    let left = seconds;
    deps.show({ kind: "retrying", attempt, of, seconds: left });
    poll = clock.setInterval(() => {
      left--;
      if (left > 0) deps.show({ kind: "retrying", attempt, of, seconds: left });
      else {
        stopTimers();
        then();
      }
    }, 1_000);
  }

  function onNotAvailable() {
    if (over) return;
    log("update: up to date");
    end("open");
  }

  function onAvailable() {
    if (over) return;
    if (phase !== "download") log("update: new version, downloading");
    phase = "download";
    // each try has its own limits (waits between tries don't count)
    downloadStarted = lastGrowth = clock.now();
    fullSince = 0;
    lastDone = -1;
    samples = [];
    stopTimers();
    deps.show({ kind: "downloading" });
    poll = clock.setInterval(watchDownload, POLL_MS);
  }

  function watchDownload() {
    const now = clock.now();
    const known = deps.progress?.();
    if (known) sawProgress = true;
    // all there: Squirrel checks it, unpacks it and runs the new version's
    // setup before saying "downloaded" (no growth, but not stopped)
    if (known && known.done >= known.total) {
      fullSince ||= now;
      deps.show({ kind: "installing" });
      if (now - fullSince > APPLY_MS) {
        log("update: installing taking too long, opening (it goes on)");
        end("open");
      }
      return;
    }
    fullSince = 0;
    if (known && known.done !== lastDone) {
      lastDone = known.done;
      lastGrowth = now;
    }
    if (known) {
      samples.push({ at: now, done: known.done });
      samples = samples.filter((s) => now - s.at <= 5_000);
    }
    const first = samples[0];
    const speed =
      known && first && now > first.at
        ? (known.done - first.done) / ((now - first.at) / 1000)
        : undefined;
    // growth is known only from the package's file
    const still = known ? now - lastGrowth : 0;
    deps.show({
      kind: "downloading",
      done: known?.done,
      total: known?.total,
      speed: speed && speed > 0 ? speed : undefined,
      stalled: still > STALL_MS,
    });
    // once the size was seen, a file gone (Squirrel starting it over) keeps
    // the long limit
    const limit = sawProgress ? MAX_DOWNLOAD_MS : BLIND_DOWNLOAD_MS;
    if (now - downloadStarted > limit) {
      log("update: download taking too long, opening (it goes on)");
      end("open");
    } else if (still > STALL_GIVE_UP_MS) {
      // Squirrel may hang on a dead connection instead of failing
      log("update: download stopped moving, opening (it goes on)");
      end("open");
    }
  }

  function onDownloaded() {
    if (over) return;
    over = true;
    stopTimers();
    deps.show({ kind: "installing" });
    log("update: installing before opening");
    // a moment so the text shows; the app closes and opens updated
    clock.setTimeout(() => updater.quitAndInstall(), 400);
    finish("install");
  }

  function onError(error: Error) {
    if (over) return;
    log(`update: ${phase} failed (${error?.message ?? error})`);
    if (phase === "check") {
      if (checkTries >= MAX_CHECK_TRIES) return end("open");
      if (!deps.isOnline()) {
        deps.show({ kind: "offline", during: "check" });
        waitOnline(OFFLINE_CHECK_WAIT_MS, startCheck, () => {
          log("update: offline, opening as it is");
          end("open");
        });
      } else {
        stopTimers();
        timer = clock.setTimeout(startCheck, 1_500 * checkTries);
      }
      return;
    }
    // the download broke (connection dropped, server gone)
    downloadTries++;
    if (downloadTries >= MAX_DOWNLOAD_TRIES) {
      log("update: download kept failing, opening as it is");
      return end("open");
    }
    const again = () => {
      log(`update: downloading again (try ${downloadTries + 1})`);
      phase = "download";
      deps.show({ kind: "downloading" });
      stopTimers();
      // Squirrel not answering at all: open (update-available clears this)
      timer = clock.setTimeout(() => {
        log("update: no answer when downloading again, opening as it is");
        end("open");
      }, CHECK_MS * 2);
      ask();
    };
    if (!deps.isOnline()) {
      deps.show({ kind: "offline", during: "download" });
      waitOnline(OFFLINE_DOWNLOAD_WAIT_MS, again, () => {
        log("update: still offline, opening as it is");
        end("open");
      });
    } else {
      const wait =
        RETRY_WAITS_MS[Math.min(downloadTries - 1, RETRY_WAITS_MS.length - 1)];
      countdown(
        Math.round(wait / 1000),
        downloadTries + 1,
        MAX_DOWNLOAD_TRIES,
        again,
      );
    }
  }

  updater.on("update-available", onAvailable);
  updater.on("update-not-available", onNotAvailable);
  updater.on("update-downloaded", onDownloaded);
  updater.on("error", onError);
  startCheck();

  return {
    done,
    openNow: () => {
      if (over) return;
      log(`update: opened by hand during the ${phase}`);
      end("open");
    },
  };
}

/** what the splash shows for each phase */
export interface SplashView {
  mode:
    | "checking"
    | "downloading"
    | "stalled"
    | "offline"
    | "retrying"
    | "installing"
    | "opening";
  title: string;
  detail: string;
  /** 0..1, or null for a bar that only moves */
  progress: number | null;
  /** whether "Abrir agora" shows */
  openNow: boolean;
}

export function describe(phase: Phase): SplashView {
  switch (phase.kind) {
    case "checking":
      return view("checking", "Procurando atualização…");
    case "offline":
      return {
        mode: "offline",
        title: "Sem internet",
        detail:
          phase.during === "download"
            ? "O download continua quando a conexão voltar"
            : "Esperando a conexão voltar…",
        progress: null,
        openNow: true,
      };
    case "retrying":
      return {
        mode: "retrying",
        title: "O download falhou",
        detail: `Tentando de novo em ${phase.seconds} s (${phase.attempt}ª de ${phase.of} tentativas)`,
        progress: null,
        openNow: true,
      };
    case "installing":
      return view("installing", "Instalando atualização…");
    case "opening":
      return view("opening", "Abrindo…");
    case "downloading": {
      const { done, total, speed, stalled } = phase;
      const progress =
        done !== undefined && total ? Math.min(1, done / total) : null;
      if (stalled)
        return {
          mode: "stalled",
          title: "A conexão parece ter parado…",
          detail: "Esperando o download continuar",
          progress,
          openNow: true,
        };
      const parts: string[] = [];
      if (done !== undefined && total)
        parts.push(`${megabytes(done)} de ${megabytes(total)}`);
      if (speed) parts.push(`${megabytes(speed)}/s`);
      if (speed && done !== undefined && total) {
        const left = timeLeft((total - done) / speed);
        if (left) parts.push(`falta ${left}`);
      }
      return {
        mode: "downloading",
        title: "Baixando atualização…",
        detail: parts.join(" · "),
        progress,
        openNow: true,
      };
    }
  }
}

function view(mode: SplashView["mode"], title: string): SplashView {
  return { mode, title, detail: "", progress: null, openNow: false };
}

/** "12,3 MB" */
export function megabytes(bytes: number) {
  return `${(bytes / 1_000_000).toLocaleString("pt-BR", {
    maximumFractionDigits: bytes >= 100_000_000 ? 0 : 1,
  })} MB`;
}

/** "about 1 min" / "20 s" left */
export function timeLeft(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s`;
  return `${Math.round(seconds / 60)} min`;
}
