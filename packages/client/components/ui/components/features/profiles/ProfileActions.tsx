import { JSX, Show, createResource } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import { useNavigate } from "@solidjs/router";
import { PublicBot, ServerMember, User } from "@stoat/lib";
import { styled } from "styled-system/jsx";

import { UserContextMenu } from "@revolt/app";
import { useClient } from "@revolt/client";
import { useModals } from "@revolt/modal";

import { Button, IconButton } from "../../design";
import { Symbol } from "../../utils";

/**
 * Actions shown on profile cards
 */
export function ProfileActions(props: {
  width?: 2 | 3;

  user: User;
  member?: ServerMember;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const client = useClient();
  const { openModal } = useModals();
  const { t } = useLingui();

  const [publicBot] = createResource(
    () => props.user.bot && props.user.id,
    (id) =>
      client()
        .bots.fetchPublic(id)
        .then((b) => (b instanceof PublicBot ? b : new PublicBot(client(), b)))
        .catch(() => {}),
  );

  /**
   * Open direct message channel
   */
  function openDm() {
    props.user.openDM().then((channel) => navigate(channel.path));
    props.onClose();
  }

  /**
   * Open edit menu
   */
  function openEdit() {
    // Konkord: always the profile, the photo everyone sees everywhere. In a
    // group it opened that group's photo only; that one is in the menu,
    // "Nome e foto só neste grupo"
    openModal({
      type: "settings",
      config: "user",
      context: { page: "profile" },
    });
    props.onClose();
  }

  return (
    <Actions width={props.width}>
      <Show when={props.user.relationship === "None" && !props.user.bot}>
        <Button onPress={() => props.user.addFriend()}>
          <Label>
            <Trans>Add friend</Trans>
          </Label>
        </Button>
      </Show>
      <Show when={props.user.relationship === "Incoming"}>
        <Button onPress={() => props.user.addFriend()}>
          <Label>
            <Trans>Accept</Trans>
          </Label>
        </Button>
        <IconButton
          aria-label={t`Reject friend request`}
          onPress={() => props.user.removeFriend()}
        >
          <Symbol fill>cancel</Symbol>
        </IconButton>
      </Show>
      <Show when={props.user.relationship === "Outgoing"}>
        <Button onPress={() => props.user.removeFriend()}>
          <Label>
            <Trans>Cancel request</Trans>
          </Label>
        </Button>
      </Show>
      <Show when={props.user.relationship === "Friend"}>
        <Button onPress={openDm}>
          <Label>
            <Trans>Message</Trans>
          </Label>
        </Button>
      </Show>
      <Show when={publicBot()}>
        <Button
          onPress={() =>
            openModal({
              type: "add_bot",
              invite: publicBot()!,
            })
          }
        >
          <Label>
            <Trans>Add Bot</Trans>
          </Label>
        </Button>
      </Show>

      {/* Konkord: one main button; editing someone else is in the menu */}
      <Show when={props.user.self}>
        <Button onPress={openEdit}>
          <Label>Editar perfil</Label>
        </Button>
      </Show>

      <IconButton
        aria-label={t`More`}
        use:floating={{
          contextMenu: () => (
            <UserContextMenu
              user={props.user}
              member={props.member}
              onClose={props.onClose}
            />
          ),
          contextMenuHandler: "click",
        }}
      >
        <Symbol>more_vert</Symbol>
      </IconButton>
    </Actions>
  );
}

const Actions = styled("div", {
  base: {
    display: "flex",
    gap: "var(--gap-md)",
    justifyContent: "flex-end",
    alignItems: "center",
    flexGrow: 1,
    paddingTop: "var(--gap-sm)",
    // Konkord: a long label ("Aceitar pedido de amizade") ran off the card's
    // left edge; the text button shrinks and cuts its label instead
    minWidth: 0,
    "& > button:has(> [data-label])": {
      flexShrink: 1,
      minWidth: 0,
    },
    // Konkord: on a phone a row below the name (ProfileBanner's Under)
    // (Under is no box there: the buttons keep their own place over the
    // profile effect and frame)
    _phone: {
      order: 2,
      position: "relative",
      zIndex: 4,
      flexWrap: "wrap",
      rowGap: "var(--gap-sm)",
      padding: "var(--gap-sm) var(--gap-md) 0",
    },
  },
  variants: {
    width: {
      3: {
        gridColumn: "1 / 4",
      },
      2: {
        gridColumn: "1 / 3",
      },
    },
  },
});

/**
 * Konkord: button label cut with an ellipsis when the row is too narrow, the
 * whole text in the tooltip
 */
function Label(props: { children: JSX.Element }) {
  return (
    <LabelText
      data-label
      onMouseEnter={(e) =>
        (e.currentTarget.title = e.currentTarget.textContent ?? "")
      }
    >
      {props.children}
    </LabelText>
  );
}

const LabelText = styled("span", {
  base: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
});
