import { isAndroidApp } from "./browserSupport";

type AppPlugin = {
  addListener?: (
    event: string,
    cb: (ev?: { canGoBack?: boolean }) => void,
  ) => unknown;
  minimizeApp?: () => unknown;
};

/**
 * Konkord: what the screen shows, for the back button (signed in)
 */
export type BackState = {
  /** a menu / popup is open */
  floating: boolean;
  /** Konkord: the GIF / sticker / emoji picker is open */
  mediaPicker?: boolean;
  /** type of the modal on top, if any */
  modal?: string;
  /** settings on a phone showing a page (not the list of pages) */
  settingsPage: boolean;
  /** Konkord: the member list open over the conversation (phone) */
  membersOpen?: boolean;
  /** Konkord: the pins or the search results open over the conversation */
  panelOpen?: boolean;
  /** phone layout showing a channel (not the channel list) */
  channelOpen: boolean;
  /** inside a server (not Home / DMs) */
  inServer: boolean;
};

export type BackAction =
  | "floating"
  | "media-picker"
  | "settings-page"
  | "modal"
  | "members"
  | "panel"
  | "channel-list"
  | "home"
  | "minimize";

/**
 * Konkord: back in a chat app, top layer first; never through the browser
 * history, which had the sign-in screen behind the app (back after signing
 * in looked like being signed out)
 */
export function decideBack(s: BackState): BackAction {
  if (s.floating) return "floating";
  if (s.mediaPicker) return "media-picker";
  if (s.modal === "settings" && s.settingsPage) return "settings-page";
  if (s.modal) return "modal";
  if (s.membersOpen) return "members";
  if (s.panelOpen) return "panel";
  if (s.channelOpen) return "channel-list";
  if (s.inServer) return "home";
  return "minimize";
}

/** Konkord: how long the "press back again to leave" notice waits */
export const EXIT_WINDOW_MS = 2000;

/**
 * Konkord: at Home the first back only warns ("press again to leave") and a
 * second one within EXIT_WINDOW_MS leaves (minimizes): one stray press never
 * takes the person out of the app
 */
export function confirmExit(now: number, lastWarn?: number) {
  return lastWarn !== undefined && now - lastWarn <= EXIT_WINDOW_MS
    ? "leave"
    : "warn";
}

/**
 * Konkord: back on the sign-in screens (not signed in): back through them,
 * leaving the app from the first one
 */
export function decideSignedOutBack(pathname: string, canGoBack: boolean) {
  const first = /^(?:\/i\/[\w:.]+)?\/login(?:\/auth)?\/?$/.test(pathname);
  return canGoBack && !first ? "back" : "minimize";
}

let handler: (() => void) | undefined;

/**
 * Konkord: the signed-in app takes the back button while mounted
 * (src/interface/androidBackHandler.ts); returns the undo
 */
export function setBackHandler(fn: () => void) {
  handler = fn;
  return () => {
    if (handler === fn) handler = undefined;
  };
}

/**
 * Konkord: back button of the Android app. The Capacitor "App" plugin sends
 * "backButton"; the signed-in app decides (setBackHandler), the sign-in
 * screens go back in the history, and with nothing left the app minimizes
 * (otherwise the system would close it). No-op outside the Android app.
 * Returns true when the listener was installed
 */
export function installAndroidBackButton(
  win: {
    Capacitor?: { Plugins?: { App?: AppPlugin } };
    history: { back: () => void };
    location: { pathname: string };
  } = window as never,
  userAgent = globalThis.navigator?.userAgent ?? "",
) {
  const app = win.Capacitor?.Plugins?.App;
  if (!isAndroidApp(userAgent, win.Capacitor) || !app?.addListener)
    return false;
  app.addListener("backButton", (ev) => {
    if (handler) return handler();
    if (decideSignedOutBack(win.location.pathname, !!ev?.canGoBack) === "back")
      win.history.back();
    else app.minimizeApp?.();
  });
  return true;
}

/** Konkord: minimize the Android app (no-op elsewhere) */
export function minimizeAndroidApp(
  win = window as never as {
    Capacitor?: { Plugins?: { App?: AppPlugin } };
  },
) {
  win.Capacitor?.Plugins?.App?.minimizeApp?.();
}
