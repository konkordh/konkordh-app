import { basename, resolve } from "node:path";

import { app, autoUpdater } from "electron";

/** Squirrel's launcher, one folder above app-x.y.z: it opens the newest one */
let launcher: string | undefined;
autoUpdater.on("update-downloaded", () => {
  launcher = resolve(process.execPath, "..", "..", basename(process.execPath));
});

/**
 * Konkord: the app starts again once this one is closed. Electron alone opens
 * the same app-x.y.z: with an update already downloaded, the old version came
 * back and stayed (Squirrel says there is nothing newer to install)
 * @param args What the new start gets
 */
export function relaunch(args: string[]) {
  app.relaunch(launcher ? { args, execPath: launcher } : { args });
}
