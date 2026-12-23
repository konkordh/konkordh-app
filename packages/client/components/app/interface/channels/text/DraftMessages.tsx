import { For, createEffect } from "solid-js";

import { Channel } from "@stoat/lib";

import { useState } from "@revolt/state";
import type { UnsentMessage } from "@revolt/state/stores/Draft";

import { DraftMessage } from "./DraftMessage";

interface Props {
  channel: Channel;
  tail: boolean;
  sentIds: string[];
}

/**
 *
 * @param props
 * @returns
 */
export function DraftMessages(props: Props) {
  const state = useState();

  const arrived = (draft: UnsentMessage) =>
    props.sentIds.includes(draft.idempotencyKey);

  const pending = () =>
    state.draft
      .getPendingMessages(props.channel.id)
      .filter((draft) => !arrived(draft));

  const unsent = () => pending().filter((draft) => draft.status === "sending");

  const failed = () => pending().filter((draft) => draft.status !== "sending");

  // Konkord: the message is in the channel, so it was sent, whatever became
  // of the answer to the request: it stayed as failed (or unsent, on the next
  // start) and sending it again posted it twice
  createEffect(() => {
    const { id } = props.channel;
    for (const draft of state.draft.getPendingMessages(id).filter(arrived)) {
      for (const file of draft.files ?? []) state.draft.removeFile(id, file);
      state.draft.cancelSend(props.channel, draft.idempotencyKey);
    }
  });

  return (
    <>
      <For each={unsent()}>
        {(draft, index) => (
          <DraftMessage
            draft={draft}
            channel={props.channel}
            tail={index() !== 0 || props.tail}
          />
        )}
      </For>
      <For each={failed()}>
        {(draft) => <DraftMessage draft={draft} channel={props.channel} />}
      </For>
    </>
  );
}
