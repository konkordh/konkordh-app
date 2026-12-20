import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { app, shell } from "electron";

import { APPROVED_KEY, entriesOpening, RUN_KEY } from "./startupEntries";

/**
 * Konkord: Windows installer events, in place of electron-squirrel-startup.
 * That package recreated the desktop shortcut on every update, so one the user
 * deleted came back each time a new version installed. The installer creates
 * it once; an update only refreshes a shortcut that is still there. It has to
 * refresh, not leave it alone: the shortcut's "Start in" folder is app-<version>,
 * which Squirrel cleans up on later updates.
 */

/** Squirrel names it after ProductName (win32metadata in forge.config.ts) */
const NAME = "Konkordh";
const DESKTOP_SHORTCUT = `${NAME}.lnk`;
/**
 * Konkord: shortcuts and the "Installed apps" name from before 0.3.8, when
 * Windows showed "Konkord": replaced by the new ones on the update
 */
const OLD_NAME = "Konkord";
/**
 * Konkord: who the app says it is to Windows (notifications, taskbar). The
 * shortcuts Squirrel makes say "com.squirrel.Konkord.konkord-desktop"; with
 * two identities the Start menu listed "Konkordh" twice: Electron
 * makes a shortcut of its own, with this identity, whenever a notification
 * shows. Squirrel's shortcuts are given this one too (alignShortcuts), and
 * Windows then lists a single app. The app keeps the identity it always had,
 * so notification settings and taskbar pins stay as they are
 */
export const APP_ID = "chat.konkord.notifications";

/** Our own install (%LocalAppData%\Konkord), the folder above app-<version> */
function installRoot() {
  return path.resolve(path.dirname(process.execPath), "..");
}

/**
 * Konkord: whether this is the installed app (Squirrel's Update.exe beside
 * it), not a copy run from a build folder
 */
export function isInstalled() {
  return (
    process.platform === "win32" &&
    exists(path.join(installRoot(), "Update.exe"))
  );
}

function startMenuPrograms() {
  return path.join(
    app.getPath("appData"),
    "Microsoft",
    "Windows",
    "Start Menu",
    "Programs",
  );
}

function exists(file: string) {
  try {
    return fs.existsSync(file);
  } catch {
    return false;
  }
}

/** The old shortcuts that open this install, nothing else of that name */
function oldShortcuts() {
  const places = [
    path.join(app.getPath("desktop"), `${OLD_NAME}.lnk`),
    path.join(startMenuPrograms(), `${OLD_NAME}.lnk`),
    path.join(startMenuPrograms(), OLD_NAME, `${OLD_NAME}.lnk`),
  ];
  return places.filter((file) => exists(file) && opensThisInstall(file));
}

function opensThisInstall(file: string) {
  try {
    return shell
      .readShortcutLink(file)
      .target.toLowerCase()
      .startsWith(installRoot().toLowerCase());
  } catch {
    return false;
  }
}

function hasDesktopShortcut() {
  const desktop = app.getPath("desktop");
  return (
    exists(path.join(desktop, DESKTOP_SHORTCUT)) ||
    oldShortcuts().some((file) => path.dirname(file) === desktop)
  );
}

/**
 * Konkord: the old "Konkord" shortcuts go, only where a new one now stands
 * (a failed update never leaves the app without any), and the old Start menu
 * folder if empty. Run when the app opens (installed only), not on the
 * installer's event: there the app quits before Update.exe finishes, and the
 * cleanup that waited for it never ran (they were all still there on).
 * "Installed apps" needs nothing: Squirrel writes the new name on each update.
 */
export function removeOldShortcuts() {
  if (!isInstalled()) return;
  const desktop = app.getPath("desktop");
  const programs = startMenuPrograms();
  const newOnes = [
    path.join(desktop, DESKTOP_SHORTCUT),
    path.join(programs, NAME, `${NAME}.lnk`),
    path.join(programs, `${NAME}.lnk`),
  ];
  const anyNew = (dir: string) =>
    newOnes.some((file) => file.startsWith(dir) && exists(file));
  for (const file of oldShortcuts()) {
    const onDesktop = path.dirname(file) === desktop;
    if (!(onDesktop ? exists(newOnes[0]) : anyNew(programs))) continue;
    try {
      fs.unlinkSync(file);
    } catch {
      // left as it was
    }
  }
  // two "Konkordh" in the Start menu: the one outside the folder is a leftover
  // (Squirrel keeps its own inside Programs\Konkordh)
  const loose = path.join(programs, `${NAME}.lnk`);
  if (
    exists(path.join(programs, NAME, `${NAME}.lnk`)) &&
    exists(loose) &&
    opensThisInstall(loose)
  ) {
    try {
      fs.unlinkSync(loose);
    } catch {
      // left as it was
    }
  }
  try {
    fs.rmdirSync(path.join(programs, OLD_NAME)); // only when empty
  } catch {
    // not empty or not there
  }
  alignShortcuts([
    path.join(desktop, DESKTOP_SHORTCUT),
    path.join(programs, NAME, `${NAME}.lnk`),
  ]);
}

/**
 * Konkord: Squirrel's shortcuts take the app's identity (see APP_ID). Done
 * when the app opens: every update has Squirrel write its own again
 * @param files The shortcuts to look at; one that isn't there, isn't ours or
 * is already right is left alone
 * @returns how many were changed
 */
export function alignShortcuts(files: string[], id = APP_ID) {
  let changed = 0;
  for (const file of files) {
    try {
      if (!exists(file)) continue;
      const link = shell.readShortcutLink(file);
      if (link.appUserModelId === id) continue;
      if (shell.writeShortcutLink(file, "update", { appUserModelId: id }))
        changed++;
    } catch {
      // left as it was
    }
  }
  return changed;
}

/**
 * Konkord:
 * the "start with Windows" entry was never removed on uninstall. Synchronous:
 * the app quits right after the uninstall event
 */
function removeStartupEntries() {
  try {
    const query = spawnSync("reg", ["query", RUN_KEY], {
      encoding: "utf8",
      windowsHide: true,
    });
    if (query.status !== 0) return;
    for (const name of entriesOpening(String(query.stdout), installRoot())) {
      for (const key of [RUN_KEY, APPROVED_KEY])
        spawnSync("reg", ["delete", key, "/v", name, "/f"], {
          windowsHide: true,
        });
    }
  } catch {
    // left as it was
  }
}

function runUpdateExe(args: string[]) {
  const updateExe = path.join(installRoot(), "Update.exe");
  spawn(updateExe, args, { detached: true })
    .on("close", () => app.quit())
    .on("error", () => app.quit());
}

/**
 * @returns whether Squirrel started the app for an event: it must quit, not open
 */
export function handleSquirrelEvent() {
  if (process.platform !== "win32") return false;

  const shortcut = path.basename(process.execPath);
  switch (process.argv[1]) {
    case "--squirrel-install":
      // no locations: Squirrel's default, desktop and start menu
      runUpdateExe([`--createShortcut=${shortcut}`]);
      return true;
    case "--squirrel-updated":
      runUpdateExe([
        `--createShortcut=${shortcut}`,
        `--shortcut-locations=${hasDesktopShortcut() ? "StartMenu,Desktop" : "StartMenu"}`,
      ]);
      return true;
    case "--squirrel-uninstall":
      // an install that never got the new names
      for (const file of oldShortcuts()) {
        try {
          fs.unlinkSync(file);
        } catch {
          // left as it was
        }
      }
      // the shortcut Electron made for the notifications (see APP_ID)
      try {
        const loose = path.join(startMenuPrograms(), `${NAME}.lnk`);
        if (exists(loose) && opensThisInstall(loose)) fs.unlinkSync(loose);
      } catch {
        // left as it was
      }
      removeStartupEntries();
      runUpdateExe([`--removeShortcut=${shortcut}`]);
      return true;
    case "--squirrel-obsolete":
      return true;
    default:
      return false;
  }
}
