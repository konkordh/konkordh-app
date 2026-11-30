import { Show } from "solid-js";

import { MicCompare } from "@revolt/app/interface/settings/user/voice/MicCompare";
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
        title="Antes da primeira call: teste seu microfone"
        minWidth={420}
        actions={[
          { text: "Agora não", onClick: () => voice.finishMicCheck(true) },
          { text: "Entrar na call", onClick: () => voice.finishMicCheck(true) },
        ]}
      >
        <MicCompare />
      </Dialog>
    </Show>
  );
}
