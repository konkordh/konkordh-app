import os from "node:os";

import { BrowserWindow, app, dialog, ipcMain, screen } from "electron";

import { config } from "./config";
import { captureJustAsked, gpuCaptureOn } from "./gpuCapture";
import { log, logTail } from "./recovery";
import { relaunch } from "./relaunch";

/**
 * Konkord: what draws the app on this computer (graphics cards, their driver,
 * the screens) and what the computer is (system, processor, memory), in the
 * app's log at every start and for the reports (the page sends them, see
 * rtc/graphicsReport.ts in the client).
 *
 * A window that flickers, goes black or shows garbage breaks nothing the app
 * can notice: a user's notebook left no trace at all. Those are
 * nearly always about the graphics card, its driver or the screen's mode
 * (HDR, variable refresh rate, two graphics cards in a notebook), so that is
 * what gets written down, along with how many times the graphics process
 * died in this run (each time the window blinks).
 *
 * When the graphics process keeps dying, the app starts again drawing
 * without the graphics card ("hardware acceleration" off, the same switch as
 * in the settings) and says so: slower drawing beats a window that blinks.
 */

/** The graphics process dying this many times... */
const GONE_TOO_MANY = 3;
/** ...within this long turns hardware acceleration off (ms) */
const GONE_WINDOW_MS = 10 * 60_000;
/** Command line mark of the start that follows, to tell the person once */
const SAFE_ARG = "--graphics-safe";

export type GraphicsCard = {
  vendor: number;
  device: number;
  active: boolean;
  driver: string;
};

export type GraphicsScreen = {
  /** physical pixels */
  width: number;
  height: number;
  hz: number;
  scale: number;
  /** bits per colour: 10 or more is a deep colour / HDR mode */
  depth: number;
  hdr: boolean;
  /** a notebook's own panel */
  internal: boolean;
};

export type GraphicsFacts = {
  cards: GraphicsCard[];
  screens: GraphicsScreen[];
  /** how the window is drawn: by the graphics card or by the processor */
  compositing: string;
  hardwareAcceleration: boolean;
  gpuCapture: boolean;
  /** times the graphics process died since the app started */
  gpuGone: number;
  /** "win32 10.0.26100" */
  system: string;
  arch: string;
  cpu: string;
  threads: number;
  /** memory installed, GB */
  memory: number;
};

let gpuGone = 0;
let goneAt: number[] = [];
let restarting = false;

// this start is the one after the switch. The mark is taken off right away:
// other restarts (a frozen page, an update) copy the command line, and the
// notice would come back with each of them
const startedSafe = process.argv.includes(SAFE_ARG);
process.argv = process.argv.filter((arg) => arg !== SAFE_ARG);

type GpuInfo = {
  gpuDevice?: {
    vendorId?: number;
    deviceId?: number;
    active?: boolean;
    driverVersion?: string;
  }[];
};

function screens(): GraphicsScreen[] {
  return screen.getAllDisplays().map((display) => ({
    width: Math.round(display.size.width * display.scaleFactor),
    height: Math.round(display.size.height * display.scaleFactor),
    hz: Math.round(display.displayFrequency),
    scale: Math.round(display.scaleFactor * 100) / 100,
    depth: display.depthPerComponent,
    hdr: /hdr|pq|hlg|scrgb/i.test(String(display.colorSpace ?? "")),
    internal: display.internal === true,
  }));
}

export async function graphicsFacts(): Promise<GraphicsFacts> {
  // "basic" is what the app already knows; "complete" starts a process of
  // its own to ask the driver, which on a bad driver is one more thing to die
  const info = (await app.getGPUInfo("basic").catch(() => ({}))) as GpuInfo;
  const features = app.getGPUFeatureStatus() as unknown as Record<
    string,
    string
  >;
  const cpus = os.cpus();
  return {
    cards: (info.gpuDevice ?? []).map((card) => ({
      vendor: Number(card.vendorId) || 0,
      device: Number(card.deviceId) || 0,
      active: card.active === true,
      driver: String(card.driverVersion ?? ""),
    })),
    screens: screens(),
    compositing: String(features.gpu_compositing ?? ""),
    hardwareAcceleration: config.hardwareAcceleration,
    gpuCapture: gpuCaptureOn(),
    gpuGone,
    system: `${process.platform} ${os.release()}`,
    arch: process.arch,
    cpu: String(cpus[0]?.model ?? "")
      .replace(/\s+/g, " ")
      .trim(),
    threads: cpus.length,
    memory: Math.round(os.totalmem() / 1024 ** 3),
  };
}

/**
 * The graphics process died (not because of a screen capture, which has its
 * own answer in recovery.ts): too many times in a row, the app starts again
 * without hardware acceleration
 */
function tooManyGone(now = Date.now()) {
  goneAt = goneAt.filter((at) => now - at < GONE_WINDOW_MS).concat(now);
  return config.hardwareAcceleration && goneAt.length >= GONE_TOO_MANY;
}

export function initGraphics() {
  ipcMain.handle("graphics:facts", () => graphicsFacts());
  // the end of the app's log, when the person asks to send it
  ipcMain.handle("log:tail", () => logTail());

  app.on("child-process-gone", (_event, details) => {
    if (details.type !== "GPU") return;
    gpuGone++;
    // the page reports it (it knows whether reports may be sent)
    for (const window of BrowserWindow.getAllWindows())
      if (!window.isDestroyed())
        window.webContents.send("graphics:gone", gpuGone);

    // closed on purpose (the app quitting, the system) isn't dying
    if (details.reason === "clean-exit" || details.reason === "killed") return;
    // right after asking for a screen with the capture on the graphics card,
    // the capture is the suspect and recovery.ts answers (that capture off)
    if (restarting || (captureJustAsked() && gpuCaptureOn()) || !tooManyGone())
      return;
    restarting = true;
    log(
      `graphics process died ${goneAt.length} times in a row: hardware acceleration off, starting again`,
    );
    config.hardwareAcceleration = false;
    const visible = BrowserWindow.getAllWindows().some(
      (window) => !window.isDestroyed() && window.isVisible(),
    );
    const args = process.argv
      .slice(1)
      .filter((arg) => arg !== "--hidden" && arg !== SAFE_ARG)
      .concat(visible ? [] : ["--hidden"], SAFE_ARG);
    // a moment for the page to send its report and the setting to be saved
    setTimeout(() => {
      relaunch(args);
      app.exit(0);
    }, 1500);
  });

  void graphicsFacts().then((facts) =>
    log(`graphics: ${JSON.stringify(facts)}`),
  );
  // a screen plugged in, or its mode changed (HDR turned on): written again
  let timer: NodeJS.Timeout | undefined;
  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(
      () => log(`graphics (screens changed): ${JSON.stringify(screens())}`),
      2000,
    );
  };
  screen.on("display-added", changed);
  screen.on("display-removed", changed);
  screen.on("display-metrics-changed", changed);

  // this start is the one after the switch: said once, in a plain box
  if (startedSafe && !config.hardwareAcceleration) {
    log("started without hardware acceleration after the graphics kept dying");
    const tell = () =>
      void dialog.showMessageBox({
        type: "info",
        title: "Konkordh",
        message: "O vídeo deste computador estava falhando",
        detail:
          "O Konkordh reiniciou com a aceleração de hardware desligada para a tela parar de piscar. Tudo continua funcionando; só o desenho da tela fica por conta do processador.\n\nSe quiser religar depois (por exemplo, após atualizar o driver da placa de vídeo): Configurações > Área de trabalho > Aceleração de hardware.",
        buttons: ["Entendi"],
      });
    // started hidden (with Windows): said when the window is first opened
    const windows = BrowserWindow.getAllWindows().filter(
      (window) => !window.isDestroyed(),
    );
    if (windows.some((window) => window.isVisible())) tell();
    else for (const window of windows) window.once("show", tell);
  }
}
