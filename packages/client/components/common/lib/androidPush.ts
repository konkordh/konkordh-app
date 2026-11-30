/**
 * Konkordh Android app: notifications with the app closed. The WebView has no Web Push,
 * so the phone makes its own Web Push keys and a Firebase token (KonkordNotify
 * pushInfo). The token goes to our gateway, which answers an address of its own
 * (<gateway>/push/<random address>); that address and the keys go to Stoat as this
 * session's Web Push subscription. Stoat sends there, the gateway passes the
 * still encrypted bytes to Firebase, the app decrypts and shows them.
 *
 * Apps without Firebase (built without google-services.json, or older) and a
 * gateway without its Firebase key (503) just keep the notifications that only
 * arrive with the app alive.
 */
export type AndroidPushInfo = {
  available: boolean;
  id?: string;
  token?: string;
  p256dh?: string;
  auth?: string;
  error?: string;
};

export type AndroidPushDeps = {
  /** KonkordNotify.pushInfo() (undefined: no such plugin method) */
  info: () => Promise<AndroidPushInfo | undefined>;
  /** our gateway, "https://app.konkordh.com/voice-api" */
  gateway: string | undefined;
  /** this account's Stoat session */
  session: string | undefined;
  /** Stoat's POST /push/subscribe and /push/unsubscribe */
  stoat: {
    subscribe(subscription: {
      endpoint: string;
      p256dh: string;
      auth: string;
    }): Promise<unknown>;
    unsubscribe(): Promise<unknown>;
  };
  fetch?: typeof fetch;
};

const TIMEOUT_MS = 10_000;
const PHONE_ID = /^[\w-]{22}$/;

/**
 * Turns notifications with the app closed on (again: each time the app opens,
 * so a new token or new keys always reach the gateway and Stoat).
 * @returns "ok", "unavailable" (this app or the gateway can't) or "failed"
 */
export async function androidPushOn(
  d: AndroidPushDeps,
): Promise<"ok" | "unavailable" | "failed"> {
  const info = await d.info().catch(() => undefined);
  if (
    !info?.available ||
    !PHONE_ID.test(info.id ?? "") ||
    !info.token ||
    !info.p256dh ||
    !info.auth ||
    !d.gateway ||
    !d.session
  )
    return "unavailable";
  try {
    const response = await (d.fetch ?? fetch)(`${d.gateway}/push/register`, {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        "X-Session-Token": d.session,
      },
      body: JSON.stringify({ id: info.id, token: info.token }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 503) return "unavailable";
    if (!response.ok) return "failed";
    const { endpoint } = (await response.json()) as { endpoint?: unknown };
    // the gateway's own address for this phone (random, not the phone's id)
    if (
      typeof endpoint !== "string" ||
      !d.gateway.startsWith("https://") ||
      !endpoint.startsWith(`${d.gateway}/push/`) ||
      !PHONE_ID.test(endpoint.slice(d.gateway.length + 6))
    )
      return "failed";
    await d.stoat.subscribe({ endpoint, p256dh: info.p256dh, auth: info.auth });
    return "ok";
  } catch {
    return "failed";
  }
}

/**
 * Off: Stoat stops sending for this session and the gateway forgets the phone.
 * Logging out, Stoat drops the session (its subscription with it) by itself.
 */
export async function androidPushOff(
  d: AndroidPushDeps,
  loggingOut = false,
): Promise<void> {
  if (!loggingOut) await d.stoat.unsubscribe().catch(() => undefined);
  const info = await d.info().catch(() => undefined);
  if (!d.gateway || !PHONE_ID.test(info?.id ?? "")) return;
  // the phone's id is its secret with the gateway: no session needed
  await (d.fetch ?? fetch)(`${d.gateway}/push/unregister`, {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: info!.id }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => undefined);
}

/**
 * Runs tasks one after the other, in the order asked: turning notifications
 * off while they are still being turned on waits for that and then undoes it
 * (otherwise Stoat could get the subscription after the "off").
 */
export function oneAtATime() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const next = last.then(task, task);
    last = next.catch(() => undefined);
    return next;
  };
}
