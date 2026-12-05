import { JSX, Show, createResource } from "solid-js";

import { Trans } from "@lingui/solid/macro";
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
        {/* Konkord: the server only lets friends message each other */}
        <Hint data-profile-hint>Só amigos trocam mensagens.</Hint>
        <Button onPress={() => props.user.addFriend()}>
          <Label>
            <Trans>Add friend</Trans>
          </Label>
        </Button>
      </Show>
      <Show when={props.user.relationship === "Incoming"}>
        <Button onPress={() => props.user.addFriend()}>
          <Label>
            <Trans>Accept friend request</Trans>
          </Label>
        </Button>
        <IconButton onPress={() => props.user.removeFriend()}>
          <Symbol fill>cancel</Symbol>
        </IconButton>
      </Show>
      <Show when={props.user.relationship === "Outgoing"}>
        <Hint data-profile-hint>
          Pedido enviado: quando aceitar, vocês podem conversar.
        </Hint>
        <Button onPress={() => props.user.removeFriend()}>
          <Label>
            <Trans>Cancel friend request</Trans>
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
    // Konkord: on a phone a row below the name (ProfileBanner's Under), the
    // hint on its own line above the buttons (it was squeezed into a column)
    // (Under is no box there: the buttons keep their own place over the
    // profile effect and frame)
    _phone: {
      order: 2,
      position: "relative",
      zIndex: 4,
      flexWrap: "wrap",
      rowGap: "var(--gap-sm)",
      padding: "var(--gap-sm) var(--gap-md) 0",
      "& > [data-profile-hint]": { flexBasis: "100%" },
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
 * Konkord: why there's no "Message" button
 */
const Hint = styled("span", {
  base: {
    flex: "1 1 120px",
    minWidth: 0,
    fontSize: "12px",
    lineHeight: "1.3",
    color:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 70%, transparent)",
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
