import { WebContents, ipcMain } from "electron";

import { log } from "./recovery";

/**
 * Konkord: after a call the graphics process keeps what a stream used and
 * never gives it back by itself. Chromium frees
 * those caches when the computer runs short of memory; a while after the
 * call ends the app tells its own processes just that (measured: 373 MB down
 * to 211 MB, 245 down to 208; "moderate" frees as much as "critical").
 * Asked after every call (the app doesn't know whether there was a stream;
 * with none it costs one tidy-up of the page's memory). Nothing is asked
 * during a call, and a call started again before the wait is over cancels it.
 */
const WAIT_MS = 20_000;

let wasInCall = false;
let timer: ReturnType<typeof setTimeout> | undefined;

async function release(contents: WebContents) {
  if (contents.isDestroyed()) return;
  const tools = contents.debugger;
  try {
    // the freeze watcher (recovery.ts) keeps the debugger on and sets it
    // up its own way: only its connection is used. With the developer tools
    // open there is none, and nothing is asked
    if (!tools.isAttached()) {
      log("memory: caches not given back (the page is being inspected)");
      return;
    }
    await tools.sendCommand("Memory.simulatePressureNotification", {
      level: "moderate",
    });
    log("memory: the call ended, caches given back");
  } catch (error) {
    log(`memory: caches not given back (${String(error).slice(0, 120)})`);
  }
}

/** Listens to the page saying whether a call is going on */
export function initMemoryRelease() {
  ipcMain.on("update:inCall", (event, value: unknown) => {
    const inCall = value === true;
    clearTimeout(timer);
    if (wasInCall && !inCall) {
      const contents = event.sender;
      timer = setTimeout(() => void release(contents), WAIT_MS);
    }
    wasInCall = inCall;
  });
}
