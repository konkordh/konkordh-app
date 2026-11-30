import AutoLaunch from "auto-launch";

import { ipcMain } from "electron";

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

export function initAutoLaunch() {
  ipcMain.handle("getAutostart", async () => {
    const enabled = await autoLaunch.isEnabled();
    return enabled;
  });

  ipcMain.handle("setAutostart", async (_event, state: boolean) => {
    if (state) {
      await autoLaunch.enable();
      console.log("Received new configuration autoStart: true");
    } else {
      await autoLaunch.disable();
      console.log("Received new configuration autoStart: false");
    }

    const enabled = await autoLaunch.isEnabled();
    return enabled;
  });
}
