import { Show, createSignal, onMount } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import { useMutation } from "@tanstack/solid-query";
import { styled } from "styled-system/jsx";

import { canShareLink, shareLink } from "@revolt/common/lib/share";
import { useInstance } from "@revolt/instance";
import { konkordVoice } from "@revolt/rtc/konkordVoice";
import Instance from "@revolt/instance/Instance";
import { Dialog, DialogProps, useSnackbar } from "@revolt/ui";

import { useModals } from "..";
import { Modals } from "../types";

/**
 * Code block which displays invite
 */
const Invite = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    fontSize: "14px",

    // Konkord: the link in a field of its own, whole on one or two lines
    // (it was large monospace text that broke mid-word, "v5EVFnr / e")
    "& code": {
      padding: "10px 14px",
      borderRadius: "10px",
      userSelect: "all",
      fontSize: "15px",
      fontWeight: 600,
      fontFamily: "inherit",
      overflowWrap: "anywhere",
      color: "var(--md-sys-color-primary)",
      background: "var(--md-sys-color-surface-container-highest)",
      border:
        "1px solid color-mix(in srgb, var(--md-sys-color-on-surface) 10%, transparent)",
    },
  },
});

/**
 * Get absolute link from invite id
 *
 * Konkord: our own site instead of stt.gg, since Stoat's app never gives the
 * Konkord role and its servers show nothing else
 */
export const getInviteLink = (id: string, inst: Instance) =>
  inst.isStoat ? `${location.origin}/invite/${id}` : inst.href(`/invite/${id}`);

/**
 * Modal to create a new invite
 */
export function CreateInviteModal(
  props: DialogProps & Modals & { type: "create_invite" },
) {
  const { showError } = useModals();
  const snackbar = useSnackbar();
  const { t } = useLingui();
  const [link, setLink] = createSignal("...");
  const instance = useInstance();

  const fetchInvite = useMutation(() => ({
    mutationFn: () =>
      props.channel
        .createInvite()
        .then(({ _id }) => {
          setLink(getInviteLink(_id, instance));
          // Konkord: who brought whom (the group's moderators see it)
          konkordVoice.inviteNote("created", { code: _id });
        }),
    onError: showError,
  }));

  onMount(() => fetchInvite.mutate());

  return (
    <Dialog
      show={props.show}
      onClose={props.onClose}
      title={<Trans>Create Invite</Trans>}
      actions={[
        { text: <Trans>Close</Trans> },
        // Konkord: the phone's share sheet (WhatsApp...), only where there is one
        ...(canShareLink()
          ? [
              {
                text: <Trans>Share</Trans>,
                onClick: () => {
                  if (fetchInvite.isPending || !fetchInvite.isSuccess)
                    return false;
                  void shareLink(link());
                },
              },
            ]
          : []),
        {
          text: <Trans>Copy Link</Trans>,
          // Konkord: copying is what the window is for: it closes and says so
          onClick: () => {
            if (fetchInvite.isPending || !fetchInvite.isSuccess) return false;
            void navigator.clipboard.writeText(link()).then(
              () => snackbar.show({ message: t`Invite link copied!` }),
              () => snackbar.show({ message: t`Couldn't copy the link.` }),
            );
          },
        },
      ]}
    >
      <Show
        when={!fetchInvite.isPending}
        fallback={<Trans>Generating invite…</Trans>}
      >
        <Invite>
          <span>
            <Trans>Send this link to whoever you want to invite:</Trans>
          </span>
          <code>{link()}</code>
        </Invite>
      </Show>
    </Dialog>
  );
}
