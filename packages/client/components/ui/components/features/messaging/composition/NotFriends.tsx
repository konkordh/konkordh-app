import { Match, Show, Switch, createSignal } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import type { User } from "@stoat/lib";
import { css } from "styled-system/css";

import { Button } from "@revolt/ui";

/**
 * Konkord: why a private conversation can't be written to, and the way out.
 * Stoat's server only lets friends exchange private messages; that rule isn't
 * ours to change, so this explains it instead of "no permission in this channel".
 */
export function NotFriends(props: { user: User }) {
  // Konkord: texts through lingui (they were fixed in Portuguese)
  const { t } = useLingui();
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);

  const act = (action: () => Promise<unknown>) => () => {
    setBusy(true);
    setFailed(false);
    action()
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };
  const name = () => props.user.displayName;

  return (
    <div class={row} data-not-friends>
      <span class={text}>
        <Show when={failed()} fallback={<Message user={props.user} />}>
          <Trans>That didn't work. Try again in a moment.</Trans>
        </Show>
      </span>
      <Switch>
        <Match when={props.user.relationship === "None"}>
          <Button
            size="sm"
            isDisabled={busy()}
            onPress={act(() => props.user.addFriend())}
          >
            <Trans>Send friend request</Trans>
          </Button>
        </Match>
        <Match when={props.user.relationship === "Incoming"}>
          <Button
            size="sm"
            isDisabled={busy()}
            onPress={act(() => props.user.addFriend())}
          >
            <Trans>Accept request</Trans>
          </Button>
        </Match>
        <Match when={props.user.relationship === "Outgoing"}>
          <Button
            size="sm"
            variant="tonal"
            isDisabled={busy()}
            aria-label={t`Cancel the request to ${name()}`}
            onPress={act(() => props.user.removeFriend())}
          >
            <Trans>Cancel request</Trans>
          </Button>
        </Match>
        <Match when={props.user.relationship === "Blocked"}>
          <Button
            size="sm"
            variant="tonal"
            isDisabled={busy()}
            onPress={act(() => props.user.unblockUser())}
          >
            <Trans>Unblock</Trans>
          </Button>
        </Match>
      </Switch>
    </div>
  );
}

function Message(props: { user: User }) {
  return (
    <Switch
      fallback={
        <Trans>You aren't friends. To talk, send a friend request.</Trans>
      }
    >
      <Match when={props.user.relationship === "Incoming"}>
        <Trans>
          {props.user.displayName} sent you a friend request. Accept it to talk.
        </Trans>
      </Match>
      <Match when={props.user.relationship === "Outgoing"}>
        <Trans>Friend request sent. You can talk once it's accepted.</Trans>
      </Match>
      <Match when={props.user.relationship === "Blocked"}>
        <Trans>You blocked this person.</Trans>
      </Match>
      <Match when={props.user.relationship === "BlockedOther"}>
        <Trans>You can't send messages to this person.</Trans>
      </Match>
    </Switch>
  );
}

const row = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  flexWrap: "wrap",
  gap: "var(--gap-md)",
  flexGrow: 1,
  minWidth: 0,
});

const text = css({
  minWidth: 0,
  flex: "1 1 240px",
});
