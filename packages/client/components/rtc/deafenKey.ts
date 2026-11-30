/**
 * Konkord: a key that deafens / undeafens, one press each way (not held).
 * Heard in the app's window by the page, and with a game in front by the
 * desktop app's key hook (0.3.23+).
 */

/**
 * One press reported twice within this counts once: with the app's window in
 * front, the page and the desktop's hook both hear it
 */
export const DEAFEN_SAME_PRESS_MS = 400;

/**
 * The deafen key in use: none when the key that talks or mutes right now is
 * the same one (that key wins, a press would do both)
 */
export function activeDeafenKey(settings: {
  deafenKey?: string;
  pushToTalk: boolean;
  pushToTalkKey?: string;
  pushToMute: boolean;
  pushToMuteKey?: string;
}) {
  const key = settings.deafenKey;
  if (!key) return undefined;
  if (settings.pushToTalk && settings.pushToTalkKey === key) return undefined;
  if (
    !settings.pushToTalk &&
    settings.pushToMute &&
    settings.pushToMuteKey === key
  )
    return undefined;
  return key;
}

/**
 * A press of the deafen key → `toggle`, once per press however many times it
 * is reported; returns whether it toggled
 */
export function deafenPresses(toggle: () => void, now = () => Date.now()) {
  let last = -Infinity;
  return () => {
    const at = now();
    if (at - last < DEAFEN_SAME_PRESS_MS) return false;
    last = at;
    toggle();
    return true;
  };
}
