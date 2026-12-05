/**
 * Konkord: whether a service worker is one of the accounts' push workers
 * (client/NotificationsController.ts), which an update must never take away:
 * without it nothing notifies with the app closed until the next click in the
 * app. Stoat 0.18.2 moved them from `/assets/?@<id>` to `/assets/@<id>/`
 * (Safari drops the query); both are recognised, the old one may still be
 * around.
 * @param scope The registration's scope (a full URL)
 */
export function isPushWorkerScope(scope: string) {
  let url: URL;
  try {
    url = new URL(scope, "https://x/");
  } catch {
    return false;
  }
  return url.search.startsWith("?@") || /\/@[^/]+\/$/.test(url.pathname);
}
