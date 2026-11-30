import { createEffect, createSignal, onCleanup, Show } from "solid-js";

import { useLingui } from "@lingui/solid/macro";

import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { Banner } from "./SessionRestore";
import { useVoice } from "./state";

const SHOWN_MS = 10_000;

/**
 * Konkord: says why our stream got smaller; goes away by itself (the stream
 * comes back up by itself too, without a word)
 */
export function StreamFitNotice() {
  const { t } = useLingui();
  const voice = useVoice();
  const [shown, setShown] = createSignal(false);

  createEffect(() => {
    if (!voice.streamFit()) {
      setShown(false);
      return;
    }
    setShown(true);
    const hide = setTimeout(() => setShown(false), SHOWN_MS);
    onCleanup(() => clearTimeout(hide));
  });

  return (
    <Show when={shown() && voice.streamFit()}>
      {(level) => (
        <Banner>
          <Symbol>network_check</Symbol>
          <span>
            {t`Your internet can't send more right now: streaming at ${level().height}p ${level().fps} FPS. It goes back up by itself.`}
          </span>
        </Banner>
      )}
    </Show>
  );
}
