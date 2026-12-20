import { throttle } from "@solid-primitives/scheduled";
import { createEffect, on, onCleanup } from "solid-js";

import { ProtocolV1 } from "@stoat/lib";

import { useClient, useClientLifecycle } from "@revolt/client";
import { State } from "@revolt/client/Controller";

import { useState } from ".";

/**
 * Manage synchronisation of settings to-from API
 */
export function SyncWorker() {
  const state = useState();
  const client = useClient();
  const { lifecycle } = useClientLifecycle();

  // Konkord: 1.5 s (Stoat's: 250 ms). Dragging the theme's colour wheel
  // changes it many times a second, and each save is a request
  const throttledSave = throttle(() => state.sync.save(client()), 1500);

  /**
   * Handle incoming events
   * @param event Event
   */
  function handleEvent(event: ProtocolV1["server"]) {
    if (event.type === "UserSettingsUpdate") {
      state.sync.consumeEvent(event.update);
    }
  }

  // sync REMOTE->LOCAL settings
  createEffect(
    on(
      () => lifecycle.state(),
      (newState) => {
        if (newState === State.Connected) {
          const c = client();
          // Konkord: nothing goes up before the account's answer, so one that
          // got lost is asked again
          let again: ReturnType<typeof setTimeout> | undefined;
          let left = false;
          const ask = () =>
            state.sync.initialSync(c).catch((error) => {
              console.warn("[konkord] settings", error);
              if (!left) again = setTimeout(ask, 15_000);
            });
          ask();

          c.events.addListener("event", handleEvent);
          onCleanup(() => {
            left = true;
            clearTimeout(again);
            state.sync.disconnected();
            c.events.removeListener("event", handleEvent);
          });
        }
      },
    ),
  );

  // sync LOCAL->REMOTE settings
  createEffect(
    on([() => state.sync.canSave, lifecycle.state], ([canSave, newState]) => {
      if (canSave && newState === State.Connected) throttledSave();
      if (newState !== State.Connected) throttledSave.clear();
    }),
  );

  return null;
}
