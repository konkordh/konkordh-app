import fs from "node:fs";
import path from "node:path";

import { BrowserWindow, app, shell } from "electron";

import { initActivity } from "./native/activity";
import { autoLaunch, initAutoLaunch } from "./native/autoLaunch";
import { tidyCaches } from "./native/cacheCleanup";
import { config } from "./native/config";
import { initDiscordRpc } from "./native/discordRpc";
import { forgiveOldCaptureFlag, gpuCaptureOn } from "./native/gpuCapture";
import { initGraphics } from "./native/graphics";
import { initMemoryRelease } from "./native/memoryRelease";
import { initMetrics } from "./native/metrics";
import { initCrashLogging, initEndLogging, log } from "./native/recovery";
import {
  APP_ID,
  handleSquirrelEvent,
  isInstalled,
  removeOldShortcuts,
} from "./native/squirrel";
import { initTray } from "./native/tray";
import {
  checkBeforeOpening,
  installOnOpen,
  keepChecking,
} from "./native/updates";
import { initVirtualMic } from "./native/virtualMic";
import { BUILD_URL, createMainWindow, mainWindow } from "./native/window";

// In Flatpak, we have to update the temp dir to a shared directory across host and sandbox;
// otherwise, the icon will not show up in the tray when using app indicators.
if (process.platform === "linux" && process.env.FLATPAK_ID) {
  const runtimeDir = process.env.XDG_RUNTIME_DIR;
  if (runtimeDir) {
    try {
      const sharedTmpDir = path.join(runtimeDir, "app", process.env.FLATPAK_ID);
      fs.mkdirSync(sharedTmpDir, { recursive: true });
      process.env.TMPDIR = sharedTmpDir;
    } catch (error) {
      console.error("Failed to set up host-visible TMPDIR:", error);
    }
  }
}

/**
 * Konkord: a Chromium feature turned on or off besides the ones already given
 * on the command line (setting the switch again would drop those)
 */
const addFeatures = (
  list: "enable-features" | "disable-features",
  names: string,
) => {
  const given = app.commandLine.getSwitchValue(list);
  app.commandLine.appendSwitch(list, given ? `${given},${names}` : names);
};

// Konkord: Chromium hides the PC's local addresses from pages behind made-up
// ".local" names and answers for them on the local network (UDP 5353, open
// from the first moment). That listening port is what makes Windows Firewall
// ask "allow Konkord on these networks?", and it asks again on every update:
// the permission is tied to the program's folder, and each version installs
// into a new one. Calls and streams only connect outwards and never needed it.
addFeatures("disable-features", "WebRtcHideLocalIpsWithMdns");

// Konkord: minimized or hidden, Chromium lowers the page's process to
// background priority (Windows 11 also puts it in efficiency mode). The
// microphone's noise suppression then falls behind whenever something else
// wants the CPU (a game) and friends hear the voice break up. Keep normal
// priority; the page still knows it's hidden and pauses video and animations.
app.commandLine.appendSwitch("disable-renderer-backgrounding");

// Squirrel-specific logic
// create/remove shortcuts on Windows when installing / uninstalling
// we just need to close out of the app immediately
const started = handleSquirrelEvent();
if (started) {
  app.quit();
}

// Konkord: crash reports kept here only, main process errors in the app's log
if (!started) initCrashLogging();

// disable hw-accel if so requested
if (!config.hardwareAcceleration) {
  app.disableHardwareAcceleration();
}

// ensure only one copy of the application can run
// Konkord: not for an installer event. Asking for the lock tells the running
// copy "someone tried to open me", which brought its window to the front
// whenever an update installed in the background.
const acquiredLock = !started && app.requestSingleInstanceLock();
// Konkord: how the last run ended, before this one writes to the log
if (acquiredLock) initEndLogging();

// Konkord: screen capture stays on the graphics card (capture textures go
// straight to the encoder instead of a copy of the whole screen in memory per
// frame). Measured at 1440p on the same frame rate: about 42% of a core down
// to 11%. `--no-gpu-capture` turns it off if a graphics driver misbehaves, and
// so does the app by itself after a crash while capturing (see gpuCapture.ts).
// The second chance is given only by the copy that is going to run: an
// installer event or a second copy would spend it under a copy still open
// (which reads the file every time it is asked, and started without it).
if (acquiredLock && forgiveOldCaptureFlag())
  log(
    "capture on the graphics card: on again (given one more try)",
  );
if (gpuCaptureOn()) {
  addFeatures(
    "enable-features",
    "ZeroCopyDesktopCapture,WebRtcAllowWgcUsingTexture",
  );
}

// Konkord: the app's identity for Windows (notifications, taskbar). Set before
// any window: the update window opened before it was set, so Windows took it
// for another program and showed a second taskbar icon while updating.
if (acquiredLock && process.platform === "win32") {
  app.setAppUserModelId(APP_ID);
}

if (acquiredLock) {
  // create and configure the app when electron is ready
  app.on("ready", async () => {
    // Konkord: a new version installs before the app opens (see updates)
    await checkBeforeOpening(
      app.commandLine.hasSwitch("hidden") || config.startMinimisedToTray,
    );

    // Konkord: compiled code past its limit and the old address's leftovers
    tidyCaches(BUILD_URL.origin);

    // create window and application contexts
    createMainWindow();
    keepChecking();

    // save first launch state
    if (config.firstLaunch) {
      // Konkord: a new install starts with Windows from the
      // start (in the tray). The person's own entry, no permission asked;
      // turned off in the app's settings or the Task Manager's Startup apps.
      // Only the installed app
      if (isInstalled())
        void autoLaunch
          .enable()
          .then(() => console.log("first launch: starts with Windows"))
          .catch((err) => console.error("first launch: autostart failed", err));
      config.firstLaunch = false;
    }

    initTray();
    removeOldShortcuts();
    initDiscordRpc();
    initVirtualMic();
    initAutoLaunch();
    initMetrics();
    initMemoryRelease();
    initActivity();
    // Konkord: graphics card, driver and screens, in the log and the reports
    initGraphics();
  });

  // focus the window if we try to launch again
  app.on("second-instance", () => {
    // Konkord: still checking for updates (no main window yet)
    if (!mainWindow) return;
    // Konkord: opening it again, with an update waiting
    if (!mainWindow.isVisible() && installOnOpen()) return;
    mainWindow.show();
    mainWindow.restore();
    mainWindow.focus();
  });

  // macOS specific behaviour to keep app active in dock:
  // (irrespective of the minimise-to-tray option)

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    } else if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  // ensure URLs launch in external context
  app.on("web-contents-created", (_, contents) => {
    // prevent navigation out of build URL origin
    contents.on("will-navigate", (event, navigationUrl) => {
      if (new URL(navigationUrl).origin !== BUILD_URL.origin) {
        event.preventDefault();
      }
    });

    // handle links externally
    contents.setWindowOpenHandler(({ url }) => {
      if (
        url.startsWith("http:") ||
        url.startsWith("https:") ||
        url.startsWith("mailto:")
      ) {
        setImmediate(() => {
          shell.openExternal(url);
        });
      }

      return { action: "deny" };
    });
  });
} else {
  app.quit();
}
