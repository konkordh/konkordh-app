import { createEffect, createSignal, onCleanup, Show } from "solid-js";

import { useLingui } from "@lingui/solid/macro";

import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { Banner } from "./SessionRestore";
import { useVoice } from "./state";
import { streamRaisesBack } from "./streamCrash";

const SHOWN_MS = 20_000;

/**
 * Konkord: says why our stream started at 30 FPS: one at 60 FPS took the app
 * down on this computer (see streamCrash.ts); goes away by itself
 */
export function StreamCrashNotice() {
  const { t } = useLingui();
  const voice = useVoice();
  const [shown, setShown] = createSignal(false);

  createEffect(() => {
    if (!voice.streamHeldTo30()) {
      setShown(false);
      return;
    }
    setShown(true);
    const hide = setTimeout(() => setShown(false), SHOWN_MS);
    onCleanup(() => clearTimeout(hide));
  });

  return (
    <Show when={shown()}>
      <Banner>
        <Symbol>shield</Symbol>
        <span>
          {streamRaisesBack()
            ? t`Last time, streaming at 60 FPS froze the app on this computer: this stream starts at 30 FPS and goes back to 60 by itself in 2 minutes.`
            : t`Last time, streaming at 60 FPS froze the app on this computer: this stream is at 30 FPS. To try 60 again, use the stream's menu.`}
        </span>
      </Banner>
    </Show>
  );
}
