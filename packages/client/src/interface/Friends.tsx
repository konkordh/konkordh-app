import { For, Show, createMemo, createSignal } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import { useNavigate } from "@solidjs/router";
import type { User } from "@stoat/lib";
import { css, cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { UserContextMenu } from "@revolt/app";
import { useClient } from "@revolt/client";
import { useModals } from "@revolt/modal";
import {
  Avatar,
  Header,
  OverflowingText,
  PhotosOnHover,
  UserStatus,
  main,
} from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { HeaderIcon } from "./common/CommonHeader";
import { ActiveNow } from "./home/Activity";

type Page = "online" | "all" | "pending" | "blocked";

const byName = new Intl.Collator();

/**
 * Friends menu
 *
 * Konkord: laid out like Discord's friends page, with the tabs and the add
 * button in the header, a search box and rows with their own actions
 */
export function Friends() {
  const { t } = useLingui();
  const client = useClient();
  const { openModal } = useModals();

  const [page, setPage] = createSignal<Page>("online");
  const [query, setQuery] = createSignal("");

  /**
   * Generate lists of all users
   */
  const lists = createMemo(() => {
    const list = client()!.users.toList();
    const only = (relationship: User["relationship"]) =>
      list
        .filter((user) => user.relationship === relationship)
        .sort((a, b) => byName.compare(a.displayName, b.displayName));

    const friends = only("Friend");

    return {
      friends,
      online: friends.filter((user) => user.online),
      incoming: only("Incoming"),
      outgoing: only("Outgoing"),
      blocked: only("Blocked"),
    };
  });

  const pending = () => {
    const incoming = lists().incoming.length;
    return incoming > 99 ? "99+" : incoming;
  };

  /**
   * Filter a list by the search box
   * @param users Users
   * @returns Users matching the search
   */
  const search = (users: User[]) => {
    const text = query().trim().toLowerCase();
    return text
      ? users.filter(
          (user) =>
            user.displayName.toLowerCase().includes(text) ||
            user.username.toLowerCase().includes(text),
        )
      : users;
  };

  const searching = () => !!query().trim();

  const tabs: { id: Page; label: () => string }[] = [
    { id: "online", label: () => t`Online now` },
    { id: "all", label: () => t`All` },
    { id: "pending", label: () => t`Pending` },
    { id: "blocked", label: () => t`Blocked` },
  ];

  return (
    <Base>
      <Header placement="primary" class={headerOnPhone}>
        <HeaderIcon>
          <Symbol>group</Symbol>
        </HeaderIcon>
        <Trans>Friends</Trans>
        <Dot />
        <Tabs role="tablist">
          <For each={tabs}>
            {(tab) => (
              <button
                role="tab"
                class={tabButton({ active: page() === tab.id })}
                aria-selected={page() === tab.id}
                onClick={() => setPage(tab.id)}
              >
                {tab.label()}
                <Show when={tab.id === "pending" && pending()}>
                  <Count>{pending()}</Count>
                </Show>
              </button>
            )}
          </For>
        </Tabs>
        {/* Konkord: beside the tabs, not in their row: on a phone it stays
            on the title's line and the tabs go below */}
        <button
          class={tabButton({ add: true })}
          data-add-friend
          onClick={() => openModal({ type: "add_friend", client: client() })}
        >
          <Trans>Add Friend</Trans>
        </button>
      </Header>

      <PhotosOnHover.Provider value={true}>
        <Body class={main()}>
          <Column use:scrollable>
            <Search>
              <input
                value={query()}
                onInput={(e) => setQuery(e.currentTarget.value)}
                placeholder={t`Search`}
                aria-label={t`Search`}
              />
              <Symbol>search</Symbol>
            </Search>

            {/* Konkord: a search in the first tab finds offline friends too */}
            <Show when={page() === "online" && !searching()}>
              <People title={t`Online now`} users={lists().online} />
            </Show>
            <Show
              when={page() === "all" || (page() === "online" && searching())}
            >
              <People
                title={t`All Friends`}
                users={search(lists().friends)}
                searching={searching()}
              />
            </Show>
            <Show when={page() === "pending"}>
              <People
                title={t`Received requests`}
                users={search(lists().incoming)}
                searching={searching()}
              />
              <Show when={lists().outgoing.length}>
                <People
                  title={t`Sent requests`}
                  users={search(lists().outgoing)}
                  searching={searching()}
                />
              </Show>
            </Show>
            <Show when={page() === "blocked"}>
              <People
                title={t`Blocked`}
                users={search(lists().blocked)}
                searching={searching()}
              />
            </Show>
          </Column>

          <ActiveNowColumn>
            <ActiveNow />
          </ActiveNowColumn>
        </Body>
      </PhotosOnHover.Provider>
    </Base>
  );
}

/**
 * List of users under a heading
 */
function People(props: { users: User[]; title: string; searching?: boolean }) {
  return (
    <>
      <Subheader>
        {props.title} {"—"} {props.users.length}
      </Subheader>
      <Show
        when={props.users.length}
        fallback={
          <Empty>
            <Show
              when={props.searching}
              fallback={<Trans>Nobody here right now!</Trans>}
            >
              <Trans>No results</Trans>
            </Show>
          </Empty>
        }
      >
        <div role="list">
          <For each={props.users}>{(user) => <Entry user={user} />}</For>
        </div>
      </Show>
    </>
  );
}

/**
 * Single user entry
 */
function Entry(props: { user: User }) {
  const { t } = useLingui();
  const { openModal, showError } = useModals();
  const navigate = useNavigate();
  const [busy, setBusy] = createSignal(false);

  /**
   * Run a relationship action once at a time, showing errors
   * @param action Request to send
   */
  const run = (action: () => Promise<unknown>) => {
    if (busy()) return;
    setBusy(true);
    action()
      .catch(showError)
      .finally(() => setBusy(false));
  };

  const openProfile = () =>
    openModal({ type: "user_profile", user: props.user });

  const presence = () => {
    if (!props.user.online) return t`Offline`;
    switch (props.user.status?.presence) {
      case "Idle":
        return t`Idle`;
      case "Focus":
        return t`Focus`;
      case "Busy":
        return t`Do Not Disturb`;
      default:
        return t`Online`;
    }
  };

  const subtitle = () => {
    switch (props.user.relationship) {
      case "Incoming":
        return t`Incoming Friend Request`;
      case "Outgoing":
        return t`Outgoing Friend Request`;
      case "Blocked":
        return t`Blocked`;
      default:
        return props.user.status?.text || presence();
    }
  };

  return (
    <div
      class={row()}
      role="listitem"
      tabIndex={0}
      use:floating={{
        contextMenu: () => <UserContextMenu user={props.user} />,
      }}
      onClick={openProfile}
      onKeyDown={(e) => {
        if (
          (e.key === "Enter" || e.key === " ") &&
          e.target === e.currentTarget
        ) {
          e.preventDefault();
          openProfile();
        }
      }}
    >
      <Avatar
        size={36}
        src={props.user.animatedAvatarURL}
        holepunch={
          props.user.relationship === "Friend" ? "bottom-right" : "none"
        }
        overlay={
          <Show when={props.user.relationship === "Friend"}>
            <UserStatus.Graphic
              status={props.user.status?.presence ?? "Online"}
            />
          </Show>
        }
      />
      <Names>
        <OverflowingText class={css({ fontWeight: 600 })}>
          {props.user.displayName}
          <span class={username}> {props.user.username}</span>
        </OverflowingText>
        <OverflowingText class={css({ fontSize: "13px", opacity: 0.7 })}>
          {subtitle()}
        </OverflowingText>
      </Names>

      <Show when={props.user.relationship === "Friend"}>
        <Action
          label={t`Message`}
          icon="chat_bubble"
          disabled={busy()}
          onClick={() =>
            run(() =>
              props.user.openDM().then((channel) => navigate(channel.path)),
            )
          }
        />
        <button
          class={action()}
          aria-label={t`More`}
          onClick={(e) => e.stopPropagation()}
          title={t`More`}
          use:floating={{
            contextMenu: () => <UserContextMenu user={props.user} />,
            contextMenuHandler: "click",
          }}
        >
          <Symbol>more_vert</Symbol>
        </button>
      </Show>
      <Show when={props.user.relationship === "Incoming"}>
        <Action
          label={t`Accept friend request`}
          icon="check"
          tone="good"
          disabled={busy()}
          onClick={() => run(() => props.user.addFriend())}
        />
        <Action
          label={t`Reject friend request`}
          icon="close"
          tone="bad"
          disabled={busy()}
          onClick={() => run(() => props.user.removeFriend())}
        />
      </Show>
      <Show when={props.user.relationship === "Outgoing"}>
        <Action
          label={t`Cancel friend request`}
          icon="close"
          tone="bad"
          disabled={busy()}
          onClick={() => run(() => props.user.removeFriend())}
        />
      </Show>
      <Show when={props.user.relationship === "Blocked"}>
        <Action
          label={t`Unblock`}
          icon="person_remove"
          tone="bad"
          disabled={busy()}
          onClick={() => run(() => props.user.unblockUser())}
        />
      </Show>
    </div>
  );
}

/**
 * Round icon button on a row
 */
function Action(props: {
  label: string;
  icon: string;
  tone?: "good" | "bad";
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      class={action({ tone: props.tone })}
      aria-label={props.label}
      // a native tooltip: one floating element per button is heavy on
      // long friend lists
      title={props.label}
      disabled={props.disabled}
      onClick={(e) => {
        e.stopPropagation();
        props.onClick();
      }}
    >
      <Symbol>{props.icon}</Symbol>
    </button>
  );
}

const hairline =
  "1px solid color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent)";

const Base = styled("div", {
  base: {
    width: "100%",
    display: "flex",
    flexDirection: "column",
    minWidth: 0,
    color: "var(--md-sys-color-on-surface)",
  },
});

const Dot = styled("span", {
  base: {
    // (the tabs go to a line of their own there)
    _phone: { display: "none" },
    width: "4px",
    height: "4px",
    flexShrink: 0,
    borderRadius: "50%",
    marginInline: "4px",
    background: "var(--md-sys-color-outline)",
  },
});

const Tabs = styled("div", {
  base: {
    display: "flex",
    gap: "8px",
    minWidth: 0,
    overflowX: "auto",
    scrollbarWidth: "none",
    // Konkord: on a phone every tab shows, in a row of their own below the
    // title ("Blocked" and "Add Friend" were off the screen)
    _phone: {
      order: 2,
      flexBasis: "100%",
      flexWrap: "wrap",
      gap: "6px",
      overflowX: "visible",
    },
  },
});

/**
 * Konkord: on a phone the bar grows to fit the tabs' row, "Add Friend" on the
 * title's line at the right
 */
const headerOnPhone = css({
  _phone: {
    height: "auto !important",
    minHeight: "52px",
    paddingBlock: "8px !important",
    flexWrap: "wrap",
    rowGap: "6px",
    "& [role=tab], & [data-add-friend]": {
      paddingInline: "8px",
      fontSize: "14px",
    },
    "& [data-add-friend]": { order: 1, marginLeft: "auto" },
  },
});

/**
 * Header tab, or the accent "Add Friend" one
 */
const tabButton = cva({
  base: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    flexShrink: 0,
    height: "32px",
    paddingInline: "12px",
    border: "none",
    borderRadius: "8px",
    font: "inherit",
    fontSize: "15px",
    fontWeight: 500,
    whiteSpace: "nowrap",
    cursor: "pointer",
    color:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 72%, transparent)",
    background: "transparent",
    transition: "background 0.12s ease-out, color 0.12s ease-out",
    "&:hover": {
      color: "var(--md-sys-color-on-surface)",
      background:
        "color-mix(in srgb, var(--md-sys-color-on-surface) 6%, transparent)",
    },
  },
  variants: {
    active: {
      true: {
        color: "var(--md-sys-color-on-surface)",
        background:
          "color-mix(in srgb, var(--md-sys-color-on-surface) 11%, transparent)",
      },
    },
    add: {
      true: {
        color: "var(--md-sys-color-on-primary)",
        background: "var(--md-sys-color-primary)",
        "&:hover": {
          color: "var(--md-sys-color-on-primary)",
          background: "var(--md-sys-color-primary)",
          filter: "brightness(1.1)",
        },
      },
    },
  },
});

const Count = styled("span", {
  base: {
    minWidth: "18px",
    height: "18px",
    paddingInline: "5px",
    borderRadius: "9px",
    fontSize: "12px",
    fontWeight: 700,
    lineHeight: "18px",
    textAlign: "center",
    color: "#fff",
    background: "var(--md-sys-color-error)",
  },
});

const Body = styled("main", {
  base: {
    flexDirection: "row !important",
    paddingInline: "0 !important",
  },
});

const Column = styled("div", {
  base: {
    flexGrow: 1,
    minWidth: 0,
    padding: "16px 20px 16px 28px",
    overflowY: "auto",
  },
});

const Search = styled("label", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    height: "40px",
    paddingInline: "12px",
    marginBottom: "16px",
    borderRadius: "8px",
    border: hairline,
    background:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 3%, transparent)",
    color:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 60%, transparent)",
    "&:focus-within": {
      borderColor: "var(--md-sys-color-primary)",
    },
    "& input": {
      flexGrow: 1,
      minWidth: 0,
      border: "none",
      outline: "none",
      font: "inherit",
      fontSize: "15px",
      background: "transparent",
      color: "var(--md-sys-color-on-surface)",
    },
  },
});

const Subheader = styled("div", {
  base: {
    paddingBlock: "8px 12px",
    fontSize: "12px",
    fontWeight: 600,
    letterSpacing: "0.04em",
    textTransform: "uppercase",
    color:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 60%, transparent)",
  },
});

const Empty = styled("div", {
  base: {
    paddingBlock: "24px",
    textAlign: "center",
    color:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 50%, transparent)",
  },
});

/**
 * A user's row (a plain element: `use:floating` doesn't reach styled() ones)
 */
const row = cva({
  base: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    height: "62px",
    paddingInline: "10px",
    marginInline: "-10px",
    borderRadius: "8px",
    borderTop: hairline,
    cursor: "pointer",
    transition: "background 0.12s ease-out",
    "&:hover, &:focus-visible": {
      outline: "none",
      borderTopColor: "transparent",
      background:
        "color-mix(in srgb, var(--md-sys-color-on-surface) 6%, transparent)",
    },
    "&:hover + &, &:focus-visible + &": {
      borderTopColor: "transparent",
    },
    "@media (hover: hover)": {
      "&:hover button": {
        background: "var(--md-sys-color-surface-container-lowest)",
      },
    },
  },
});

const Names = styled("div", {
  base: {
    flexGrow: 1,
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    lineHeight: "1.3",
  },
});

/**
 * Username next to the display name, shown while the row is hovered
 */
const username = css({
  fontWeight: 400,
  fontSize: "13px",
  opacity: 0.6,
  transition: "opacity 0.12s ease-out",
  // touch screens have no hover: keep it visible there
  "@media (hover: hover)": {
    opacity: 0,
    "[role=listitem]:hover &": { opacity: 0.6 },
  },
});

/**
 * Round row button, tinted green/red on hover when it accepts or refuses
 */
const action = cva({
  base: {
    display: "grid",
    placeItems: "center",
    flexShrink: 0,
    width: "36px",
    height: "36px",
    border: "none",
    borderRadius: "50%",
    cursor: "pointer",
    color:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 75%, transparent)",
    background:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 6%, transparent)",
    transition: "color 0.12s ease-out",
    "&:hover": { color: "var(--md-sys-color-on-surface)" },
    "& span": { fontSize: "20px" },
    "&:disabled": { opacity: 0.5, cursor: "default" },
  },
  variants: {
    tone: {
      good: { "&:hover": { color: "#23a55a" } },
      bad: { "&:hover": { color: "var(--md-sys-color-error)" } },
    },
  },
});

const ActiveNowColumn = styled("aside", {
  base: {
    width: "340px",
    flexShrink: 0,
    padding: "16px",
    borderLeft: hairline,
    overflowY: "auto",
    "& h2": {
      margin: "4px 0 16px",
      fontSize: "20px",
      fontWeight: 700,
    },
    "@media (max-width: 1100px)": {
      display: "none",
    },
  },
});
