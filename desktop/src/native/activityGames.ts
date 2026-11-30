/**
 * Konkord: the pure part of the game detection (no Electron, no files), so it
 * can be tested with plain Node.
 *
 * A game is a program playing audio from a store's games folder.
 */

export type Game = {
  key: string;
  name: string;
  steamAppId?: number;
  icon?: string;
};

export type GamePath = {
  store:
    | "steam"
    | "epic"
    | "riot"
    | "xbox"
    | "gog"
    | "ubisoft"
    | "ea"
    | "battlenet";
  /** the game's folder, as on disk */
  folder: string;
  /** Steam only: the library root (the part before \steamapps\) */
  libraryRoot?: string;
};

export type SteamApp = { appid: number; name: string; installdir: string };

/**
 * The folder right after these (lowercase, backslashes) is the game's
 */
const STORE_FOLDERS: [string, GamePath["store"]][] = [
  ["\\steamapps\\common\\", "steam"],
  ["\\epic games\\", "epic"],
  ["\\riot games\\", "riot"],
  ["\\xboxgames\\", "xbox"],
  ["\\gog galaxy\\games\\", "gog"],
  ["\\gog games\\", "gog"],
  ["\\ubisoft game launcher\\games\\", "ubisoft"],
  ["\\ea games\\", "ea"],
];

/**
 * Folders inside the stores' games folders that are not games
 */
const NOT_GAME_FOLDERS = new Set([
  "steamworks shared",
  "steam controller configs",
  "steamvr",
  "launcher",
  "epic online services",
  "directxredist",
  "riot client",
]);

/**
 * Steam tools that keep playing audio all the time (not games)
 */
const NOT_GAME_STEAM_APPS = new Set([
  431960, // Wallpaper Engine
  629520, // Soundpad
]);

/**
 * Launchers, helpers, crash reporters, anti-cheat and overlays (exe name)
 */
const NOT_GAME_EXE =
  /crash|report|anti-?cheat|battleye|^be(service|launcher)|overlay|webhelper|cefprocess|cefsharp|^unins|setup|install|redist|launcher|updater|^steam(service)?$|^epic(gameslauncher|onlineservices\w*)$|^eos(overlay|helper)|^riotclient|^ubisoft(connect|gamelauncher\w*)$|^upc$|^uplay|^ea(desktop|backgroundservice|app)$|^origin$|^galaxyclient|^gog ?galaxy|^battle\.net|^agent$|^vgc$|^vgtray|^xboxpcapp|^gamebar/;

function exeName(exe: string) {
  const file = exe.slice(exe.lastIndexOf("\\") + 1).toLowerCase();
  return file.endsWith(".exe") ? file.slice(0, -4) : file;
}

/**
 * Store and game folder of an exe path, or null (not a game)
 */
export function parseGamePath(exe: string | null | undefined): GamePath | null {
  if (!exe) return null;
  const path = exe.replace(/\//g, "\\");
  if (NOT_GAME_EXE.test(exeName(path))) return null;
  const lower = path.toLowerCase();

  for (const [marker, store] of STORE_FOLDERS) {
    const at = lower.indexOf(marker);
    if (at < 0) continue;
    const start = at + marker.length;
    const end = path.indexOf("\\", start);
    // the exe itself sits right in the games folder: not a game folder
    if (end <= start) return null;
    const folder = path.slice(start, end);
    if (NOT_GAME_FOLDERS.has(folder.toLowerCase())) return null;
    return store === "steam"
      ? {
          store,
          folder,
          libraryRoot: path.slice(0, lower.indexOf("\\steamapps\\")),
        }
      : { store, folder };
  }

  // Battle.net installs anywhere, but its games run from _retail_ / _classic_
  const battle = /\\([^\\]+)\\_(retail|classic|classic_era|ptr|beta)_\\/i.exec(
    path,
  );
  if (battle && !NOT_GAME_FOLDERS.has(battle[1].toLowerCase())) {
    return { store: "battlenet", folder: battle[1] };
  }
  return null;
}

function unquote(value: string) {
  return value.replace(/\\(.)/g, "$1");
}

/**
 * appid, name and installdir of a Steam appmanifest_*.acf
 */
export function parseAcf(text: string): SteamApp | null {
  // the AppState keys come before any nested block, the first match is theirs
  const read = (key: string) =>
    new RegExp(`"${key}"\\s+"((?:[^"\\\\]|\\\\.)*)"`, "i").exec(text)?.[1];
  const appid = Number(read("appid"));
  const name = read("name");
  const installdir = read("installdir");
  if (!Number.isInteger(appid) || appid <= 0 || !name || !installdir) {
    return null;
  }
  return { appid, name: unquote(name), installdir: unquote(installdir) };
}

export function isNotGameSteamApp(appid: number) {
  return NOT_GAME_STEAM_APPS.has(appid);
}

/**
 * Folder name as a title: underscores to spaces, "RocketLeague" to
 * "Rocket League" (only when it has no spaces)
 */
export function prettifyFolder(folder: string) {
  let name = folder.replace(/_+/g, " ").replace(/\s+/g, " ").trim();
  if (!name.includes(" ")) name = name.replace(/([a-z])([A-Z])/g, "$1 $2");
  return clipName(name) || clipName(folder);
}

/** the gateway refuses longer game names */
export const NAME_MAX = 80;

/**
 * Trimmed and at most NAME_MAX UTF-16 units, never ending in half of a
 * surrogate pair (an emoji or a rare character cut in two)
 */
export function clipName(name: string) {
  let clipped = name.trim().slice(0, NAME_MAX);
  const last = clipped.charCodeAt(clipped.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) clipped = clipped.slice(0, -1);
  return clipped.trim();
}

/**
 * "steam:<appid>", or "<store>:<folder>" with [a-z0-9._-], max 64 characters
 */
export function gameKey(game: GamePath, steamAppId?: number) {
  if (steamAppId) return `steam:${steamAppId}`;
  const prefix = `${game.store}:`;
  let folder = game.folder
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!folder) {
    // nothing latin left (a name in another script): a short hash instead
    let hash = 5381;
    for (const char of game.folder) {
      hash = ((hash * 33) ^ char.codePointAt(0)) >>> 0;
    }
    folder = hash.toString(36);
  }
  return (prefix + folder).slice(0, 64);
}

/**
 * Of several running games: the current one while it still runs, otherwise the
 * loudest (sound playing, then an active session, then any)
 */
export function pickGame<
  T extends { key: string; active: boolean; peak: number },
>(candidates: T[], currentKey: string | null): T | null {
  if (!candidates.length) return null;
  const current = candidates.find((game) => game.key === currentKey);
  if (current) return current;
  const score = (game: T) => (game.peak > 0 ? 2 : 0) + (game.active ? 1 : 0);
  return candidates.reduce((best, game) =>
    score(game) > score(best) ? game : best,
  );
}
