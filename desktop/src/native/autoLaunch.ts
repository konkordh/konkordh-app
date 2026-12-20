import AutoLaunch from "auto-launch";
import { spawnSync } from "node:child_process";

import { ipcMain } from "electron";

import { APPROVED_KEY, turnedOffInTaskManager } from "./startupEntries";

export const autoLaunch = new AutoLaunch({
  // Konkord: the startup entry's id; renaming it would leave the old entry
  // behind and open the app twice
  name: "Konkord",
  // Konkord: started with the computer, it opens in the tray
  // (--hidden), not over what the person opens next
  isHidden: true,
  // Konkord: on the Mac a plain file in ~/Library/LaunchAgents. The other
  // way (a login item made through AppleScript) had macOS ask the person to
  // let the app "control System Events" before it could start with the Mac
  mac: { useLaunchAgent: true },
});

/**
 * Konkord: the Task Manager's "Startup apps" keeps its own off switch
 * (startupEntries.ts); the setting showed "on" for an entry turned off there,
 * and turning it on in the app changed nothing
 */
function taskManagerOff() {
  if (process.platform !== "win32") return false;
  const query = spawnSync("reg", ["query", APPROVED_KEY, "/v", "Konkord"], {
    encoding: "utf8",
    windowsHide: true,
  });
  return (
    query.status === 0 && turnedOffInTaskManager(String(query.stdout), "Konkord")
  );
}

async function isOn() {
  return (await autoLaunch.isEnabled()) && !taskManagerOff();
}

export function initAutoLaunch() {
  ipcMain.handle("getAutostart", () => isOn());

  ipcMain.handle("setAutostart", async (_event, state: boolean) => {
    if (state) {
      await autoLaunch.enable();
      // the Task Manager's off would keep it from starting
      if (taskManagerOff())
        spawnSync("reg", ["delete", APPROVED_KEY, "/v", "Konkord", "/f"], {
          windowsHide: true,
        });
      console.log("Received new configuration autoStart: true");
    } else {
      await autoLaunch.disable();
      console.log("Received new configuration autoStart: false");
    }

    return isOn();
  });
}
