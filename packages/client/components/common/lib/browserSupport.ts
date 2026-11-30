/**
 * Konkord: the WebKit engine: Safari on the Mac, and every browser on the
 * iPhone and the iPad (Chrome, Firefox and Edge there are Safari inside:
 * CriOS, FxiOS, EdgiOS). Nobody could test Konkord on it yet, so it isn't
 * listed as compatible (owner). Only the user agent tells an engine
 * apart; everything else here checks the feature itself
 */
export function isWebKit(userAgent = globalThis.navigator?.userAgent ?? "") {
  return (
    /AppleWebKit/.test(userAgent) &&
    (/CriOS|FxiOS|EdgiOS/.test(userAgent) ||
      !/Chrome|Chromium|Edg|OPR|Firefox/.test(userAgent))
  );
}

export type System = "windows" | "mac" | "linux" | "other";

/**
 * Konkord: the computer's system, for the texts that say where a setting is
 * (the desktop app runs on Windows, the Mac and Linux; they used to send
 * everyone to "Configurações do Windows"). Phones and tablets are "other".
 * Only the user agent tells
 */
export function systemOf(
  userAgent = globalThis.navigator?.userAgent ?? "",
): System {
  if (/Android|iPhone|iPad|iPod/.test(userAgent)) return "other";
  if (/Windows/.test(userAgent)) return "windows";
  if (/Macintosh|Mac OS X/.test(userAgent)) return "mac";
  if (/Linux|X11|CrOS/.test(userAgent)) return "linux";
  return "other";
}

/**
 * Konkord: screen capture (getDisplayMedia): the iPhone and the iPad only
 * have it from iOS 27, Android browsers not at all
 */
export function canShareScreen() {
  return (
    typeof globalThis.navigator?.mediaDevices?.getDisplayMedia === "function" ||
    hasAndroidScreenPlugin()
  );
}

/**
 * Konkord: the Android app (Capacitor shell that opens this site) adds
 * " KonkordhAndroid/<version>" to the user agent and exposes window.Capacitor.
 * Both must be there, so a browser faking the text alone isn't taken for it
 */
export function isAndroidApp(
  userAgent = globalThis.navigator?.userAgent ?? "",
  capacitor: unknown = (globalThis as { Capacitor?: unknown }).Capacitor,
) {
  return /KonkordhAndroid\/[\w.-]+/.test(userAgent) && !!capacitor;
}

type CapacitorLike = { Plugins?: Record<string, unknown> };

/**
 * Konkord: the Android app captures the screen with its own native plugin
 * (KonkordScreen), since the phone's browser has no getDisplayMedia
 */
export function hasAndroidScreenPlugin(
  capacitor = (globalThis as { Capacitor?: CapacitorLike }).Capacitor,
) {
  return isAndroidApp(undefined, capacitor) && !!capacitor?.Plugins?.KonkordScreen;
}

/**
 * Konkord: full screen for a page element (the call): every computer browser
 * and the iPad have it, the iPhone doesn't
 */
export function canFullscreen() {
  const doc = globalThis.document;
  return (
    !!doc?.fullscreenEnabled &&
    typeof doc.documentElement?.requestFullscreen === "function"
  );
}
