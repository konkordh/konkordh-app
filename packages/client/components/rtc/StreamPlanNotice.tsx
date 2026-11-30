import {
  createEffect,
  createSignal,
  Match,
  onCleanup,
  Show,
  Switch,
} from "solid-js";

import { useLingui } from "@lingui/solid/macro";

import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { Banner } from "./SessionRestore";
import { useVoice } from "./state";

const SHOWN_MS = 12_000;

/**
 * Konkord: the stream plans (see streamPlan.ts), said when they change
 * something: a stream we watched came above what its streamer's plan allows
 * and stopped; our VIP ended while streaming and the stream came down; our
 * VIP started while streaming. Goes away by itself
 */
export function StreamPlanNotice() {
  const { t } = useLingui();
  const voice = useVoice();
  const [shown, setShown] = createSignal<"over" | "ended" | "vip">();

  let hide: ReturnType<typeof setTimeout> | undefined;
  const show = (what: "over" | "ended" | "vip") => {
    clearTimeout(hide);
    setShown(what);
    hide = setTimeout(() => setShown(), SHOWN_MS);
  };
  onCleanup(() => clearTimeout(hide));
  createEffect(() => voice.overPlan() && show("over"));
  createEffect(() => {
    const note = voice.planNote();
    if (note) show(note);
  });

  return (
    <Show when={shown()}>
      <Banner>
        <Symbol>workspace_premium</Symbol>
        <span>
          <Switch>
            <Match when={shown() === "over"}>
              {t`This stream came above what the streamer's plan allows and stopped being shown here.`}
            </Match>
            <Match when={shown() === "ended"}>
              {t`Your VIP ended: your stream went to the free plan (up to 1080p at 30 FPS).`}
            </Match>
            <Match when={shown() === "vip"}>
              {t`VIP active: 1440p and 60 FPS are now in your stream's quality menu.`}
            </Match>
          </Switch>
        </span>
      </Banner>
    </Show>
  );
}
