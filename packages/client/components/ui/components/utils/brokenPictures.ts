import { createSignal } from "solid-js";

/**
 * Konkord: pictures the file server couldn't hand over.
 * A picture that failed is left out for a while (whoever shows it falls back
 * to another picture or to the name's initials) and tried again later, or as
 * soon as the network is back: the failure may have been the network's.
 */
export const BROKEN_RETRY_MS = 5 * 60_000;
/**
 * Konkord: the first failures are tried again sooner
 */
export const FIRST_RETRIES_MS = [5_000, 30_000];

const [broken, setBroken] = createSignal<ReadonlySet<string>>(new Set());
/** how many times each address failed */
const failures = new Map<string, number>();

/** This address didn't load (the exact one asked for) */
export function markBroken(src: string | undefined) {
  // a picked file or an inlined picture isn't the server's
  if (!src || /^(blob|data):/.test(src)) return;
  // no network: every picture fails, and none of them is broken
  if (globalThis.navigator?.onLine === false) return;
  if (broken().has(src)) return;
  const count = (failures.get(src) ?? 0) + 1;
  failures.set(src, count);
  setBroken(new Set([...broken(), src]));
  setTimeout(
    () => setBroken(new Set([...broken()].filter((other) => other !== src))),
    FIRST_RETRIES_MS[count - 1] ?? BROKEN_RETRY_MS,
  );
}

/**
 * Whether this picture failed to load a moment ago (reactive). Each address
 * on its own: a big GIF that failed (a busy file server) gives way to its
 * still preview, which may well load
 */
export function isBroken(src: string | undefined) {
  if (!src) return false;
  return broken().has(src);
}

/** The first picture that didn't fail, e.g. the group's photo, else the profile's */
export function firstWorking(...sources: (string | undefined)[]) {
  return sources.find((src) => src && !isBroken(src));
}

/** Every picture gets another try (the network is back; tests) */
export function forgetBroken() {
  failures.clear();
  if (broken().size) setBroken(new Set<string>());
}

globalThis.addEventListener?.("online", forgetBroken);
