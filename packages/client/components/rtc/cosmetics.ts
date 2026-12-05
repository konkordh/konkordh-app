/**
 * Konkord: profile customizations people wear (decoration around the
 * picture, nameplate behind the name, ...). Whoever shows
 * a person asks here; the people asked for within a moment go to our server
 * in one request, and the answer is kept for a few minutes.
 */
import { createSignal } from "solid-js";

import { asleep } from "@revolt/ui/components/utils/sleep";

import { type Worn } from "./cosmeticItems";
import { konkordVoice } from "./konkordVoice";

/** an answer is good for this long */
export const FRESH_MS = 5 * 60_000;
/** people asked for within this time go together */
const BATCH_MS = 60;
const MAX_BATCH = 100;
/** a failed question is asked again after this */
const RETRY_MS = 30_000;
/**
 * Konkord: how often the app asks our server who changed what they wear
 * (the other account in the call only saw a change minutes
 * later). A small question; nothing asked while the app is out of sight
 */
export const CHANGES_EVERY_MS = 10_000;

type Entry = { worn: Worn | null; at: number };
const known = new Map<string, Entry>();
const queue = new Set<string>();
const asking = new Set<string>();
/** changed while being asked: that answer may be the old look */
const dirty = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;
const [version, setVersion] = createSignal(0);

function schedule() {
  timer ??= setTimeout(flush, BATCH_MS);
}

async function flush() {
  timer = undefined;
  const ids = [...queue].slice(0, MAX_BATCH);
  for (const id of ids) {
    queue.delete(id);
    asking.add(id);
  }
  if (queue.size) schedule();
  if (!ids.length) return;
  try {
    const found = await konkordVoice.listCosmetics(ids);
    const at = Date.now();
    for (const id of ids)
      known.set(id, { worn: found[id] ?? null, at: dirty.has(id) ? 0 : at });
    setVersion((n) => n + 1);
  } catch {
    // asked again a little later; what was known stays shown meanwhile
    const at = Date.now() - FRESH_MS + RETRY_MS;
    for (const id of ids)
      known.set(id, { worn: known.get(id)?.worn ?? null, at });
  } finally {
    for (const id of ids) {
      asking.delete(id);
      dirty.delete(id);
    }
  }
}

/** the server's clock at its last answer about changes (0: none yet) */
let changesAt = 0;
let watching: ReturnType<typeof setInterval> | undefined;
let askingChanges = false;

/**
 * Asks who changed since the last time; their answers become old, so the
 * next look asks again (only people shown are asked: cosmeticsOf), still
 * showing what they wore until the new answer comes
 */
export async function askChanges() {
  if (typeof document !== "undefined" && document.hidden) return;
  // Konkord: nobody at the computer (sleep.ts): asked again within
  // CHANGES_EVERY_MS of coming back
  if (asleep()) return;
  if (!konkordVoice.canReport() || askingChanges) return;
  askingChanges = true;
  try {
    const { now, users, reset } = await konkordVoice.cosmeticsChanges(changesAt);
    const first = changesAt === 0;
    changesAt = now;
    // the first answer only sets the clock: everything was asked for just now
    const stale = (id: string) => {
      if (asking.has(id)) dirty.add(id);
      const entry = known.get(id);
      if (!entry) return false;
      known.set(id, { worn: entry.worn, at: 0 });
      return true;
    };
    let any = false;
    if (reset && !first) for (const id of [...known.keys()]) any = stale(id) || any;
    else for (const id of users) any = stale(id) || any;
    if (any) setVersion((n) => n + 1);
  } catch {
    // asked again next time
  } finally {
    askingChanges = false;
  }
}

function watchChanges() {
  if (watching || typeof window === "undefined") return;
  watching = setInterval(() => void askChanges(), CHANGES_EVERY_MS);
  // back on screen: at once (it wasn't asking while hidden)
  document.addEventListener("visibilitychange", () => void askChanges());
  void askChanges();
}

/**
 * What this person wears (follows the answers as they come); asks our
 * server when it isn't known yet or is old
 */
export function cosmeticsOf(userId: string | undefined): Worn | null {
  version();
  if (!userId || !konkordVoice.canReport()) return null;
  watchChanges();
  const entry = known.get(userId);
  if (
    (!entry || Date.now() - entry.at > FRESH_MS) &&
    !asking.has(userId) &&
    !queue.has(userId)
  ) {
    queue.add(userId);
    schedule();
  }
  return entry?.worn ?? null;
}

/** Right after putting something on: shown at once, no need to ask */
export function setWorn(userId: string, worn: Worn) {
  known.set(userId, {
    worn: Object.keys(worn).length ? worn : null,
    at: Date.now(),
  });
  setVersion((n) => n + 1);
}

/** (tests) forget everything */
export function forgetCosmetics() {
  changesAt = 0;
  askingChanges = false;
  dirty.clear();
  known.clear();
  queue.clear();
  asking.clear();
  clearTimeout(timer);
  timer = undefined;
  setVersion((n) => n + 1);
}
