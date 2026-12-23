import { Accessor, Match, Setter, Show, Switch } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import { Channel } from "@stoat/lib";
import { css } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import { getChannelIcon, useDevice } from "@revolt/common";
import { TextWithEmoji } from "@revolt/markdown";
import { useModals } from "@revolt/modal";
import { konkordVoice, useVoice } from "@revolt/rtc";
import { useState } from "@revolt/state";
import { LAYOUT_SECTIONS } from "@revolt/state/stores/Layout";
import {
  Button,
  IconButton,
  NonBreakingText,
  OverflowingText,
  Spacer,
  Symbol,
  typography,
  UserStatus,
} from "@revolt/ui";

import { HeaderIcon } from "../common/CommonHeader";

import { canIHasSidebar, SidebarState } from "./text/TextChannel";

interface Props {
  /**
   * Channel to render header for
   */
  channel: Channel;

  /**
   * Sidebar state
   */
  sidebarState?: Accessor<SidebarState>;

  /**
   * Set sidebar state
   */
  setSidebarState?: Setter<SidebarState>;

  /**
   * Konkord: no room for the member list beside the conversation (a narrow
   * window on a computer): as on a phone, it opens over the conversation
   */
  membersOver?: Accessor<boolean>;

  /**
   * Konkord: on a phone, the call above its chat: compact or big
   */
  callSize?: { big: Accessor<boolean>; toggle: () => void };
}

/**
 * Common channel header component
 */
export function ChannelHeader(props: Props) {
  const { openModal } = useModals();
  const client = useClient();
  const { t } = useLingui();
  const state = useState();
  const voice = useVoice();
  const { layout } = useDevice();

  // Konkord: the call button says who it calls
  const callLabel = () =>
    props.channel.type === "DirectMessage"
      ? `Começar chamada com ${props.channel.recipient?.displayName ?? ""}`
      : props.channel.type === "Group"
        ? "Começar chamada no grupo"
        : t`Join the voice channel`;

  // Konkord: a voice channel on our voice server, its chat is the call chat
  const callChatOnly = () =>
    props.channel.isVoice && konkordVoice.enabled(props.channel.serverId);

  // Konkord: the member list opens over the conversation and closes again,
  // without changing the option kept for wider screens
  const membersOver = () => layout() === "phone" || !!props.membersOver?.();

  // Konkord: is the member list on screen (over the conversation, only
  // while open)
  const membersShown = () =>
    membersOver()
      ? props.sidebarState?.().state === "members"
      : props.sidebarState?.().state === "default" &&
        state.layout.getSectionState(LAYOUT_SECTIONS.MEMBER_SIDEBAR, true);

  // Konkord: a finger's size on a phone (44 px) for the members and call
  // size buttons
  const phoneTap = () =>
    layout() === "phone" ? { height: "44px" } : undefined;

  // Konkord: searching on a phone, the field needs the room of the buttons
  const phoneSearch = () =>
    layout() === "phone" && props.sidebarState?.().state === "search";

  const searchValue = () => {
    if (!props.sidebarState) return null;

    const state = props.sidebarState();
    if (state.state === "search") return state.query;
    return "";
  };

  return (
    <>
      <Switch>
        <Match
          when={
            props.channel.type === "TextChannel" ||
            props.channel.type === "Group"
          }
        >
          <HeaderIcon>
            {/* Konkord: a speaker wherever there is a call (groups too) */}
            <Symbol>
              {props.channel.isVoice
                ? "volume_up"
                : getChannelIcon(props.channel)}
            </Symbol>
          </HeaderIcon>
          <NonBreakingText
            class={
              typography({ class: "title", size: "medium" }) +
              " " +
              mobileOverflow
            }
            onClick={() =>
              openModal({
                type: "channel_info",
                channel: props.channel,
              })
            }
          >
            <TextWithEmoji content={props.channel.name!} />
          </NonBreakingText>
          <Show when={layout() !== "phone" && props.channel.description}>
            <Divider />
            <a
              class={descriptionLink}
              onClick={() =>
                openModal({
                  type: "channel_info",
                  channel: props.channel,
                })
              }
              use:floating={{
                tooltip: {
                  placement: "bottom",
                  content: t`Click to show full description`,
                },
              }}
            >
              <OverflowingText
                class={typography({ class: "title", size: "small" })}
              >
                <TextWithEmoji
                  content={props.channel.description?.split("\n").shift()}
                />
              </OverflowingText>
            </a>
          </Show>
        </Match>
        <Match when={props.channel.type === "DirectMessage"}>
          <HeaderIcon>
            <Symbol>alternate_email</Symbol>
          </HeaderIcon>
          <OverflowingText>
            <TextWithEmoji content={props.channel.recipient?.displayName} />
          </OverflowingText>
          <UserStatus status={props.channel.recipient?.presence} size="8px" />
        </Match>
        <Match when={props.channel.type === "SavedMessages"}>
          <HeaderIcon>
            <Symbol>note_stack</Symbol>
          </HeaderIcon>
          <Trans>Saved Notes</Trans>
        </Match>
      </Switch>

      <Spacer />

      <Show when={props.channel.isVoice && !voice.showCard(props.channel)}>
        <IconButton
          onPress={() => voice.connect(props.channel)}
          // Konkord: named for screen readers (the button only has an icon);
          // in a conversation it says who is called
          aria-label={callLabel()}
          use:floating={{
            tooltip: {
              placement: "bottom",
              content: callLabel(),
            },
          }}
        >
          <Symbol>call</Symbol>
        </IconButton>
      </Show>

      {/* Konkord: on a phone the call is compact above its chat; this makes
          it big and compact again */}
      <Show when={props.callSize}>
        {(size) => (
          <IconButton
            onPress={() => size().toggle()}
            style={phoneTap()}
            aria-label={size().big() ? t`Smaller call` : t`Bigger call`}
          >
            <Symbol>
              {size().big() ? "collapse_content" : "expand_content"}
            </Symbol>
          </IconButton>
        )}
      </Show>

      {/* Konkord: server channels already have the gear in the channel list
          (and the right click menu), only groups need it up here */}
      <Show
        when={
          props.channel.type === "Group" &&
          props.channel.orPermission("ManageChannel", "ManagePermissions")
        }
      >
        <IconButton
          onPress={() =>
            openModal({
              type: "settings",
              config: "channel",
              context: props.channel,
            })
          }
          // Konkord: named for screen readers (the button only has an icon)
          aria-label={t`Channel Settings`}
          use:floating={{
            tooltip: {
              placement: "bottom",
              content: t`Channel Settings`,
            },
          }}
        >
          <Symbol>settings</Symbol>
        </IconButton>
      </Show>

      <Show when={props.channel.type === "Group"}>
        <Button
          variant="text"
          size="icon"
          onPress={() =>
            openModal({
              type: "add_members_to_group",
              group: props.channel,
              client: client(),
            })
          }
          // Konkord: named for screen readers (the button only has an icon)
          aria-label={t`Add friends to group`}
          use:floating={{
            tooltip: {
              placement: "bottom",
              content: t`Add friends to group`,
            },
          }}
        >
          <Symbol>person_add</Symbol>
        </Button>
      </Show>

      {/* Konkord: Konkord+ voice channels only have the call chat, which isn't
          saved, so there is nothing to pin or search there */}
      <Show when={props.sidebarState && !callChatOnly() && !phoneSearch()}>
        <IconButton
          // Konkord: named for screen readers (the button only has an icon)
          aria-label={t`View pinned messages`}
          use:floating={{
            tooltip: {
              placement: "bottom",
              content: t`View pinned messages`,
            },
          }}
          onPress={() =>
            props.sidebarState!().state === "pins"
              ? props.setSidebarState!({
                  state: "default",
                })
              : props.setSidebarState!({
                  state: "pins",
                })
          }
        >
          <Symbol>keep</Symbol>
        </IconButton>
      </Show>

      <Show
        when={
          props.sidebarState && canIHasSidebar(props.channel) && !phoneSearch()
        }
      >
        <IconButton
          onPress={() => {
            // Konkord: on a phone (and in a narrow window) the list opens
            // over the chat and closes again, without changing the option
            // kept for wider screens
            if (membersOver()) {
              props.setSidebarState!({
                state:
                  props.sidebarState!().state === "members"
                    ? "default"
                    : "members",
              });
            } else if (props.sidebarState!().state === "default") {
              state.layout.toggleSectionState(
                LAYOUT_SECTIONS.MEMBER_SIDEBAR,
                true,
              );
            } else {
              state.layout.setSectionState(
                LAYOUT_SECTIONS.MEMBER_SIDEBAR,
                true,
                true,
              );

              props.setSidebarState!({
                state: "default",
              });
            }
          }}
          style={phoneTap()}
          // Konkord: named for screen readers (the button only has an icon)
          aria-label={membersShown() ? t`Hide members` : t`View members`}
          use:floating={{
            tooltip: {
              placement: "bottom",
              // Konkord: says what the click does (hide when they're showing)
              content: membersShown() ? t`Hide members` : t`View members`,
            },
          }}
        >
          <Symbol>group</Symbol>
        </IconButton>
      </Show>

      <Show when={searchValue() !== null && !callChatOnly()}>
        <Show
          when={
            // Konkord: below desktop width the field only shows while
            // searching (with members or pins open it pushed the title out
            // and ran off a phone's screen)
            layout() === "desktop" || props.sidebarState!().state === "search"
          }
          fallback={
            <IconButton
              onPress={() =>
                props.setSidebarState!({ state: "search", query: "" })
              }
              // Konkord: named for screen readers (the button only has an icon)
              aria-label={t`Search`}
              use:floating={{
                tooltip: {
                  placement: "bottom",
                  content: t`Search`,
                },
              }}
            >
              <Symbol>search</Symbol>
            </IconButton>
          }
        >
          <SearchBox
            placeholder={t`Search messages...`}
            value={searchValue()!}
            onChange={(e) =>
              e.currentTarget.value
                ? props.setSidebarState!({
                    state: "search",
                    query: e.currentTarget.value,
                  })
                : props.setSidebarState!({
                    state: "default",
                  })
            }
          />
        </Show>
      </Show>
    </>
  );
}

// Konkord: a black field with a hairline border (like Fluxer)
const SearchBox = styled("input", {
  base: {
    height: "34px",
    width: "220px",
    // Konkord: on a phone it takes the room left by the buttons
    _phone: {
      width: "auto",
      minWidth: 0,
      flex: "1 1 160px",
    },
    paddingInline: "12px",
    fontSize: "14px",
    borderRadius: "8px",
    outline: "none",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-lowest)",
    border:
      "1px solid color-mix(in srgb, var(--md-sys-color-on-surface) 14%, transparent)",
    transition: "border-color .15s ease-out",

    "&::placeholder": {
      color: "var(--md-sys-color-on-surface-variant)",
    },
    "&:focus": {
      borderColor: "var(--md-sys-color-primary)",
    },
  },
});

/**
 * Vertical divider between name and topic
 */
const Divider = styled("div", {
  base: {
    height: "20px",
    margin: "0px 5px",
    paddingLeft: "1px",
    backgroundColor: "var(--md-sys-color-outline-variant)",
  },
});

/**
 * Link for the description
 */
const descriptionLink = css({
  minWidth: 0,
  cursor: "pointer",
  "&:hover": { textDecoration: "underline" },
});

const mobileOverflow = css({
  cursor: "pointer",
  "&:hover": { textDecoration: "underline" },
  _phone: {
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
});
