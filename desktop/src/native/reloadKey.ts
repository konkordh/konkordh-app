/**
 * Konkord: only Ctrl+F5 (or Ctrl+Shift+R; Cmd on a Mac) reloads the app.
 * F5 and Ctrl+R alone did it like in a browser, and a hand slipping on the
 * keyboard took the person out of the call for seconds (reported).
 * Once per press: the key coming up and a key held down asked again too.
 */
export function asksReload(input: {
  type: string;
  key: string;
  control: boolean;
  meta: boolean;
  shift: boolean;
  isAutoRepeat: boolean;
}) {
  return (
    input.type === "keyDown" &&
    !input.isAutoRepeat &&
    (input.control || input.meta) &&
    (input.key === "F5" || (input.shift && input.key.toLowerCase() === "r"))
  );
}
