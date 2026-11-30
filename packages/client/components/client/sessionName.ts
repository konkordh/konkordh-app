/**
 * Konkord: the name a new login gets in Settings → Sessions, e.g.
 * "Konkordh (app do Windows)" or "Konkordh (Edge no Windows)". Stoat's
 * "Stoat for Web (chrome on Windows 10)" named our desktop app a browser, and
 * Windows 11 says "Windows NT 10.0" too, so only "Windows".
 * @param browser What detect-browser found (undefined: unknown)
 * @param desktop Our desktop app (window.native)
 * @param touch navigator.maxTouchPoints (an iPad says "Mac OS")
 */
export function sessionName(
  browser: { name: string; os?: string | null } | undefined | null,
  desktop: boolean,
  touch = 0,
  /** Konkord: the Android app (its WebView says "chromium-webview") */
  androidApp = false,
) {
  let os = browser?.os ?? "";
  if (os.startsWith("Windows")) os = "Windows";
  else if (os === "Mac OS") os = touch > 0 ? "iPad" : "Mac";
  else if (os === "Android OS") os = "Android";
  else if (os === "iOS") os = "iPhone";

  if (desktop) return `Konkordh (app do ${os || "computador"})`;
  if (androidApp) return "Konkordh (app do Android)";

  const names: Record<string, string> = {
    chrome: "Chrome",
    crios: "Chrome",
    "edge-chromium": "Edge",
    edge: "Edge",
    "edge-ios": "Edge",
    firefox: "Firefox",
    fxios: "Firefox",
    safari: "Safari",
    ios: "Safari",
    "ios-webview": "Safari",
    opera: "Opera",
    samsung: "Samsung Internet",
  };
  const name = browser ? (names[browser.name] ?? browser.name) : "";
  if (!name && !os) return "Konkordh (aparelho desconhecido)";
  return `Konkordh (${[name || "navegador", os].filter(Boolean).join(" no ")})`;
}
