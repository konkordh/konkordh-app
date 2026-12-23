import { BiRegularCheckCircle, BiSolidCheckCircle } from "solid-icons/bi";
import {
  Accessor,
  JSX,
  Match,
  Show,
  Switch,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
} from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import type { Channel, Server, ServerFlags } from "@stoat/lib";
import { css } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import { getChannelIcon, useDevice } from "@revolt/common";
import { KeybindAction, createKeybind } from "@revolt/keybinds";
import { TextWithEmoji } from "@revolt/markdown";
import { useModals } from "@revolt/modal";
import { useNavigate } from "@revolt/routing";
import {
  isDoubleClickJoinAvailable,
  konkordVoice,
  shouldJoinOnDoubleClick,
  useVoice,
} from "@revolt/rtc";
import {
  type MemberDrag,
  DROP_ATTRIBUTE,
  DROP_EVENT,
  canDropMember,
  memberDragOver,
  memberDragging,
  moveMember,
} from "@revolt/rtc/memberMove";
import { useState } from "@revolt/state";
import {
  Column,
  Draggable,
  Header,
  IconButton,
  MenuButton,
  OverflowingText,
  Row,
  Symbol,
  Tooltip,
  typography,
} from "@revolt/ui";
import { useSnackbar } from "@revolt/ui/components/design/Snackbar";
import { UnreadCallout } from "@revolt/ui/components/features/navigation/UnreadCallout";
import { KonkordVoiceBadge } from "@revolt/ui/components/features/voice/KonkordVoiceBadge";

import {
  CallDuration,
  VoiceChannelPreview,
} from "@revolt/ui/components/features/voice/VoiceChannelPreview";
import { createDragHandle } from "@revolt/ui/components/utils/Draggable";
import { createStillBanner } from "@revolt/ui/components/utils/sleep";
import { shownWhenClosed } from "./closedCategory";
import { isStoatOnlyCategory, withHiddenCategories } from "./stoatOnly";

import { sidebarBase } from "./common";
import {
  OrderedCategory,
  applyChannelOrdering,
  orderedCategories,
  reuseUnchanged,
  sameItems,
} from "./ordering";

interface Props {
  /**
   * Server to display sidebar for
   */
  server: Server;

  /**
   * Currently selected channel ID
   */
  channelId: string | undefined;

  /**
   * Open server information modal
   */
  openServerInfo: () => void;

  /**
   * Open server settings modal
   */
  openServerSettings: () => void;

  /**
   * Menu generator
   */
  menuGenerator: (target: Server | Channel) => JSX.Directives["floating"];
}

/**
 * Ordered category data returned from server
 */
type CategoryData = OrderedCategory & { channels: Channel[] };

type OrderingEvent =
  | {
      type: "categories";
      ids: string[];
    }
  | {
      type: "category";
      id: string;
      reorderedIds: string[];
      visibleIds: string[];
      moved: boolean;
    };

/**
 * Display server information and channels
 */
export const ServerSidebar = (props: Props) => {
  const navigate = useNavigate();
  const { isMobile, hasCoarsePointer } = useDevice();

  // Users can manage certain parts of the server individually, regardless of their ManageServer Permission
  const canManageServer = () =>
    props.server.orPermission(
      "ManageServer",
      "ManageCustomisation",
      "ManageRole",
      "ManagePermissions",
      // Konkord: the audit record is a settings page
      "ViewAuditLogs",
    );

  // Konkord: a category whose title and channels didn't change stays the
  // same object, so its rows aren't drawn again (reuseUnchanged)
  let knownCategories = new Map<string, CategoryData>();
  // Konkord: a new order Stoat refused (no permission after all, "too fast"
  // for too long): nothing changed in the group, so the rows stayed where
  // they were dropped. Counting the refusals draws them from the real order
  const [refusedOrders, setRefusedOrders] = createSignal(0);
  let refusedSeen = 0;
  const orderRefused = (error: unknown) => {
    setRefusedOrders((count) => count + 1);
    // (still reported like any other failure)
    throw error;
  };
  const categories = createMemo<CategoryData[]>(() => {
    if (refusedOrders() !== refusedSeen) {
      refusedSeen = refusedOrders();
      knownCategories = new Map();
    }
    const channels = new Map(
      props.server.channels.map((channel) => [channel.id, channel]),
    );

    const { list, byId } = reuseUnchanged(
      knownCategories,
      orderedCategories(
        props.server.categories,
        props.server.channels.map((channel) => channel.id),
      ).map((category) => ({
        ...category,
        channels: category.channelIds
          .map((id) => channels.get(id)!)
          .filter((channel) => channel),
      })),
      (before, now) =>
        before.title === now.title &&
        sameItems(before.channelIds, now.channelIds) &&
        sameItems(before.channels, now.channels),
    );
    knownCategories = byId;
    return list;
  });

  // TODO: this does not filter visible channels at the moment because the state for categories is not stored anywhere
  /** Gets a list of channels that are currently not hidden inside a closed category */
  const visibleChannels = () =>
    categories()
      .filter((category) => !isStoatOnlyCategory(category.title))
      .flatMap((category) => category.channels);

  // Konkord: never on screen here, so its unread mark could never be cleared
  createEffect(() => {
    for (const category of categories()) {
      if (!isStoatOnlyCategory(category.title)) continue;
      for (const channel of category.channels)
        if (channel.unread) void channel.ack();
    }
  });

  // TODO: when navigating channels, we want to add aria-keyshortcuts={localized-shortcut} to the next/previous channels
  // https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Attributes/aria-keyshortcuts
  // TODO: issue warning if nothing is found somehow? warnings can be nicer than flat out not working
  // TODO: we want it to feel smooth when navigating through channels, so we'll want to select channels immediately but not actually navigate until we're done moving through them
  /** Navigates to the channel offset from the current one, wrapping around if needed */
  const navigateChannel = (byOffset: number) => {
    if (props.channelId == null) return;

    const channels = visibleChannels();

    const currentChannelIndex = channels.findIndex(
      (channel) => channel.id === props.channelId,
    );

    // this will wrap the index around
    const nextChannel = channels.at(
      (currentChannelIndex + byOffset) % channels.length,
    );

    if (nextChannel) {
      navigate(`/server/${props.server.id}/channel/${nextChannel.id}`);
    }
  };

  createKeybind(KeybindAction.NAVIGATION_CHANNEL_UP, () => navigateChannel(-1));

  createKeybind(KeybindAction.NAVIGATION_CHANNEL_DOWN, () =>
    navigateChannel(1),
  );

  createKeybind(KeybindAction.CHAT_MARK_SERVER_AS_READ, () => {
    if (props.server.unread) {
      props.server.ack();
    }
  });

  const noOrdering = () => !props.server.havePermission("ManageChannel");

  const [list, setList] = createSignal<HTMLDivElement>();

  let heldEvent: OrderingEvent & { type: "category" } = null!;
  function handleOrdering(event: OrderingEvent) {
    if (event.type === "category" && event.moved && !heldEvent) {
      heldEvent = event;
      return;
    }

    if (event.type === "categories") {
      const ids = event.ids.filter((id) => id !== "default");

      props.server.edit({
        categories: withHiddenCategories(["default", ...ids], categories())
          .map((id) => categories().find((category) => category.id === id)!)
          .filter((category) => category)
          .map(({ id, title, channelIds }) => ({
            id,
            title,
            channels: channelIds,
          })),
      }).catch(orderRefused);
    } else {
      props.server.edit({
        categories: categories().map(({ id, title, channelIds }) => {
          const reordered =
            heldEvent?.id === id
              ? heldEvent
              : event.id === id
                ? event
                : undefined;

          return {
            id,
            title,
            channels: reordered
              ? applyChannelOrdering(
                  channelIds,
                  reordered.visibleIds,
                  reordered.reorderedIds,
                )
              : channelIds,
          };
        }),
      }).catch(orderRefused);

      heldEvent = null!;
    }
  }

  const [onBanner, setOnBanner] = createSignal(false);
  const banner = createStillBanner(
    () => props.server.banner?.createFileURL(true) ?? props.server.bannerURL,
    onBanner,
  );

  return (
    // Konkord: a plain element, the server menu never opened on the styled one
    <div
      class={`${sidebarBase} channel_bar server`}
      data-hover-card-edge
      use:floating={props.menuGenerator(props.server)}
    >
      <Switch
        fallback={
          <Header placement="secondary">
            <ServerInfo
              server={props.server}
              canManageServer={canManageServer()}
              openServerInfo={props.openServerInfo}
              openServerSettings={props.openServerSettings}
            />
          </Header>
        }
      >
        <Match when={props.server.banner}>
          <Header
            image
            placement="secondary"
            style={{
              // Konkord: an animated banner plays (see createStillBanner)
              background: `url('${banner()}')`,
            }}
            onPointerEnter={() => setOnBanner(true)}
            onPointerLeave={() => setOnBanner(false)}
          >
            <ServerInfo
              server={props.server}
              canManageServer={canManageServer()}
              openServerInfo={props.openServerInfo}
              openServerSettings={props.openServerSettings}
            />
          </Header>
        </Match>
      </Switch>
      <ChannelList>
        <UnreadCallout list={list} />
        <div
          ref={setList}
          use:invisibleScrollable
          style={{ height: "100%" }}
          use:floating={props.menuGenerator(props.server)}
        >
          <Show
            when={categories().find((category) => category.id === "default")}
          >
            {(category) => (
              <Category
                server={props.server}
                category={category()}
                channelId={props.channelId}
                menuGenerator={props.menuGenerator}
                dragDisabled={() => true}
                setDragDisabled={() => void 0}
                noOrdering={noOrdering}
                handleOrdering={handleOrdering}
              />
            )}
          </Show>
          <Draggable
            dragHandles
            dropIndicator
            type="category"
            //TODO - No channel ordering on mobile due to usability issue
            //Consider adding a way to enable reordering with dragHandles in server settings
            disabled={isMobile || hasCoarsePointer || noOrdering()}
            // Konkord: a category whose channels are all hidden from you
            // (staff only, Stoat app only) is left out; whoever can arrange
            // channels still sees it, to drop channels into it
            items={categories().filter(
              (category) =>
                category.id !== "default" &&
                !isStoatOnlyCategory(category.title) &&
                (category.channels.length > 0 || !noOrdering()),
            )}
            onChange={(ids) => handleOrdering({ type: "categories", ids })}
          >
            {(entry) => (
              <Category
                server={props.server}
                category={entry.item}
                channelId={props.channelId}
                menuGenerator={props.menuGenerator}
                dragDisabled={entry.dragDisabled}
                setDragDisabled={entry.setDragDisabled}
                noOrdering={noOrdering}
                handleOrdering={handleOrdering}
              />
            )}
          </Draggable>
        </div>
      </ChannelList>
    </div>
  );
};

const ChannelList = styled("div", {
  base: {
    position: "relative",
    flexGrow: 1,
    minHeight: 0,
    marginBottom: "var(--gap-md)",
  },
});

/**
 * Server Information
 */
function ServerInfo(
  props: Pick<Props, "server" | "openServerInfo" | "openServerSettings"> & {
    canManageServer: boolean;
  },
) {
  const { t } = useLingui();

  return (
    <Row align grow minWidth={0}>
      <ServerBadge flags={props.server.flags} />
      <ServerName onClick={props.openServerInfo}>
        <TextWithEmoji content={props.server.name} />
      </ServerName>
      {/* Konkord: the turbo mark sits on the voice channels and the call, not
          on the server name */}
      <Show when={props.canManageServer}>
        <IconButton
          size="xs"
          width="narrow"
          variant={props.server.banner ? "_header" : "standard"}
          onPress={props.openServerSettings}
          aria-label={t`Open server settings`}
        >
          <Symbol size={24} fill>
            settings
          </Symbol>
        </IconButton>
      </Show>
    </Row>
  );
}

/**
 * Server name
 */
const ServerName = styled("a", {
  base: {
    flexGrow: 1,
    minWidth: 0,

    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",

    cursor: "pointer",
    "&:hover": { textDecoration: "underline" },
  },
});

/**
 * Server badge
 */
function ServerBadge(props: { flags: ServerFlags }) {
  const { t } = useLingui();

  return (
    <Show when={props.flags}>
      <Tooltip
        content={props.flags === 1 ? t`Official Server` : t`Verified`}
        placement="top"
      >
        {props.flags === 1 ? (
          <BiSolidCheckCircle size={12} />
        ) : (
          <BiRegularCheckCircle size={12} />
        )}
      </Tooltip>
    </Show>
  );
}

/**
 * Single category entry
 */
function Category(
  props: {
    server: Server;
    category: CategoryData;
    channelId: string | undefined;
    noOrdering: Accessor<boolean>;
    handleOrdering: (event: OrderingEvent) => void;
  } & Pick<Props, "menuGenerator"> & {
      dragDisabled: Accessor<boolean>;
      setDragDisabled: (value: boolean) => void;
    },
) {
  const state = useState();
  const isOpen = () => state.layout.getSectionState(props.category.id, true);
  const { isMobile, hasCoarsePointer } = useDevice();

  // Konkord: a closed category hides its channels (a dot on its title says
  // when one of them has new messages), but not its calls with people in
  // them nor the call one is in (closedCategory.ts)
  const voice = useVoice();
  createEffect(() => {
    if (props.category.id === "default" || isOpen()) return;
    // who is in its calls is still asked while it is closed
    const releases = props.category.channels
      .filter((channel) => channel.isVoice && konkordVoice.enabled(channel.serverId))
      .map((channel) => konkordVoice.watchRoom(channel.id));
    onCleanup(() => releases.forEach((release) => release()));
  });
  const kept = createMemo(() =>
    shownWhenClosed(props.category.channels, {
      hasPeople: (channel) =>
        !!konkordVoice.room(channel.id)?.participants.length ||
        channel.voiceParticipants.size > 0,
      inCall: voice.channel()?.id,
    }),
  );
  const channels = createMemo(() =>
    props.category.id === "default" || isOpen()
      ? props.category.channels
      : kept(),
  );
  const hiddenUnread = () =>
    !isOpen() && props.category.channels.some((channel) => channel.unread);

  // Konkord: channels slide open and closed instead of popping in and out
  const [moving, setMoving] = createSignal<"in" | "out">();
  let movingTimer: ReturnType<typeof setTimeout> | undefined;
  const toggle = () => {
    if (moving()) return;
    if (isOpen()) {
      setMoving("out");
      movingTimer = setTimeout(() => {
        setMoving();
        state.layout.toggleSectionState(props.category.id, true);
      }, CATEGORY_CLOSE_MS);
    } else {
      setMoving("in");
      state.layout.toggleSectionState(props.category.id, true);
      movingTimer = setTimeout(() => setMoving(), CATEGORY_OPEN_MS + 200);
    }
  };
  onCleanup(() => clearTimeout(movingTimer));
  const motion = (channel: Channel, index: number) =>
    // (the calls a closed category keeps stay still)
    moving() && !kept().includes(channel)
      ? {
          class: `konkord-channel-${moving()}`,
          style: {
            "animation-delay": `${moving() === "in" ? index * 18 : 0}ms`,
          },
        }
      : {};

  return (
    <CategorySection>
      <Show when={props.category.id !== "default"}>
        <div use:floating={props.menuGenerator(props.category as never)}>
          <CategoryBase
            open={isOpen() && moving() !== "out"}
            onClick={toggle}
            {...createDragHandle(props.dragDisabled, props.setDragDisabled)}
          >
            {props.category.title}
            <Symbol size={12} fill>
              chevron_right
            </Symbol>
            <Show when={hiddenUnread()}>
              <span class={categoryUnread} />
            </Show>
          </CategoryBase>
        </div>
      </Show>
      {/* Konkord: a category's channels sit a step in, on a guide line */}
      <div
        class={props.category.id === "default" ? undefined : categoryChannels}
      >
        <Draggable
          dropIndicator
          type="channels"
          items={channels()}
          onChange={(reorderedIds) => {
            const current = channels();
            props.handleOrdering({
              type: "category",
              id: props.category.id,
              reorderedIds,
              visibleIds: current.map((channel) => channel.id),
              moved: reorderedIds.length !== current.length,
            });
          }}
          //TODO - No channel ordering on mobile due to usability issue
          //Consider adding a way to enable reordering with dragHandles in server settings
          disabled={
            isMobile || hasCoarsePointer || props.noOrdering() || !isOpen()
          }
          minimumDropAreaHeight="42px"
        >
          {(entry) => (
            <div
              {...motion(
                entry.item,
                props.category.channels.indexOf(entry.item),
              )}
            >
              <Entry
                channel={entry.item}
                active={entry.item.id === props.channelId}
                menuGenerator={props.menuGenerator}
              />
            </div>
          )}
        </Draggable>
      </div>
    </CategorySection>
  );
}

/** Konkord: how long a category takes to open and to close */
const CATEGORY_OPEN_MS = 260;
const CATEGORY_CLOSE_MS = 200;

const categoryUnread = css({
  width: "6px",
  height: "6px",
  marginLeft: "auto",
  marginRight: "var(--gap-md)",
  borderRadius: "50%",
  background: "var(--md-sys-color-on-surface)",
});

const categoryChannels = css({
  marginLeft: "18px",
  paddingLeft: "4px",
  borderLeft:
    "1px solid color-mix(in srgb, var(--md-sys-color-outline-variant) 70%, transparent)",
});

const CategorySection = styled("div", {
  base: {
    display: "flex",
    gap: "var(--gap-sm)",
    flexDirection: "column",
    paddingBlock: "var(--gap-sm)",
    borderRadius: "var(--borderRadius-sm)",
    // Konkord: over the side column's background (gradient themes)
    background: "transparent",

    "&:first-child": {
      paddingTop: 0,
    },
  },
});

/**
 * Category title styling
 */
const CategoryBase = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-sm)",

    padding: "0 var(--gap-sm)",
    paddingLeft: "calc(var(--gap-lg) + 5px)",
    paddingBlock: "var(--gap-sm)",

    cursor: "pointer",
    userSelect: "none",
    transition: "var(--transitions-fast) all",

    "--color": "var(--md-sys-color-on-surface)",
    color: "var(--color)",
    fill: "var(--color)",

    ...typography.raw({ class: "label", size: "small" }),
    fontSize: "13px",

    "&:hover": {
      "--color": "var(--md-sys-color-on-surface-variant)",
    },

    "& .material-symbols-outlined": {
      transition: "var(--transitions-fast) transform",
    },
  },
  variants: {
    open: {
      true: {
        "& .material-symbols-outlined": {
          transform: "rotateZ(90deg)",
        },
      },
    },
  },
});

/**
 * Server channel entry
 */
function Entry(
  props: { channel: Channel; active: boolean } & Pick<Props, "menuGenerator">,
) {
  const state = useState();
  const voice = useVoice();
  const { openModal } = useModals();
  const { isMobile, hasCoarsePointer } = useDevice();
  const { t } = useLingui();

  const canEditChannel = createMemo(() =>
    (["ManageChannel", "ManagePermissions", "ManageWebhooks"] as const).some(
      (perm) => props.channel.server?.havePermission(perm),
    ),
  );

  const canInvite = createMemo(() =>
    props.channel.server?.havePermission("InviteOthers"),
  );

  const alertState = createMemo(
    () =>
      !props.active &&
      props.channel.unread &&
      (props.channel.mentions?.size || true),
  );

  const inCall = () => props.channel.id === voice.channel()?.id;

  // Konkord: a person from another call of the group dropped here moves
  // here (rtc/memberMove.ts)
  const client = useClient();
  const snackbar = useSnackbar();
  const dropAllowed = () => {
    const drag = memberDragging();
    return canDropMember(
      drag,
      props.channel,
      drag ? client()?.channels.get(drag.from) : undefined,
    );
  };
  const dropOver = () => memberDragOver() === props.channel.id && dropAllowed();
  async function dropMember(drag: MemberDrag) {
    if (!canDropMember(drag, props.channel, client()?.channels.get(drag.from)))
      return;
    const result = await moveMember(
      client(),
      drag,
      props.channel,
      voice.channel()?.id,
      (channel) => voice.connect(channel),
    );
    if (result !== "ok")
      snackbar.show({
        message:
          result === "denied"
            ? t`You can't move this person to that call.`
            : t`Couldn't move them now. Try again.`,
      });
  }

  /**
   * Join the voice channel on double click, if enabled in voice settings
   */
  const joinOnDoubleClick = () => {
    const shouldJoin = shouldJoinOnDoubleClick({
      available: isDoubleClickJoinAvailable({ isMobile, hasCoarsePointer }),
      enabled: state.voice.joinOnDoubleClick,
      isVoice: props.channel.isVoice,
      // Konkord: just hung up or dropped, the call is still remembered:
      // joins again too (not while it is joining: that would start over)
      inCall:
        inCall() &&
        ["CONNECTED", "CONNECTING", "RECONNECTING"].includes(voice.state()),
      canConnect: props.channel.havePermission("Connect"),
    });

    if (shouldJoin) voice.connect(props.channel);
  };

  const attentionState = createMemo(() =>
    props.active
      ? "selected"
      : inCall()
        ? "active"
        : state.notifications.isChannelMuted(props.channel)
          ? "muted"
          : props.channel.unread
            ? "active"
            : "normal",
  );

  return (
    <Column
      gap="sm"
      class={dropOver() ? memberDropTarget : undefined}
      data-member-drop={dropOver() ? "" : undefined}
      {...(props.channel.isVoice ? { [DROP_ATTRIBUTE]: props.channel.id } : {})}
      ref={(element: HTMLDivElement) => {
        const onDrop = (event: Event) =>
          void dropMember((event as CustomEvent<MemberDrag>).detail);
        element.addEventListener(DROP_EVENT, onDrop);
        onCleanup(() => element.removeEventListener(DROP_EVENT, onDrop));
      }}
    >
      <MenuButton
        href={`/server/${props.channel.serverId}/channel/${props.channel.id}`}
        // Konkord: clicking a
        // voice channel opens it (who is there, "Entrar no canal de voz"),
        // joining is that button. Until then a click joined right away.
        // A double click joins straight away (the original's
        // own since #1792, an option of the voice settings, not on touch)
        use:floating={props.menuGenerator(props.channel)}
        onDblClick={joinOnDoubleClick}
        size="normal"
        data-unread={props.channel.unread ? "" : undefined}
        data-mentions={props.channel.mentions?.size || undefined}
        alert={alertState()}
        attention={attentionState()}
        icon={
          <>
            <Symbol
              color={
                inCall()
                  ? props.active
                    ? "var(--md-sys-color-on-primary-container)"
                    : "var(--md-sys-color-primary)"
                  : undefined
              }
            >
              {getChannelIcon(props.channel)}
            </Symbol>
            <Show when={props.channel.isVoice}>
              <KonkordVoiceBadge
                route={
                  konkordVoice.active(props.channel.serverId)
                    ? "konkord"
                    : konkordVoice.enabled(props.channel.serverId)
                      ? "fallback"
                      : "stoat"
                }
                size={14}
              />
            </Show>
            <Show when={props.channel.icon}>
              <ChannelIcon
                src={props.channel.iconURL}
                css={{ marginEnd: "0.2em" }}
              />
            </Show>
          </>
        }
        actions={
          <Show when={!isMobile}>
            <Show when={canInvite()}>
              <a
                use:floating={{
                  tooltip: { placement: "top", content: t`Create Invite` },
                }}
                onClick={(e) => {
                  e.preventDefault();
                  openModal({
                    type: "create_invite",
                    channel: props.channel,
                  });
                }}
              >
                <Symbol size={16} fill>
                  person_add
                </Symbol>
              </a>
            </Show>
            <Show when={canEditChannel()}>
              <a
                use:floating={{
                  tooltip: { placement: "top", content: t`Edit Channel` },
                }}
                onClick={(e) => {
                  e.preventDefault();
                  openModal({
                    type: "settings",
                    config: "channel",
                    context: props.channel,
                  });
                }}
              >
                <Symbol size={16} fill>
                  settings
                </Symbol>
              </a>
            </Show>
          </Show>
        }
      >
        {/* Konkord: the name and, on the same line at the right, how long
            the call here has been going (from 5 min) */}
        <span
          style={{
            display: "flex",
            "align-items": "center",
            gap: "8px",
            "min-width": 0,
            width: "100%",
          }}
        >
          <span style={{ flex: 1, "min-width": 0 }}>
            <OverflowingText>
              <TextWithEmoji content={props.channel.name!} />
            </OverflowingText>
          </span>
          <Show when={props.channel.isVoice}>
            <CallDuration channel={props.channel} />
          </Show>
        </span>
      </MenuButton>

      <VoiceChannelPreview channel={props.channel} />
    </Column>
  );
}

/** Konkord: a voice channel a dragged person can be dropped on */
const memberDropTarget = css({
  borderRadius: "8px",
  outline: "2px solid var(--md-sys-color-primary)",
  outlineOffset: "-2px",
  background:
    "color-mix(in srgb, var(--md-sys-color-primary) 10%, transparent)",
});

/**
 * Channel icon styling
 */
const ChannelIcon = styled("img", {
  base: {
    width: "16px",
    height: "16px",
    objectFit: "contain",
  },
});
