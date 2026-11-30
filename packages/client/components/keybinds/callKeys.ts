/**
 * Konkord: the keys the call has taken (hold to talk, hold to mute, deafen),
 * by `KeyboardEvent.code`. With a letter as one of them, pressing it with
 * nothing focused is that key's press and not the first letter of a message:
 * the message box took the focus and the letter, and from then on the deafen
 * key was "typing" and did nothing (CHAT_FOCUS_COMPOSITION).
 */
let taken: (code: string) => boolean = () => false;

/**
 * Who answers whether a key is the call's right now (rtc/state.tsx, while the
 * call's keys are listened to)
 */
export function setCallKeys(test: (code: string) => boolean) {
  taken = test;
}

/**
 * Whether this key is one of the call's right now
 */
export function isCallKey(code: string | undefined) {
  return !!code && taken(code);
}
