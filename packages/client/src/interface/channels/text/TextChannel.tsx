import {
  Match,
  Show,
  Switch,
  createEffect,
  createSignal,
  on,
  onCleanup,
  onMount,
} from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import { createResizeObserver } from "@solid-primitives/resize-observer";
import { cva } from "styled-system/css";
import { styled } from "styled-system/jsx";
import { decodeTime, ulid } from "ulid";

import { DraftMessages, Messages } from "@revolt/app";
import { useClient } from "@revolt/client";
import { useDevice } from "@revolt/common";
import { syncMembersOnce } from "@revolt/common/lib/memberSync";
import { Keybind, KeybindAction, createKeybind } from "@revolt/keybinds";
import { useNavigate, useSmartParams } from "@revolt/routing";
import { konkordVoice, useVoice } from "@revolt/rtc";
import { useState } from "@revolt/state";
import { LAYOUT_SECTIONS } from "@revolt/state/stores/Layout";
import {
  BelowFloatingHeader,
  Header,
  IconButton,
  NewMessages,
  Symbol,
  Text,
  main,
} from "@revolt/ui";
import { VoiceChannelCallCardMount } from "@revolt/ui/components/features/voice/callCard/VoiceCallCard";
import { CallChat } from "@revolt/ui/components/features/voice/CallChat";

import { ChannelHeader } from "../ChannelHeader";
import { ChannelPageProps } from "../ChannelPage";

import { Channel } from "@stoat/lib";
import { MessageComposition } from "./Composition";
import { isLargeServer } from "./largeServer";
import { MemberSidebar } from "./MemberSidebar";
import {
  membersOpen,
  panelOpen,
  setMembersOpen,
  setPanelOpen,
} from "./membersOpen";
import { TextSearchSidebar } from "./TextSearchSidebar";

/**
 * State of the channel sidebar
 */
export type SidebarState =
  | {
      state: "search";
      query: string;
    }
  | {
      state: "pins";
    }
  | {
      // Konkord: the member list opened on a phone, where it takes the screen
      // (the saved "members showing" option is for wider screens)
      state: "members";
    }
  | {
      state: "default";
    };

export function canIHasSidebar(ch: Channel) {
  return !["SavedMessages", "DirectMessage"].includes(ch.type);
}

/**
 * Channel component
 */
export function TextChannel(props: ChannelPageProps) {
  const state = useState();
  const client = useClient();
  const { t } = useLingui();

  // Last unread message id
  const [lastId, setLastId] = createSignal<string>();

  // Read highlighted message id from parameters
  const params = useSmartParams();
  const navigate = useNavigate();

  /**
   * Message id to be highlighted
   * @returns Message Id
   */
  const highlightMessageId = () => params().messageId;

  const canConnect = () =>
    props.channel.isVoice && props.channel.havePermission("Connect");

  // Konkord: a DM's call is on our voice server: who is in
  // it, so its card shows up for the other person too
  createEffect(() => {
    const channel = props.channel;
    if (
      (channel.type === "DirectMessage" || channel.type === "Group") &&
      konkordVoice.enabledFor(channel)
    )
      onCleanup(konkordVoice.watchRoom(channel.id));
  });

  // Konkord: on desktop, show the call on the left and the chat on the right
  const voice = useVoice();
  const device = useDevice();
  const sideLayout = () =>
    canConnect() &&
    // a narrow window ("tablet") and a phone too: there the chat goes under
    // the call (see `stacked`). The tablet used to leave the call out of
    // sight; the phone kept it in a 40 % strip with the rest empty
    (voice.showCard(props.channel) ||
      konkordVoice.enabled(props.channel.serverId)) &&
    // the call card only docks into the channel of the call we are in
    (!voice.channel() || voice.channel()!.id === props.channel.id) &&
    // on a phone, a conversation that also has calls (a DM, a voice channel
    // on Stoat's servers) keeps its whole height until the person is in its
    // call: half a phone's screen is too little for the chat and a keyboard
    (device.layout() !== "phone" ||
      konkordVoice.enabled(props.channel.serverId) ||
      voice.channel()?.id === props.channel.id);

  // Konkord: voice channels in Konkord+ servers only have the call chat;
  // text conversations live in separate text channels
  const konkordVoiceChannel = () =>
    canConnect() && konkordVoice.enabled(props.channel.serverId);
  const inThisCall = () => voice.channel()?.id === props.channel.id;
  /** The chat is on screen (in a voice channel only from the call's button) */
  const chatShown = () =>
    konkordVoiceChannel()
      ? inThisCall() && voice.callChatOpen()
      : // a Stoat group's voice channel: its messages, unless hidden from
        // the call's chat button
        !(canConnect() && inThisCall() && voice.channelChatHidden());

  // Konkord: the call keeps a usable width. With the chat and the member
  // list open in a medium window it was left with 60 px: the member
  // list gives way first, then the chat narrows, then it goes under the call
  let contentRef: HTMLDivElement | undefined;
  const [contentWidth, setContentWidth] = createSignal(0);
  onMount(() =>
    createResizeObserver(
      () => contentRef,
      ({ width }) => setContentWidth(Math.round(width)),
    ),
  );
  const roomFor = (width: number) => !contentWidth() || contentWidth() >= width;
  /** No room for the member list beside the call (and the chat) */
  const membersGiveWay = () =>
    sideLayout() &&
    !roomFor(
      CALL_MIN_WIDTH + (chatShown() ? CHAT_MIN_WIDTH : 0) + MEMBERS_WIDTH,
    );
  /**
   * No room for a side panel (the member list, the search results, the pins)
   * beside the conversation alone: in a window ~700 px wide the member list
   * left the conversation one letter per line. The member list gives
   * way, and a panel opened by its button takes the conversation's place
   * until closed, as on a phone
   */
  const tight = () =>
    device.layout() !== "phone" &&
    !sideLayout() &&
    !roomFor(
      CHAT_ALONE_MIN_WIDTH +
        (["search", "pins"].includes(sidebarState().state)
          ? WIDE_PANEL_WIDTH
          : MEMBERS_WIDTH),
    );
  /** No room for the chat beside the call: it goes under it */
  const stacked = () =>
    sideLayout() && chatShown() && !roomFor(CALL_MIN_WIDTH + CHAT_MIN_WIDTH);

  // Konkord: on a phone the call above its chat is compact by default (its
  // tiles and buttons in ~40 % of the height, the chat gets the rest; a
  // stream being watched gets 65 %); a button in the header makes it big.
  const [callBig, setCallBig] = createSignal(false);
  const phoneSplit = () => device.layout() === "phone" && stacked();
  // (with a floor: on a short phone, 640 px, 40 % left the pictures at 42 px
  // and cut the watch button)
  const phoneCallHeight = () =>
    callBig()
      ? "75%"
      : voice.watching().size
        ? "max(65%, 430px)"
        : "max(40%, 290px)";

  // Konkord: ...so a phone joining the call of a Konkord+ voice channel
  // opens its chat (there it only opens from its button) and gets the split
  createEffect(
    on(inThisCall, (now, before) => {
      if (
        now &&
        before === false &&
        device.layout() === "phone" &&
        konkordVoiceChannel() &&
        !voice.callChatOpen()
      )
        voice.toggleCallChat(true);
    }),
  );

  // Get a reference to the message box's load latest function
  let jumpToBottomRef: ((nearby?: string) => void) | undefined;

  const [atEndFor, setAtEndFor] = createSignal("");

  // Konkord: with no message list on screen (a Konkord+ voice channel, a call
  // chat that is hidden) nothing says where the reading is: it counts as the
  // end, so the channel opened is marked as read (as before the merge of
  // 27/11, when this started as true)
  const isAtEnd = () => atEndFor() === props.channel.id || !chatShown();

  // Store last unread message ID on change and mark the channel as read.
  createEffect(
    on(
      () => ({
        id: props.channel.id,
        unread: props.channel.unread,
        atEnd: isAtEnd(),
      }),
      ({ id, unread, atEnd }, prev) => {
        const entered = !prev || prev.id !== id;

        if (entered) {
          // Anchor the new channel's first unread position (or clear the
          // previous channel's anchor when there is none).
          setLastId(
            unread
              ? (client().channelUnreads.get(id)?.lastMessageId as string)
              : undefined,
          );
        }

        if (unread && atEnd) {
          if (document.hasFocus()) {
            // acknowledge the message
            props.channel.ack();
          } else if (!lastId()) {
            // otherwise mark the last one read (several may have come at once,
            // after a reconnection), or just below the latest message (taking
            // away one millisecond from the seed)
            setLastId(
              (client().channelUnreads.get(id)?.lastMessageId as string) ??
                ulid(decodeTime(props.channel.lastMessageId!) - 1),
            );
          }
        }
      },
    ),
  );

  // Mark as read on re-focus
  function onFocus() {
    if (props.channel.unread && isAtEnd()) {
      props.channel.ack();
    }
  }

  function onVisibilityChange() {
    if (document.visibilityState === "visible") onFocus();
  }

  // Chromium + webkit
  window.addEventListener("focus", onFocus);
  // Gecko
  document.addEventListener("focus", onFocus);
  // Mobile (eg. unlock screen)
  document.addEventListener("visibilitychange", onVisibilityChange);
  onCleanup(() => {
    // Mobile
    document.removeEventListener("visibilitychange", onVisibilityChange);
    // Gecko
    document.removeEventListener("focus", onFocus);
    // Chromium + webkit
    window.removeEventListener("focus", onFocus);
  });

  // Register ack/jump latest
  createKeybind(KeybindAction.CHAT_JUMP_END, () => {
    // Mark channel as read if not already
    if (props.channel.unread) {
      props.channel.ack();
    }

    // Clear the last unread id
    if (lastId()) {
      setLastId(undefined);
    }

    // Scroll to the bottom
    jumpToBottomRef?.();
  });

  // Sidebar scroll target
  let sidebarScrollTargetElement!: HTMLDivElement;

  // Sidebar state
  const [sidebarState, setSidebarState] = createSignal<SidebarState>({
    state: "default",
  });

  // todo: in the future maybe persist per ID?
  createEffect(
    on(
      () => props.channel.id,
      () => setSidebarState({ state: "default" }),
    ),
  );

  // Konkord: the member list open over the conversation is shared
  // (membersOpen.ts): the Android back button reads and closes it
  createEffect(() => setMembersOpen(sidebarState().state === "members"));
  createEffect(
    on(
      membersOpen,
      (open) =>
        !open &&
        sidebarState().state === "members" &&
        setSidebarState({ state: "default" }),
      { defer: true },
    ),
  );
  onCleanup(() => setMembersOpen(false));

  // Konkord: the pins and the search results likewise (panelOpen)
  const pinsOrSearch = () => ["search", "pins"].includes(sidebarState().state);
  createEffect(() => setPanelOpen(pinsOrSearch()));
  createEffect(
    on(
      panelOpen,
      (open) =>
        !open && pinsOrSearch() && setSidebarState({ state: "default" }),
      { defer: true },
    ),
  );
  onCleanup(() => setPanelOpen(false));

  /** Konkord: a side panel takes the conversation's place (phone, narrow window) */
  const panelOver = () =>
    sidebarState().state !== "default" &&
    (device.layout() === "phone" || tight());

  // If this is a server text channel, sync the members
  // todo: useQuery
  createEffect(
    on(
      () => props.channel.serverId,
      (serverId, prevServerId) =>
        // This effect tracks channel, not serverId, therefore we must ensure the old serverId
        // is not the same as the current serverId
        // Konkord: once per connection, and never an uncaught "too fast"
        // (see memberSync.ts)
        prevServerId !== serverId &&
        props.channel.type === "TextChannel" &&
        props.channel.server &&
        void syncMembersOnce(
          client(),
          props.channel.server,
          isLargeServer(props.channel.server),
        ),
    ),
  );

  return (
    <>
      <Header placement="primary">
        <ChannelHeader
          channel={props.channel}
          sidebarState={sidebarState}
          setSidebarState={setSidebarState}
          membersOver={tight}
          callSize={
            phoneSplit() && !panelOver()
              ? { big: callBig, toggle: () => setCallBig((big) => !big) }
              : undefined
          }
        />
      </Header>
      <Content
        ref={contentRef}
        // Konkord: on a phone the side panel takes the chat's place
        data-side-panel={sidebarState().state !== "default" ? "" : undefined}
        // ...and so does a window with no room for both
        data-tight={tight() ? "" : undefined}
      >
        <main
          class={main()}
          style={
            sideLayout()
              ? {
                  "flex-direction": stacked() ? "column" : "row",
                  gap: "var(--gap-md)",
                }
              : undefined
          }
        >
          <Show
            when={canConnect()}
            fallback={
              <BelowFloatingHeader>
                <div>
                  <NewMessages
                    lastId={lastId}
                    jumpBack={() => navigate(lastId()!)}
                    dismiss={() => setLastId()}
                  />
                </div>
              </BelowFloatingHeader>
            }
          >
            <CallSlot
              side={sideLayout()}
              style={
                phoneSplit() ? { flex: `0 0 ${phoneCallHeight()}` } : undefined
              }
            >
              <VoiceChannelCallCardMount
                channel={props.channel}
                fill={sideLayout()}
              />
            </CallSlot>
          </Show>

          {/* Konkord: in voice channels the call chat only opens from the call's chat button */}
          <Show when={chatShown()}>
            <ChatSlot
              side={sideLayout()}
              under={stacked()}
              // Konkord: on a phone it takes what the call leaves
              style={
                phoneSplit() ? { height: "auto", flex: "1 1 0" } : undefined
              }
            >
              <Show
                when={konkordVoiceChannel()}
                fallback={
                  <>
                    <Messages
                      channel={props.channel}
                      lastReadId={lastId}
                      pendingMessages={(pendingProps) => (
                        <DraftMessages
                          channel={props.channel}
                          tail={pendingProps.tail}
                          sentIds={pendingProps.ids}
                        />
                      )}
                      highlightedMessageId={highlightMessageId}
                      clearHighlightedMessage={() => navigate(".")}
                      jumpToBottomRef={(ref) => (jumpToBottomRef = ref)}
                      atEndFor={[atEndFor, setAtEndFor]}
                    />

                    <MessageComposition
                      channel={props.channel}
                      onMessageSend={() => jumpToBottomRef?.()}
                    />
                  </>
                }
              >
                <CallChat />
              </Show>
            </ChatSlot>
          </Show>
        </main>
        <Show
          when={
            (device.layout() !== "phone" &&
              !membersGiveWay() &&
              !tight() &&
              state.layout.getSectionState(
                LAYOUT_SECTIONS.MEMBER_SIDEBAR,
                true,
              ) &&
              canIHasSidebar(props.channel)) ||
            sidebarState().state !== "default"
          }
        >
          <div
            ref={sidebarScrollTargetElement}
            use:scrollable={{
              direction: "y",
              // Konkord: a touch screen has no mouse over it: the list
              // scrolls by finger from the start
              showOnHover: !matchMedia("(hover: none)").matches,
              class: sidebar(),
            }}
            style={{
              width: ["search", "pins"].includes(sidebarState().state)
                ? `${WIDE_PANEL_WIDTH}px`
                : "",
            }}
          >
            {/* Konkord: over the conversation the panel has its own X (the
                header's button also closes it, and Android's back) */}
            <Show when={panelOver()}>
              <PanelClose>
                <IconButton
                  onPress={() => setSidebarState({ state: "default" })}
                  style={{ height: "44px" }}
                  aria-label={t`Close`}
                >
                  <Symbol>close</Symbol>
                </IconButton>
              </PanelClose>
            </Show>
            <Switch
              fallback={
                <MemberSidebar
                  channel={props.channel}
                  scrollTargetElement={sidebarScrollTargetElement}
                  isLargeServer={isLargeServer(props.channel.server)}
                />
              }
            >
              <Match when={sidebarState().state === "search"}>
                <WideSidebarContainer>
                  <SidebarTitle>
                    <Text class="label" size="large">
                      <Trans>Search Results</Trans>
                    </Text>
                  </SidebarTitle>
                  <TextSearchSidebar
                    channel={props.channel}
                    query={{
                      query: (sidebarState() as { query: string }).query,
                    }}
                  />
                </WideSidebarContainer>
              </Match>
              <Match when={sidebarState().state === "pins"}>
                <WideSidebarContainer>
                  <SidebarTitle>
                    <Text class="label" size="large">
                      <Trans>Pinned Messages</Trans>
                    </Text>
                  </SidebarTitle>
                  <TextSearchSidebar
                    channel={props.channel}
                    query={{ pinned: true, sort: "Latest" }}
                  />
                </WideSidebarContainer>
              </Match>
            </Switch>

            <Show when={sidebarState().state !== "default"}>
              <Keybind
                keybind={KeybindAction.CLOSE_SIDEBAR}
                onPressed={() => setSidebarState({ state: "default" })}
              />
            </Show>
          </div>
        </Show>
      </Content>
    </>
  );
}

/**
 * Konkord: call area, fills the left side in the side layout
 */
const CallSlot = styled("div", {
  base: {
    display: "contents",
  },
  variants: {
    side: {
      true: {
        display: "flex",
        flexDirection: "column",
        flexGrow: 1,
        // CALL_MIN_WIDTH: the chat narrows before the call does
        minWidth: "min(380px, 100%)",
        minHeight: 0,
        paddingBlock: "var(--gap-md)",
      },
    },
  },
});

/** Konkord: the least the call takes beside the chat (px) */
const CALL_MIN_WIDTH = 380;
/** ...the chat narrows down to this before going under the call (px) */
const CHAT_MIN_WIDTH = 280;
/** ...and about what the member list takes (px) */
const MEMBERS_WIDTH = 240;
/** The search results and the pins are wider (px) */
const WIDE_PANEL_WIDTH = 360;
/** The least the conversation takes beside a side panel, with no call (px) */
const CHAT_ALONE_MIN_WIDTH = 400;

/**
 * Konkord: chat area, a column on the right in the side layout
 */
const ChatSlot = styled("div", {
  base: {
    display: "contents",
  },
  variants: {
    side: {
      true: {
        display: "flex",
        flexDirection: "column",
        flexShrink: 1,
        width: "380px",
        // CHAT_MIN_WIDTH (the styles are read as written)
        minWidth: "280px",
        minHeight: 0,
      },
    },
    // under the call, when there is no room beside it
    under: {
      true: {
        flexShrink: 0,
        width: "100%",
        minWidth: 0,
        height: "42%",
      },
    },
  },
});

/**
 * Main content row layout
 */
const Content = styled("div", {
  base: {
    display: "flex",
    flexDirection: "row",
    flexGrow: 1,
    minWidth: 0,
    minHeight: 0,

    // Konkord: a phone has no room for the chat beside members, search
    // results or pins: the open panel fills the screen
    _phone: {
      "&[data-side-panel] > main": {
        display: "none",
      },
      "&[data-side-panel] > :not(main)": {
        width: "100% !important",
        flexGrow: 1,
      },
      "&[data-side-panel] > :not(main) > *": {
        width: "100%",
      },
    },
    // ...and neither has a narrow window on a computer (see `tight`)
    "&[data-tight][data-side-panel] > main": {
      display: "none",
    },
    "&[data-tight][data-side-panel] > :not(main)": {
      width: "100% !important",
      flexGrow: 1,
    },
    "&[data-tight][data-side-panel] > :not(main) > *": {
      width: "100%",
    },
  },
});

/**
 * Base styles
 */
const sidebar = cva({
  base: {
    flexShrink: 0,
    width: "var(--layout-width-channel-sidebar)",
    // margin: "var(--gap-md)",
    borderRadius: "var(--borderRadius-lg)",
    // color: "var(--colours-sidebar-channels-foreground)",
    // background: "var(--colours-sidebar-channels-background)",
  },
});

/**
 * Container styles
 */
const WideSidebarContainer = styled("div", {
  base: {
    paddingRight: "var(--gap-md)",
    width: "360px",
  },
});

/**
 * Konkord: row with the X of a panel over the conversation
 */
const PanelClose = styled("div", {
  base: {
    display: "flex",
    justifyContent: "flex-end",
    paddingInline: "var(--gap-md)",
    paddingTop: "var(--gap-sm)",
  },
});

/**
 * Sidebar title
 */
const SidebarTitle = styled("div", {
  base: {
    padding: "var(--gap-md)",
    color: "var(--md-sys-color-on-surface)",
  },
});
