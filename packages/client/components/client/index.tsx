import {
  type JSXElement,
  Accessor,
  createContext,
  createEffect,
  createSignal,
  onCleanup,
  Show,
  useContext,
} from "solid-js";

import type { Client, User } from "@stoat/lib";

import { useInstance } from "@revolt/instance";
import { useModals } from "@revolt/modal";
import { useState } from "@revolt/state";
import { LoadingScreen } from "@revolt/ui";
import { setLight } from "@revolt/ui/components/utils/sleep";

import { desktopLog } from "@revolt/common/lib/desktopLog";

import { pageOutdatedForSure } from "../../src/pageVersion";
import {
  findUpdateNow,
  letWorkerIn,
  pendingUpdate,
} from "../../src/serviceWorkerInterface";

import ClientController from "./Controller";

const UPDATED_ON_OPEN = "konkord.updatedOnOpen";
/** How long the opening screen waits for a new version of the site */
const FIND_UPDATE_MS = 5000;

/**
 * Konkord: desktop app opening (its window hidden until we say ready): a new
 * version of the site found now goes in right away, once per opening
 * (sessionStorage lasts while the window does). True: the page is reloading
 */
async function updateWhileHidden() {
  try {
    if (sessionStorage.getItem(UPDATED_ON_OPEN)) return false;
    sessionStorage.setItem(UPDATED_ON_OPEN, "1");
  } catch {
    return false;
  }
  // the page itself always comes from the network: opened after a publish it
  // already is the new version, only its worker may be the old one. Asked
  // first (one small request): the window shows at once, and a new worker
  // takes over in the background, with no reload.
  // (2 s at most: a network that hangs keeps the window hidden no longer)
  const outdated = await pageOutdatedForSure(document, (url, init) =>
    fetch(url, { ...init, signal: AbortSignal.timeout(2000) }),
  );
  if (!outdated) {
    void findUpdateNow(FIND_UPDATE_MS).then((found) => {
      if (!found) return;
      desktopLog(
        "opening: the page already is the published version, its new worker takes over without a reload",
      );
      letWorkerIn();
    });
    return false;
  }
  if (!(await findUpdateNow(FIND_UPDATE_MS))) return false;
  const update = pendingUpdate();
  if (!update) return false;
  // Konkord: the desktop app shows the window by itself after 12 s; past
  // that the app is on screen, maybe already in use: never reload it then,
  // the "Atualizar" button stays
  if (performance.now() > SHOWN_BY_ITSELF_MS) {
    desktopLog(
      "opening: a new site version, but the window already shows: the update button instead",
    );
    return false;
  }
  desktopLog("opening: a new site version goes in before the window shows");
  update();
  return true;
}

/** Konkord: by then the desktop app may have shown its window (it waits 12 s) */
const SHOWN_BY_ITSELF_MS = 10_000;

/**
 * Konkord: a browser may bring back a copy of the page it kept (a tab
 * restored, the window reopened). The published one then goes in as the app
 * opens, once per tab, instead of being offered right after.
 */
async function reloadIfStale() {
  try {
    if (sessionStorage.getItem(UPDATED_ON_OPEN)) return;
  } catch {
    return;
  }
  const outdated = await pageOutdatedForSure(document, (url, init) =>
    fetch(url, { ...init, signal: AbortSignal.timeout(4000) }),
  );
  // (later than that the app is in use: the button, as before)
  if (!outdated || performance.now() > SHOWN_BY_ITSELF_MS) return;
  // (someone already typing, a login say: nothing is taken from them)
  if ((document.activeElement as HTMLInputElement | null)?.value) return;
  try {
    sessionStorage.setItem(UPDATED_ON_OPEN, "1");
  } catch {
    return;
  }
  location.reload();
}

export type { default as ClientController } from "./Controller";
export { androidPushOk, useNotifications } from "./NotificationsController";
export { SoundContext, SoundController, useSound } from "./Sounds";

const clientContext = createContext(null! as ClientController);

/**
 * Mount the modal controller
 */
export function ClientContext(props: {
  children: JSXElement;
  preLoad: JSXElement;
}) {
  const { openModal } = useModals();
  const state = useState();
  const instance = useInstance();
  const [ready, setReady] = createSignal(false);

  const controller = new ClientController(state, instance, setReady);
  onCleanup(() => controller.dispose());

  // Konkord: in a browser (the desktop app has its own way, below)
  if (!(window as { native?: unknown }).native) void reloadIfStale();

  // Konkord: light mode (a setting and a button in the user bar, for
  // weaker PCs): customizations and animated photos move only under the
  // pointer (ui/styles.css reads this mark; Avatar reads `light`)
  createEffect(() => {
    const on = !!state.settings.getValue("konkord:cosmetics_hover_only");
    document.documentElement.toggleAttribute("data-cosmetics-hover", on);
    setLight(on);
  });

  // Konkord: tell the desktop app its window can appear: the app is on screen,
  // or the login is. Two frames, so it's drawn by then.
  createEffect(() => {
    if (!controller.lifecycle.loadedOnce() && controller.isLoggedIn()) return;
    void (async () => {
      const update = (
        window as { native?: { update?: { appReady?: () => void } } }
      ).native?.update;
      if (!update?.appReady) return;
      // Konkord: the window is still hidden: a new version of the site goes in
      // now (once per opening), not as an "Update" button right after
      if (await updateWhileHidden()) return;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => update.appReady?.()),
      );
    })();
  });

  // Konkord: no popup with Stoat's release notes (in English, about Stoat's
  // app, on top of whatever invite a new account came with); ours are in the
  // Konkordh group's #novidades

  createEffect(() => {
    const policy = controller.lifecycle.policyAttentionRequired();
    if (policy) {
      const [changes, acknowledge] = policy;

      openModal({
        type: "policy_change",
        changes,
        acknowledge,
      });
    }
  });

  return (
    <clientContext.Provider value={controller}>
      <Show when={ready()} fallback={<LoadingScreen withBar />}>
        {props.children}
      </Show>
      {props.preLoad}
    </clientContext.Provider>
  );
}

/**
 * Get various lifecycle objects
 * @returns Lifecycle information
 */
export function useClientLifecycle() {
  return useContext(clientContext);
}

/**
 * Get the currently active client
 * @returns Client
 */
export function useClient(): Accessor<Client> {
  const instance = useInstance();
  return () => instance.client;
}

/**
 * Get the currently logged in user
 * @returns User
 */
export function useUser(): Accessor<User | undefined> {
  const instance = useInstance();
  return () => instance.client.user;
}

/**
 * Plain API client with no authentication
 * @returns API Client
 */
export function useApi() {
  return useContext(clientContext).api;
}

export const IS_DEV = import.meta.env.DEV;
