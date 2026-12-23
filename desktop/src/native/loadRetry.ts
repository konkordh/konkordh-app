import { type BrowserWindow, net } from "electron";

import { log } from "./recovery";

/** waits before loading the app again, by try (then the last one) */
export const LOAD_RETRY_MS = [3_000, 6_000, 12_000, 30_000];

/**
 * Konkord: a load that neither finishes nor fails by then counts as failed
 */
export const LOAD_STALL_MS = 20_000;

/**
 * Konkord: the same once the server has answered: the app is on its way, and
 * a slow connection needs longer than that for a first opening
 */
export const LOAD_SLOW_MS = 120_000;

/**
 * Konkord: the app's page didn't load (no internet on a first start, the
 * server down; usually the page's own cache opens it offline). Instead of an
 * empty black window: a page saying so, counting down, which loads the app
 * again by itself (sooner when the connection comes back) or on "Tentar
 * agora".
 * @param options.shown the "no connection" page is up (shows the window)
 * @param options.ownFrame the app draws its own title bar: so does the page
 * @param options.close the page's X, like the app's own (to the tray)
 */
export function retryFailedLoads(
  window: BrowserWindow,
  appUrl: URL,
  options: { shown: () => void; ownFrame: boolean; close: () => void },
) {
  let tries = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let poll: ReturnType<typeof setInterval> | undefined;
  let stall: ReturnType<typeof setTimeout> | undefined;
  /** the load going on failed (Chromium's error page "finishes" too) */
  let failed = false;
  const contents = window.webContents;
  const isApp = (url: string) => {
    try {
      return new URL(url).origin === appUrl.origin;
    } catch {
      return false;
    }
  };

  const stop = () => {
    clearTimeout(timer);
    clearInterval(poll);
    clearTimeout(stall);
    timer = poll = stall = undefined;
  };

  const loadApp = () => {
    stop();
    if (window.isDestroyed()) return;
    log(`window: loading the app again (try ${tries + 1})`);
    void window.loadURL(appUrl.toString()).catch(() => {
      // did-fail-load says what happened
    });
  };

  const failAfter = (ms: number) => {
    clearTimeout(stall);
    stall = setTimeout(() => {
      log(`window: the page neither loaded nor failed in ${ms / 1000} s`);
      showFailure();
    }, ms);
  };

  contents.on("did-start-navigation", (details) => {
    if (!details.isMainFrame || details.isSameDocument || !isApp(details.url))
      return;
    failed = false;
    failAfter(LOAD_STALL_MS);
  });

  /** the "no connection" (or "server down") page, then the app again */
  const showFailure = (serverStatus?: number) => {
    failed = true;
    const wait = LOAD_RETRY_MS[Math.min(tries, LOAD_RETRY_MS.length - 1)];
    tries++;
    stop();
    const page = offlineHtml(
      Math.round(wait / 1000),
      options.ownFrame,
      serverStatus,
    );
    void window
      .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`)
      .then(options.shown)
      .catch(() => {});
    timer = setTimeout(loadApp, wait);
    // the connection back: a moment for it to settle, then load
    let wasOffline = !net.isOnline();
    poll = setInterval(() => {
      const online = net.isOnline();
      if (online && wasOffline) {
        clearInterval(poll);
        clearTimeout(timer);
        timer = setTimeout(loadApp, 1_500);
      }
      wasOffline = !online;
    }, 1_000);
  };

  contents.on(
    "did-fail-load",
    (_event, code, description, url, isMainFrame) => {
      // -3: a newer load took its place, not a failure
      if (!isMainFrame || code === -3 || url.startsWith("data:")) return;
      log(`window: the page didn't load (${code} ${description})`);
      showFailure();
    },
  );

  // Konkord: the server answered, with an error instead of the app
  contents.on("did-navigate", (_event, url, httpResponseCode) => {
    if (!isApp(url)) return;
    if (httpResponseCode < 400) return failAfter(LOAD_SLOW_MS);
    log(`window: the server answered ${httpResponseCode} instead of the app`);
    showFailure(httpResponseCode);
  });

  // only a load without a failure starts the waits over
  contents.on("did-finish-load", () => {
    if (!isApp(contents.getURL())) return;
    clearTimeout(stall);
    if (!failed) tries = 0;
  });

  // drawn and in use: a picture that never arrives isn't a failed load
  contents.on("ipc-message", (_event, channel) => {
    if (channel === "app:ready") clearTimeout(stall);
  });

  // the buttons on the "no connection" page (it has no Node or preload)
  contents.on("page-title-updated", (event, title) => {
    if (!contents.getURL().startsWith("data:")) return;
    event.preventDefault();
    const action = title.split(":")[1];
    if (action === "retry") loadApp();
    else if (action === "min") window.minimize();
    else if (action === "close") options.close();
  });

  window.on("closed", stop);
}

export function offlineHtml(
  seconds: number,
  ownFrame = true,
  serverStatus?: number,
) {
  // reached the server, which answered an error: not the user's internet
  const title = serverStatus
    ? "O Konkordh está fora do ar"
    : "Sem conexão com o Konkordh";
  const detail = serverStatus
    ? `<p class="why">O servidor respondeu com erro ${serverStatus}. Não é a sua internet: já estamos sabendo e ele volta sozinho.</p>`
    : "";
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Konkordh</title>
<style>
  html, body { margin: 0; height: 100%; }
  body {
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    background: #0b0d10; color: #ececf1; font: 500 14px "Segoe UI", system-ui, sans-serif;
    user-select: none; cursor: default;
  }
  .top[hidden] { display: none; }
  .top { position: fixed; inset: 0 0 auto 0; height: 32px; display: flex; justify-content: flex-end; -webkit-app-region: drag; }
  .top button { -webkit-app-region: no-drag; width: 46px; border: 0; background: none; color: #a5a5ad; font-size: 14px; cursor: pointer; transition: background .15s ease-out; }
  .top button:hover { background: rgba(255, 255, 255, 0.08); }
  .top button.x:hover { background: #c42b1c; color: #fff; }
  .icon { width: 52px; height: 52px; color: #8b8b96; animation: sway 2.6s ease-in-out infinite; }
  h1 { margin: 14px 0 6px; font-size: 20px; font-weight: 700; }
  p { margin: 0; color: #9a9aa6; }
  p.why { max-width: 380px; margin-bottom: 6px; text-align: center; line-height: 1.4; }
  .again {
    margin-top: 18px; padding: 8px 18px; border: 0; border-radius: 8px;
    background: #7c3aed; color: #fff; font: 600 13px "Segoe UI", system-ui, sans-serif; cursor: pointer;
    transition: background .15s ease-out;
  }
  .again:hover { background: #8b5cf6; }
  @keyframes sway { 0%, 100% { transform: rotate(-6deg); } 50% { transform: rotate(6deg); } }
  @media (prefers-reduced-motion: reduce) { .icon { animation: none; } }
</style></head>
<body>
  <div class="top" ${ownFrame ? "" : "hidden"}>
    <button type="button" data-act="min" title="Minimizar">&#x2013;</button>
    <button type="button" class="x" data-act="close" title="Fechar">&#x2715;</button>
  </div>
  <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 8.8a15 15 0 0 1 4.2-2.6M10 5.1A15 15 0 0 1 22 8.8M5 12.5a10 10 0 0 1 5.2-2.7M14.8 10.2A10 10 0 0 1 19 12.5M8.5 16.1a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1"/><path d="M3 3l18 18"/></svg>
  <h1>${title}</h1>
  ${detail}
  <p id="wait">Tentando de novo em ${seconds} s…</p>
  <button type="button" class="again" data-act="retry">Tentar agora</button>
<script>
  let left = ${seconds};
  const wait = document.getElementById("wait");
  const tick = setInterval(() => {
    left--;
    wait.textContent = left > 0 ? "Tentando de novo em " + left + " s…" : "Tentando…";
    if (left <= 0) clearInterval(tick);
  }, 1000);
  addEventListener("online", () => { clearInterval(tick); wait.textContent = "A conexão voltou, abrindo…"; });
  let n = 0;
  for (const b of document.querySelectorAll("[data-act]"))
    b.addEventListener("click", () => {
      if (b.dataset.act === "retry") { clearInterval(tick); wait.textContent = "Tentando…"; }
      document.title = "act:" + b.dataset.act + ":" + ++n;
    });
  addEventListener("keydown", (e) => { if (e.key === "Enter") document.title = "act:retry:" + ++n; });
</script>
</body></html>`;
}
