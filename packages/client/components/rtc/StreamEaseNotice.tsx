import { Show, createEffect, createSignal, onCleanup } from "solid-js";

import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { Banner } from "./SessionRestore";
import { useVoice } from "./state";

const SHOWN_MS = 15_000;

/**
 * Konkord: says our stream went to 30 FPS by itself (streamEase.ts); goes
 * away by itself
 */
export function StreamEaseNotice() {
  const voice = useVoice();
  const [shown, setShown] = createSignal(false);

  createEffect(() => {
    if (!voice.streamEased()) {
      setShown(false);
      return;
    }
    setShown(true);
    const hide = setTimeout(() => setShown(false), SHOWN_MS);
    onCleanup(() => clearTimeout(hide));
  });

  return (
    <Show when={shown() && voice.streamEased()}>
      {(height) => (
        <Banner>
          <Symbol>speed</Symbol>
          <span>
            Seu PC estava pesado para 60 FPS: a transmissão passou para 30 FPS,
            ainda em {height()}p. Para voltar a 60, use a engrenagem da
            transmissão.
          </span>
        </Banner>
      )}
    </Show>
  );
}
