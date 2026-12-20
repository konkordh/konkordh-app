/**
 * Konkord: why the app can't reach Stoat's servers, found on the loading
 * screen and said in plain Portuguese. A user's desktop app stayed on
 * "Connecting…" while stoat.chat answered everywhere else, and the only help
 * was an English page of Stoat's.
 */

export type ConnectionCheck = {
  /** the browser thinks there is a network */
  online: boolean;
  /** our server (this page's origin) answered */
  ownServer: boolean;
  /** stoat.chat answered at all (an opaque reply counts) */
  stoat: boolean;
  /**
   * Stoat's API asked the way the app asks it (its answer read): "ok", "slow"
   * (no answer in time: Stoat struggling) or "unreadable" (refused at
   * once while the opaque ask got through: something in between reads the
   * connection). Missing in older checks
   */
  stoatRead?: "ok" | "slow" | "unreadable";
  /** Stoat's live connection (messages arriving) opened, when it was tried */
  events?: boolean;
  /** this PC's clock minus our server's, in minutes (when it answered) */
  clockOffMinutes?: number;
};

export type ConnectionAdvice = {
  title: string;
  steps: string[];
};

const MINUTE = 60_000;

/**
 * Ask our server and stoat.chat, each with a time limit
 */
export async function checkConnection(
  stoatApi: string,
  fetcher: typeof fetch = fetch,
  now: () => number = Date.now,
  isOnline: () => boolean = () => navigator.onLine !== false,
  /** Stoat's live connection address, to try opening it too */
  eventsUrl?: string,
  openSocket: (url: string) => Promise<boolean> = socketOpens,
): Promise<ConnectionCheck> {
  const timed = (url: string, init: RequestInit) =>
    fetcher(url, {
      ...init,
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

  const [own, stoat, events, read] = await Promise.allSettled([
    timed("/voice-api/status", {}),
    // no-cors: any answer from the server counts, even one the page can't read
    timed(stoatApi, { mode: "no-cors" }),
    eventsUrl ? openSocket(eventsUrl) : Promise.resolve(undefined),
    // Konkord: and read, as the app does: a wait that runs out is Stoat
    // struggling, not the PC (the antivirus verdict was the only one left
    // when Stoat swallowed half the requests)
    timed(stoatApi, {}).then((res) => res.text()),
  ]);
  const stoatRead =
    read.status === "fulfilled"
      ? "ok"
      : (read.reason as Error)?.name === "TimeoutError" ||
          (read.reason as Error)?.name === "AbortError"
        ? "slow"
        : "unreadable";

  let clockOffMinutes: number | undefined;
  if (own.status === "fulfilled") {
    const date = Date.parse(own.value.headers.get("date") ?? "");
    if (!Number.isNaN(date))
      clockOffMinutes = Math.round((now() - date) / MINUTE);
  }

  return {
    online: isOnline(),
    ownServer: own.status === "fulfilled" && own.value.ok,
    stoat: stoat.status === "fulfilled",
    stoatRead,
    ...(eventsUrl
      ? { events: events.status === "fulfilled" && events.value === true }
      : {}),
    clockOffMinutes,
  };
}

/**
 * Whether a websocket to this address opens within 8 s (closed right away
 * after: without logging in, the server would hang up anyway)
 */
function socketOpens(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    let socket: WebSocket;
    const done = (opened: boolean) => {
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // already closed
      }
      resolve(opened);
    };
    const timer = setTimeout(() => done(false), 8000);
    try {
      socket = new WebSocket(url);
      socket.onopen = () => done(true);
      socket.onerror = () => done(false);
    } catch {
      done(false);
    }
  });
}

/** "3 horas", "1 dia", "12 minutos" */
function howLong(minutes: number) {
  const m = Math.abs(minutes);
  if (m >= 48 * 60) return `${Math.round(m / 1440)} dias`;
  if (m >= 120) return `${Math.round(m / 60)} horas`;
  return `${m} minutos`;
}

const KEEPS_TRYING =
  "O Konkordh continua tentando sozinho e entra assim que der.";

/**
 * What to tell the person, from what the check found
 * @param pcTime this PC's date and time, as text (shown when the cause may be the clock)
 */
export function explainConnection(
  check: ConnectionCheck,
  pcTime: string,
): ConnectionAdvice | undefined {
  const clock = check.clockOffMinutes;
  if (clock !== undefined && Math.abs(clock) >= 5) {
    return {
      title: `O relógio do seu PC está ${clock > 0 ? "adiantado" : "atrasado"} ${howLong(clock)}. Com a hora errada, as conexões seguras falham.`,
      steps: [
        'Windows: Configurações > Hora e idioma > Data e hora > ligue "Definir horário automaticamente" e clique em "Sincronizar agora".',
        KEEPS_TRYING,
      ],
    };
  }

  if (!check.online || (!check.ownServer && !check.stoat)) {
    return {
      title: "O seu PC não está alcançando nenhum servidor.",
      steps: [
        "Confira a internet (abra qualquer site no navegador).",
        `Confira a data e a hora do PC: agora ele diz ${pcTime}. Se estiver errado, ligue "Definir horário automaticamente" em Configurações > Hora e idioma.`,
        "Antivírus, firewall, VPN ou proxy podem estar bloqueando o Konkordh.",
        KEEPS_TRYING,
      ],
    };
  }

  if (!check.stoat) {
    return {
      title:
        "O seu PC não consegue falar com o stoat.chat, o servidor das mensagens. O Konkordh está no ar: o bloqueio está no caminho até ele.",
      steps: [
        "Abra stoat.chat no navegador. Se também não abrir, é a sua rede ou o provedor.",
        "Troque o DNS do PC para 1.1.1.1 ou 8.8.8.8, ou teste com a internet do celular.",
        "Antivírus ou firewall (Kaspersky, Avast, ESET, AdGuard): libere o Konkordh e o stoat.chat, ou desligue a verificação de conexões seguras (HTTPS).",
        "VPN ou proxy ligado: desligue e tente de novo.",
        KEEPS_TRYING,
      ],
    };
  }

  // Konkord: Stoat itself not answering in time: said before anything about
  // this PC
  if (check.stoatRead === "slow") return stoatStruggling("slow");

  if (check.events === false) {
    return {
      title:
        "O seu PC alcança o stoat.chat, mas não consegue abrir a conexão ao vivo dele (events.stoat.chat), por onde chegam as mensagens.",
      steps: [
        "Antivírus ou firewall (Kaspersky, Avast, ESET, AdGuard): libere o Konkordh e o stoat.chat, ou desligue a verificação de conexões seguras (HTTPS).",
        "Troque o DNS do PC para 1.1.1.1 ou 8.8.8.8, ou teste com a internet do celular.",
        "VPN ou proxy ligado: desligue e tente de novo.",
        KEEPS_TRYING,
      ],
    };
  }

  // everything answers: nothing found on this side
  if (check.events === true) return undefined;

  // Konkord: Stoat answering one time and not the next
  if (check.stoatRead === "ok") return stoatStruggling("unstable");

  return {
    title:
      "O stoat.chat responde, mas o Konkordh não consegue ler a resposta. Costuma ser antivírus ou firewall examinando as conexões seguras.",
    steps: [
      "Antivírus ou firewall (Kaspersky, Avast, ESET, AdGuard): libere o Konkordh e o stoat.chat, ou desligue a verificação de conexões seguras (HTTPS).",
      "VPN ou proxy ligado: desligue e tente de novo.",
      KEEPS_TRYING,
    ],
  };
}

/** Konkord: Stoat itself slow or unstable: nothing to do on this PC */
function stoatStruggling(how: "slow" | "unstable"): ConnectionAdvice {
  return {
    title:
      how === "slow"
        ? "O Stoat, o servidor das mensagens, está demorando para responder agora. Não é o seu PC nem a sua internet."
        : "O Stoat, o servidor das mensagens, está instável agora: responde uma vez e falha na outra. Não é o seu PC nem a sua internet.",
    steps: [
      "O Konkordh tenta pelo caminho direto e pelo servidor do Konkordh, e entra pelo primeiro que responder.",
      "Não precisa fazer nada: costuma passar em alguns minutos.",
    ],
  };
}

/**
 * Konkord: everything answers and the account is still opening, in its first
 * seconds: a slow answer from Stoat, or a busy PC. Nothing to do yet ("Feche
 * o Konkordh de vez" showed at 12 s and it went in by itself)
 */
export const SLOW_START_ADVICE: ConnectionAdvice = {
  title: "Está demorando um pouco mais que o normal para abrir.",
  steps: [
    "O seu PC alcança o Stoat: costuma ser o Stoat demorando para responder, ou o PC ocupado com outra coisa pesada.",
    "Não precisa fazer nada: o Konkordh entra sozinho assim que chegar a resposta.",
  ],
};

/** Konkord: SLOW_START_ADVICE turns into STUCK_ADVICE after this long */
export const STUCK_AFTER_MS = 40_000;

/**
 * Konkord: everything answers, yet the account doesn't finish opening (the
 * case of the 18/11 photo: Stoat's English notice and nothing else)
 */
export const STUCK_ADVICE: ConnectionAdvice = {
  title:
    "O seu PC alcança o Stoat, mas a sua conta ainda não terminou de abrir.",
  steps: [
    "Feche o Konkordh de vez (botão direito no ícone perto do relógio > Sair) e abra de novo.",
    "Se continuar, mande uma foto desta tela inteira, com a linha de baixo, para quem te passou o Konkordh.",
    KEEPS_TRYING,
  ],
};

/** Where the opening is, from the app's connection (see Controller.ts) */
export type LoadingStage = {
  /** "Connecting", "Reconnecting", "Disconnected", "Offline"... */
  state: string;
  /** failed tries in a row */
  failures: number;
  /** when the next try is (ms since 1970) */
  retryAt?: number;
  /** why the live connection last closed ("socket", "revolt:...") */
  lastError?: string;
};

const STATE_TEXT: Record<string, string> = {
  Connecting: "abrindo a conexão",
  Reconnecting: "tentando de novo",
  Disconnected: "esperando a próxima tentativa",
  Offline: "o aparelho diz que está sem internet",
  config: "buscando a configuração do Stoat",
};

/** One line for the bottom of the screen: a photo of it says where it stopped */
export function stageText(stage: LoadingStage, now: number) {
  const parts = [STATE_TEXT[stage.state] ?? stage.state];
  if (stage.failures)
    parts.push(stage.failures === 1 ? "1 falha" : `${stage.failures} falhas`);
  if (stage.retryAt && stage.retryAt > now)
    parts.push(
      `nova tentativa em ${Math.ceil((stage.retryAt - now) / 1000)} s`,
    );
  if (stage.lastError) parts.push(`erro ${stage.lastError}`);
  return parts.join(", ");
}

/** The report sent to our server when the screen stays (nothing about the person) */
export function stuckReportText(
  stage: LoadingStage,
  check: ConnectionCheck | undefined,
  seconds: number,
) {
  const yes = (value?: boolean) =>
    value === undefined ? "?" : value ? "1" : "0";
  return [
    `stage ${stage.state}`,
    `failures ${stage.failures}`,
    stage.lastError && `err ${stage.lastError}`,
    check &&
      `online ${yes(check.online)} own ${yes(check.ownServer)} stoat ${yes(check.stoat)} events ${yes(check.events)}`,
    check?.clockOffMinutes !== undefined && `clock ${check.clockOffMinutes}`,
    `after ${seconds}s`,
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * Konkord: the same advice for a phone (the Android app, or the site
 * in a phone's browser): "PC", Windows' settings and the tray icon mean
 * nothing there. The emulator showed "O seu PC não consegue…" in the app
 */
export function onPhone(
  userAgent = globalThis.navigator?.userAgent ?? "",
): boolean {
  return /Android|iPhone|iPad|iPod/i.test(userAgent);
}

const PHONE_STEPS: [RegExp, string | null | ((step: string) => string)][] = [
  // (keeps the time the phone shows: that's the point of the step)
  [
    /^Confira a data e a hora do PC: agora ele diz /,
    (step) =>
      `Confira a data e a hora do celular: agora ele diz ${/agora ele diz (.*?)\. Se /.exec(step)?.[1] ?? ""}. Se estiver errada, ligue "Definir horário automaticamente" nas configurações do celular, em Data e hora.`,
  ],
  [
    /^Windows: |Configurações > Hora e idioma/,
    'Nas configurações do celular, em Data e hora, ligue "Definir horário automaticamente".',
  ],
  [
    /^Troque o DNS do PC/,
    "Troque entre o Wi-Fi e os dados móveis: se um funcionar, o bloqueio está na outra rede.",
  ],
  [
    /^Antivírus/,
    'VPN, bloqueador de anúncios ou "DNS privado" ligado (configurações do celular, em Rede e internet): desligue e tente de novo.',
  ],
  // said in the step above
  [/^VPN ou proxy ligado/, null],
  [
    /^Feche o Konkordh de vez/,
    "Feche o Konkordh de vez (tire ele da lista de apps abertos) e abra de novo.",
  ],
];

/** the advice, said for a phone */
export function forPhone(advice: ConnectionAdvice): ConnectionAdvice {
  const words = (text: string) =>
    text
      .replace(/\bseu PC\b/g, "seu celular")
      .replace(/\bdo PC\b/g, "do celular")
      .replace(/\bo PC\b/g, "o celular");
  const steps: string[] = [];
  for (const step of advice.steps) {
    const rule = PHONE_STEPS.find(([match]) => match.test(step));
    const said = !rule
      ? words(step)
      : typeof rule[1] === "function"
        ? rule[1](step)
        : rule[1];
    if (said && !steps.includes(said)) steps.push(said);
  }
  return { ...advice, title: words(advice.title), steps };
}
