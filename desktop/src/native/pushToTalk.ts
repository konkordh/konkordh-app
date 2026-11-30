import { BrowserWindow, app, ipcMain, systemPreferences } from "electron";

import { log } from "./recovery";

type Hook = typeof import("uiohook-napi");

/**
 * Konkord: push to talk that keeps working while another window (a game) has
 * focus. The web client says which key to listen for (a KeyboardEvent.code or
 * "Mouse3/4/5"), this sends "pushToTalk" true / false back.
 */

let hook: Hook | undefined;
let started = false;
let listening = false;
type Target = { key?: number; button?: number };
let target: Target | undefined;
let held = false;
/**
 * Konkord 0.3.23: the deafen key (one press deafens, the next undeafens: the
 * page toggles at each "deafenKey"); heard by the same hook, which runs while
 * either key is wanted
 */
let deafenTarget: Target | undefined;
let deafenHeld = false;
/** what the page was told about the talk key when there is no talk target */
let idleReach: "off" | "other-key" = "off";
let window: BrowserWindow | undefined;
/** macOS: the system's request to hear keys was shown in this run */
let asked = false;
let waiting: ReturnType<typeof setInterval> | undefined;

/**
 * Konkord: what the page is told about the key outside the app's window.
 * - "global": heard with any window in front
 * - "wayland": heard, but Linux on Wayland only lets it through for some
 *   windows
 * - "needs-permission": macOS hasn't let the app hear keys yet
 * - "unavailable": the hook didn't load or start
 * - "other-key": the hook runs, but has no name for the chosen key
 * - "off": no key to hear (not in a call, or the feature is off)
 * Without the hook the page lets go of the key when the window loses focus:
 * it used to wait for a key up that never came, with the microphone open.
 */
export type KeyReach =
  | "global"
  | "wayland"
  | "needs-permission"
  | "unavailable"
  | "other-key"
  | "off";
let reach: KeyReach = "off";

function tell(next: KeyReach) {
  reach = next;
  if (window && !window.isDestroyed()) {
    window.webContents.send("pushToTalk:reach", reach);
  }
}

const onWayland =
  process.platform === "linux" &&
  (process.env.XDG_SESSION_TYPE === "wayland" || !!process.env.WAYLAND_DISPLAY);

/**
 * Load the native hook lazily: a missing binary must never break the app
 */
function loadHook() {
  if (!hook) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      hook = require("uiohook-napi") as Hook;
    } catch (err) {
      console.error("[push to talk] global key hook unavailable", err);
    }
  }
  return hook;
}

const MODIFIERS: Record<string, string> = {
  ControlLeft: "Ctrl",
  ControlRight: "CtrlRight",
  AltLeft: "Alt",
  AltRight: "AltRight",
  ShiftLeft: "Shift",
  ShiftRight: "ShiftRight",
  MetaLeft: "Meta",
  MetaRight: "MetaRight",
};

/**
 * KeyboardEvent.code / "MouseN" → libuiohook key code or mouse button
 */
function parse(code: string, keys: Hook["UiohookKey"]) {
  const mouse = /^Mouse([345])$/.exec(code);
  if (mouse) return { button: Number(mouse[1]) };

  const name =
    MODIFIERS[code] ??
    (code.startsWith("Key")
      ? code.slice(3)
      : code.startsWith("Digit")
        ? code.slice(5)
        : code);
  const key = (keys as Record<string, number>)[name];
  return typeof key === "number" ? { key } : undefined;
}

function press(down: boolean) {
  if (down === held) return;
  held = down;
  if (window && !window.isDestroyed()) {
    window.webContents.send("pushToTalk", down);
  }
}

/** the deafen key: once per press (held, the system repeats key down) */
function pressDeafen(down: boolean) {
  if (down === deafenHeld) return;
  deafenHeld = down;
  if (down && window && !window.isDestroyed()) {
    window.webContents.send("deafenKey");
  }
}

function start(uiohook: Hook) {
  if (started) return;
  // Konkord: macOS only lets an app hear keys pressed in other windows once
  // the person allows it (Privacy, Accessibility). Asking shows the system's
  // own request, once per run; until it is allowed nothing is started (the
  // hook would fail without a word), the page is told, and the answer is
  // looked at again every few seconds while a key is wanted
  if (process.platform === "darwin") {
    const allowed = systemPreferences.isTrustedAccessibilityClient(!asked);
    asked = true;
    if (!allowed) {
      tell("needs-permission");
      waiting ??= setInterval(() => {
        if (!target && !deafenTarget) return stopWaiting();
        if (systemPreferences.isTrustedAccessibilityClient(false)) {
          stopWaiting();
          start(uiohook);
          // started for the deafen key alone: the talk key's reach stays
          if (!target && reach !== "unavailable") tell(idleReach);
        }
      }, 5000);
      return;
    }
  }
  started = true;
  const { uIOhook } = uiohook;
  if (!listening) {
    listening = true;
    uIOhook.on("keydown", (e) => {
      if (target?.key === e.keycode) press(true);
      if (deafenTarget?.key === e.keycode) pressDeafen(true);
    });
    uIOhook.on("keyup", (e) => {
      if (target?.key === e.keycode) press(false);
      if (deafenTarget?.key === e.keycode) pressDeafen(false);
    });
    uIOhook.on("mousedown", (e) => {
      if (target?.button === e.button) press(true);
      if (deafenTarget?.button === e.button) pressDeafen(true);
    });
    uIOhook.on("mouseup", (e) => {
      if (target?.button === e.button) press(false);
      if (deafenTarget?.button === e.button) pressDeafen(false);
    });
    app.on("will-quit", stop);
  }
  try {
    uIOhook.start();
    tell(onWayland ? "wayland" : "global");
  } catch (err) {
    // a system that refuses the hook: the key in the app's own window still works
    started = false;
    tell("unavailable");
    log(
      `push to talk: global key hook didn't start (${String(err).slice(0, 120)})`,
    );
  }
}

function stopWaiting() {
  if (waiting) clearInterval(waiting);
  waiting = undefined;
}

/**
 * Konkord: the system wide hook only runs while in a call (the web client
 * clears the key otherwise), so games never see it the rest of the time
 */
function stop() {
  stopWaiting();
  if (!started) return;
  started = false;
  hook?.uIOhook.stop();
}

let initialized = false;

export function initPushToTalk(mainWindow: BrowserWindow) {
  window = mainWindow;
  // the main window can be created again (macOS), handlers only once
  if (initialized) return;
  initialized = true;

  ipcMain.on("setPushToTalkKey", (_, code: unknown) => {
    if (typeof code !== "string" || !code) {
      target = undefined;
      press(false);
      // the deafen key may still want the hook
      if (!deafenTarget) stop();
      idleReach = "off";
      tell("off");
      return;
    }

    const uiohook = loadHook();
    if (!uiohook) {
      tell("unavailable");
      return;
    }
    target = parse(code, uiohook.UiohookKey);
    press(false);
    if (!target) {
      // a key the hook has no name for: only heard in the app's window
      if (!deafenTarget) stop();
      idleReach = "other-key";
      tell("other-key");
    } else if (started) tell(onWayland ? "wayland" : "global");
    else start(uiohook);
  });
  // Konkord 0.3.23: the deafen key (the page clears it outside calls)
  ipcMain.on("setDeafenKey", (_, code: unknown) => {
    pressDeafen(false);
    const uiohook = typeof code === "string" && code ? loadHook() : undefined;
    deafenTarget = uiohook
      ? parse(code as string, uiohook.UiohookKey)
      : undefined;
    if (deafenTarget && uiohook) {
      // started for this key alone, the reach told is still the talk key's
      if (!started) {
        start(uiohook);
        if (!target && reach !== "needs-permission" && reach !== "unavailable")
          tell(idleReach);
      }
    } else if (!target) stop();
  });
  // the page asks when it loads (a reload doesn't change the key)
  ipcMain.handle("pushToTalk:reach", () => reach);
}
