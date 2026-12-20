import { Trans, useLingui } from "@lingui/solid/macro";
import {
  type JSXElement,
  For,
  JSX,
  Show,
  createEffect,
  createSignal,
  on,
  onCleanup,
  onMount,
} from "solid-js";
import { styled } from "styled-system/jsx";

import { useInstance } from "@revolt/instance";
import Instance from "@revolt/instance/Instance";
import { Button, Symbol, Text } from "@revolt/ui";

import { CONFIGURATION } from "@revolt/common";
import { desktopVersionText, webVersionText } from "@revolt/common/buildInfo";

import {
  ConnectionAdvice,
  ConnectionCheck,
  LoadingStage,
  SLOW_START_ADVICE,
  STUCK_ADVICE,
  STUCK_AFTER_MS,
  checkConnection,
  explainConnection,
  forPhone,
  onPhone,
  stageText,
  stuckReportText,
} from "./connectionCheck";

/** Konkord: after this long on the screen, our server is told where it stopped */
const STUCK_REPORT_SECONDS = 40;

import { KonkordMark } from "./KonkordMark";

/**
 * Stoat status page URL
 */
const STATUS_PAGE_URL = "https://status.stoat.chat";

/**
 * Connection troubleshooting knowledge base article
 */
const TROUBLESHOOTING_URL =
  "https://support.stoat.chat/kb/troubleshooting/connection-issues";

/**
 * Status API queried when the client is slow to connect
 */
const STATUS_API_URL = "https://stoat.chat/-/status";

/**
 * How long to wait for a proper connection before asking the status API
 */
const STATUS_PROBE_DELAY = 5_000;

/**
 * How long to wait before showing troubleshooting advice if an incident has not been reported by the status API yet
 */
const TROUBLESHOOTING_DELAY = 10_000;

/**
 * Partial API response we care about
 */
type StatusResponse = {
  status?: {
    current_incident_impact?: string;
    active_incidents?: {
      title: string;
      status: string;
      incident_at: string;
    }[];
  };
};

/**
 * Loading screen shown while the client connects for the first time.
 *
 * If the connection does not succeed within {@link STATUS_PROBE_DELAY}, and we
 * are on an eligible origin, the status API is queried and any ongoing incident
 * is shown so the user knows the outage isn't on their end.
 *
 * Additionally if the connection does not succeed within {@link TROUBLESHOOTING_DELAY},
 * a troubleshooting notice is shown to help the user diagnose their connection issues.
 * We also link to the support page there.
 */
/** Konkord: the desktop title bar, set by the app (ui can't import it) */
let windowBar: (() => JSXElement) | undefined;

/** Konkord: what loading screens with `withBar` show on top */
export function setLoadingScreenBar(bar: () => JSXElement) {
  windowBar = bar;
}

export function LoadingScreen(props: {
  /** Konkord: show the desktop title bar on top (screens before the app) */
  withBar?: boolean;
  isStoat?: boolean;
  /** Konkord: failed tries to get the server's configuration */
  configFailures?: number;
  /** Konkord: where the account's connection is (after the configuration) */
  stage?: () => LoadingStage | undefined;
  /** Konkord: tells our server the screen stayed (needs a signed-in account) */
  report?: (details: { kind: string; name: string; message: string }) => void;
}) {
  const instance = useInstance() as Instance | undefined;
  const { t } = useLingui();

  const [notice, setNotice] = createSignal<
    | { type: "incident"; impact: string; title: string }
    | { type: "troubleshooting" }
  >();

  // Konkord: after a couple of failed tries, find out why and say it
  const [found, setFound] = createSignal<ConnectionAdvice | "stuck">();
  const openedAt = Date.now();
  let lastCheck: ConnectionCheck | undefined;
  let checking = false;
  const runCheck = async (eventsUrl?: string) => {
    if (checking) return;
    checking = true;
    try {
      const result = await checkConnection(
        CONFIGURATION.DEFAULT_API_URL,
        fetch,
        Date.now,
        () => navigator.onLine !== false,
        eventsUrl,
      );
      lastCheck = result;
      // everything answers and the account still doesn't open: said in
      // Portuguese instead of Stoat's English notice (see advice)
      setFound(
        explainConnection(result, new Date().toLocaleString("pt-BR")) ??
          "stuck",
      );
    } catch {
      // keep what was said before
    }
    checking = false;
  };

  // Konkord: where it is, ticking each second (the next try counts down)
  const [now, setNow] = createSignal(Date.now());
  // everything answering yet not open: calm at first, "close it" only later
  const advice = () => {
    const what = found();
    const said =
      what !== "stuck"
        ? what
        : now() - openedAt < STUCK_AFTER_MS
          ? SLOW_START_ADVICE
          : STUCK_ADVICE;
    // Konkord: a phone has no PC, Windows settings or tray icon
    return said && onPhone() ? forPhone(said) : said;
  };
  const currentStage = (): LoadingStage =>
    props.stage?.() ?? {
      state: "config",
      failures: props.configFailures ?? 0,
    };
  onMount(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    // the configuration's answer may never come (and never count as a
    // failure): check anyway after a while
    const configCheck =
      props.configFailures !== undefined
        ? setTimeout(() => {
            if (!advice()) void runCheck();
          }, 12_000)
        : undefined;
    // still here: tell our server where it stopped, once (not when it
    // connected while the check ran: the screen is gone by then)
    let gone = false;
    const stuck = setTimeout(async () => {
      if (!lastCheck && !checking) await runCheck();
      if (gone) return;
      props.report?.({
        kind: "error",
        name: "StuckLoading",
        message: stuckReportText(
          currentStage(),
          lastCheck,
          STUCK_REPORT_SECONDS,
        ),
      });
    }, STUCK_REPORT_SECONDS * 1000);
    onCleanup(() => {
      gone = true;
      clearInterval(tick);
      clearTimeout(configCheck);
      clearTimeout(stuck);
    });
  });
  createEffect(
    on(
      () => props.configFailures ?? 0,
      (failures) => {
        // on the 2nd failure, then every 5th (the cause may change)
        if (failures < 2 || (failures > 2 && failures % 5)) return;
        void runCheck();
      },
    ),
  );

  // Konkord: the configuration came, but the live connection (where messages
  // arrive) doesn't open: check that too, after a while and then every 30 s
  onMount(() => {
    if (props.configFailures !== undefined) return;
    const eventsUrl = () => {
      try {
        return instance?.client?.configuration?.ws;
      } catch {
        return undefined;
      }
    };
    const first = setTimeout(() => void runCheck(eventsUrl()), 12_000);
    const again = setInterval(() => void runCheck(eventsUrl()), 30_000);
    onCleanup(() => {
      clearTimeout(first);
      clearInterval(again);
    });
  });

  // Konkord: the version only shows when loading is slow (it flashed by
  // unreadable on a normal start; it's also in the settings)
  const [slow, setSlow] = createSignal(false);

  /**
   * Label for a status impact level
   */
  const impactLabel = (impact: string) => {
    switch (impact) {
      case "operational":
        return t`All Systems Operational`;
      case "degraded_performance":
        return t`Degraded Performance`;
      case "partial_outage":
        return t`Partial Outage`;
      case "major_outage":
        return t`Major Outage`;
      case "maintenance":
        return t`Ongoing Maintenance`;
      default:
        return t`Unknown`;
    }
  };

  onMount(() => {
    const controller = new AbortController();

    // Check the status API for an ongoing incident.
    const statusTimer = setTimeout(async () => {
      //TODO Fetch status from current instance backend instead of only stoat.chat
      if (!props.isStoat && !instance?.isStoat) return;
      // Konkord: stoat.chat's status can't be read from another site (CORS):
      // it only filled the log with errors
      if (!location.hostname.endsWith("stoat.chat")) return;
      try {
        const res = await fetch(STATUS_API_URL, { signal: controller.signal });
        const data = (await res.json()) as StatusResponse;

        const impact = data?.status?.current_incident_impact;
        const active = (data.status?.active_incidents ?? []).filter(
          (i) => i.status !== "recovered",
        );

        if (impact && impact !== "operational" && active.length) {
          const newest = active.reduce((a, b) =>
            Date.parse(b.incident_at) > Date.parse(a.incident_at) ? b : a,
          );

          setNotice({ type: "incident", impact, title: newest.title });
        }
      } catch {
        // the troubleshooting timer handles this case
      }
    }, STATUS_PROBE_DELAY);

    // Still no incident so try troubleshooting
    const troubleshootingTimer = setTimeout(() => {
      setNotice((prev) => prev ?? { type: "troubleshooting" });
    }, TROUBLESHOOTING_DELAY);

    const slowTimer = setTimeout(() => setSlow(true), 3000);

    onCleanup(() => {
      clearTimeout(slowTimer);
      clearTimeout(statusTimer);
      clearTimeout(troubleshootingTimer);
      controller.abort();
    });
  });

  // Konkord: a random tip under the symbol, like Discord's loading screen
  // (read inside JSX: the translations may load after this screen appears)
  const tips = () => [
    t`Right click the microphone or headphones to change the device.`,
    t`Push to talk is in Settings, Voice & video.`,
    "O gatinho dourado ao lado dos botões da chamada é o Premium: voz e lives no nosso servidor no Brasil.",
    t`Click Watch on someone's stream to see it, the eye shows who is watching.`,
    t`Drag the stream window anywhere, it stays where you drop it.`,
    t`Right click the noise suppression button to pick the AI or Lightweight.`,
    t`Alt+F4 closes Konkordh, the X keeps it in the tray.`,
  ];
  const tipIndex = Math.floor(Math.random() * 7);
  const tip = () => tips()[tipIndex];

  const screen = () => (
    <Base>
      <Splash>
        <KonkordMark size={88} animated />
        <Text class="title" size="medium">
          {/* Konkord: in Portuguese from the first paint (the language
              loads later, with the settings) */}
          Conectando…
        </Text>
        {/* Konkord: what we found, instead of Stoat's English help page
            (in the column, so a long text pushes nothing off the screen) */}
        <Show when={advice()}>
          {(found) => (
            <Advice data-connection-advice>
              <Symbol size={28}>wifi_off</Symbol>
              <Text class="title" size="medium">
                {found().title}
              </Text>
              <Steps>
                <For each={found().steps}>{(step) => <li>{step}</li>}</For>
              </Steps>
            </Advice>
          )}
        </Show>
        <Show when={!notice() && !advice()}>
          <Tip>
            <Text class="label" size="small">
              <Trans>Did you know?</Trans>
            </Text>
            <span>{tip()}</span>
          </Tip>
        </Show>
      </Splash>

      {/* Konkord: which version is opening */}
      <Show when={slow()}>
        <Version data-loading-stage>
          {[
            webVersionText(),
            desktopVersionText(),
            stageText(currentStage(), now()),
          ]
            .filter(Boolean)
            .join(" · ")}
        </Version>
      </Show>

      <Show when={!advice() && notice()} keyed>
        {(current) =>
          current.type === "incident" ? (
            <NoticeContent
              symbol={
                current.impact === "maintenance"
                  ? "build"
                  : "running_with_errors"
              }
              fill={current.impact === "maintenance"}
              label={impactLabel(current.impact)}
              title={current.title}
              url={STATUS_PAGE_URL}
              action={<Trans>View status page</Trans>}
            />
          ) : (
            <NoticeContent
              symbol="wifi_off"
              label={t`This is taking longer than usual.`}
              title={t`You may be experiencing connection issues.`}
              url={TROUBLESHOOTING_URL}
              action={<Trans>Troubleshooting</Trans>}
            />
          )
        }
      </Show>
    </Base>
  );

  // Konkord: the desktop window's title bar (minimise, maximise, close) is
  // given by the app: before the app is up this screen is the whole window
  // and had none
  return (
    <Show when={props.withBar && windowBar} fallback={screen()}>
      <div
        style={{
          display: "flex",
          "flex-direction": "column",
          width: "100%",
          height: "100%",
        }}
      >
        {windowBar!()}
        {screen()}
      </div>
    </Show>
  );
}

/**
 * A notice that can be shown below the loading spinner
 */
function NoticeContent(props: {
  symbol: string;
  fill?: boolean;
  label: JSX.Element;
  title: JSX.Element;
  url: string;
  action: JSX.Element;
}) {
  return (
    <Notice>
      <Header>
        <Impact>
          <Symbol fill={props.fill} size={28}>
            {props.symbol}
          </Symbol>
          <Text class="label" size="large">
            {props.label}
          </Text>
        </Impact>
        <Text class="title" size="medium">
          {props.title}
        </Text>
      </Header>
      <Button
        variant="text"
        onPress={() => window.open(props.url, "_blank", "noopener,noreferrer")}
      >
        {props.action}
      </Button>
    </Notice>
  );
}

/**
 * Full-height container that keeps the spinner centred
 *
 * Konkord: this screen also shows before the theme loads (the theme needs the
 * server's configuration first): every colour and gap has a fallback, or a
 * slow start showed dark text on the dark background and the version on top
 * of the symbol
 */
const Base = styled("div", {
  base: {
    position: "relative",
    display: "flex",
    flexGrow: 1,
    minHeight: 0,
    // Konkord: "safe" and scrolling: a long explanation on a small window
    // stays readable from its top
    alignItems: "safe center",
    justifyContent: "center",
    overflowY: "auto",
    paddingBlock: "var(--gap-lg, 15px) 40px",
    height: "100%",
  },
});

/**
 * Konkord: symbol, status and tip, centred
 */
const Splash = styled("div", {
  base: {
    flexShrink: 0,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "var(--gap-md, 8px)",
    color: "var(--md-sys-color-on-surface, #e6e1e5)",
    animation: "konkord-splash-in .4s ease-out",
  },
});

const Version = styled("div", {
  base: {
    position: "absolute",
    bottom: "var(--gap-lg, 15px)",
    left: 0,
    right: 0,
    textAlign: "center",
    fontSize: "11px",
    color: "var(--md-sys-color-outline, #938f99)",
    fontVariantNumeric: "tabular-nums",
    pointerEvents: "none",
  },
});

const Tip = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "2px",
    maxWidth: "42ch",
    marginTop: "var(--gap-lg, 15px)",
    paddingInline: "var(--gap-lg, 15px)",
    textAlign: "center",
    color: "var(--md-sys-color-on-surface-variant, #cac4d0)",
    fontSize: "14px",

    "& > :first-child": {
      textTransform: "uppercase",
      letterSpacing: "0.06em",
      color: "var(--md-sys-color-primary, #a78bfa)",
    },
  },
});

/**
 * Incident notice
 */
const Notice = styled("div", {
  base: {
    position: "absolute",
    top: "calc(50% + 80px)",
    insetInline: 0,

    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "var(--gap-lg, 15px)",
    textAlign: "center",
    maxWidth: "42ch",
    marginInline: "auto",
    paddingInline: "var(--gap-lg, 15px)",
    color: "var(--md-sys-color-on-surface-variant, #cac4d0)",
  },
});

/**
 * Konkord: why it can't connect and what to try
 */
const Advice = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "var(--gap-md, 8px)",
    maxWidth: "46ch",
    marginTop: "var(--gap-lg, 15px)",
    paddingInline: "var(--gap-lg, 15px)",
    textAlign: "center",
    color: "var(--md-sys-color-on-surface-variant, #cac4d0)",
  },
});

/**
 * Konkord: what to try, one line each
 */
const Steps = styled("ul", {
  base: {
    margin: 0,
    paddingInlineStart: "1.2em",
    textAlign: "start",
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-sm, 4px)",
    fontSize: "14px",
    userSelect: "text",
  },
});

/**
 * Impact level and title
 */
const Header = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "var(--gap-md, 8px)",
  },
});

/**
 * Current incident impact level with symbol
 */
const Impact = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "var(--gap-md, 8px)",
    letterSpacing: "0.05em",
    color: "var(--md-sys-color-on-surface-variant, #cac4d0)",
  },
});
