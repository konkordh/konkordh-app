import { Match, Show, Switch } from "solid-js";

import { Trans } from "@lingui/solid/macro";
import { useNavigate } from "@solidjs/router";
import { ServerPublicInvite } from "@stoat/lib";
import { useMutation } from "@tanstack/solid-query";

import { isMemberServer } from "@revolt/common/hiddenRoles";
import { konkordVoice } from "@revolt/rtc/konkordVoice";
import { Avatar, Dialog, DialogProps, Row } from "@revolt/ui";

import { useModals } from "..";
import { Modals } from "../types";

/** Konkord: time for Stoat to know a new member (as KonkordMember.tsx) */
const AFTER_JOIN_MS = 1500;

/**
 * Modal to join a server
 */
export function InviteModal(props: DialogProps & Modals & { type: "invite" }) {
  const navigate = useNavigate();
  const { showError } = useModals();

  const join = useMutation(() => ({
    mutationFn: async () => {
      const server = await (props.invite as ServerPublicInvite).join();
      // Konkord: our servers' channels show only with the role our
      // server gives; asked before going in (the channel asked for wasn't
      // visible yet, and the app showed "abra-o-konkordh", the note for
      // Stoat's own app). Stoat needs a moment to know the new member
      if (isMemberServer(server.id)) {
        await new Promise((done) => setTimeout(done, AFTER_JOIN_MS));
        await konkordVoice.claimMember();
      }
      return server;
    },
    onSuccess(server) {
      // Konkord: who brought whom (the group's moderators see it)
      konkordVoice.inviteNote("joined", {
        code: (props.invite as ServerPublicInvite).code,
        group: server.id,
      });
      navigate(props.then ?? server.path);
    },
    onError: showError,
  }));

  return (
    <Dialog
      show={props.show}
      onClose={props.onClose}
      title={
        <Switch>
          <Match when={props.invite.type === "Server"}>
            <Row>
              <Avatar
                size={32}
                src={
                  (props.invite as ServerPublicInvite).serverIcon?.previewUrl
                }
                fallback={(props.invite as ServerPublicInvite).serverName}
              />
              <span>{(props.invite as ServerPublicInvite).serverName}</span>
            </Row>
          </Match>
        </Switch>
      }
      actions={[
        { text: <Trans>Cancel</Trans> },
        {
          text: (
            <Show
              when={
                props.invite.type === "Server"
                  ? !(props.invite as ServerPublicInvite).server
                  : true
              }
              fallback={<Trans>Open</Trans>}
            >
              <Trans>Join</Trans>
            </Show>
          ),
          onClick: join.mutateAsync,
        },
      ]}
      isDisabled={join.isPending}
      scrimBackground={
        props.invite instanceof ServerPublicInvite
          ? props.invite.serverBanner?.originalUrl
          : undefined
      }
    >
      <Switch>
        <Match when={props.invite.type === "Server"}>
          <Show
            when={!(props.invite as ServerPublicInvite).server}
            fallback={<Trans>You're already part of this server.</Trans>}
          >
            <Trans>
              You've been invited to join this server.
              <br />
              Would you like to join?
            </Trans>
          </Show>
        </Match>
      </Switch>
    </Dialog>
  );
}
