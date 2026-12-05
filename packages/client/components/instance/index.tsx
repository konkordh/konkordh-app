import { useLingui } from "@lingui/solid/macro";
import { useBeforeLeave, useNavigate, useParams } from "@solidjs/router";
import {
  createContext,
  createMemo,
  createSignal,
  JSXElement,
  onCleanup,
  Show,
  useContext,
} from "solid-js";
import { Dynamic } from "solid-js/web";

import { CONFIGURATION } from "@revolt/common";
import { AppConfig, normalizeHost, STOAT_HOST } from "@revolt/common/lib/env";
import { LoadingScreen, useSnackbar } from "@revolt/ui";

import type { Client } from "@stoat/lib";

import {
  chooseRelay,
  forgetRelay,
  isRelayApi,
  relayApi,
  relayChosen,
  relayOrigin,
  setRelayActive,
} from "@revolt/common/lib/stoatRelay";
import Instance, { _newClient } from "./Instance";
import { firstThatAnswers } from "./hedge";
import { withTimeout } from "./withTimeout";

export const StoatOrigin = new URL(`https://${STOAT_HOST}`).origin;
export const DefaultURL = new URL(`https://${CONFIGURATION.DEFAULT_HOST}`);
export const DefaultHost = DefaultURL.host;
const DefRoute = `/i/${DefaultHost}/`;

const instanceContext = createContext<Instance>();
let appLoadedOnce = false;

export function InstanceContext(props: { children?: JSXElement }) {
  const params = useParams();
  const snackbar = useSnackbar();
  const nav = useNavigate();
  const { t } = useLingui();

  const [inst, setInst] = createSignal<Instance>();

  //Check Stoat instance
  const host = normalizeHost(params.host);

  // Konkord: the notice shown, removed once the server answers
  let notice: string | undefined;
  // Konkord: opened after another server had loaded (switching servers),
  // decided once: appLoadedOnce turns true after this one's first try too
  const switching = appLoadedOnce;
  function onError(e: unknown) {
    if ((e as Error).message === "Failed to fetch") {
      const hStr = `'${host || DefaultHost}'`;
      e = t`Couldn't fetch Stoat configuration from ${hStr}.`;
    }
    notice = snackbar.showError(e);
    if (switching) nav(-1);
  }

  // Konkord: one failed try (the PC's internet still coming up, a short
  // drop) left the app on the loading screen until it was reopened. Try
  // again by itself, and right away when the connection comes back.
  let tries = 0;
  const [failures, setFailures] = createSignal(0);
  let retry: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const tryNow = () => {
    clearTimeout(retry);
    retry = undefined;
    void load();
  };
  window.addEventListener("online", tryNow);
  const stop = () => {
    stopped = true;
    clearTimeout(retry);
    window.removeEventListener("online", tryNow);
  };
  onCleanup(stop);

  async function load() {
    //Redirect default instance
    //TODO This redirects ALL instance paths to default until multi-instance is ready
    // Replace with `if (host === DefaultHost)` when ready
    if (host) {
      stop();
      return nav(Instance.relPath(), { replace: true });
    }

    const attempt = ++tries;
    try {
      const appCfg: AppConfig = host
        ? await (await fetch(`https://${host}/.well-known/stoat`)).json()
        : { api: CONFIGURATION.DEFAULT_API_URL };

      // Konkord: Stoat directly, or through our server when the direct way
      // is blocked (see stoatRelay.ts); the way that worked last goes first
      const relay = host
        ? undefined
        : relayOrigin(CONFIGURATION.KONKORD_VOICE_URL);
      const ways = [appCfg.api];
      if (relay) {
        if (relayChosen()) ways.unshift(relayApi(relay));
        else ways.push(relayApi(relay));
      }

      // Konkord: the next way starts when the one before hasn't answered in
      // CONFIG_STAGGER_MS, the first answer wins (one after the other, a Stoat
      // swallowing half the requests took 30 s a round). Every failure
      // goes to the log, not only the first
      const { value: cli, index } = await firstThatAnswers(
        ways,
        async (api) => {
          // a new client each try: a failed initConfig keeps its failure
          const tried = _newClient(api);
          // an answer that never comes (a network that swallows the request)
          // left this screen waiting for good, with no failure to count
          await withTimeout(tried.initConfig(), CONFIG_TIMEOUT_MS);
          return tried;
        },
        CONFIG_STAGGER_MS,
        (api, e) =>
          console.warn(
            `[konkord] Stoat's configuration ${isRelayApi(api) ? "through our server" : "directly"} failed: ${e instanceof Error ? e.message : String(e)}`,
          ),
      );
      if (stopped || attempt !== tries) return;
      appCfg.api = ways[index];
      if (relay) {
        if (isRelayApi(appCfg.api)) {
          console.info("[konkord] Stoat through our server");
          // Konkord: remember it only when the direct way failed just now;
          // gone first, look at the direct way quietly, and when it answers
          // the next opening goes straight again (it stayed on the relay for
          // good for anyone opening the app every few days)
          if (ways[0] !== appCfg.api) chooseRelay();
          else {
            const direct = ways.find((api) => !isRelayApi(api))!;
            // still blocked: keep it (else every 3 days one slow opening)
            void withTimeout(fetch(direct), CONFIG_TIMEOUT_MS)
              .then((res) => (res.ok ? forgetRelay() : chooseRelay()))
              .catch(() => chooseRelay());
          }
        } else forgetRelay();
        setRelayActive(isRelayApi(appCfg.api) ? relay : undefined);
      }
      if (stopped || inst() || attempt !== tries) return;
      stop();
      if (notice) snackbar.dismiss(notice);
      setInst(new Instance(appCfg, cli, host, nav));
    } catch (e) {
      if (stopped || attempt !== tries) return;
      // switching to another server: go back, as before
      if (switching) {
        stop();
        onError(e);
        return;
      }
      setFailures((n) => n + 1);
      // from the 2nd failure the loading screen says why: the notice would cover it
      if (attempt === 2 && notice) snackbar.dismiss(notice);
      if (attempt === 1) onError(e);
      else console.error(e);
      retry = setTimeout(tryNow, configRetryDelay(attempt));
    }
  }

  void load().finally(() => (appLoadedOnce = true));

  //Finish init in reactive scope
  const instInit = createMemo(() => {
    const i = inst();
    if (i) i._init();
    return i;
  });

  return (
    <Show
      when={instInit()}
      fallback={
        <LoadingScreen
          withBar
          isStoat={(host || DefaultHost) === STOAT_HOST}
          configFailures={failures()}
        />
      }
    >
      <Dynamic component={instanceContext.Provider} value={instInit()}>
        <Redirect />
        {props.children}
      </Dynamic>
    </Show>
  );
}

/** Konkord: how long Stoat's configuration may take to come, one way */
const CONFIG_TIMEOUT_MS = 10_000;
/** Konkord: the next way is tried when the one before hasn't answered by then */
const CONFIG_STAGGER_MS = 3_000;

/**
 * Konkord: wait before trying the server again after the given failed try
 * (1 = the first): 2, 4, 8, 15 s, then every 30 s
 */
export function configRetryDelay(attempt: number) {
  return [2000, 4000, 8000, 15000][attempt - 1] ?? 30000;
}

const DEF_MARK = "_defInst";

function Redirect() {
  const inst = useInstance(),
    nav = useNavigate();

  useBeforeLeave((e) => {
    if (typeof e.to !== "string") return;

    if ((e.to + "/").startsWith(DefRoute)) {
      //Redirect default instance
      e.preventDefault();
      nav(Instance.relPath(e.to), { state: DEF_MARK });
    } else if (
      inst.host &&
      !e.to.startsWith("/i/") &&
      e.options?.state !== DEF_MARK
    ) {
      //Redirect relative path to instance path
      e.preventDefault();
      nav(inst.href(e.to, true));
    }
  });

  return <></>;
}

export const useInstance = () => useContext(instanceContext)!;
/** Konkord: for test pages that run a piece of the app without a server */
export { instanceContext as InstanceContextForTests };
