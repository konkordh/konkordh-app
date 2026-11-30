import { isAndroidApp } from "./browserSupport";

/**
 * Konkord: the phone's "Share" sheet (WhatsApp, Telegram, ...) for a link.
 * The phone's browser has navigator.share; the Android app's WebView doesn't,
 * so the app's native plugin KonkordShare (android/.../share) opens it. On a
 * computer there is no button (Chrome on Windows has navigator.share too, but
 * copying the link is what people do there).
 */
type KonkordSharePlugin = {
  share(o: { text: string; title?: string }): Promise<void>;
  allowRotation(o: { allow: boolean }): Promise<void>;
};

type Env = {
  userAgent?: string;
  navigator?: { share?: unknown; maxTouchPoints?: number };
  capacitor?: { Plugins?: { KonkordShare?: KonkordSharePlugin } };
};

function env(): Required<Pick<Env, "userAgent">> & Env {
  const nav = globalThis.navigator;
  return {
    userAgent: nav?.userAgent ?? "",
    navigator: nav,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    capacitor: (globalThis as any).Capacitor,
  };
}

function plugin(e: Env) {
  return isAndroidApp(e.userAgent, e.capacitor)
    ? e.capacitor?.Plugins?.KonkordShare
    : undefined;
}

/** Phone or tablet (the iPad says "Macintosh" but has a touch screen) */
function isPhone(e: Env) {
  const ua = e.userAgent ?? "";
  return (
    /Android|iPhone|iPad|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && (e.navigator?.maxTouchPoints ?? 0) > 1)
  );
}

/** Whether a "Share" button makes sense here */
export function canShareLink(e: Env = env()) {
  if (plugin(e)) return true;
  return isPhone(e) && typeof e.navigator?.share === "function";
}

/**
 * Opens the share sheet with the link. Call it straight from the tap (the
 * browser only allows navigator.share during a user gesture). Resolves false
 * when nothing was shared (no way to, or the person closed the sheet).
 */
export async function shareLink(
  url: string,
  title?: string,
  e: Env = env(),
): Promise<boolean> {
  try {
    const p = plugin(e);
    if (p) {
      await p.share({ text: url, title });
      return true;
    }
    if (!canShareLink(e)) return false;
    await (e.navigator as { share(d: ShareData): Promise<void> }).share({
      url,
      title,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Android app: portrait only (lying down the phone got the computer layout
 * with almost no height); the call in full screen may turn sideways. No-op
 * outside the app.
 */
export function allowRotation(allow: boolean, e: Env = env()) {
  void plugin(e)
    ?.allowRotation({ allow })
    .catch(() => {});
}
