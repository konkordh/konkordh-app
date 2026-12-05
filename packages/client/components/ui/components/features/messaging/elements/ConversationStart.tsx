import { Match, Show, Switch, createMemo } from "solid-js";

import { Trans } from "@lingui/solid/macro";
import { Channel } from "@stoat/lib";
import { styled } from "styled-system/jsx";

import { Text } from "../../../design";
import { Symbol } from "../../../utils/Symbol";

interface Props {
  /**
   * Channel information
   */
  channel: Channel;
}

/**
 * Mark the beginning of a conversation
 *
 * Konkord: a welcome block (icon, "Welcome to #channel", its description)
 * instead of a lone title, so an empty channel doesn't look broken
 */
export function ConversationStart(props: Props) {
  const name = () =>
    props.channel.name ?? props.channel.recipient?.displayName ?? "";
  const icon = () =>
    props.channel.type === "DirectMessage"
      ? props.channel.recipient?.animatedAvatarURL
      : props.channel.animatedIconURL;
  const canReadHistory = createMemo(() =>
    props.channel.havePermission("ReadMessageHistory"),
  );

  return (
    <Base>
      <Badge>
        <Show
          when={icon()}
          fallback={
            <Symbol size={40}>
              {props.channel.type === "SavedMessages"
                ? "sticky_note_2"
                : props.channel.type === "DirectMessage"
                  ? "person"
                  : props.channel.type === "Group"
                    ? "group"
                    : "tag"}
            </Symbol>
          }
        >
          <img src={icon()} alt="" draggable={false} />
        </Show>
      </Badge>

      <Text class="headline" size="large">
        <Switch fallback={<Trans>Welcome to #{name()}!</Trans>}>
          <Match when={props.channel.type === "SavedMessages"}>
            <Trans>Your notes</Trans>
          </Match>
          <Match
            when={
              props.channel.type === "DirectMessage" ||
              props.channel.type === "Group"
            }
          >
            {name()}
          </Match>
        </Switch>
      </Text>

      <Show when={props.channel.description}>
        <Description>{props.channel.description}</Description>
      </Show>

      <Text class="body" size="large">
        <Switch
          fallback={
            <Trans>
              This is the start of the channel. Say hi and get the conversation
              going!
            </Trans>
          }
        >
          <Match when={!canReadHistory()}>
            <Trans>You don't have permission to see past messages.</Trans>
          </Match>
          <Match when={props.channel.type === "SavedMessages"}>
            <Trans>This is the start of your notes.</Trans>
          </Match>
          <Match
            when={
              props.channel.type === "DirectMessage" ||
              props.channel.type === "Group"
            }
          >
            <Trans>This is the start of your conversation.</Trans>
          </Match>
        </Switch>
      </Text>
    </Base>
  );
}

/**
 * Base styles
 */
const Base = styled("div", {
  base: {
    display: "flex",
    userSelect: "none",
    flexDirection: "column",
    gap: "var(--gap-sm)",
    margin: "24px 16px 16px 16px",
    paddingBottom: "16px",
    borderBottom: "1px solid var(--md-sys-color-outline-variant)",

    color: "var(--md-sys-color-on-surface)",
  },
});

const Badge = styled("div", {
  base: {
    width: "72px",
    height: "72px",
    marginBottom: "var(--gap-sm)",
    borderRadius: "50%",
    overflow: "hidden",
    flexShrink: 0,

    display: "flex",
    alignItems: "center",
    justifyContent: "center",

    color: "var(--md-sys-color-on-primary-container)",
    background: "var(--md-sys-color-primary-container)",

    "& img": {
      width: "100%",
      height: "100%",
      objectFit: "cover",
    },
  },
});

const Description = styled("div", {
  base: {
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});
