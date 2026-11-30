/**
 * Konkord: is there a newer version to download for this system? (pure part)
 *
 * macOS and Linux have no updater (updates.ts): the app only says there is a
 * new version and where it is. The answer comes from the public releases
 * (github.com/konkordh/konkordh), where a release only counts for a system
 * once it holds that system's file: Windows versions are published first.
 */

/** The file a release must hold for each system (publish-mac-linux.sh) */
export const SYSTEM_FILES: Record<string, string[]> = {
  darwin: ["Konkordh-mac.zip"],
  linux: ["Konkordh-linux.deb", "Konkordh-linux.zip"],
};

/** "v0.3.21" / "0.3.21" → [0, 3, 21]; undefined when it isn't a version */
export function parseVersion(text: unknown) {
  if (typeof text !== "string") return undefined;
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(text.trim());
  return match ? match.slice(1).map(Number) : undefined;
}

/** a is newer than b */
export function isNewer(a: number[], b: number[]) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

/**
 * The version to tell the person about, from GitHub's "latest release"
 * answer; undefined when there is nothing newer for this system (or the
 * answer isn't what was expected)
 */
export function newerRelease(
  release: unknown,
  current: string,
  platform: string,
): string | undefined {
  const files = SYSTEM_FILES[platform];
  const mine = parseVersion(current);
  if (!files || !mine || !release || typeof release !== "object") return;
  const { tag_name: tag, assets } = release as {
    tag_name?: unknown;
    assets?: unknown;
  };
  const theirs = parseVersion(tag);
  if (!theirs || !isNewer(theirs, mine) || !Array.isArray(assets)) return;
  const names = assets.map((asset) => (asset as { name?: unknown })?.name);
  if (!files.some((file) => names.includes(file))) return;
  return theirs.join(".");
}
