/**
 * Konkord: the pure part of the "start with Windows" entries (no Electron,
 * tested by scripts/test-startup-entries.mjs).
 *
 * The entry is a value under HKCU\...\CurrentVersion\Run written by
 * auto-launch. The Task Manager's "Startup apps" doesn't touch it: it keeps
 * its own on/off under ...\Explorer\StartupApproved\Run, a binary value whose
 * first byte is odd when turned off.
 */

export const RUN_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
export const APPROVED_KEY =
  "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run";

/** One value of `reg query <key>`: "    <name>    REG_SZ    <data>" */
function parseLine(line: string) {
  const match = /^\s{2,}(.+?)\s{2,}(REG_[A-Z_]+)\s{2,}(.*)$/.exec(line);
  return match ? { name: match[1], type: match[2], data: match[3] } : undefined;
}

/**
 * Konkord:
 * the names of the startup entries that open this install, whatever they are
 * called (the uninstaller removes them; someone else's entry is left alone)
 * @param query What `reg query <RUN_KEY>` printed
 * @param root The install folder, %LocalAppData%\Konkord
 */
export function entriesOpening(query: string, root: string) {
  const folder = root.replace(/[\\/]+$/, "").toLowerCase() + "\\";
  const names: string[] = [];
  for (const line of query.split(/\r?\n/)) {
    const value = parseLine(line);
    if (!value || !value.type.startsWith("REG_")) continue;
    const target = value.data.trim().replace(/^"/, "").toLowerCase();
    if (target.startsWith(folder)) names.push(value.name);
  }
  return names;
}

/**
 * Konkord: whether the Task Manager has this entry turned off
 * @param query What `reg query <APPROVED_KEY> /v <name>` printed
 */
export function turnedOffInTaskManager(query: string, name: string) {
  for (const line of query.split(/\r?\n/)) {
    const value = parseLine(line);
    if (!value || value.name !== name || value.type !== "REG_BINARY") continue;
    const first = Number.parseInt(value.data.trim().slice(0, 2), 16);
    return Number.isFinite(first) && first % 2 === 1;
  }
  return false;
}
