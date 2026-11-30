import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Konkord: how much the compiled form of the site's code may take on disk
 * before the app throws it away (see cacheCleanup.ts). A fresh one is around
 * 20 MB; measured after four weeks: 219 MB, 184 of them copies of the
 * same voice filter module that nothing points at any more.
 */
export const CODE_CACHE_LIMIT = 150 * 1024 * 1024;

/**
 * Bytes of every file under a folder
 * @returns 0 for a folder that isn't there; files that can't be read count 0
 */
export function folderBytes(dir: string): number {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }

  let total = 0;
  for (const entry of entries) {
    const full = join(dir, entry.name);
    try {
      // links aren't followed: they are neither a folder nor a file here
      if (entry.isDirectory()) total += folderBytes(full);
      else if (entry.isFile()) total += statSync(full).size;
    } catch {
      // removed meanwhile, or locked
    }
  }
  return total;
}

/** Whether the compiled code takes more than it is allowed to */
export function overLimit(bytes: number, limit = CODE_CACHE_LIMIT) {
  return bytes > limit;
}
