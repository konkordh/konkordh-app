import { statSync } from "node:fs";
import { resolve as resolvePath } from "node:path";

import {
  BrowserWindow,
  Notification,
  app,
  autoUpdater,
  ipcMain,
  net,
  shell,
} from "electron";

import windowIconAsset from "../../branding/icon.png?asset";
import { DOWNLOAD_PAGE, LATEST_RELEASE_API, UPDATE_URL } from "../konkord";

import { SYSTEM_FILES, newerRelease } from "./newVersion";
import { log } from "./recovery";
import { newestPackage, startSignedFeed } from "./signedFeed";
import {
  type Phase,
  type SplashView,
  describe,
  runStartupUpdate,
} from "./startupUpdate";

/**
 * Konkord: updates, Discord style. When the app opens, a small window looks
 * for a new version; one is downloaded (with its progress) and installed
 * right there, and the app opens already updated. That window stays until
 * the main one is ready behind it ("Abrindo…"). Nobody is asked: an app left
 * on an old version breaks when the server changes (like the new address on).
 * The connection dropping waits for it and tries again; no answer,
 * too many failures or "Abrir agora" open the app as it is (startupUpdate.ts).
 * While open, it checks every 10 minutes (sooner after a failure) and a
 * downloaded version installs on the next start.
 */

/** how often an open app checks */
const EVERY_MS = 10 * 60_000;
/** an open app's check failed: try again after these, then every 10 min */
const RETRY_OPEN_MS = [60_000, 2 * 60_000, 5 * 60_000];

/**
 * Squirrel's update feed works only in the installed app, and here only on
 * Windows. Konkord: the macOS app has no Apple signature, which Squirrel
 * there demands, and no feed is published for it: asking made every start
 * wait some seconds on the update window for nothing. macOS and Linux get a
 * new version by downloading it again.
 */
const supported = app.isPackaged && process.platform === "win32";

let feedSet: Promise<boolean> | undefined;
let opened = false;
let splash: BrowserWindow | undefined;
let downloaded = false;
let inCall = false;
let restartAsked = false;
/** the newest package in the last list Squirrel got (for the progress) */
let listed: { name: string; size: number } | undefined;
/** this run comes from a restart the page asked for (see listenToPage) */
const RESTARTED = "--update-restarted";

/**
 * Konkord: on Windows Squirrel reads the list through the app's own feed,
 * which checks its signature (see signedFeed.ts). false: no feed, no update
 */
function setFeed() {
  feedSet ??= (async () => {
    const base = `${UPDATE_URL}/${process.platform}/${process.arch}`;
    // Konkord: never reached (see `supported`): kept as it came, for the day
    // the macOS app is signed
    if (process.platform === "darwin") {
      autoUpdater.setFeedURL({
        url: `${base}/RELEASES.json`,
        serverType: "json",
      });
      return true;
    }
    try {
      // Electron's fetch goes through Windows' proxy and certificates
      const feed = await startSignedFeed(base, {
        fetch: (url, init) => net.fetch(url, init),
        currentVersion: app.getVersion(),
        log,
        onList: (list) => (listed = newestPackage(list)),
      });
      autoUpdater.setFeedURL({ url: feed.url });
      return true;
    } catch (error) {
      log(`update: own feed didn't start (${(error as Error).message})`);
      // tried again on the next check
      feedSet = undefined;
      return false;
    }
  })();
  return feedSet;
}

/** Ask Squirrel once the feed is in place; false when there is none */
async function check() {
  if (!(await setFeed())) return false;
  watchBusy();
  // Squirrel refuses a second run while one is going ("already running"):
  // a download left going ("Abrir agora", given up) is let finish
  if (busySince && Date.now() - busySince < BUSY_MAX_MS) {
    log("update: still downloading, no new check");
    return true;
  }
  autoUpdater.checkForUpdates();
  return true;
}

/** a download Squirrel is running since then (0: none) */
let busySince = 0;
/** a download "running" longer than this is taken as hung */
const BUSY_MAX_MS = 30 * 60_000;
let watchingBusy = false;
function watchBusy() {
  if (watchingBusy) return;
  watchingBusy = true;
  autoUpdater.on("update-available", () => (busySince = Date.now()));
  const free = () => (busySince = 0);
  autoUpdater.on("update-not-available", free);
  autoUpdater.on("update-downloaded", free);
  autoUpdater.on("error", free);
}

/**
 * How much of the new version Squirrel has: it downloads straight into
 * Konkord\packages\<name>.nupkg (next to app-x.y.z), so the file's size is
 * the progress. Unknown on macOS and before the file appears.
 */
function packageProgress() {
  if (!listed || process.platform !== "win32") return undefined;
  try {
    const file = resolvePath(
      process.execPath,
      "..",
      "..",
      "packages",
      listed.name,
    );
    const done = statSync(file).size;
    return { done: Math.min(done, listed.size), total: listed.size };
  } catch {
    return undefined;
  }
}

/**
 * Konkord: run before the main window. Resolves when the app should open;
 * never resolves when an update is being installed (the app restarts).
 * @param hidden started to the tray (with Windows): no window, check later
 */
export async function checkBeforeOpening(hidden: boolean): Promise<void> {
  // just installed: Squirrel holds its files for a moment, check later
  if (!supported || hidden || process.argv.includes("--squirrel-firstrun"))
    return;

  const shown = createSplash();
  splash = shown;
  const run = runStartupUpdate({
    updater: autoUpdater,
    check,
    isOnline: () => net.isOnline(),
    show: (phase: Phase) => showOnSplash(shown, describe(phase)),
    progress: packageProgress,
    log,
  });
  // the "Abrir agora" button (see splashHtml)
  shown.on("page-title-updated", (event, title) => {
    event.preventDefault();
    if (title === "open-now") run.openNow();
  });
  if ((await run.done) === "install") await new Promise(() => {});
}

/** The main window is on screen: the small one is done */
export function closeSplash() {
  if (splash && !splash.isDestroyed()) splash.destroy();
  splash = undefined;
}

/**
 * Konkord: closing the window only hides it in the tray, so opening it again
 * isn't a restart: an update waiting goes in right then, unless in a call
 * @returns whether the app is closing for that
 */
export function installOnOpen() {
  if (!downloaded || inCall) return false;
  log("update: installing on opening from the tray");
  autoUpdater.quitAndInstall();
  return true;
}

/** The page asks: a call going on, or a restart because this app is too old */
function listenToPage() {
  ipcMain.on("update:inCall", (_, value: unknown) => {
    inCall = value === true;
  });
  ipcMain.on("update:restart", () => {
    // Konkord: macOS and Linux have no updater, a restart would bring the
    // same version back: the page with the installers opens, once
    if (process.platform !== "win32") {
      if (restartAsked) return;
      restartAsked = true;
      log("update: no updater on this system, download page opened");
      void shell.openExternal(DOWNLOAD_PAGE);
      return;
    }
    if (downloaded) {
      autoUpdater.quitAndInstall();
      return;
    }
    // Konkord: nothing downloaded: one restart, and none from the run it opens.
    // With no update to get (server down, list refused) a page asking again
    // would keep the app restarting
    if (restartAsked || process.argv.includes(RESTARTED)) {
      log("update: restart asked again with nothing downloaded, ignored");
      return;
    }
    restartAsked = true;
    // opening checks for the update and installs it first
    app.relaunch({ args: [...process.argv.slice(1), RESTARTED] });
    app.quit();
  });
}

/**
 * Konkord: after the app is open, check every 10 minutes, and sooner after a
 * failure (no internet, server down: 1, 2, 5 minutes); a downloaded version
 * installs when the app is opened again
 */
export function keepChecking() {
  if (opened) return;
  opened = true;
  listenToPage();
  if (!supported) {
    watchReleases();
    return;
  }

  const again = () =>
    void check().catch((error: unknown) =>
      log(`update: check failed (${(error as Error).message})`),
    );

  let failures = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  autoUpdater.on("error", (error) => {
    log(`update: check failed (${error.message})`);
    if (retry || failures >= RETRY_OPEN_MS.length) return;
    retry = setTimeout(() => {
      retry = undefined;
      again();
    }, RETRY_OPEN_MS[failures++]);
  });
  // not on "update-available": a broken package would be downloaded
  // again every minute, for ever
  const answered = () => {
    failures = 0;
  };
  autoUpdater.on("update-not-available", answered);
  autoUpdater.on("update-downloaded", () => {
    answered();
    downloaded = true;
    new Notification({
      title: "Atualização do Konkordh pronta",
      body: "Ela entra na próxima vez que você abrir o Konkordh.",
      silent: true,
    }).show();
  });

  // started to the tray: this is the first check
  if (app.commandLine.hasSwitch("hidden")) again();
  setInterval(again, EVERY_MS);
}

/** how often an open macOS / Linux app looks for a newer version */
const RELEASES_EVERY_MS = 6 * 60 * 60_000;
/** kept: a notice let go of loses its click */
let releaseNotice: Notification | undefined;

/**
 * Konkord: macOS and Linux have no updater. The app says when a newer
 * version with a file for this system is out (once per version in a run),
 * and a click opens the page with the installers. Nothing was said before:
 * people stayed on old versions until the site refused them for calls.
 */
function watchReleases() {
  if (!app.isPackaged || !SYSTEM_FILES[process.platform]) return;
  let told: string | undefined;
  const look = async () => {
    try {
      const answer = await net.fetch(LATEST_RELEASE_API, {
        headers: { Accept: "application/vnd.github+json" },
      });
      if (!answer.ok) return;
      const version = newerRelease(
        await answer.json(),
        app.getVersion(),
        process.platform,
      );
      if (!version || version === told) return;
      told = version;
      log(
        `update: version ${version} is out (this one is ${app.getVersion()})`,
      );
      if (!Notification.isSupported()) return;
      releaseNotice = new Notification({
        title: `Konkordh ${version} disponível`,
        body: "Clique para abrir a página de download. É só instalar por cima.",
        silent: true,
      });
      releaseNotice.on("click", () => void shell.openExternal(DOWNLOAD_PAGE));
      releaseNotice.show();
    } catch (error) {
      log(
        `update: couldn't look for a newer version (${(error as Error).message})`,
      );
    }
  };
  setTimeout(() => void look(), 60_000);
  setInterval(() => void look(), RELEASES_EVERY_MS);
}

/** the small window shown while opening, in the app's dark look */
function createSplash() {
  const splash = new BrowserWindow({
    width: 360,
    height: 316,
    frame: false,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: false,
    center: true,
    show: false,
    title: "Konkordh",
    backgroundColor: "#0b0d10",
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  splash.once("ready-to-show", () => splash.show());
  // the state may change before the page has loaded: shown once it has
  splash.webContents.on("did-finish-load", () => {
    const last = lastView.get(splash);
    if (last) showOnSplash(splash, last);
  });
  void splash.loadURL(
    `data:text/html;charset=utf-8,${encodeURIComponent(splashHtml())}`,
  );
  return splash;
}

const lastView = new WeakMap<BrowserWindow, SplashView>();

function showOnSplash(splash: BrowserWindow, view: SplashView) {
  if (splash.isDestroyed()) return;
  lastView.set(splash, view);
  void splash.webContents
    .executeJavaScript(`window.render?.(${JSON.stringify(view)})`)
    .catch(() => {});
}

export function splashHtml() {
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Konkordh</title>
<style>
  :root { --violet: #8b5cf6; --amber: #f59e0b; --muted: #9a9aa6; }
  html, body { margin: 0; height: 100%; overflow: hidden; }
  body {
    display: flex; flex-direction: column; align-items: center;
    justify-content: center;
    background: radial-gradient(120% 90% at 50% 30%, #1a1430 0%, #0b0d10 62%);
    color: #ececf1;
    font: 600 13px "Segoe UI", system-ui, sans-serif;
    border: 1px solid rgba(255, 255, 255, 0.08); box-sizing: border-box;
    /* as tall as the bar + button under the text: the icon and text sit in
       the middle, whether those show or not */
    padding-top: 56px;
    -webkit-app-region: drag; user-select: none; cursor: default;
  }
  .stage { position: relative; width: 120px; height: 104px; display: grid; place-items: center; }
  .glow {
    position: absolute; top: 0; width: 92px; height: 92px; border-radius: 50%;
    background: radial-gradient(circle, rgba(139, 92, 246, 0.55), transparent 68%);
    filter: blur(8px); animation: glow 2.4s ease-in-out infinite;
  }
  .ring {
    position: absolute; top: 5px; width: 82px; height: 82px; border-radius: 50%;
    border: 3px solid transparent; border-top-color: var(--violet); border-right-color: rgba(139, 92, 246, 0.35);
    opacity: 0; transition: opacity .3s;
  }
  .logo { position: relative; top: -6px; animation: bob 1.5s cubic-bezier(.45, 0, .55, 1) infinite; }
  .logo img { display: block; width: 68px; height: 68px; border-radius: 18px; transition: filter .4s; }
  .shadow {
    position: absolute; bottom: 2px; width: 46px; height: 8px; border-radius: 50%;
    background: rgba(0, 0, 0, 0.55); filter: blur(3px);
    animation: shadow 1.5s cubic-bezier(.45, 0, .55, 1) infinite;
  }
  .name { margin-top: 4px; font-size: 17px; font-weight: 700; letter-spacing: .2px; }
  .title { margin-top: 10px; color: #d4d4dc; font-weight: 600; }
  .detail { margin-top: 4px; min-height: 16px; color: var(--muted); font: 500 12px "Segoe UI", system-ui, sans-serif; font-variant-numeric: tabular-nums; }
  .bar {
    position: relative; overflow: hidden; margin-top: 10px; width: 230px; height: 6px;
    border-radius: 3px; background: rgba(255, 255, 255, 0.08);
    opacity: 0; transition: opacity .3s;
  }
  .fill {
    position: absolute; inset: 0 auto 0 0; width: 0; border-radius: 3px;
    background: linear-gradient(90deg, #7c3aed, #a78bfa); transition: width .4s ease-out;
  }
  .bar.loose .fill { width: 35%; animation: slide 1.3s ease-in-out infinite; }
  button {
    -webkit-app-region: no-drag; margin-top: 12px; padding: 5px 14px;
    border: 1px solid rgba(255, 255, 255, 0.14); border-radius: 8px;
    background: rgba(255, 255, 255, 0.05); color: #d4d4dc;
    font: 600 12px "Segoe UI", system-ui, sans-serif; cursor: pointer;
    opacity: 0; pointer-events: none; transition: opacity .3s, background .15s ease-out;
  }
  button:hover { background: rgba(255, 255, 255, 0.12); }
  body.can-open button { opacity: 1; pointer-events: auto; }
  body.has-bar .bar { opacity: 1; }

  /* downloading: a quicker hop */
  body.downloading .logo, body.downloading .shadow { animation-duration: 1s; }
  /* installing: still, a ring turning around it */
  body.installing .logo, body.installing .shadow { animation: pulse 1.2s ease-in-out infinite; }
  body.installing .ring { opacity: 1; animation: spin .9s linear infinite; }
  /* no internet / failed: grey, rocking slowly, no glow */
  body.offline .logo, body.retrying .logo, body.stalled .logo { animation: sway 2.6s ease-in-out infinite; }
  body.offline .shadow, body.retrying .shadow, body.stalled .shadow { animation: none; }
  body.offline .logo img, body.retrying .logo img { filter: grayscale(.85) brightness(.8); }
  body.offline .glow, body.retrying .glow { opacity: 0; animation: none; }
  body.stalled .fill { background: linear-gradient(90deg, #b45309, var(--amber)); }
  body.offline .title, body.retrying .title, body.stalled .title { color: #fbbf24; }
  body.opening .logo, body.opening .shadow { animation-duration: .8s; }

  @keyframes bob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-9px); } }
  @keyframes shadow { 0%, 100% { transform: scaleX(1); opacity: .9; } 50% { transform: scaleX(.7); opacity: .45; } }
  @keyframes glow { 0%, 100% { opacity: .55; transform: scale(.92); } 50% { opacity: 1; transform: scale(1.06); } }
  @keyframes pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(.94); } }
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes sway { 0%, 100% { transform: rotate(-5deg); } 50% { transform: rotate(5deg); } }
  @keyframes slide { 0% { left: -35%; } 100% { left: 100%; } }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { animation: none !important; transition: none !important; }
  }
</style></head>
<body class="checking">
  <div class="stage">
    <div class="glow"></div>
    <div class="ring"></div>
    <div class="logo"><img src="${windowIconAsset}" alt=""></div>
    <div class="shadow"></div>
  </div>
  <div class="name">Konkordh</div>
  <div class="title" id="title">Procurando atualização…</div>
  <div class="detail" id="detail"></div>
  <div class="bar" id="bar"><div class="fill" id="fill"></div></div>
  <button id="open" type="button" title="Abre a versão que já está instalada. A nova termina de baixar e entra na próxima vez que você abrir o Konkordh.">Abrir sem esperar</button>
<script>
  // the main process calls render(view) on every change (see showOnSplash)
  window.render = (view) => {
    const body = document.body;
    body.className = view.mode;
    const bar = view.mode === "downloading" || view.mode === "stalled" || view.mode === "installing";
    body.classList.toggle("has-bar", bar);
    body.classList.toggle("can-open", view.openNow);
    document.getElementById("title").textContent = view.title;
    document.getElementById("detail").textContent = view.detail;
    const loose = view.progress === null || view.mode === "installing";
    document.getElementById("bar").classList.toggle("loose", loose);
    document.getElementById("fill").style.width = loose ? "" : (view.progress * 100).toFixed(1) + "%";
  };
  // the main process hears the title (no Node in this window)
  document.getElementById("open").addEventListener("click", () => {
    document.getElementById("open").disabled = true;
    document.title = "open-now";
  });
</script>
</body></html>`;
}
