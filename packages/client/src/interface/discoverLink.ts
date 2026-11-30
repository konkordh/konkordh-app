/**
 * Konkord: stt.gg only lets Stoat's own sites frame it (CSP frame-ancestors:
 * *.revolt.chat, stoat.chat), so on app.konkordh.com the Discover frame was
 * blank and in the Android app a black page (ERR_BLOCKED_BY_RESPONSE) with
 * back stuck
 */
export function discoverFramed(host = window.location.hostname) {
  return /(^|\.)(revolt|stoat)\.chat$/.test(host);
}

/**
 * Konkord: where the Discover button goes: stt.gg itself where it can't be
 * framed (a new tab; the Android app hands it to the phone's browser)
 */
export function discoverHref(path: string, framed = discoverFramed()) {
  return framed ? path : `https://stt.gg${path}`;
}
