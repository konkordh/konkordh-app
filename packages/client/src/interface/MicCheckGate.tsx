import { Show } from "solid-js";

import { MicCompare } from "@revolt/app/interface/settings/user/voice/MicCompare";
import { onEscape } from "@revolt/modal";
import { useVoice } from "@revolt/rtc";
import { Dialog } from "@revolt/ui";

/**
 * Konkord: before the first call on this computer, test the microphone and
 * hear the noise suppressors (many people never notice how noisy their
 * microphone is). Asked once; it stays in Settings > Voice.
 */
export function MicCheckGate() {
  const voice = useVoice();

  // mounted only while shown: a Dialog kept with show=false catches clicks
  return (
    <Show when={voice.askMicCheck()}>
      <Dialog
        show
        onClose={() => voice.finishMicCheck(false)}
        title="Antes da primeira chamada: teste seu microfone"
        minWidth={420}
        actions={[
          { text: "Agora não", onClick: () => voice.finishMicCheck(true) },
          { text: "Entrar na chamada", onClick: () => voice.finishMicCheck(true) },
        ]}
      >
        <CloseOnEscape />
        <MicCompare />
      </Dialog>
    </Show>
  );
}

/** Esc closes the test, while it is on screen */
function CloseOnEscape() {
  const voice = useVoice();
  onEscape(() => voice.finishMicCheck(false));
  return null;
}
