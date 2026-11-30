/**
 * Konkord: an invite opened in the browser by someone who then installs the
 * app. The browser can't hand anything to a program installed later, so the
 * site copies the invite's link when "Baixar para Windows" is clicked with an
 * invite waiting, and the app, the first time it ever opens, looks at the
 * clipboard for exactly that: one of our own invite links and nothing else.
 * Nothing read here leaves the computer.
 */

/** "/invite/<code>" or the fixed "/convite", as the site copies them */
const INVITE_PATH = /^\/(invite\/[A-Za-z0-9]{1,32}|convite)\/?$/;

/**
 * The invite's path, when the text is one of our invite links
 * @param text What the clipboard holds
 * @param origin Our site ("https://app.konkordh.com")
 * @returns "/invite/<code>" or "/convite"; nothing for any other text
 */
export function inviteFromText(text: string, origin: string) {
  const trimmed = text.trim();
  // a link and nothing around it: never a page of text that mentions one
  if (!trimmed || trimmed.length > 200 || /\s/.test(trimmed)) return undefined;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return undefined;
  }
  if (url.origin !== origin || url.search || url.hash) return undefined;
  return INVITE_PATH.test(url.pathname)
    ? url.pathname.replace(/\/$/, "")
    : undefined;
}
