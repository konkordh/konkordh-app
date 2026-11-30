import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

import { WebContents, app, ipcMain } from "electron";

import {
  Game,
  SteamApp,
  clipName,
  gameKey,
  isNotGameSteamApp,
  parseAcf,
  parseGamePath,
  pickGame,
  prettifyFolder,
} from "./activityGames";
import { listAudioSessions } from "./appAudio";

/**
 * Konkord: the game being played, for the friends activity (Windows only).
 *
 * Games almost always have an audio session, so every 30 s the audio helper's
 * session list is checked for a program in a store's games folder (Steam,
 * Epic, Riot, Xbox, GOG, Ubisoft, EA, Battle.net). Only starts once the page
 * asks, and nothing goes to the network: the page decides what to share.
 */

const SCAN_MS = 30_000;
/** a game folder missing from the Steam manifests reads them again after this */
const STEAM_REREAD_MS = 5 * 60_000;
const ICON_MAX_CHARS = 12_000;

let current: Game | null = null;
let timer: ReturnType<typeof setInterval> | undefined;
let firstScan: Promise<void> | undefined;
let scanning: Promise<void> | undefined;
let failures = 0;

const subscribers = new Set<WebContents>();
const icons = new Map<string, string | null>();
const steamLibraries = new Map<
  string,
  { apps: Map<string, SteamApp>; readAt: number }
>();

async function readSteamLibrary(root: string) {
  const apps = new Map<string, SteamApp>();
  const folder = join(root, "steamapps");
  try {
    const files = (await readdir(folder)).filter((file) =>
      /^appmanifest_\d+\.acf$/i.test(file),
    );
    await Promise.all(
      files.map(async (file) => {
        try {
          const parsed = parseAcf(await readFile(join(folder, file), "utf8"));
          if (parsed) apps.set(parsed.installdir.toLowerCase(), parsed);
        } catch {
          // unreadable manifest: that game shows its folder name
        }
      }),
    );
  } catch {
    // library gone or unreadable
  }
  return apps;
}

async function steamApp(root: string, folder: string) {
  const id = root.toLowerCase();
  const wanted = folder.toLowerCase();
  let library = steamLibraries.get(id);
  if (
    !library ||
    (!library.apps.has(wanted) && Date.now() - library.readAt > STEAM_REREAD_MS)
  ) {
    library = { apps: await readSteamLibrary(root), readAt: Date.now() };
    steamLibraries.set(id, library);
  }
  return library.apps.get(wanted) ?? null;
}

async function iconFor(key: string, exe: string) {
  if (icons.has(key)) return icons.get(key) ?? undefined;
  let icon: string | null = null;
  try {
    const image = await app.getFileIcon(exe, { size: "normal" });
    const url = `data:image/png;base64,${image.toPNG().toString("base64")}`;
    if (!image.isEmpty() && url.length <= ICON_MAX_CHARS) icon = url;
  } catch {
    // no icon
  }
  icons.set(key, icon);
  return icon ?? undefined;
}

function setGame(game: Game | null) {
  if ((game?.key ?? null) === (current?.key ?? null)) return;
  current = game;
  for (const contents of subscribers) {
    if (!contents.isDestroyed()) contents.send("activity:game", game);
  }
}

async function scan() {
  const sessions = await listAudioSessions();
  if (!sessions) {
    // the helper restarts on the next ask: one failure keeps the game
    if (++failures >= 2) setGame(null);
    return;
  }
  failures = 0;

  const candidates = [];
  for (const session of sessions) {
    if (!session.exe || session.exe === process.execPath) continue;
    if (session.pid === process.pid) continue;
    const path = parseGamePath(session.exe);
    if (!path) continue;
    let name = prettifyFolder(path.folder);
    let steamAppId: number | undefined;
    if (path.store === "steam" && path.libraryRoot) {
      const steam = await steamApp(path.libraryRoot, path.folder);
      if (steam) {
        if (isNotGameSteamApp(steam.appid)) continue;
        steamAppId = steam.appid;
        name = clipName(steam.name) || name;
      }
    }
    candidates.push({
      key: gameKey(path, steamAppId),
      name,
      steamAppId,
      exe: session.exe,
      active: session.active === true,
      peak: Number(session.peak) || 0,
    });
  }

  const picked = pickGame(candidates, current?.key ?? null);
  if (!picked) return setGame(null);
  if (picked.key === current?.key) return;
  const icon = await iconFor(picked.key, picked.exe);
  setGame({
    key: picked.key,
    name: picked.name,
    ...(picked.steamAppId ? { steamAppId: picked.steamAppId } : {}),
    ...(icon ? { icon } : {}),
  });
}

function runScan() {
  scanning ??= scan()
    .catch(() => undefined)
    .finally(() => (scanning = undefined));
  return scanning;
}

/** starts checking (once), the first time a page asks */
function start() {
  if (process.platform !== "win32" || timer) return;
  firstScan = runScan();
  timer = setInterval(runScan, SCAN_MS);
}

let initialized = false;

export function initActivity() {
  if (initialized) return;
  initialized = true;

  ipcMain.handle("activity:current", async () => {
    if (process.platform !== "win32") return null;
    start();
    await firstScan;
    return current;
  });

  ipcMain.on("activity:subscribe", (event) => {
    if (process.platform !== "win32") return;
    const contents = event.sender;
    if (!subscribers.has(contents)) {
      subscribers.add(contents);
      contents.once("destroyed", () => subscribers.delete(contents));
    }
    start();
  });

  app.on("will-quit", () => clearInterval(timer));
}
