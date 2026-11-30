import type { InviteEntry } from "@revolt/rtc/konkordVoice";

/** whose invite brought this entry: an account, or a username (invite made elsewhere) */
export const inviterKey = (entry: InviteEntry) =>
  entry.inviter ?? `name:${entry.inviterName ?? "?"}`;

/**
 * The invite tree of a group: who each inviter brought (oldest first), the
 * tops to start from and how many people are under someone, at any depth.
 * Each person is in the record once (coming back counts in `again`)
 */
export function inviteTree(entries: InviteEntry[]) {
  const branches = new Map<string, InviteEntry[]>();
  for (const entry of entries) {
    const key = inviterKey(entry);
    const list = branches.get(key);
    if (list) list.push(entry);
    else branches.set(key, [entry]);
  }
  for (const list of branches.values()) list.sort((a, b) => a.at - b.at);

  /** everyone under an inviter, at any depth, nobody twice */
  function size(key: string, seen = new Set<string>([key])): number {
    let count = 0;
    for (const entry of branches.get(key) ?? []) {
      if (seen.has(entry.user)) continue;
      seen.add(entry.user);
      count += 1 + size(entry.user, seen);
    }
    return count;
  }

  // the tops: inviters who didn't come by an invite themselves (biggest
  // first), then anyone left out (a loop: A brought B, who later brought A
  // back after leaving)
  const cameBy = new Set(entries.map((entry) => entry.user));
  const roots = [...branches.keys()]
    .filter((key) => !cameBy.has(key))
    .sort((a, b) => size(b) - size(a));
  const reached = new Set<string>();
  const walk = (key: string) => {
    if (reached.has(key)) return;
    reached.add(key);
    for (const entry of branches.get(key) ?? []) walk(entry.user);
  };
  roots.forEach(walk);
  for (const key of branches.keys())
    if (!reached.has(key)) {
      roots.push(key);
      walk(key);
    }

  return { branches, roots, size };
}
