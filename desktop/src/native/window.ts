import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  BrowserWindow,
  Menu,
  MenuItem,
  app,
  clipboard,
  desktopCapturer,
  ipcMain,
  nativeImage,
  screen,
  session,
  systemPreferences,
} from "electron";

import windowIconAsset from "../../branding/icon.png?asset";
import { KONKORD_URL } from "../konkord";

import { allowAppAudio, initAppAudio } from "./appAudio";
import { config } from "./config";
import { noteCaptureAsked } from "./gpuCapture";
import { inviteFromText } from "./inviteLink";
import { retryFailedLoads } from "./loadRetry";
import { initPushToTalk } from "./pushToTalk";
import { initRecovery, log } from "./recovery";
import { asksReload } from "./reloadKey";
import { updateTrayMenu } from "./tray";
import { closeSplash } from "./updates";
import { MIN_SIZE, placeWindow } from "./windowPlace";

// global reference to main window
export let mainWindow: BrowserWindow;

// currently in-use build
/**
 * Konkord: where the window opens. The first time the app ever opens on this
 * computer, an invite link of ours sitting in the clipboard (copied by the
 * site when the download was clicked, see inviteLink.ts) is opened: the
 * person lands in the group they were invited to after signing in.
 */
async function firstUrl() {
  try {
    const seen = join(app.getPath("userData"), "invite-checked");
    if (existsSync(seen)) return BUILD_URL;
    writeFileSync(seen, new Date().toISOString());
    // the clipboard answers at once or with a promise, by Electron version
    const text: unknown = await clipboard.readText();
    const invite =
      typeof text === "string"
        ? inviteFromText(text, BUILD_URL.origin)
        : undefined;
    if (invite) {
      log(`first start with an invite waiting: ${invite}`);
      return new URL(invite, BUILD_URL);
    }
  } catch (error) {
    // no clipboard or folder: the app opens as usual
    log(`invite check failed: ${String(error)}`);
  }
  return BUILD_URL;
}

export const BUILD_URL = new URL(
  app.commandLine.hasSwitch("force-server")
    ? app.commandLine.getSwitchValue("force-server")
    : KONKORD_URL,
);

// internal window state
let shouldQuit = false;

// load the window icon
const windowIcon = nativeImage.createFromDataURL(windowIconAsset);

// windowIcon.setTemplateImage(true);

/** Konkord: a page that never says it's ready still opens after this long */
const READY_WAIT_MS = 12_000;

/**
 * Konkord: the window appears with the app in it, not while it loads: it stays
 * hidden until the page says it has drawn the app (or the login), with a limit
 * in case it can't say (no internet, an old page, an error)
 */
function revealWhenReady(startHidden: boolean) {
  const opened = Date.now();
  let done = false;
  const reveal = (why: string) => {
    if (done) return;
    done = true;
    clearTimeout(limit);
    log(`window: ready after ${Date.now() - opened} ms (${why})`);
    if (!startHidden) {
      // maximising also shows it, so only now
      if (config.windowState.isMaximised) mainWindow.maximize();
      mainWindow.show();
      mainWindow.focus();
    }
    closeSplash();
  };
  const limit = setTimeout(() => reveal("waited long enough"), READY_WAIT_MS);
  ipcMain.once("app:ready", () => reveal("the page"));
  return reveal;
}

/**
 * Create the main application window
 */
export function createMainWindow() {
  // (CLI arg --hidden or config)
  const startHidden =
    app.commandLine.hasSwitch("hidden") || config.startMinimisedToTray;
  const isMacOS = process.platform === "darwin";

  // create the window
  mainWindow = new BrowserWindow({
    // Konkord: the server list, the channel list and the content side by
    // side at a comfortable size (Discord stops at 940 wide too; at 300 the
    // layout broke and scroll bars showed up)
    minWidth: MIN_SIZE.width,
    minHeight: MIN_SIZE.height,
    width: 1280,
    height: 720,
    // Konkord: the app's own black: no flash before the page paints
    backgroundColor: "#0b0d10",
    frame: isMacOS ? true : !config.customFrame,
    // Konkord: on the Mac the system's title bar is hidden only while the
    // page draws its own. With "moldura própria" off the page draws none,
    // and the window was left with nowhere to drag it by
    titleBarStyle: isMacOS && config.customFrame ? "hidden" : "default",
    trafficLightPosition:
      isMacOS && config.customFrame ? { x: 8, y: 8 } : undefined,
    icon: windowIcon,
    // Konkord: shown when the page says it's ready, see revealWhenReady
    show: false,
    webPreferences: {
      // relative to `.vite/build`
      preload: join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });

  // hide the options
  mainWindow.setMenu(null);

  // restore last position and size if it was moved or resized previously
  // Konkord: in the middle when that place isn't on any screen now
  const saved = config.windowState;
  if (saved.width > 0 && saved.height > 0) {
    const { workArea } = screen.getDisplayMatching(saved);
    const { width, height, reachable } = placeWindow(saved, workArea);
    const back = reachable && (saved.x > 0 || saved.y > 0);
    if (back) mainWindow.setPosition(saved.x, saved.y);
    mainWindow.setSize(width, height);
    if (!back) mainWindow.center();
  }

  // load the entrypoint
  // Konkord: once (it used to load twice: the white and black flashes on opening)
  // Konkord: a failed load shows "Sem conexão" and tries again (loadRetry.ts)
  const reveal = revealWhenReady(startHidden);
  retryFailedLoads(mainWindow, BUILD_URL, {
    shown: () => reveal("no connection page"),
    ownFrame: !isMacOS && config.customFrame,
    // like the app's own X (the "close" IPC below)
    close: () =>
      config.minimiseToTray ? mainWindow.hide() : mainWindow.close(),
  });
  void firstUrl()
    .then((url) => mainWindow.loadURL(url.toString()))
    .catch(() => {
      // did-fail-load logs it and tries again
    });

  // Konkord: the page or the graphics process dying brings the window back
  // by itself, and the app's log says why
  initRecovery(mainWindow);
  // Konkord: push to talk heard system wide
  initPushToTalk(mainWindow);
  // Konkord: audio of single programs for streams
  initAppAudio();

  // minimise window to tray
  // Konkord: with our own title bar its X hides to the tray (the "close" IPC
  // below), while closing the window itself (Alt+F4, taskbar "Close window")
  // quits like any other app
  mainWindow.on("close", (event) => {
    if (shouldQuit || !config.minimiseToTray) return;
    if (config.customFrame && process.platform !== "darwin") {
      shouldQuit = true;
      return;
    }
    event.preventDefault();
    mainWindow.hide();
  });

  // update tray menu when window is shown/hidden
  mainWindow.on("show", updateTrayMenu);
  mainWindow.on("hide", updateTrayMenu);

  // keep track of window state
  function generateState() {
    config.windowState = {
      x: mainWindow.getPosition()[0],
      y: mainWindow.getPosition()[1],
      width: mainWindow.getSize()[0],
      height: mainWindow.getSize()[1],
      isMaximised: mainWindow.isMaximized(),
    };
  }

  mainWindow.on("maximize", generateState);
  mainWindow.on("unmaximize", generateState);
  mainWindow.on("moved", generateState);
  mainWindow.on("resized", generateState);

  // rebind zoom controls to be more sensible
  mainWindow.webContents.on("before-input-event", (event, input) => {
    // Konkord: the key coming up asked again (each press zoomed twice)
    if (input.type !== "keyDown") return;
    if (input.control && (input.key === "=" || input.key === "+")) {
      // zoom in (+)
      event.preventDefault();
      mainWindow.webContents.setZoomLevel(
        mainWindow.webContents.getZoomLevel() + 1,
      );
    } else if (input.control && input.key === "-") {
      // zoom out (-)
      event.preventDefault();
      mainWindow.webContents.setZoomLevel(
        mainWindow.webContents.getZoomLevel() - 1,
      );
    } else if (input.control && input.key === "0") {
      // reset zoom to default.
      event.preventDefault();
      mainWindow.webContents.setZoomLevel(0);
    } else if (asksReload(input)) {
      event.preventDefault();
      mainWindow.webContents.reload();
    }
  });

  // send the config
  mainWindow.webContents.on("did-finish-load", () => config.sync());

  // configure spellchecker context menu
  // Konkord: only in text fields (it showed "Toggle spellcheck" on any right
  // click, e.g. the call buttons), in Portuguese, with cut / copy / paste;
  // selected text elsewhere gets "Copiar"
  mainWindow.webContents.on("context-menu", (_, params) => {
    const menu = new Menu();

    // Konkord: outside text boxes only "Copy" for selected text (the page
    // has its own menus for messages, people and channels)
    if (!params.isEditable) {
      if (params.selectionText.trim()) {
        menu.append(new MenuItem({ label: "Copiar", role: "copy" }));
        menu.popup();
      }
      return;
    }

    // add all suggestions
    for (const suggestion of params.dictionarySuggestions) {
      menu.append(
        new MenuItem({
          label: suggestion,
          click: () => mainWindow.webContents.replaceMisspelling(suggestion),
        }),
      );
    }

    // allow users to add the misspelled word to the dictionary
    if (params.misspelledWord) {
      menu.append(
        new MenuItem({
          label: "Adicionar ao dicionário",
          click: () =>
            mainWindow.webContents.session.addWordToSpellCheckerDictionary(
              params.misspelledWord,
            ),
        }),
      );
    }

    // Konkord: cut, copy and paste in text boxes, in Portuguese
    if (menu.items.length) menu.append(new MenuItem({ type: "separator" }));
    menu.append(new MenuItem({ label: "Recortar", role: "cut" }));
    menu.append(new MenuItem({ label: "Copiar", role: "copy" }));
    menu.append(new MenuItem({ label: "Colar", role: "paste" }));
    menu.append(new MenuItem({ type: "separator" }));

    // add an option to toggle spellchecker
    menu.append(
      new MenuItem({
        label: "Verificar ortografia",
        type: "checkbox",
        checked: config.spellchecker,
        click() {
          config.spellchecker = !config.spellchecker;
        },
      }),
    );

    // show menu if we've generated enough entries
    if (menu.items.length > 0) {
      menu.popup();
    }
  });

  // Konkord: only our own page gets the microphone, camera, screen and the
  // rest; other sites in frames (embedded videos) only go full screen
  const pagePermissions = new Set([
    "clipboard-read",
    "clipboard-sanitized-write",
    "display-capture",
    "media",
    "notifications",
    "pointerLock",
    "speaker-selection",
  ]);
  const permitted = (permission: string, url: string | undefined) => {
    if (permission === "fullscreen") return true;
    if (!pagePermissions.has(permission) || !url) return false;
    try {
      return new URL(url).origin === BUILD_URL.origin;
    } catch {
      return false;
    }
  };
  session.defaultSession.setPermissionRequestHandler(
    (_, permission, callback, details) => {
      const allowed = permitted(permission, details.requestingUrl);
      if (!allowed || permission !== "media" || !isMacOS) {
        callback(allowed);
        return;
      }
      // Konkord: macOS asks the person itself, once, the first time the app
      // wants the microphone or the camera (the text is in forge.config.ts).
      // Asked here, before the page gets its answer: a "no" reaches the page
      // as a refusal, and its message says where to allow it
      const wanted = (details as { mediaTypes?: string[] }).mediaTypes ?? [];
      void (async () => {
        for (const [type, device] of [
          ["audio", "microphone"],
          ["video", "camera"],
        ] as const) {
          if (!wanted.includes(type)) continue;
          if (!(await systemPreferences.askForMediaAccess(device))) {
            log(`macOS refused the ${device} to the app`);
            return false;
          }
        }
        return true;
      })()
        // the question itself failing isn't a "no": the page asks as before
        .catch(() => true)
        .then(callback);
    },
  );
  session.defaultSession.setPermissionCheckHandler(
    (_, permission, requestingOrigin) =>
      permitted(permission, requestingOrigin),
  );

  // Create display media request handler
  // Pending picker request, denied if a new one arrives before it is answered
  let denyPendingPick: (() => void) | undefined;
  session.defaultSession.setDisplayMediaRequestHandler(
    (request, callback) => {
      // callback({}) throws "Video was requested, but no video stream was
      // provided" in the main process; null denies the request cleanly
      const deny = () => {
        try {
          callback(null as unknown as Electron.Streams);
        } catch (err) {
          console.error("[screenshare] deny failed:", err);
        }
      };

      // Konkord: a crash right after this is blamed on the capture
      noteCaptureAsked();
      denyPendingPick?.();
      denyPendingPick = undefined;
      ipcMain.removeAllListeners("screenPickerCallback");

      desktopCapturer
        .getSources({
          types: ["screen", "window"],
          fetchWindowIcons: true,
          // Konkord: previews big enough to tell the screens apart
          thumbnailSize: { width: 384, height: 216 },
        })
        .then((sources) => {
          if (sources.length == 0) {
            deny();
            return;
          }
          // Shortcut for linux wayland.
          // Konkord: only there: elsewhere the page answers, it may be asking
          // for a screen that is off now, and this would be another one
          if (sources.length == 1 && process.platform === "linux") {
            request.audioRequested
              ? callback({
                  video: sources[0],
                  audio: "loopback",
                })
              : callback({
                  video: sources[0],
                });
            return;
          }
          denyPendingPick = deny;
          ipcMain.once(
            "screenPickerCallback",
            (_, idx: number, audio: boolean) => {
              denyPendingPick = undefined;
              const source = Number.isInteger(idx) ? sources[idx] : undefined;
              if (!source) {
                deny();
                return;
              }
              // Konkord: the page may now send programs' sound with this stream
              allowAppAudio(mainWindow.webContents);
              try {
                audio
                  ? callback({
                      video: source,
                      audio: "loopback",
                    })
                  : callback({
                      video: source,
                    });
              } catch (err) {
                console.error("[screenshare] grant failed:", err);
              }
            },
          );
          mainWindow.webContents.send(
            "screenPicker",
            sources.map((source, idx) => {
              const image = source.appIcon;
              if (image) {
                if (image.getAspectRatio() > 1) {
                  image.resize({ width: 256 });
                } else {
                  image.resize({ height: 256 });
                }
              }
              return {
                idx: idx,
                name: source.name,
                // Konkord: "window:<hwnd>:0", to find the program behind a window
                id: source.id,
                isFullScreen: source.id.startsWith("screen"),
                // Konkord: a screen's own id: its number may change when
                // another screen is turned on
                displayId: source.display_id || undefined,
                image: image?.toDataURL(),
                // Konkord: preview of the screen / window (JPEG keeps the IPC small)
                thumbnail:
                  source.thumbnail && !source.thumbnail.isEmpty()
                    ? `data:image/jpeg;base64,${source.thumbnail.toJPEG(70).toString("base64")}`
                    : undefined,
              };
            }),
          );
        })
        .catch((err) => {
          console.error("[screenshare] getSources failed:", err);
          denyPendingPick = undefined;
          deny();
        });
    },
    { useSystemPicker: true },
  );

  // push world events to the window
  ipcMain.on("minimise", () => mainWindow.minimize());
  ipcMain.on("maximise", () =>
    mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize(),
  );
  ipcMain.on("close", () =>
    config.minimiseToTray ? mainWindow.hide() : mainWindow.close(),
  );
  // Konkord 0.3.25: the page asks to come to the front (a VIP payment just
  // went through in the browser). Windows doesn't let a
  // window in the back take the focus by itself; on top for an instant does
  // bring it up, and the taskbar button blinks if even that is refused
  ipcMain.on("window:bringToFront", () => {
    if (mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.setAlwaysOnTop(true);
    mainWindow.focus();
    mainWindow.moveTop();
    setTimeout(() => {
      if (mainWindow.isDestroyed()) return;
      mainWindow.setAlwaysOnTop(false);
      if (!mainWindow.isFocused()) mainWindow.flashFrame(true);
    }, 300);
    log("window: brought to the front (asked by the page)");
  });

  // mainWindow.webContents.openDevTools();

  // let i = 0;
  // setInterval(() => setBadgeCount((++i % 30) + 1), 1000);
}

/**
 * Quit the entire app
 */
export function quitApp() {
  shouldQuit = true;
  mainWindow.close();
}

// Konkord: installing an update closes the windows before "before-quit"
app.on("before-quit-for-update", () => {
  shouldQuit = true;
});

// Ensure global app quit works properly
app.on("before-quit", () => {
  shouldQuit = true;
});
