import { Show, createEffect, createSignal } from "solid-js";

import { useState } from "@revolt/state";
import { waitingForPlaces } from "@revolt/state/stores/Voice";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { Banner } from "./SessionRestore";
import { useVoice } from "./state";

/**
 * Konkord: people wait in line for our stream because of the
 * number of viewers picked. One click raises it; the way to the setting is
 * shown too (the menu's row has an arrow then). Closed, it comes back when
 * more people get in line
 */
export function StreamWaitNotice() {
  const voice = useVoice();
  const state = useState();
  /** How many were waiting when it was closed */
  const [closedAt, setClosedAt] = createSignal(0);

  const wait = () => {
    const format = voice.streamFormat();
    return waitingForPlaces(
      voice.directSending(),
      state.voice.streamViewers,
      state.voice.streamEconomy,
      format && format !== "text" ? format : undefined,
    );
  };
  // nobody waiting: the next line is news again
  createEffect(() => {
    if (!wait()) setClosedAt(0);
  });

  return (
    <Show when={wait() && wait()!.waiting > closedAt() ? wait() : undefined}>
      {(shown) => (
        <Banner data-stream-wait>
          <Symbol>group_add</Symbol>
          <span>
            {shown().waiting === 1
              ? "1 pessoa quer assistir sua live"
              : `${shown().waiting} pessoas querem assistir sua live`}
            , mas o máximo está em {shown().allowed}. Também dá para mudar em{" "}
            <Symbol size={14}>settings</Symbol> da sua live → Máximo de pessoas.
          </span>
          <button
            type="button"
            data-stream-wait-raise
            style={{
              cursor: "pointer",
              border: "none",
              "border-radius": "var(--borderRadius-full)",
              padding: "6px 14px",
              "white-space": "nowrap",
              "font-weight": 600,
              color: "var(--md-sys-color-on-primary)",
              background: "var(--md-sys-color-primary)",
            }}
            onClick={() => (state.voice.streamViewers = shown().raiseTo)}
          >
            Deixar {shown().raiseTo}
          </button>
          <button
            type="button"
            aria-label="Fechar"
            style={{
              cursor: "pointer",
              border: "none",
              background: "none",
              color: "inherit",
              display: "inline-flex",
            }}
            onClick={() => setClosedAt(shown().waiting)}
          >
            <Symbol size={18}>close</Symbol>
          </button>
        </Banner>
      )}
    </Show>
  );
}
