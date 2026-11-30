/**
 * Konkord: what the app runs on, as reports (the desktop app gathers the
 * facts, see desktop/src/native/graphics.ts; a browser says what it can).
 *
 * A window that flickers or goes black breaks nothing the page can notice, so
 * it left no report at all (a user's notebook). What goes:
 * - "Graphics" and "Computer", once per start, with everything allowed
 *   ("full"): the graphics cards, the driver, the screens (size, refresh
 *   rate, scale, HDR), how the window is drawn; the system, the processor
 *   and the memory. Models of parts, nothing about the person. The server
 *   keeps them apart from the errors (kind "machine").
 * - "GraphicsProcessGone", when the graphics process dies (each time the
 *   window blinks): something broke, so it goes with "essential" too, but
 *   then without the computer's parts (they are only promised for "full").
 */

export type GraphicsFacts = {
  cards?: {
    vendor?: number;
    device?: number;
    active?: boolean;
    driver?: string;
  }[];
  screens?: {
    width?: number;
    height?: number;
    hz?: number;
    scale?: number;
    depth?: number;
    hdr?: boolean;
    internal?: boolean;
  }[];
  compositing?: string;
  hardwareAcceleration?: boolean;
  gpuCapture?: boolean;
  gpuGone?: number;
  system?: string;
  arch?: string;
  cpu?: string;
  threads?: number;
  memory?: number;
};

export type MachineReport = {
  kind: "machine" | "error";
  name: string;
  message: string;
};

/** The server keeps 200 characters of a message */
const MAX_TEXT = 200;
/** Reports of the graphics process dying, per start of the app */
const MAX_GONE_REPORTS = 3;
/** Waiting for the account to be signed in: how often, how many times */
const SIGNED_IN_EVERY_MS = 15_000;
const SIGNED_IN_TRIES = 40;

const VENDORS: Record<number, string> = {
  0x10de: "NVIDIA",
  0x1002: "AMD",
  0x1022: "AMD",
  0x8086: "Intel",
  0x1414: "Microsoft",
  0x5143: "Qualcomm",
};

const hex = (value: unknown) => (Number(value) || 0).toString(16);

/**
 * The server takes numbers of 5 digits or more for something about a person
 * and blanks them: versions keep their digits in groups of 4
 */
const shortRuns = (text: string) =>
  text.replace(/\d{5,}/g, (run) => run.match(/\d{1,4}/g)!.join("-"));

const line = (parts: (string | false | undefined)[]) =>
  shortRuns(parts.filter(Boolean).join(", ")).slice(0, MAX_TEXT);

/**
 * The graphics cards and the screens in one line the server keeps whole (its
 * cleaning takes out anything but letters, digits and plain punctuation)
 * @param facts From the desktop app
 * @param gpu The card in use as the browser names it, if it does
 */
export function graphicsText(facts: GraphicsFacts, gpu?: string) {
  const cards = facts.cards ?? [];
  const active = cards.find((card) => card.active) ?? cards[0];
  // the other cards' makers, once each; Windows' own software card is on
  // every computer and says nothing
  const others = [
    ...new Set(
      cards
        .filter((card) => card !== active && card.vendor !== 0x1414)
        .map((card) => VENDORS[card.vendor ?? 0] ?? hex(card.vendor)),
    ),
  ];
  const name =
    gpu ||
    (active
      ? `${VENDORS[active.vendor ?? 0] ?? hex(active.vendor)} ${hex(active.device)}`
      : "unknown");
  const screens = (facts.screens ?? [])
    .slice(0, 3)
    .map(
      (screen) =>
        `${screen.width}x${screen.height} ${screen.hz}Hz x${screen.scale}` +
        (screen.hdr ? " hdr" : "") +
        ((screen.depth ?? 8) > 8 ? ` ${screen.depth}bit` : "") +
        (screen.internal ? " own" : ""),
    );
  const extra = (facts.screens?.length ?? 0) - screens.length;
  return line([
    `gpu ${name}`,
    others.length > 0 && `also ${others.join("+")}`,
    active?.driver && `driver ${active.driver}`,
    `screens ${screens.join("; ") || "none"}${extra > 0 ? ` +${extra}` : ""}`,
    `draw ${facts.compositing || "unknown"}`,
    `hw ${facts.hardwareAcceleration === false ? "off" : "on"}`,
    `capture ${facts.gpuCapture ? "gpu" : "cpu"}`,
  ]);
}

/** The system, the processor and the memory in one line */
export function computerText(facts: GraphicsFacts) {
  return line([
    `${facts.system || "unknown"} ${facts.arch ?? ""}`.trim(),
    `cpu ${(facts.cpu || "unknown").replace(/\((R|TM)\)/gi, "")} x${facts.threads ?? 0}`,
    `ram ${facts.memory ?? 0}GB`,
  ]);
}

export type Browser = {
  navigator: {
    userAgent?: string;
    platform?: string;
    hardwareConcurrency?: number;
    deviceMemory?: number;
  };
  screen: { width: number; height: number };
  devicePixelRatio?: number;
};

/** What a browser tells (no driver, no refresh rate, memory only roughly) */
export function browserTexts(browser: Browser, gpu?: string) {
  const ua = browser.navigator.userAgent ?? "";
  // Konkord: our Android app (a WebView: "Version/4.0" comes before its
  // Chrome, it read as "Safari 4")
  const app = /KonkordhAndroid\/([\d.]+)/.exec(ua);
  const family =
    /(Edg|OPR|Firefox)\/(\d+)/.exec(ua) ??
    (app ? /(Chrome)\/(\d+)/.exec(ua) : null) ??
    /(Chrome|Version)\/(\d+)/.exec(ua) ??
    [];
  const name = family[1] === "Version" ? "Safari" : (family[1] ?? "browser");
  const scale = Math.round((browser.devicePixelRatio ?? 1) * 100) / 100;
  return {
    graphics: line([
      `gpu ${gpu || "unknown"}`,
      `screen ${Math.round(browser.screen.width * scale)}x${Math.round(browser.screen.height * scale)} x${scale}`,
      app ? `in the Android app ${app[1]}` : "in a browser",
    ]),
    computer: line([
      `${name} ${family[2] ?? ""}`.trim(),
      browser.navigator.platform || "unknown",
      `threads ${browser.navigator.hardwareConcurrency ?? 0}`,
      // browsers round it and stop at 8
      browser.navigator.deviceMemory !== undefined &&
        `ram about ${browser.navigator.deviceMemory}GB`,
    ]),
  };
}

/** Konkord: the desktop app's last run, when it stopped without closing */
type PreviousEnd = { lastLineAt?: string; lastLine?: string; version?: string };

type Native = {
  graphics?: {
    facts?: () => Promise<GraphicsFacts>;
    onGone?: (callback: (times: number) => void) => void;
  };
  log?: { previousEnd?: () => Promise<PreviousEnd | undefined> };
};

export type GraphicsReportsOptions = {
  /** Sends a report (it applies the person's choice of how much goes) */
  send: (report: MachineReport) => void;
  /** Whether a report can leave now (signed in) */
  canSend: () => boolean;
  /** Whether everything may go ("full"): the computer's parts only then */
  full: () => boolean;
  /** The card in use as the browser names it */
  gpu?: () => string | undefined;
  /** The desktop app's bridge; without it, what the browser tells */
  native?: Native;
  browser?: Browser;
};

export function installGraphicsReports(options: GraphicsReportsOptions) {
  const { send, canSend, full } = options;
  const graphics = options.native?.graphics;
  const facts = () =>
    graphics?.facts ? graphics.facts().catch(() => undefined) : undefined;
  const gpu = () => {
    try {
      return options.gpu?.();
    } catch {
      return undefined;
    }
  };

  // once per start, as soon as there is an account to send it with
  let tries = 0;
  const atStart = async () => {
    if (!canSend()) {
      if (++tries < SIGNED_IN_TRIES) setTimeout(atStart, SIGNED_IN_EVERY_MS);
      return;
    }
    // Konkord: the app vanished with no error anywhere; since 0.3.27
    // it knows when its last run stopped without closing
    const ended = await options.native?.log
      ?.previousEnd?.()
      .catch(() => undefined);
    if (ended?.lastLineAt)
      send({
        kind: "error",
        name: "AppEndedUnsaid",
        message: line([
          `app ${ended.version ?? "?"} stopped without closing`,
          `last line ${ended.lastLineAt}`,
          ended.lastLine?.slice(0, 160),
        ]),
      });
    if (!full()) return;
    const found = await facts();
    if (found) {
      send({
        kind: "machine",
        name: "Graphics",
        message: graphicsText(found, gpu()),
      });
      send({ kind: "machine", name: "Computer", message: computerText(found) });
    } else if (!graphics && options.browser) {
      const texts = browserTexts(options.browser, gpu());
      send({ kind: "machine", name: "Graphics", message: texts.graphics });
      send({ kind: "machine", name: "Computer", message: texts.computer });
    }
  };
  void atStart();

  let gone = 0;
  graphics?.onGone?.(async (times) => {
    if (++gone > MAX_GONE_REPORTS) return;
    const found = full() ? await facts() : undefined;
    send({
      kind: "error",
      name: "GraphicsProcessGone",
      message: line([
        `died ${times >= 3 ? "3 or more times" : times === 2 ? "twice" : "once"} this run`,
        found && graphicsText(found, gpu()),
      ]),
    });
  });
}
