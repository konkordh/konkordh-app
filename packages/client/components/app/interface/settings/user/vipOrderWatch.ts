import { createSignal } from "solid-js";

// (relative: the unit tests have no @revolt aliases)
import { isAndroidApp } from "../../../../common/lib/browserSupport";

/** How often a pending order is asked about, and for how long */
export const ORDER_POLL_MS = 4_000;
export const ORDER_POLL_FOR_MS = 40 * 60_000;

/** What a watched order is for: the VIP, or the shop of customizations */
export type OrderKind = "vip" | "shop";

/**
 * How a watched order ended. `status` is our server's ("paid", "expired",
 * "failed", "refunded"…), or "unknown": it was still pending when we stopped
 * asking
 */
export type OrderEnd = {
  order: string;
  kind: OrderKind;
  /** what was being bought, as the buyer reads it ("Pack Brasa") */
  what?: string;
  status: string;
};

/** the orders being watched now, oldest first */
const [watched, setWatched] = createSignal<
  ReadonlyMap<string, { kind: OrderKind; what?: string }>
>(new Map());
/** Goes up each time a watched order stops being pending (history to reload) */
const [settledCount, setSettledCount] = createSignal(0);

export { settledCount };

/**
 * The ends no page has shown yet: the buyer pays in the browser, and the page
 * that started the order may be closed, or open again, when it ends
 */
let ends: OrderEnd[] = [];
const ENDS_KEPT = 20;

/**
 * The newest order still waited for (reactive)
 * @param kind only of this kind
 */
export function waitingOrder(kind?: OrderKind) {
  let newest: string | undefined;
  for (const [order, watch] of watched())
    if (!kind || watch.kind === kind) newest = order;
  return newest;
}

/**
 * The ends of this kind that nobody has shown yet, handed over once
 * @param kind the page's kind of order
 */
export function takeEnded(kind: OrderKind) {
  const mine = ends.filter((end) => end.kind === kind);
  if (mine.length) ends = ends.filter((end) => end.kind !== kind);
  return mine;
}

/**
 * Konkord: watches an order until Mercado Pago settles it, whether or not
 * the screen that made it is still open (the buyer pays in the browser and
 * may close the settings meanwhile). Once paid, the desktop app comes to the
 * front (after paying, "back to the site" opened the site; the
 * app is where he had clicked "buy"). Each order has its own watch.
 * @param order our order id
 * @param deps how to ask about it and how to come to the front (tests)
 * @param about what the order is for
 */
export function watchOrder(
  order: string,
  deps: {
    status: (order: string) => Promise<{ status: string }>;
    bringToFront?: () => void;
    schedule?: (run: () => void, ms: number) => ReturnType<typeof setTimeout>;
    now?: () => number;
  },
  about: { kind?: OrderKind; what?: string } = {},
) {
  // (the same open order asked for again: its watch is already running)
  if (watched().has(order)) return;
  const schedule = deps.schedule ?? setTimeout;
  const now = deps.now ?? Date.now;
  const since = now();
  const kind = about.kind ?? "vip";
  setWatched((before) =>
    new Map(before).set(order, { kind, what: about.what }),
  );
  const end = (status: string) => {
    setWatched((before) => {
      const next = new Map(before);
      next.delete(order);
      return next;
    });
    ends.push({ order, kind, what: about.what, status });
    if (ends.length > ENDS_KEPT) ends.shift();
    setSettledCount((count) => count + 1);
  };
  const ask = () => {
    schedule(async () => {
      try {
        const { status } = await deps.status(order);
        if (status !== "pending") {
          end(status);
          if (status === "paid") deps.bringToFront?.();
          return;
        }
      } catch {
        // network blip: ask again
      }
      if (now() - since > ORDER_POLL_FOR_MS) return end("unknown");
      ask();
    }, ORDER_POLL_MS);
  };
  ask();
}

/**
 * Konkord: the server stopped selling to this account after
 * its second refund (payments.mjs REFUND_LIMIT); said in its own words, so
 * nobody takes it for a fault of the page
 * @param err what the order request threw
 */
export function stoppedForRefunds(err: unknown) {
  return (
    (err as { status?: number } | undefined)?.status === 403 &&
    /repeated refunds/.test((err as Error | undefined)?.message ?? "")
  );
}

/** What the buyer reads then */
export const STOPPED_FOR_REFUNDS =
  "As compras desta conta estão pausadas: ela já teve duas compras reembolsadas. Se foi engano, fale com a gente no #ajuda do grupo Konkordh.";

/** The desktop app's "come to the front" (0.3.25+); nothing elsewhere */
export function bringAppToFront() {
  (
    window as { native?: { bringToFront?: () => void } }
  ).native?.bringToFront?.();
}

/** Whether this is the desktop app (it opens links in the browser itself) */
export function inDesktopApp() {
  return !!(window as { native?: unknown }).native;
}

/**
 * Konkord: the tab Mercado Pago's page will go in, opened on the click (one
 * opened after waiting for our server is blocked as a pop-up). None in the
 * Android app: its WebView has no tabs (window.open there handed back the
 * app's own window, and closing it on an error closed the app's page)
 */
export function payTab(android = isAndroidApp()) {
  return android ? null : window.open("", "_blank");
}

/**
 * Puts Mercado Pago's page in the tab, or wherever it can go
 * @returns whether it surely opened
 */
export function openPayPage(
  tab: Window | null,
  url: string,
  android = isAndroidApp(),
) {
  if (tab) {
    tab.opener = null;
    tab.location.href = url;
    return true;
  }
  // (the app hands any page off *.konkordh.com to the phone's browser and
  // stays where it is: Capacitor, allowNavigation)
  if (android) {
    window.location.href = url;
    return true;
  }
  return !!window.open(url, "_blank", "noreferrer");
}
