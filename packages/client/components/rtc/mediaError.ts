// relative: the plain unit tests run without the app's "@revolt/…" names
import { systemOf } from "../common/lib/browserSupport";

export type MediaKind = "camera" | "microphone" | "screen";

/**
 * Konkord: the browser's device errors come in English ("Requested device
 * not found"); say what happened in Portuguese, like the rest of the app
 */
export function mediaError(
  e: unknown,
  device?: MediaKind,
  /** Konkord: opened by itself on joining a call, not by a click */
  options?: { joining?: boolean },
): unknown {
  const name = (e as Error | undefined)?.name;
  const thing =
    device === "camera"
      ? "câmera"
      : device === "microphone"
        ? "microfone"
        : device === "screen"
          ? "tela"
          : "dispositivo";
  // câmera / tela are feminine, microfone / dispositivo masculine
  const fem = device === "camera" || device === "screen";
  const the = `${fem ? "A" : "O"} ${thing}`;
  const toThe = `${fem ? "à" : "ao"} ${thing}`;
  let message: string | undefined;
  switch (name) {
    case "NotFoundError":
    case "DevicesNotFoundError":
      message =
        device === "camera"
          ? "Nenhuma câmera encontrada. Conecte uma webcam e tente de novo."
          : device === "microphone"
            ? "Nenhum microfone encontrado. Conecte um e tente de novo."
            : device === "screen"
              ? "Nenhuma tela ou janela disponível para compartilhar."
              : "Dispositivo não encontrado.";
      break;
    case "NotReadableError":
    case "TrackStartError":
      message =
        device === "screen"
          ? "Não foi possível capturar a tela. Tente de novo ou escolha outra janela."
          : `${the} está ${fem ? "ocupada" : "ocupado"} por outro programa. Feche-o e tente de novo.`;
      break;
    case "OverconstrainedError":
    case "ConstraintNotSatisfiedError":
      message = `${the} ${fem ? "escolhida" : "escolhido"} não está mais disponível. Escolha ${fem ? "outra" : "outro"} nas configurações de voz.`;
      break;
    case "NotAllowedError":
      message =
        device === "screen"
          ? blockedScreen()
          : options?.joining && device === "microphone"
            ? blockedMicrophone()
            : `O navegador bloqueou o acesso ${toThe}. Libere nas permissões do site.`;
      break;
    case "SecurityError":
      message = `O navegador bloqueou o acesso ${toThe}. Libere nas permissões do site.`;
      break;
    case "AbortError":
      message = `O acesso ${toThe} foi interrompido. Tente de novo.`;
      break;
    case "NotSupportedError":
      message = `Este navegador não permite usar ${the.toLowerCase()} aqui.`;
      break;
    // Konkord: LiveKit's own refusal when the call's pass has no such source
    // (the channel takes away "Vídeo" or "Falar"); it came in English
    case "PublishTrackError":
      if ((e as { status?: number }).status === 403) message = refused(device);
      break;
    // LiveKit's own error ("getDisplayMedia not supported") when the browser
    // has no such capture at all: the screen on the iPhone and the iPad
    // before iOS 27, and on Android
    case "DeviceUnsupportedError":
      message =
        device === "screen"
          ? "Este aparelho não transmite a tela. Transmita pelo computador."
          : `Este navegador não permite usar ${the.toLowerCase()} aqui.`;
      break;
  }
  return message ? new Error(message) : e;
}

/** Konkord: LiveKit's sources (TrackSource in its protocol) */
const SOURCES: Record<MediaKind, number> = { camera: 1, microphone: 2, screen: 3 };

/**
 * Konkord: whether the call's pass lets this be sent, checked before opening
 * the camera or the screen picker (else the person picks a screen and only
 * then hears no). Not known yet: LiveKit decides.
 */
export function mayPublish(
  permissions: { canPublish: boolean; canPublishSources: number[] } | undefined,
  device: MediaKind,
) {
  if (!permissions) return true;
  return (
    permissions.canPublish &&
    (permissions.canPublishSources.length === 0 ||
      permissions.canPublishSources.includes(SOURCES[device]))
  );
}

/** Konkord: the channel doesn't let this account send it */
export function refused(device?: MediaKind) {
  return device === "microphone"
    ? 'Este canal não deixa você falar (falta a permissão "Falar"). Peça a quem cuida do grupo.'
    : `Este canal não deixa você ${device === "camera" ? "ligar a câmera" : "transmitir a tela"} (falta a permissão "Vídeo"). Peça a quem cuida do grupo.`;
}

/**
 * Konkord: the microphone refused on joining: where to let it in (some
 * browsers, like Opera GX, never showed the question, or only as a small icon
 * in the address bar)
 */
function blockedMicrophone() {
  const system = systemOf();
  if (typeof window !== "undefined" && window.native) {
    if (system === "mac")
      return "O macOS bloqueou o microfone para o Konkordh, e ninguém está te ouvindo. Libere em Ajustes do Sistema > Privacidade e Segurança > Microfone (ligue o Konkordh) e entre na chamada de novo.";
    if (system === "linux")
      return "O sistema bloqueou o microfone para o Konkordh, e ninguém está te ouvindo. Confira nas configurações de som e de privacidade do sistema se o microfone está ligado e liberado para aplicativos, e entre na chamada de novo.";
    return "O Windows bloqueou o microfone para o Konkordh, e ninguém está te ouvindo. Libere em Configurações do Windows > Privacidade e segurança > Microfone (ligue \"Permitir que aplicativos da área de trabalho acessem o microfone\") e entre na chamada de novo.";
  }
  return `O navegador bloqueou o microfone, e ninguém está te ouvindo. Clique no ícone à esquerda do endereço do site (cadeado ou microfone riscado), escolha Permitir no microfone e recarregue a página. Se não aparecer, confira também ${
    system === "windows"
      ? "Configurações do Windows > Privacidade e segurança > Microfone"
      : system === "mac"
        ? "Ajustes do Sistema > Privacidade e Segurança > Microfone (o navegador precisa estar ligado lá)"
        : "nas configurações do sistema se o navegador pode usar o microfone"
  }.`;
}

/**
 * Konkord: the screen capture refused: by the system or the browser, and on
 * the Mac where the app is let in
 */
function blockedScreen() {
  const system = systemOf();
  const who =
    system === "windows"
      ? "O Windows"
      : system === "mac"
        ? "O macOS"
        : "O sistema";
  const where =
    system === "mac" && typeof window !== "undefined" && window.native
      ? " No Mac, o Konkordh precisa estar ligado em Ajustes do Sistema > Privacidade e Segurança > Gravação de Tela."
      : "";
  return `${who} ou o navegador recusou capturar essa tela. Tente de novo ou escolha uma janela.${where}`;
}
