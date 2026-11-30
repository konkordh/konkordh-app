import { canShareScreen } from "../components/common/lib/browserSupport";

/**
 * Konkord: what the notice says. A phone or tablet can't share its screen
 * (iOS before 27); Safari on the Mac can, it just wasn't tested yet. The iPad
 * passes for a Mac in its user agent, so the feature decides, not the system
 */
export function webKitNoticeText(shareScreen = canShareScreen()) {
  return shareScreen
    ? "O Konkordh ainda não foi testado por completo no Safari. Se algo falhar, use o Chrome, o Edge ou o Firefox."
    : "Neste navegador o Konkordh funciona em parte: mensagens, ouvir e assistir lives. Transmitir, só pelo computador.";
}
