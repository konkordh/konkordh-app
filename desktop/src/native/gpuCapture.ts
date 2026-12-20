import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { release } from "node:os";
import { join } from "node:path";

import { app } from "electron";

import { config } from "./config";
import {
  flagText,
  isForgiven,
  windowsSuitsCardCapture,
} from "./gpuCaptureFlag";

/**
 * Konkord: screen capture on the graphics card (ZeroCopyDesktopCapture,
 * WebRtcAllowWgcUsingTexture) cuts the capture's cost to a quarter, but on
 * some graphics cards it kills the page or the graphics process. The page or the
 * graphics process dying soon after a screen is asked for turns it off on this
 * computer for good: a file in the app's folder, read at every start.
 * A file from before the page learned to send even frames is forgotten once
 * (see gpuCaptureFlag.ts).
 */
const SWITCH = "no-gpu-capture";
const FILE = "no-gpu-capture";
/** Written when the second try is given: a file written after it stays */
const TRIED_FILE = "gpu-capture-second-try";
/** A death this soon after asking for a screen is blamed on the capture */
export const CAPTURE_CRASH_MS = 60_000;

let askedAt = -Infinity;

const file = () => join(app.getPath("userData"), FILE);
const triedFile = () => join(app.getPath("userData"), TRIED_FILE);

/** Whether the second try was given on this computer already */
function tried() {
  try {
    return existsSync(triedFile());
  } catch {
    return true;
  }
}

/**
 * Once, at the start, before anything asks whether the capture is on: the
 * file written when a window of odd size took the page down (fixed on the
 * page) is removed, so this computer captures on the graphics card again
 * @returns whether a file was removed
 */
export function forgiveOldCaptureFlag() {
  if (process.platform !== "win32") return false;
  try {
    if (!existsSync(file())) return false;
    const text = readFileSync(file(), "utf8");
    if (!isForgiven(text, Date.now())) return false;
    // (a file with its reason: its one more try, remembered)
    if (!/^\S+$/.test(text.trim())) {
      if (tried()) return false;
      writeFileSync(triedFile(), new Date().toISOString());
    }
    rmSync(file());
    return true;
  } catch {
    // can't read or remove it: it stays off, as before
    return false;
  }
}

/** Whether this start captures the screen on the graphics card */
export function gpuCaptureOn() {
  if (process.platform !== "win32" || app.commandLine.hasSwitch(SWITCH))
    return false;
  // hardware acceleration off (in the settings, or by the app after the
  // graphics kept dying): nothing is drawn on the graphics card, so the
  // capture mustn't count on it either
  if (!config.hardwareAcceleration) return false;
  if (!windowsSuitsCardCapture(release())) return false;
  try {
    return !existsSync(file());
  } catch {
    return true;
  }
}

/** A screen (or window) was just asked for */
export function noteCaptureAsked() {
  askedAt = Date.now();
}

/** Whether a screen was asked for moments ago (a death now is the capture's) */
export function captureJustAsked(now = Date.now()) {
  return now - askedAt <= CAPTURE_CRASH_MS;
}

/**
 * Something died: if it was right after asking for a screen with the capture
 * on the graphics card, turn that off on this computer
 * @returns whether it was turned off now (the app should start again)
 */
export function blameCapture(now = Date.now()) {
  if (now - askedAt > CAPTURE_CRASH_MS || !gpuCaptureOn()) return false;
  try {
    writeFileSync(file(), flagText(now, "died", tried()));
  } catch {
    // can't remember it: this start still goes without it (the switch below)
  }
  return true;
}

/**
 * Konkord: a whole screen's capture ended by itself right after starting and
 * nothing died. The capture on the graphics card
 * is the first suspect: it is turned off on this computer
 * @returns "turned-off" (the app should start again) or "was-off" (it wasn't
 * the capture on the graphics card: nothing to change here)
 */
export function captureEndedEarly(now = Date.now()) {
  if (!gpuCaptureOn()) return "was-off" as const;
  try {
    writeFileSync(file(), flagText(now, "ended-early", tried()));
  } catch {
    // can't remember it: this start still goes without it (the switch)
  }
  return "turned-off" as const;
}

/** The switch for a start without it, when it couldn't be remembered */
export const NO_GPU_CAPTURE_ARG = `--${SWITCH}`;
