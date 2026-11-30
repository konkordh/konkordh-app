/**
 * Konkord: bring the new version of the site in, for a page older than what
 * is published (the caller knows: see pageVersion.ts).
 *
 * The page is what loads the new version: index.html always comes from the
 * server, never from the service worker, so a reload is enough whatever
 * worker is in charge. The worker waiting is asked to take over, and the
 * page does NOT wait for it:
 *
 * - The desktop app, hidden in the tray, logged "reloading into the
 *   new site version" every 15 s for good and stayed on the old page. The
 *   new worker had already taken over by itself, so there was no waiting one
 *   left to ask and the request went nowhere.
 * - The same log 12 times in 2 min 15 s, and "Update" did nothing.
 *   This time the new worker WAS waiting, and stayed so: the browser lets it
 *   take over only once the one in charge is idle, and the page's own
 *   requests keep that one awake (up to 5 minutes).
 * - 24/11 (night): "Update" clicked in the desktop app, nothing on screen;
 *   clicked again a while later and it went in. A reload that doesn't take
 *   is asked again (a page that went away takes its timers with it).
 * @param waiting the service worker waiting to take over, if any
 * @param skipWaiting asks it to take over
 * @param reload reloads the page
 * - Two clicks again, the PC busy with heavy things: the new page
 *   took more than 5 s to come, and each retry started the reload over
 *   (a reload asked while one is on its way begins it again). A reload on
 *   its way (the page is leaving) is now left alone, until it looks stuck.
 * @param schedule runs something later (setTimeout); none: no second try
 * @param leaving whether the page has started leaving (the reload is on its
 * way: "beforeunload" came)
 */
export function applyUpdate(options: {
  waiting: unknown;
  skipWaiting: () => void;
  reload: () => void;
  schedule?: (run: () => void, ms: number) => void;
  leaving?: () => boolean;
}) {
  if (options.waiting) options.skipWaiting();
  options.reload();
  for (const ms of UPDATE_RETRY_MS)
    options.schedule?.(() => {
      if (ms < UPDATE_STALLED_MS && options.leaving?.()) return;
      options.reload();
    }, ms);
}

/** A reload still not gone in after these many ms is asked again */
export const UPDATE_RETRY_MS = [5_000, 12_000, 30_000];

/** A reload on its way this long is stuck: asked again even so */
export const UPDATE_STALLED_MS = 30_000;

/** "Updating…" gives up after this (the button comes back to be clicked) */
export const UPDATE_GIVE_UP_MS = 45_000;

/** An update that came in by itself is not tried again before this */
export const AUTO_UPDATE_GAP_MS = 5 * 60_000;

/**
 * Whether a version may be brought in by itself now: once, then not again
 * for a while. A page that still looks old after reloading (no network, a
 * publish caught half way) would otherwise reload every few seconds for as
 * long as nobody looks.
 * @param last when the last one went in (undefined: none)
 */
export function mayAutoUpdate(last: number | undefined, now: number) {
  return last === undefined || !(now - last < AUTO_UPDATE_GAP_MS) || now < last;
}

/**
 * Konkord: how long a tab just opened or back on screen (it was hidden, or
 * frozen by the browser) may still take a new version by itself: the reload
 * lands before the person has started anything (opening the
 * browser on an old tab, it showed "Atualizar" instead of updating). Long
 * enough for the new version to download; a click or a key ends it sooner
 */
export const RETURN_WINDOW_MS = 12_000;

/** Whether the tab came back on screen a moment ago, with nothing touched since */
export function justCameBack(state: {
  backAt: number | undefined;
  now: number;
  touched: boolean;
}) {
  return (
    state.backAt !== undefined &&
    !state.touched &&
    state.now - state.backAt <= RETURN_WINDOW_MS
  );
}

/**
 * Konkord (the Android app, opened again after hours, showed
 * "Atualizar"): a page back on screen that is older than the published one
 * just reloads. The page itself always comes from the network, so one small
 * request says it and the reload brings the new version at once; waiting for
 * the new worker to download everything first (several MB) outlasted the
 * moment on a phone's network. Same rules as any update going in by itself:
 * no call, nothing touched yet, once in a while.
 * @returns whether the page is reloading
 */
export async function reloadIfOlderOnReturn(deps: {
  /** No network: a reload would leave an error page */
  online: boolean;
  inCall: () => boolean;
  /** Back on screen a moment ago, nothing touched since */
  justBack: () => boolean;
  /** Older than the published one, for sure */
  outdated: () => Promise<boolean>;
  /** Another window of the app is in a call */
  callElsewhere: () => Promise<boolean>;
  lastAuto: () => number | undefined;
  markAuto: (now: number) => void;
  now: () => number;
  reload: () => void;
}) {
  if (!deps.online || deps.inCall() || !deps.justBack()) return false;
  if (!(await deps.outdated())) return false;
  // (the asking took a moment: still just back, still no call?)
  if (!deps.justBack() || deps.inCall() || (await deps.callElsewhere()))
    return false;
  if (!mayAutoUpdate(deps.lastAuto(), deps.now())) return false;
  deps.markAuto(deps.now());
  deps.reload();
  return true;
}
