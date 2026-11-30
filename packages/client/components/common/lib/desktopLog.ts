/**
 * Konkord: a line in the desktop app's own log (main.log, next to its other
 * notes), to find out afterwards what happened (the page reloading, the theme
 * coming from the account). Nothing in a browser.
 * @param text What happened (nothing about who)
 */
export function desktopLog(text: string) {
  if (!(window as { native?: unknown }).native) return;
  // the desktop app keeps the page's console errors (desktop recovery.ts)
  console.error(`[konkord] ${text}`);
}

/** How this page load started: "reload", "navigate", "back_forward"... */
export function pageLoadKind() {
  const entry = performance.getEntriesByType("navigation")[0] as
    | PerformanceNavigationTiming
    | undefined;
  return entry?.type ?? "unknown";
}
