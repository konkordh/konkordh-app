import { contextBridge, ipcRenderer } from "electron";

import { version } from "../../package.json";
import type { Game } from "../native/activityGames";

contextBridge.exposeInMainWorld("native", {
  versions: {
    node: () => process.versions.node,
    chrome: () => process.versions.chrome,
    electron: () => process.versions.electron,
    desktop: () => version,
    // Konkord: build time (ISO)
    built: () => __DESKTOP_BUILT__,
  },

  minimise: () => ipcRenderer.send("minimise"),
  maximise: () => ipcRenderer.send("maximise"),
  close: () => ipcRenderer.send("close"),
  // Konkord 0.3.25: come to the front (a payment went through in the browser)
  bringToFront: () => ipcRenderer.send("window:bringToFront"),

  setBadgeCount: (count: number) => ipcRenderer.send("setBadgeCount", count),

  onceScreenPicker: (
    onScreenPick: (
      sources: {
        idx: number;
        name: string;
        isFullScreen: boolean;
        image?: string;
      }[],
    ) => void,
  ) => {
    const eventName = "screenPicker";
    ipcRenderer.removeAllListeners(eventName);
    ipcRenderer.once(eventName, (_, sources) => onScreenPick(sources));
  },
  screenPickerCallback: (idx: number, audio: boolean) =>
    ipcRenderer.send("screenPickerCallback", idx, audio),

  isWayland: () => ipcRenderer.invoke("getIsWayland"),

  // Konkord: a whole screen's capture ended by itself right after starting:
  // "turned-off" (the capture on the graphics card was on and is now off,
  // the app starts again in a few seconds) or "was-off"
  capture: {
    endedEarly: (): Promise<"turned-off" | "was-off"> =>
      ipcRenderer.invoke("capture:endedEarly"),
  },
  // Konkord: graphics cards, driver and screens of this computer, for the
  // error reports (see native/graphics.ts); `onGone` when the graphics
  // process dies (the window blinks), with how many times in this run
  graphics: {
    facts: () => ipcRenderer.invoke("graphics:facts"),
    onGone: (callback: (times: number) => void) => {
      ipcRenderer.removeAllListeners("graphics:gone");
      ipcRenderer.on("graphics:gone", (_, times: number) => callback(times));
    },
  },
  // Konkord: the end of the app's log, for "Enviar registro" in the settings
  log: {
    tail: (): Promise<string> => ipcRenderer.invoke("log:tail"),
    // the last run, when it stopped without closing (see native/lastEnd.ts)
    previousEnd: () => ipcRenderer.invoke("app:previousEnd"),
  },
  // Konkord: updates: restart to install one; not during a call
  update: {
    restart: () => ipcRenderer.send("update:restart"),
    setInCall: (inCall: boolean) => ipcRenderer.send("update:inCall", inCall),
    // the app is drawn: the window can appear
    appReady: () => ipcRenderer.send("app:ready"),
  },
  // Konkord: push to talk while another window (a game) has focus
  setPushToTalkKey: (key: string | null) =>
    ipcRenderer.send("setPushToTalkKey", key),
  // Konkord 0.3.23: the deafen key (one press each way) with a game in front
  setDeafenKey: (key: string | null) => ipcRenderer.send("setDeafenKey", key),
  onDeafenKey: (callback: () => void) => {
    ipcRenderer.removeAllListeners("deafenKey");
    ipcRenderer.on("deafenKey", () => callback());
  },
  // Konkord: audio of single programs for streams (Windows 10 2004+)
  appAudio: {
    supported: () => ipcRenderer.invoke("appAudio:supported"),
    sessions: () => ipcRenderer.invoke("appAudio:sessions"),
    windowProcess: (hwnd: number) =>
      ipcRenderer.invoke("appAudio:windowProcess", hwnd),
    // the PCM port arrives as a "konkord-app-audio-port" window message
    start: (id: string, mode: "include" | "exclude", pid?: number) =>
      ipcRenderer.send("appAudio:start", id, mode, pid),
    stop: (id: string) => ipcRenderer.send("appAudio:stop", id),
    // a capture stopped by itself (or was refused)
    onEnded: (callback: (id: string, reason: string) => void) => {
      ipcRenderer.removeAllListeners("appAudio:ended");
      ipcRenderer.on("appAudio:ended", (_, id: string, reason: string) =>
        callback(String(id), String(reason ?? "")),
      );
    },
  },
  // Konkord: the game being played (Windows; null elsewhere), for the friends
  // activity. Nothing is sent anywhere: the page decides what to share.
  activity: {
    current: (): Promise<Game | null> => ipcRenderer.invoke("activity:current"),
    // only when the game changes (start, stop, switch); returns unsubscribe
    onGame: (callback: (game: Game | null) => void) => {
      const listener = (_: unknown, game: Game | null) =>
        callback(game ?? null);
      ipcRenderer.on("activity:game", listener);
      ipcRenderer.send("activity:subscribe");
      return () => {
        ipcRenderer.removeListener("activity:game", listener);
      };
    },
  },
  // Konkord: processor / memory of the app, for the developer stats
  metrics: () => ipcRenderer.invoke("metrics"),
  onPushToTalk: (callback: (down: boolean) => void) => {
    ipcRenderer.removeAllListeners("pushToTalk");
    ipcRenderer.on("pushToTalk", (_, down: boolean) => callback(!!down));
  },
  // Konkord: whether the key is heard outside the app's window ("global",
  // "wayland", "needs-permission", "unavailable", "other-key", "off"; see
  // native/pushToTalk.ts): now, and at each change
  onPushToTalkReach: (callback: (reach: string) => void) => {
    ipcRenderer.removeAllListeners("pushToTalk:reach");
    ipcRenderer.on("pushToTalk:reach", (_, reach: string) =>
      callback(String(reach)),
    );
    void ipcRenderer
      .invoke("pushToTalk:reach")
      .then((reach) => callback(String(reach)));
  },
  // Konkord: "win32", "darwin" or "linux"
  platform: () => process.platform,
});

// Konkord: MessagePorts can't cross the context bridge, hand them to the page
// as window messages instead
ipcRenderer.on("appAudio:port", (event, data: { id: string }) => {
  window.postMessage(
    { type: "konkord-app-audio-port", id: data.id },
    "*",
    event.ports,
  );
});
