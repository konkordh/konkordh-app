/**
 * Konkord: the icon by the clock stays where the person put it.
 *
 * Windows remembers "always show this icon" per program path
 * (HKCU\Control Panel\NotifyIconSettings, one entry per path, IsPromoted),
 * and every update installs into a new folder (app-<version>): to Windows the
 * updated app is another program, and its icon went back to the hidden ones.
 * The choice made for the version before is carried to the new one.
 *
 * Pure part (no Electron, no registry); tests: scripts/test-tray-pin.mjs
 */

export type IconEntry = {
  /** The entry's key name (a number Windows makes up) */
  id: string;
  path?: string | null;
  /** 1 shown, 0 hidden; absent while the person never chose */
  promoted?: number | null;
};

export type PinDecision =
  | { action: "none" }
  /** Windows hasn't listed this version's icon yet: look again */
  | { action: "wait" }
  | { action: "pin"; id: string };

/** `…\app-1.2.3\name.exe` (how Squirrel installs) taken apart */
export function parseInstall(exe: string | null | undefined) {
  const match = /^(.*)\\app-(\d+(?:\.\d+)*)\\([^\\]+)$/i.exec(exe ?? "");
  if (!match) return undefined;
  return {
    root: match[1].toLowerCase(),
    version: match[2],
    name: match[3].toLowerCase(),
  };
}

export function compareVersions(a: string, b: string) {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff) return diff;
  }
  return 0;
}

/**
 * What to do for the icon of the app running from `exe`, given what Windows
 * has listed. Only a choice the person made is carried, and never over one
 * they made for this version.
 */
export function pinDecision(exe: string, entries: IconEntry[]): PinDecision {
  const install = parseInstall(exe);
  if (!install) return { action: "none" };

  // the latest version before this one the person chose something for
  const before = entries
    .map((entry) => ({ entry, at: parseInstall(entry.path) }))
    .filter(
      ({ entry, at }) =>
        at &&
        at.root === install.root &&
        at.name === install.name &&
        typeof entry.promoted === "number" &&
        compareVersions(at.version, install.version) < 0,
    )
    .sort((a, b) => compareVersions(b.at!.version, a.at!.version))[0];
  if (before?.entry.promoted !== 1) return { action: "none" };

  const own = entries.find(
    (entry) => entry.path?.toLowerCase() === exe.toLowerCase(),
  );
  if (!own) return { action: "wait" };
  if (typeof own.promoted === "number") return { action: "none" };
  return { action: "pin", id: own.id };
}
