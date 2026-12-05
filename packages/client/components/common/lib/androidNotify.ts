import type { AndroidPushInfo } from "./androidPush";

/**
 * Konkordh Android app: the WebView has no web Notification API, so the native
 * plugin KonkordNotify (android/.../notify) shows them. Outside the app this is
 * all a no-op. With the app closed they come through Firebase (androidPush.ts),
 * in app builds that have it.
 */
type KonkordNotifyPlugin = {
  show(o: {
    title: string;
    body: string;
    tag: string;
    channelId?: "messages" | "calls";
    /** the sender's photo (apps from 0.3.5 on; older ones leave it out) */
    icon?: string;
  }): Promise<void>;
  requestPermission(): Promise<{ granted: boolean }>;
  checkPermission(): Promise<{ granted: boolean }>;
  /** (apps from 0.3.3 on) */
  pushInfo?(): Promise<AndroidPushInfo>;
  /** what the closed app leaves out (apps from 0.3.6 on) */
  setQuiet?(o: {
    quiet: { busy: boolean; channels: Record<string, number> };
  }): Promise<void>;
  addListener(
    event: "tapped",
    cb: (e: { tag: string }) => void,
  ): Promise<{ remove(): void }> | { remove(): void };
};

function plugin(): KonkordNotifyPlugin | undefined {
  // injected by Capacitor in the Android app only
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (globalThis as any).Capacitor?.Plugins?.KonkordNotify;
}

export const hasAndroidNotify = () => !!plugin();

export async function androidNotifyPermission(): Promise<boolean> {
  try {
    return (await plugin()?.requestPermission())?.granted ?? false;
  } catch {
    return false;
  }
}

/** What notifications with the app closed need (undefined: this app can't) */
export async function androidPushInfo(): Promise<AndroidPushInfo | undefined> {
  try {
    return await plugin()?.pushInfo?.();
  } catch {
    return undefined;
  }
}

/** Shows a notification; tag = channel id (so the tap can open the channel). */
export async function androidNotifyShow(
  title: string,
  body: string,
  tag: string,
  channelId: "messages" | "calls" = "messages",
  icon?: string,
): Promise<boolean> {
  try {
    const p = plugin();
    if (!p) return false;
    await p.show({ title, body, tag, channelId, icon });
    return true;
  } catch {
    return false;
  }
}

/**
 * What the app leaves out of the notifications it gets while closed: muted
 * conversations, "busy" (androidQuiet.ts)
 */
export async function androidNotifyQuiet(quiet: {
  busy: boolean;
  channels: Record<string, number>;
}) {
  try {
    await plugin()?.setQuiet?.({ quiet });
  } catch {
    // an older app: everything notifies, as before
  }
}

/** Calls cb(tag) when a notification is tapped. Returns an unsubscribe. */
export function androidNotifyOnTap(cb: (tag: string) => void): () => void {
  let handle: { remove(): void } | undefined;
  let dead = false;
  try {
    Promise.resolve(plugin()?.addListener("tapped", (e) => cb(e.tag))).then(
      (h) => {
        if (dead) h?.remove();
        else handle = h;
      },
    );
  } catch {
    /* no plugin */
  }
  return () => {
    dead = true;
    handle?.remove();
  };
}
