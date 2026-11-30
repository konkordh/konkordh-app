import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { app, session } from "electron";

import { OLD_KONKORD_ORIGINS } from "../konkord";

import { folderBytes, overLimit } from "./cacheSize";
import { log } from "./recovery";

/**
 * Konkord: what the app leaves on disk and never needs again.
 *
 * Compiled code: Chromium keeps the compiled form of the site's code so the
 * next start is faster. The voice filter (WebAssembly) is saved again and
 * again, each time as a new file, and the old file stays: 88 files in four
 * weeks, 184 MB, many of them the very same code a few hundred bytes apart
 * (nothing points at the old ones; Chromium only drops them when the whole
 * cache reaches its ceiling, 480 MB plus 320 MB for the rest). Past a limit
 * the app clears it all: the next start compiles again, once.
 *
 * Old address: the copy of the site for use without a connection that the
 * address used before app.konkordh.com left behind (25 MB). Cleared once per
 * person on this computer (a file in the app's folder says it was done). Its
 * sign-in and preferences stay: small, and the only copy for someone who
 * never signed in at the new address.
 */
const OLD_SITE_MARK = "old-site-cleared";

const megabytes = (bytes: number) => Math.round(bytes / (1024 * 1024));

async function clearCompiledCode() {
  const dir = join(
    session.defaultSession.storagePath ?? app.getPath("userData"),
    "Code Cache",
  );
  const bytes = folderBytes(dir);
  if (!overLimit(bytes)) return;
  await session.defaultSession.clearCodeCaches({});
  // what is left says whether it worked: files the cache doesn't know about
  // would stay, and the app would clear again at every start
  log(
    `caches: compiled code took ${megabytes(bytes)} MB, cleared (${megabytes(folderBytes(dir))} MB left)`,
  );
}

async function clearOldSite(current: string) {
  const mark = join(app.getPath("userData"), OLD_SITE_MARK);
  if (existsSync(mark)) return;
  for (const origin of OLD_KONKORD_ORIGINS) {
    // the app told to open the old address (--force-server): it is in use
    if (origin === current) return;
    await session.defaultSession.clearStorageData({
      origin,
      storages: ["serviceworkers", "cachestorage"],
    });
  }
  // written after: if the app closes in the middle, the next start does it
  // again (clearing what is already clear costs nothing)
  writeFileSync(mark, new Date().toISOString());
  log("caches: the old address's copy of the site was cleared");
}

/**
 * Called once, when the app is ready and before the window. Measuring the
 * compiled code takes a few milliseconds (a few hundred files); the clearing
 * itself isn't waited for, and nothing here can keep the app from opening
 * @param current Origin of the address the window is about to open
 */
export function tidyCaches(current: string) {
  for (const step of [clearCompiledCode, () => clearOldSite(current)])
    step().catch((error) =>
      log(`caches: not cleared (${String(error).slice(0, 120)})`),
    );
}
