/**
 * Konkord: how far the desktop app hears the push to talk key (desktop
 * 0.3.22+; see desktop/src/native/pushToTalk.ts).
 * - "global": with any window in front
 * - "wayland": heard, but Linux on Wayland only lets it through for some
 *   windows
 * - "needs-permission": macOS hasn't let the app hear keys yet
 * - "unavailable": the app's key hook didn't load or start
 * - "other-key": the hook runs, but doesn't know the chosen key
 * - "off": no key to hear (not in a call, or the feature is off)
 */
export type PushToTalkReach =
  | "global"
  | "wayland"
  | "needs-permission"
  | "unavailable"
  | "other-key"
  | "off";

const KNOWN: readonly string[] = [
  "global",
  "wayland",
  "needs-permission",
  "unavailable",
  "other-key",
  "off",
];

/** What the app said, or undefined when it isn't one of the answers */
export function toPushToTalkReach(value: unknown) {
  return typeof value === "string" && KNOWN.includes(value)
    ? (value as PushToTalkReach)
    : undefined;
}

/**
 * The page lets go of a held key when the app's window loses focus (as a
 * browser does): the key up may never arrive once another window is in
 * front, and the microphone stayed open. On Wayland too: the app hears the
 * key in some windows and not in others, and can't tell which is in front
 * (pressing it again there works where it is heard).
 * Heard everywhere ("global"), an older app (undefined) and "off" stay as
 * they were: holding the key while going to the game keeps the voice on.
 */
export function pushToTalkDropsOnBlur(reach?: PushToTalkReach) {
  return (
    reach === "needs-permission" ||
    reach === "unavailable" ||
    reach === "other-key" ||
    reach === "wayland"
  );
}

/**
 * Why the key isn't heard with another window in front, for the settings
 * (the app only knows during a call)
 */
export function pushToTalkReachNote(reach?: PushToTalkReach) {
  switch (reach) {
    case "needs-permission":
      return "Para a tecla funcionar com outra janela na frente, libere o Konkordh em Ajustes do Sistema > Privacidade e Segurança > Acessibilidade. Até lá ela só funciona com a janela do Konkordh na frente.";
    case "unavailable":
      return "Neste computador o app não conseguiu ouvir a tecla fora da própria janela: ela só funciona com a janela do Konkordh na frente.";
    case "other-key":
      return "Essa tecla só é ouvida com a janela do Konkordh na frente. Para falar com um jogo aberto, escolha outra tecla.";
    case "wayland":
      return "Neste sistema (Wayland) a tecla pode não ser ouvida com algumas janelas na frente.";
  }
}
