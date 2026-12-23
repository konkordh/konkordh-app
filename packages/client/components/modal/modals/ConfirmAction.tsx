import { Show } from "solid-js";

import { Trans } from "@lingui/solid/macro";

import { Avatar, Column, Dialog, DialogProps, Text } from "@revolt/ui";

import { useMutation } from "@tanstack/solid-query";
import { useModals } from "..";
import { Modals } from "../types";

/**
 * Konkord: asks before something one click can't undo (a user removed,
 * someone blocked, an invite deleted): these went through at once, in the
 * same menu where kicking and banning ask first
 */
export function ConfirmActionModal(
  props: DialogProps & Modals & { type: "confirm_action" },
) {
  const { showError } = useModals();

  const run = useMutation(() => ({
    mutationFn: () => props.action(),
    onError: showError,
  }));

  return (
    <Dialog
      show={props.show}
      onClose={props.onClose}
      title={props.title}
      actions={[
        { text: <Trans>Cancel</Trans> },
        { text: props.title, onClick: () => run.mutateAsync() },
      ]}
      isDisabled={run.isPending}
    >
      <Show
        when={props.user}
        fallback={<Trans>Are you sure you want to delete this?</Trans>}
      >
        {(user) => (
          <Column align>
            <Avatar src={user().animatedAvatarURL} size={64} />
            <Text>{user().displayName ?? user().username}</Text>
          </Column>
        )}
      </Show>
    </Dialog>
  );
}
