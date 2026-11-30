import {
  createEffect,
  createSignal,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
} from "solid-js";
import { Portal } from "solid-js/web";

import { useLingui } from "@lingui/solid/macro";
import { css } from "styled-system/css";

import { desktopLog } from "@revolt/common/lib/desktopLog";

import { Button, IconButton } from "@revolt/ui/components/design";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import {
  justCameBack,
  mayAutoUpdate,
  reloadIfOlderOnReturn,
} from "../../src/applyUpdate";
import { pageOutdatedForSure } from "../../src/pageVersion";
import {
  findUpdateNow,
  letWorkerIn,
  pageOutdated,
  pendingUpdate,
  updating,
} from "../../src/serviceWorkerInterface";

import { konkordVoice } from "./konkordVoice";
import { Banner } from "./SessionRestore";
import { useVoice } from "./state";

/**
 * In the scope of each account's push worker (`PushPrefix` in
 * client/NotificationsController.ts)
 */
const PUSH_WORKER_SCOPE = "/?@";

/**
 * Konkord: updates don't interrupt anyone. A new version of the site waits until
 * it can't be noticed: the app just opened, or nobody is looking and there's no
 * call. Until then it's offered, nothing more.
 *
 * Only a big change or a security fix is forced: we raise the minimum on the voice
 * server (its /status says so), and an app older than that updates right away,
 * even in a call (it comes back into the call by itself). The desktop app can only
 * restart to update.
 */

const CHECK_MS = 15_000;

/**
 * Whether a waiting version may go in without anyone noticing: only out of
 * sight. Going in right after opening was noticed: the panel appeared, went
 * away on "Connecting" and came back. Closing the app also brings it in.
 */
export function safeToUpdate(state: {
  inCall: boolean;
  hidden: boolean;
  /** Konkord: back on screen a moment ago, nothing touched (justCameBack) */
  justBack?: boolean;
}) {
  return !state.inCall && (state.hidden || !!state.justBack);
}

const IN_CALL_LOCK = "konkord.inCall";
/** Konkord: held while a page is on screen (see serviceWorker.ts) */
const ON_SCREEN_LOCK = "konkord.onScreen";

/** When a version last went in by itself (this window, across reloads) */
const AUTO_UPDATED_KEY = "konkord.autoUpdatedAt";

const TRIES_KEY = "konkord.updateTries";
const TRIES = 3;
const TRIES_WINDOW_MS = 10 * 60_000;

type Tries = { count: number; at: number };

function readTries(now: number): Tries {
  try {
    const tries = JSON.parse(
      localStorage.getItem(TRIES_KEY) ?? "null",
    ) as Tries | null;
    if (tries && now - tries.at < TRIES_WINDOW_MS) return tries;
  } catch {
    // no storage: every load counts as the first try
  }
  return { count: 0, at: now };
}

/**
 * Reload into the newest site. From the second try on the service worker and its
 * copies go too, in case they are what's stuck. A few tries and it stops: a page
 * reloading forever would be worse than an old one.
 * @returns whether it's trying (false: out of tries)
 */
export function reloadToUpdate(now = Date.now()) {
  const tries = readTries(now);
  if (tries.count >= TRIES) return false;
  try {
    localStorage.setItem(
      TRIES_KEY,
      JSON.stringify({ count: tries.count + 1, at: tries.at }),
    );
  } catch {
    // the guard needs storage: without it, a single try is all this load gets
  }
  void (async () => {
    // the new version is already here: this also reloads the page
    const waiting = pendingUpdate();
    if (waiting && tries.count === 0) {
      waiting();
      return;
    }
    if (tries.count > 0) {
      const registrations = await navigator.serviceWorker
        ?.getRegistrations()
        .catch(() => []);
      // (not each account's push worker, Stoat 0.17: without it nothing
      // notifies with the app closed until the next click in the app)
      await Promise.all(
        (registrations ?? [])
          .filter((r) => !r.scope.includes(PUSH_WORKER_SCOPE))
          .map((r) => r.unregister()),
      );
      const names = await caches?.keys().catch(() => [] as string[]);
      await Promise.all((names ?? []).map((name) => caches.delete(name)));
    } else {
      const registration = await navigator.serviceWorker
        ?.getRegistration()
        .catch(() => undefined);
      await registration?.update().catch(() => {});
    }
    location.reload();
  })();
  return true;
}

export function ForceUpdate() {
  const { t } = useLingui();
  const voice = useVoice();

  const native = () =>
    (
      window as {
        native?: {
          update?: { restart(): void; setInCall(inCall: boolean): void };
        };
      }
    ).native?.update;

  // the desktop app doesn't restart to install an update during a call
  createEffect(() => native()?.setInCall(!!voice.channel()));

  let timer: ReturnType<typeof setTimeout> | undefined;
  createEffect(() => {
    if (konkordVoice.updateRequired() !== "site") return;
    // a moment for the banner, and for a page already reloading by itself
    timer = setTimeout(() => reloadToUpdate(), 3000);
    onCleanup(() => clearTimeout(timer));
  });

  // a version waiting goes in when nobody would notice
  const [dismissed, setDismissed] = createSignal(false);
  // a new version going in reloads every tab: one in a call says so
  createEffect(() => {
    if (!voice.channel()) return;
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    void navigator.locks
      ?.request(IN_CALL_LOCK, { mode: "shared" }, () => held)
      .catch(() => {});
    onCleanup(() => release());
  });
  // Konkord: a page on screen says so too: a new version doesn't take over by
  // itself while someone may be using it (see serviceWorker.ts)
  const [onScreen, setOnScreen] = createSignal(!document.hidden);
  onMount(() => {
    const seen = () => setOnScreen(!document.hidden);
    document.addEventListener("visibilitychange", seen);
    onCleanup(() => document.removeEventListener("visibilitychange", seen));
  });
  createEffect(() => {
    if (!onScreen()) return;
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    void navigator.locks
      ?.request(ON_SCREEN_LOCK, { mode: "shared" }, () => held)
      .catch(() => {});
    onCleanup(() => release());
  });
  // Konkord: a tab back on screen (hidden for a while, or
  // frozen by the browser) looks for a new version at once and, if the page
  // is older, takes it in its first seconds back, before anything is
  // touched, instead of offering "Atualizar"
  let backAt: number | undefined;
  let touched = false;
  const justBack = () =>
    justCameBack({ backAt, now: performance.now(), touched });
  // Konkord: an older page back on screen reloads at once (see
  // reloadIfOlderOnReturn), without waiting for the new worker
  const reloadIfOlder = () =>
    reloadIfOlderOnReturn({
      online: navigator.onLine !== false,
      inCall: () => !!voice.channel(),
      justBack,
      // (4 s at most: a network still waking up says nothing)
      outdated: () =>
        pageOutdatedForSure(document, (url, init) =>
          fetch(url, { ...init, signal: AbortSignal.timeout(4000) }),
        ),
      callElsewhere: async () => {
        const locks = await navigator.locks?.query().catch(() => undefined);
        return !!locks?.held?.some((lock) => lock.name === IN_CALL_LOCK);
      },
      lastAuto: () => {
        try {
          const last = sessionStorage.getItem(AUTO_UPDATED_KEY);
          return last === null ? undefined : Number(last);
        } catch {
          return undefined;
        }
      },
      markAuto: (now) => {
        try {
          sessionStorage.setItem(AUTO_UPDATED_KEY, String(now));
        } catch {
          // no storage: as before
        }
      },
      now: () => Date.now(),
      reload: () => {
        desktopLog(
          "reloading into the new site version (just back on screen, older page)",
        );
        location.reload();
      },
    });
  onMount(() => {
    const back = (opening?: boolean) => {
      if (document.hidden) return;
      backAt = performance.now();
      touched = false;
      // (the desktop app's opening has its own way, behind its hidden window)
      if (!(opening && (window as { native?: unknown }).native))
        void reloadIfOlder();
      void findUpdateNow(4000).then(() => tryWaiting());
    };
    const backAgain = () => back();
    const hide = () => {
      if (document.hidden) backAt = undefined;
    };
    const touch = () => (touched = true);
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) back();
    };
    // just opened counts too: a browser opening its tabs again loads the
    // old version it kept, and the new one shows up a moment later
    back(true);
    document.addEventListener("visibilitychange", backAgain);
    document.addEventListener("visibilitychange", hide);
    document.addEventListener("resume", backAgain);
    window.addEventListener("pageshow", restored);
    window.addEventListener("pointerdown", touch, true);
    window.addEventListener("keydown", touch, true);
    onCleanup(() => {
      document.removeEventListener("visibilitychange", backAgain);
      document.removeEventListener("visibilitychange", hide);
      document.removeEventListener("resume", backAgain);
      window.removeEventListener("pageshow", restored);
      window.removeEventListener("pointerdown", touch, true);
      window.removeEventListener("keydown", touch, true);
    });
  });
  const tryWaiting = async () => {
    const waiting = pendingUpdate();
    // (read here, before any wait: this runs again when it changes)
    const outdated = pageOutdated();
    if (
      !waiting ||
      konkordVoice.updateRequired() ||
      !safeToUpdate({
        inCall: !!voice.channel(),
        hidden: document.hidden,
        justBack: justBack(),
      })
    )
      return;
    const locks = await navigator.locks?.query().catch(() => undefined);
    if (locks?.held?.some((lock) => lock.name === IN_CALL_LOCK)) return;
    // another window of the app on screen: the worker is left as it is (a
    // window of an older version reloads when the worker changes)
    const onScreenElsewhere = !!locks?.held?.some(
      (lock) => lock.name === ON_SCREEN_LOCK,
    );
    // asked again: "outdated" may be hours old, or a guess made with no
    // network, and a reload with no network leaves a hidden window on an
    // error page. Not outdated yet may only mean not checked yet, so that is asked too
    const older = navigator.onLine !== false && (await pageOutdatedForSure());
    if (!older) {
      // this page already is the published one: nothing to load, its new
      // worker takes over
      if (!outdated && !onScreenElsewhere) letWorkerIn();
      return;
    }
    // (the asking took a moment: still out of sight, or still just back?)
    if (!document.hidden && !justBack()) return;
    // once, then not for a while: see mayAutoUpdate
    try {
      const last = sessionStorage.getItem(AUTO_UPDATED_KEY);
      if (!mayAutoUpdate(last === null ? undefined : Number(last), Date.now()))
        return;
      sessionStorage.setItem(AUTO_UPDATED_KEY, String(Date.now()));
    } catch {
      // no storage: as before
    }
    desktopLog(
      document.hidden
        ? "reloading into the new site version (out of a call, hidden)"
        : "reloading into the new site version (out of a call, just back on screen)",
    );
    waiting({ leaveWorker: onScreenElsewhere });
  };
  createEffect(tryWaiting);
  onMount(() => {
    const check = setInterval(tryWaiting, CHECK_MS);
    document.addEventListener("visibilitychange", tryWaiting);
    onCleanup(() => {
      clearInterval(check);
      document.removeEventListener("visibilitychange", tryWaiting);
    });
  });

  // Konkord: in a portal, above the call card (#floating: from inside the
  // page the card covered it)
  return (
    <Portal>
      {/* the desktop app offers it in its title bar. Konkord: only to a page
          older than what is published: one opened after the publish already
          is the new version, only its service worker isn't yet */}
      <Show
        when={
          pendingUpdate() &&
          pageOutdated() &&
          !konkordVoice.updateRequired() &&
          !dismissed() &&
          !(
            (window as { native?: unknown }).native &&
            (
              window as { desktopConfig?: { get(): { customFrame?: boolean } } }
            ).desktopConfig?.get().customFrame
          )
        }
      >
        <Banner class={phoneWide}>
          <Symbol>update</Symbol>
          {/* Konkord: short, one line on a phone */}
          <span class={grow}>{t`New version ready.`}</span>
          <Button
            size="sm"
            isDisabled={updating()}
            onPress={() => pendingUpdate()?.()}
          >
            {updating() ? t`Updating…` : t`Update now`}
          </Button>
          <IconButton
            size="xs"
            variant="standard"
            onPress={() => setDismissed(true)}
          >
            <Symbol>close</Symbol>
          </IconButton>
        </Banner>
      </Show>
      <Show when={konkordVoice.updateRequired()}>
        <Banner class={phoneWide}>
          <Symbol>update</Symbol>
          <Switch>
            <Match when={konkordVoice.updateRequired() === "site"}>
              <span>{t`Updating Konkordh…`}</span>
            </Match>
            <Match when={native()}>
              <span>{t`This version of the app is too old for calls.`}</span>
              <Button size="sm" onPress={() => native()!.restart()}>
                {t`Update now`}
              </Button>
            </Match>
            <Match when={true}>
              <span>{t`This version of the app is too old for calls. Quit it from its icon by the clock and open it again: it updates by itself.`}</span>
            </Match>
          </Switch>
        </Banner>
      </Show>
    </Portal>
  );
}

/**
 * Konkord: the whole width on a phone; centred and narrow it took five lines
 * and covered the server banner
 */
const phoneWide = css({
  "@media (max-width: 600px)": {
    left: "8px",
    right: "8px",
    transform: "none",
    maxWidth: "none",
    borderRadius: "var(--borderRadius-lg)",
  },
});

const grow = css({ flexGrow: 1, minWidth: 0 });
