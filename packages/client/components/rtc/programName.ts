/**
 * Konkord: the
 * name a program's sound gets in a stream (the viewers' "Som da transmissão"
 * list). Windows only gives the process name ("cs2", "javaw",
 * "VALORANT-Win64-Shipping"), so, best first:
 *
 * 1. the game the desktop app found running (Steam's own name), when the
 *    program is that game;
 * 2. a game's folder in a store's library ("...\steamapps\common\Hades\...");
 * 3. a known program ("javaw" is Minecraft, "msedge" is Edge);
 * 4. the process name, without "-Win64-Shipping" and the like.
 */

/** the folder right after these (lowercase, backslashes) is the game's */
const STORE_FOLDERS = [
  "\\steamapps\\common\\",
  "\\epic games\\",
  "\\riot games\\",
  "\\xboxgames\\",
  "\\gog galaxy\\games\\",
  "\\gog games\\",
  "\\ubisoft game launcher\\games\\",
  "\\ea games\\",
];

/** folders of the stores' libraries that are not games */
const NOT_GAME_FOLDERS = new Set([
  "steamworks shared",
  "steam controller configs",
  "steamvr",
  "launcher",
  "epic online services",
  "directxredist",
  "riot client",
]);

/** launchers, helpers and overlays inside the libraries (exe name) */
const NOT_GAME_EXE =
  /crash|report|anti-?cheat|overlay|webhelper|cefprocess|^unins|setup|install|redist|launcher|updater|^riotclient/;

/** process name (lowercase, no .exe) -> how people call it */
const KNOWN: Record<string, string> = {
  chrome: "Chrome",
  msedge: "Edge",
  msedgewebview2: "Edge WebView",
  firefox: "Firefox",
  opera: "Opera",
  opera_gx: "Opera GX",
  brave: "Brave",
  vivaldi: "Vivaldi",
  arc: "Arc",
  spotify: "Spotify",
  vlc: "VLC",
  steam: "Steam",
  steamwebhelper: "Steam",
  discord: "Discord",
  discordptb: "Discord",
  discordcanary: "Discord",
  obs64: "OBS",
  wmplayer: "Windows Media Player",
  "microsoft.media.player": "Media Player",
  applemusic: "Apple Music",
  itunes: "iTunes",
  potplayermini64: "PotPlayer",
  potplayermini: "PotPlayer",
  mpc_hc64: "MPC-HC",
  "mpc-hc64": "MPC-HC",
  mpv: "mpv",
  deezer: "Deezer",
  tidal: "TIDAL",
  whatsapp: "WhatsApp",
  telegram: "Telegram",
  zoom: "Zoom",
  "ms-teams": "Teams",
  teams: "Teams",
  code: "VS Code",
  javaw: "Minecraft",
  minecraft: "Minecraft",
  "minecraft.windows": "Minecraft",
  robloxplayerbeta: "Roblox",
  "league of legends": "League of Legends",
  leagueclientux: "League of Legends",
  "valorant-win64-shipping": "VALORANT",
  cs2: "Counter-Strike 2",
  csgo: "Counter-Strike: Global Offensive",
  dota2: "Dota 2",
  gta5: "Grand Theft Auto V",
  gta5_enhanced: "Grand Theft Auto V",
  rdr2: "Red Dead Redemption 2",
  fortniteclient: "Fortnite",
  "fortniteclient-win64-shipping": "Fortnite",
  r5apex: "Apex Legends",
  r5apex_dx12: "Apex Legends",
  overwatch: "Overwatch 2",
  rocketleague: "Rocket League",
  "rainbowsix": "Rainbow Six Siege",
  rainbowsix_vulkan: "Rainbow Six Siege",
  eldenring: "Elden Ring",
  "factorysgame-win64-shipping": "Satisfactory",
  "factorygame-win64-shipping": "Satisfactory",
  terraria: "Terraria",
  stardew: "Stardew Valley",
  "stardew valley": "Stardew Valley",
  amongus: "Among Us",
  "among us": "Among Us",
  "deadbydaylight-win64-shipping": "Dead by Daylight",
  "pubg-win64-shipping": "PUBG",
  tslgame: "PUBG",
  "wuthering waves": "Wuthering Waves",
  genshinimpact: "Genshin Impact",
  yuanshen: "Genshin Impact",
  starrail: "Honkai: Star Rail",
  wow: "World of Warcraft",
  hearthstone: "Hearthstone",
  "diablo iv": "Diablo IV",
  cod: "Call of Duty",
  "brawlhalla": "Brawlhalla",
  wakfu: "Wakfu",
  dofus: "Dofus",
};

function exeName(exe: string) {
  const file = exe.slice(exe.lastIndexOf("\\") + 1).toLowerCase();
  return file.endsWith(".exe") ? file.slice(0, -4) : file;
}

/**
 * The game's folder in a store's library, or undefined (not a game there)
 */
export function gameFolder(exe: string | null | undefined) {
  if (!exe) return undefined;
  const path = exe.replace(/\//g, "\\");
  if (NOT_GAME_EXE.test(exeName(path))) return undefined;
  const lower = path.toLowerCase();
  for (const marker of STORE_FOLDERS) {
    const at = lower.indexOf(marker);
    if (at < 0) continue;
    const start = at + marker.length;
    const end = path.indexOf("\\", start);
    if (end <= start) return undefined;
    const folder = path.slice(start, end);
    return NOT_GAME_FOLDERS.has(folder.toLowerCase()) ? undefined : folder;
  }
  // Battle.net games run from _retail_ / _classic_ wherever installed
  const battle = /\\([^\\]+)\\_(retail|classic|classic_era|ptr|beta)_\\/i.exec(
    path,
  );
  return battle && !NOT_GAME_FOLDERS.has(battle[1].toLowerCase())
    ? battle[1]
    : undefined;
}

/** "VALORANT-Win64-Shipping" -> "VALORANT", "game_x64" -> "Game" */
function tidy(name: string) {
  const bare =
    name
      .replace(/\.exe$/i, "")
      .replace(/[-_ ]?(win64|win32|x64|x86|dx11|dx12|vulkan)([-_ ]?shipping)?$/i, "")
      .replace(/[-_ ]?shipping$/i, "")
      .replace(/[-_ ]?(64|32)$/i, "")
      .trim() || name;
  // a name all in lowercase gets a capital first letter (keeps "VALORANT")
  return bare === bare.toLowerCase()
    ? bare.charAt(0).toUpperCase() + bare.slice(1)
    : bare;
}

/** letters and digits only, lowercase: "Rocket League" ~ "RocketLeague" */
const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Whether the running game is the one in this library folder: the store's
 * name and the folder look alike ("Hades II" / "Hades II", "Rocket League" /
 * "rocketleague"). The desktop app doesn't say the running game's path, and
 * it may be a game open without sound while another one plays
 */
function sameGame(folder: string, name: string) {
  const a = squash(folder);
  const b = squash(name);
  if (a.length < 3 || b.length < 3) return false;
  return a.includes(b) || b.includes(a) || a.slice(0, 6) === b.slice(0, 6);
}

/**
 * The name of a program playing sound
 * @param session what Windows gives: process name and exe path
 * @param game the game the desktop app found running, if any
 */
export function programName(
  session: { name?: string | null; exe?: string | null },
  game?: { name: string } | null,
) {
  const process = (session.name ?? "").trim();
  const folder = gameFolder(session.exe);
  let label: string;
  if (folder && game?.name && sameGame(folder, game.name)) label = game.name;
  else if (KNOWN[process.toLowerCase()]) label = KNOWN[process.toLowerCase()];
  else if (folder) label = folder;
  else if (process) label = tidy(process);
  else label = "Programa";
  return label.slice(0, 40);
}

const BROWSERS = new Set(["chrome", "edge", "edge webview", "firefox", "opera", "opera gx", "brave", "vivaldi", "arc"]);
const MUSIC = new Set(["spotify", "deezer", "tidal", "apple music", "itunes"]);
const VIDEO = new Set(["vlc", "windows media player", "media player", "potplayer", "mpc-hc", "mpv", "obs"]);
const CHAT = new Set(["discord", "whatsapp", "telegram", "zoom", "teams"]);

/**
 * A symbol for a program by its name, for the viewers' list (a game has its
 * picture when the streamer's activity is known; see StreamMixer)
 */
export function programSymbol(label: string) {
  const key = label.toLowerCase().replace(/ \d+$/, "");
  if (BROWSERS.has(key)) return "language";
  if (MUSIC.has(key)) return "music_note";
  if (VIDEO.has(key)) return "movie";
  if (CHAT.has(key)) return "forum";
  if (key === "som do pc") return "computer";
  return undefined;
}

/** famous games on Steam by the name programName gives them -> app id */
const STEAM_IDS: Record<string, number> = {
  "counter-strike 2": 730,
  "dota 2": 570,
  "grand theft auto v": 271590,
  "red dead redemption 2": 1174180,
  "apex legends": 1172470,
  "rocket league": 252950,
  "elden ring": 1245620,
  terraria: 105600,
  "stardew valley": 413150,
  "among us": 945360,
  "dead by daylight": 381210,
  pubg: 578080,
  satisfactory: 526870,
  brawlhalla: 291550,
  "rainbow six siege": 359550,
  "overwatch 2": 2357570,
  "hades ii": 1145350,
  hades: 1145360,
  brotato: 1942280,
};

/**
 * A famous game's picture (Steam's small capsule), for the viewers' list
 * when the streamer's activity isn't known to them
 */
export function programPicture(label: string) {
  const id = STEAM_IDS[label.toLowerCase().replace(/ \d+$/, "")];
  return id
    ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/capsule_sm_120.jpg`
    : undefined;
}
