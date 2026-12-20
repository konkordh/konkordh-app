/**
 * Konkord: what the Tab key does (it lit one thing after the
 * other all over the app).
 *
 * On the main screen it does nothing (accepting a suggestion while writing is
 * handled before this, by the text box). With a window on top (a dialog, the
 * settings, the emoji picker: whatever has `data-tab-scope`), it goes through
 * that window only and around: it used to leave it for the screen behind. The
 * login pages are the browser's own.
 */
const FOCUSABLE =
  "a[href], button, input, select, textarea, [tabindex], [contenteditable=true]";

function reachable(scope: Element): HTMLElement[] {
  return [...scope.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(":disabled") &&
      !element.closest("[inert]") &&
      (element.checkVisibility?.({ visibilityProperty: true }) ?? true),
  );
}

export function onTabKey(event: KeyboardEvent) {
  if (
    event.key !== "Tab" ||
    event.defaultPrevented ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    /^(\/i\/[^/]+)?\/login(\/|$)/.test(location.pathname)
  )
    return;

  // (the last one opened is the one on top)
  const scope = [...document.querySelectorAll("[data-tab-scope]")]
    .filter((each) => !each.closest("[inert]"))
    .at(-1);
  const list = scope ? reachable(scope) : [];
  if (!list.length) return event.preventDefault();

  const [first, last] = [list[0], list.at(-1)!];
  const inside = scope!.contains(document.activeElement);
  const edge = event.shiftKey ? first : last;
  // in the middle of the window, the browser knows best
  if (inside && document.activeElement !== edge) return;
  event.preventDefault();
  (event.shiftKey ? last : first).focus();
}
