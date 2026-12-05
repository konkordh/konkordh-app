import { createSignal } from "solid-js";

import { registerSW } from "virtual:pwa-register";

import { desktopLog } from "@revolt/common/lib/desktopLog";

import {
  UPDATE_GIVE_UP_MS,
  UPDATE_STALLED_MS,
  applyUpdate,
} from "./applyUpdate";
import { pageOutdatedForSure } from "./pageVersion";

/**
 * Brings the new version in (reloads the page). `leaveWorker`: without
 * asking its worker to take over, for when another window of the app is on
 * screen (a window of an older version reloads when the worker changes)
 */
const [pendingUpdate, setPendingUpdate] =
  createSignal<(options?: { leaveWorker?: boolean }) => void>();

/**
 * Konkord: whether the update waiting is one the person would get something
 * from: the page on screen is older than what is published (see
 * pageVersion.ts). Only then is it offered; it still goes in by itself when
 * nobody would notice (ForceUpdate).
 */
const [pageOutdated, setPageOutdated] = createSignal(false);

/**
 * Konkord: an update was asked for and the page is reloading: the button says
 * "Updating…" at once
 */
const [updating, setUpdating] = createSignal(false);

export { pageOutdated, pendingUpdate, updating };

/** A page that is the published one may stop being it: look again */
const OUTDATED_CHECK_MS = 5 * 60_000;
let nextPageCheck: ReturnType<typeof setTimeout> | undefined;

/**
 * Is this page older than the published one? Asked now (a new worker just
 * showed up: something was published), then now and then
 */
async function checkPage() {
  // once outdated it stays so until the page reloads
  if (pageOutdated()) return;
  clearTimeout(nextPageCheck);
  nextPageCheck = undefined;
  // (for sure: a request that fails says nothing about the page)
  const outdated = await pageOutdatedForSure();
  if (outdated) setPageOutdated(true);
  else if (!pageOutdated() && !nextPageCheck)
    nextPageCheck = setTimeout(() => void checkPage(), OUTDATED_CHECK_MS);
}

/**
 * Konkord: a new version is around (its worker waits, or took over): it is
 * offered if this page is older than the published one, and goes in by
 * itself when nobody would notice (ForceUpdate)
 */
function offerUpdate() {
  void checkPage();
  setPendingUpdate(() => (options?: { leaveWorker?: boolean }) => {
    setUpdating(true);
    let tries = 0;
    applyUpdate({
      waiting: options?.leaveWorker ? undefined : registration?.waiting,
      skipWaiting: () => void updateSW(true),
      reload: () => {
        tries++;
        desktopLog(
          tries === 1
            ? "update: reloading into the new site version"
            : `update: still on the old page, reloading again (try ${tries})`,
        );
        location.reload();
      },
      schedule: (run, ms) => setTimeout(run, ms),
      // (only a recent one: a download link or a cancelled leave also fires
      // it, and nothing says the page stayed)
      leaving: () =>
        leavingAt !== undefined && Date.now() - leavingAt < UPDATE_STALLED_MS,
    });
    clearTimeout(giveUp);
    giveUp = setTimeout(() => {
      desktopLog("update: the page didn't reload, button back");
      setUpdating(false);
    }, UPDATE_GIVE_UP_MS);
  });
}

let giveUp: ReturnType<typeof setTimeout> | undefined;

/** the page started leaving (a reload on its way), see applyUpdate */
let leavingAt: number | undefined;
try {
  // (capture: before any page handler can stop it; one that cancels the
  // leaving is undone below)
  window.addEventListener("beforeunload", () => (leavingAt = Date.now()), true);
  window.addEventListener("beforeunload", (event) => {
    if (event.defaultPrevented) leavingAt = undefined;
  });
  window.addEventListener("pageshow", () => (leavingAt = undefined));
} catch {
  // no window (tests)
}

/**
 * Konkord: the worker waiting takes over and nothing reloads, for a page
 * that already is the published one (opened after the publish: only its
 * worker is the old one). Nobody else asks it to: it would wait until the
 * app closes.
 */
export function letWorkerIn() {
  if (registration?.waiting) void updateSW(true);
}

let registration: ServiceWorkerRegistration | undefined;

/**
 * Konkord: look for a new version of the site right now and wait (at most
 * `ms`) for it to download. The desktop app does this while its window is
 * still hidden behind the opening screen, so the app opens already up to date
 * instead of opening and then offering "Update"
 * @returns whether a new version is waiting
 */
export async function findUpdateNow(ms: number) {
  const until = Date.now() + ms;
  const left = () => Math.max(0, until - Date.now());
  const sleep = (wait: number) => new Promise((done) => setTimeout(done, wait));
  // the service worker registers a moment after the page loads
  while (!registration && left() > 0) await sleep(100);
  const r = registration;
  if (!r) return false;
  await Promise.race([r.update().catch(() => {}), sleep(left())]);
  const installing = r.installing;
  if (installing && !r.waiting) {
    await Promise.race([
      new Promise<void>((done) =>
        installing.addEventListener("statechange", () => {
          if (installing.state !== "installing") done();
        }),
      ),
      sleep(left()),
    ]);
  }
  // the page hears about it right after (onNeedRefresh)
  for (let i = 0; i < 10 && r.waiting && !pendingUpdate(); i++) await sleep(50);
  return !!r.waiting && !!pendingUpdate();
}

const updateSW = registerSW({
  onNeedRefresh: offerUpdate,
  // Konkord: a new worker taking over reloads nothing by itself (it may do
  // so minutes after it was asked to, with the person back on screen or in
  // a call by then): the page reloads when asked, or when nobody would
  // notice, and only if it is older than the published one
  onNeedReload: offerUpdate,
  onOfflineReady() {
    console.info("Stoat is ready to work offline :3");
    // toast to users
  },
  onRegistered(r) {
    registration = r;
    // Konkord: check for updates every minute; one found waits, see ForceUpdate
    setInterval(() => r!.update(), 60_000);
  },
});

// Konkord: a new worker that takes over within a minute of the page opening
// is, to the worker library, this page's own first one: it says nothing, and
// the page stayed on the old version for good. The browser says it always.
try {
  navigator.serviceWorker?.addEventListener("controllerchange", offerUpdate);
} catch {
  // no service workers here (a page without them is never served by one)
}
