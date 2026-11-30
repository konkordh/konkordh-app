// Konkord: what the page didn't get to write before going away, kept for the
// next page (used by the State in ./index.tsx)

/**
 * Konkord: a store still waiting to be written when the page goes away is
 * kept here, in localStorage: it is the only storage that writes at once (a
 * write to the database started while the page unloads doesn't land; checked
 * with a reload 0.2 s after a click). The next page takes it from here.
 *
 * Each one is named like its place in the write queue, "<table>|<store>"
 * (the table is the account's, "@<user id>"), so an account never takes
 * what another one left. Before accounts had their own tables the name was
 * the store alone: one left by that version is taken once, by the account
 * that was signed in when its data moved to the new tables, on the page
 * that moved it. Anywhere else it is nobody's and goes away (a tab still on
 * the old version may write one at any time, whoever is signed in by then).
 */
const PENDING_WRITE = "konkord.pendingWrite.";

/** The session is written with no delay (and Stoat keeps its own copy) */
const NEVER_PENDING = ["auth"];

type PendingStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function keepPendingWrite(
  name: string,
  value: unknown,
  storage: Pick<PendingStorage, "setItem"> | undefined = safeLocalStorage(),
) {
  if (NEVER_PENDING.includes(name.slice(name.lastIndexOf("|") + 1))) return;
  try {
    storage?.setItem(PENDING_WRITE + name, JSON.stringify(value));
  } catch {
    // full or blocked: the choice of the last moment is lost, as before
  }
}

export function takePendingWrite(
  name: string,
  legacyName?: string,
  storage:
    | Pick<PendingStorage, "getItem" | "removeItem">
    | undefined = safeLocalStorage(),
): unknown {
  let taken: unknown;
  // the account's own first: it is the newer one
  for (const each of legacyName ? [name, legacyName] : [name]) {
    try {
      const kept = storage?.getItem(PENDING_WRITE + each);
      if (kept == null) continue;
      storage?.removeItem(PENDING_WRITE + each);
      taken ??= JSON.parse(kept) ?? undefined;
    } catch {
      // unreadable: as if nothing had been kept
    }
  }
  return taken;
}

export function dropPendingWrite(name: string) {
  try {
    safeLocalStorage()?.removeItem(PENDING_WRITE + name);
  } catch {
    // nothing kept
  }
}

/**
 * Konkord: what was kept for accounts no longer on this device goes away
 * with their tables (a draft would otherwise stay readable after signing
 * out), and what the version before left that no account is about to take
 * @param tables The tables of the accounts still here ("@<user id>")
 * @param keepLegacy Whether an account is about to take the old version's
 */
export function dropStrayPendingWrites(
  tables: string[],
  keepLegacy: boolean,
  storage:
    | Pick<Storage, "length" | "key" | "removeItem">
    | undefined = safeLocalStorage(),
) {
  try {
    if (!storage) return;
    const stray: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const name = storage.key(i);
      if (!name?.startsWith(PENDING_WRITE)) continue;
      const rest = name.slice(PENDING_WRITE.length);
      const bar = rest.lastIndexOf("|");
      if (bar === -1 ? !keepLegacy : !tables.includes(rest.slice(0, bar)))
        stray.push(name);
    }
    for (const name of stray) storage.removeItem(name);
  } catch {
    // blocked storage: nothing kept there either
  }
}

function safeLocalStorage() {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
