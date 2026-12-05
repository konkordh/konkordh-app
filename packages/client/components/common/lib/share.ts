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
  /** (apps from 0.3.6 on) */
  save?(o: {
    url: string;
    name?: string;
    mime?: string;
  }): Promise<{ saved: boolean }>;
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

/**
 * Android app (a picture saved opened in the browser): the file goes to the
 * phone, a picture into the
 * gallery (KonkordShare.save). False where the app can't (older app, Android
 * 9 and older, outside the app): the link opens as before.
 */
export async function saveFile(
  url: string,
  name?: string,
  e: Env = env(),
  mime?: string,
): Promise<boolean> {
  const save = canSave(e) && plugin(e)?.save;
  if (!save || !/^https?:/i.test(url)) return false;
  try {
    return (await save.call(plugin(e), { url, name, mime })).saved;
  } catch {
    return false;
  }
}

/**
 * The app saves files from 0.3.6 on (Capacitor answers any method name: an
 * older app's "save" would fail and the link open late)
 */
function canSave(e: Env) {
  const version = /KonkordhAndroid\/(\d+)\.(\d+)\.(\d+)/.exec(
    e.userAgent ?? "",
  );
  if (!version) return false;
  const [major, minor, patch] = version.slice(1).map(Number);
  return major * 1e6 + minor * 1e3 + patch >= 3006;
}

/**
 * A tap on a "save" link (one with a download name: the picture viewer, the
 * message menu, the file's button): saved by the app, or opened as before
 */
export function onSaveClick(
  event: Pick<MouseEvent, "target" | "preventDefault">,
  e: Env = env(),
  open: (url: string) => void = (url) => window.open(url, "_blank"),
) {
  if (!canSave(e) || !plugin(e)?.save) return;
  const target = event.target as { closest?(s: string): unknown } | null;
  const link = target?.closest?.("a[download]") as
    | { href: string; getAttribute(name: string): string | null }
    | null
    | undefined;
  if (!link || !/^https?:/i.test(link.href)) return;
  event.preventDefault();
  void saveFile(
    link.href,
    link.getAttribute("download") || undefined,
    e,
    // (the file's type: a name with accents doesn't tell it to Android)
    link.getAttribute("type") || undefined,
  ).then((saved) => saved || open(link.href));
}

/** Android app: "save" links go through the app (no-op elsewhere) */
export function installAndroidSave() {
  if (!plugin(env())) return;
  document.addEventListener("click", (event) => onSaveClick(event), true);
}
