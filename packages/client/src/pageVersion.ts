/**
 * Konkord: is the page on screen older than what is published?
 *
 * A new service worker waiting doesn't say so: index.html always comes from
 * the network (it isn't kept by the worker), so a page opened after a publish
 * already runs the new code while the worker it found is still the old one.
 * The new worker then shows up seconds later and "A new version is ready"
 * was offered to a page that already was that version.
 *
 * The page is the published one while the index.html on the server still
 * points at the scripts this page was started from (their names carry a hash
 * of their content).
 */

/** File names of the scripts this page was started from */
export function ownScripts(doc: Pick<Document, "querySelectorAll">) {
  return [
    ...doc.querySelectorAll<HTMLScriptElement>('script[type="module"][src]'),
  ]
    .map((script) => script.getAttribute("src")?.split(/[?#]/)[0] ?? "")
    // Konkord: ours only (a path on this site): Cloudflare adds a module
    // script of its own to the page a browser gets, never to the
    // /index.html asked for below, so every page took itself for an old one
    .filter((src) => !/^[a-z][a-z0-9+.-]*:|^\/\//i.test(src))
    .map((src) => src.split("/").pop() ?? "")
    .filter((name) => name.length > 0);
}

/** Whether the published index.html no longer starts from these scripts */
export function outdated(scripts: string[], publishedHtml: string) {
  // can't tell what this page runs: say outdated, as before this check
  if (!scripts.length) return true;
  return !scripts.every((name) => publishedHtml.includes(`/${name}"`));
}

/**
 * Whether the page is older than the published one FOR SURE: the server
 * answered, and its index.html starts from other scripts. "Can't tell"
 * (offline, server down, a network that blinks) is not "outdated": a reload
 * with no network leaves a hidden window on an error page, and the update
 * was offered to pages that already were the published one.
 */
export async function pageOutdatedForSure(
  doc: Pick<Document, "querySelectorAll"> = document,
  get: typeof fetch = fetch,
) {
  try {
    const scripts = ownScripts(doc);
    if (!scripts.length) return false;
    const response = await get("/index.html", { cache: "no-store" });
    if (!response.ok) return false;
    const html = await response.text();
    // (an answer that is no page of ours: a proxy's error, a login wall)
    return /<script[^>]+type="module"/.test(html) && outdated(scripts, html);
  } catch {
    return false;
  }
}
