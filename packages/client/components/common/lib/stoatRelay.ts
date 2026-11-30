/**
 * Konkord: Stoat through our server, for whoever can't reach it directly.
 *
 * A user's internet provider doesn't reach stoat.chat (behind
 * Cloudflare) while our server answers him. Our server passes the requests on
 * to Stoat at fixed addresses:
 * the account, the live connection, files, link previews and emoji.
 *
 * The app tries Stoat directly first; only when that fails and our server
 * answers does it go through us, and remembers it for a few days (then tries
 * directly again, the block may be gone). Everyone else keeps going straight
 * to Stoat: our server's traffic is for those who need it.
 */

/** Where each of Stoat's addresses is on our server */
const RELAYED: [string, string][] = [
  ["https://api.stoat.chat", "/stoat/api"],
  ["https://stoat.chat/api", "/stoat/api"],
  ["wss://events.stoat.chat", "/stoat/events"],
  ["https://cdn.stoatusercontent.com", "/stoat/cdn"],
  ["https://proxy.stoatusercontent.com", "/stoat/proxy"],
  ["https://static.stoat.chat", "/stoat/static"],
];

const KEY = "konkord.stoatRelay";
/** How long the choice holds before trying Stoat directly again */
export const RELAY_KEEP_MS = 3 * 24 * 3600_000;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function store(): Store | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Our server's address (where the voice gateway is), if this build has one
 * @param voiceUrl the gateway's address, "https://app.konkordh.com/voice-api"
 */
export function relayOrigin(voiceUrl: string | undefined) {
  if (!voiceUrl) return undefined;
  try {
    const url = new URL(voiceUrl);
    return url.protocol === "https:" ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

/** Stoat's API through our server */
export function relayApi(origin: string) {
  return `${origin}/stoat/api`;
}

/** Whether this API address is Stoat through our server */
export function isRelayApi(api: string | undefined) {
  return !!api && /^https:\/\/[^/]+\/stoat\/api\/?$/.test(api);
}

/** Whether this computer goes through our server (chosen and still fresh) */
export function relayChosen(storage = store(), now = Date.now()) {
  try {
    const at = Number(storage?.getItem(KEY));
    return at > 0 && now - at < RELAY_KEEP_MS;
  } catch {
    return false;
  }
}

/** Stoat answered only through us: remember it */
export function chooseRelay(storage = store(), now = Date.now()) {
  try {
    storage?.setItem(KEY, String(now));
  } catch {
    // no storage: tried again next time
  }
}

/** Stoat answered directly: back to the direct way */
export function forgetRelay(storage = store()) {
  try {
    storage?.removeItem(KEY);
  } catch {
    // nothing to forget
  }
}

let active: string | undefined;

/** Through our server from now on (the origin), or not (undefined) */
export function setRelayActive(origin: string | undefined) {
  active = origin;
}

/** Whether the app is going through our server now */
export function relayActive() {
  return !!active;
}

/**
 * The address to use for one of Stoat's: on our server while going through
 * us, else unchanged
 */
export function viaRelay(url: string, origin = active) {
  if (!origin) return url;
  for (const [from, to] of RELAYED) {
    if (
      url === from ||
      url.startsWith(from + "/") ||
      url.startsWith(from + "?")
    )
      return (
        (from.startsWith("wss:") ? origin.replace(/^https:/, "wss:") : origin) +
        to +
        url.slice(from.length)
      );
  }
  return url;
}

type StoatConfig = {
  ws: string;
  features: { autumn: { url: string }; january: { url: string } };
};

/** Stoat's configuration, pointed at our server */
export function relayConfig<T extends StoatConfig>(config: T, origin: string) {
  config.ws = viaRelay(config.ws, origin);
  config.features.autumn.url = viaRelay(config.features.autumn.url, origin);
  config.features.january.url = viaRelay(config.features.january.url, origin);
  return config;
}

const PASS_KEY = "konkord.relayPassAt";
/**
 * Our server lets only the app through: the app's requests carry the
 * session, but pictures and files the page loads don't, so the app asks for
 * a pass (a cookie for /stoat, good for a month) and renews it this often
 */
export const RELAY_PASS_RENEW_MS = 12 * 3600_000;

/** Whether it's time to ask for the relay pass (going through us, none recent) */
export function relayPassDue(storage = store(), now = Date.now()) {
  if (!active) return false;
  try {
    const at = Number(storage?.getItem(PASS_KEY));
    return !(at > 0 && at <= now && now - at < RELAY_PASS_RENEW_MS);
  } catch {
    return true;
  }
}

/** The pass came: next time in RELAY_PASS_RENEW_MS */
export function relayPassGot(storage = store(), now = Date.now()) {
  try {
    storage?.setItem(PASS_KEY, String(now));
  } catch {
    // asked again on the next check
  }
}

/**
 * Pictures from our server's relay that failed (refused before the pass
 * came): loaded again
 */
export function reloadRefusedPictures(
  doc: Document | undefined = globalThis.document,
) {
  if (!doc) return 0;
  let n = 0;
  for (const img of Array.from(doc.images)) {
    const src = img.currentSrc || img.src;
    if (
      img.complete &&
      img.naturalWidth === 0 &&
      /\/stoat\/(cdn|proxy|static)\//.test(src)
    ) {
      // (set again, it loads again)
      img.setAttribute("src", img.getAttribute("src") ?? img.src);
      n++;
    }
  }
  return n;
}

/**
 * Stoat's own address for one on our server's relay: a link copied or opened
 * outside the app (another browser has no pass, and other people don't go
 * through us)
 */
export function directUrl(url: string) {
  const m = /^https:\/\/[^/]+(\/stoat\/(api|cdn|proxy|static))(?=[/?]|$)/.exec(
    url,
  );
  if (!m) return url;
  const to = RELAYED.find(
    ([from, path]) => path === m[1] && !from.includes("stoat.chat/api"),
  );
  return to ? to[0] + url.slice(m[0].length) : url;
}
