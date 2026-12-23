import {
  type JSX,
  For,
  Show,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
} from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import type { API } from "@stoat/lib";
import { css } from "styled-system/css";

import { useClient } from "@revolt/client";
import { useModals } from "@revolt/modal";
import { useNavigate } from "@revolt/routing";
import { useVoice } from "@revolt/rtc";
import { myGame, useFriendsActivity } from "@revolt/rtc/friendsActivity";
import { useState } from "@revolt/state";
import {
  type HomeBlock,
  type HomeBlockOrSide,
  type HomeLayout,
  HOME_BLOCKS,
  MAX_PINS,
  SIDE_BLOCK,
  addPin,
  barHeights,
  homeLayout,
  moveBlock,
  removePin,
  showBlock,
} from "@revolt/state/stores/homeLayout";
import {
  Avatar,
  Checkbox,
  OverflowingText,
  Symbol,
  UserStatus,
} from "@revolt/ui";

import { callPlace } from "./Activity";
import {
  Chip,
  GameIcon,
  Panel,
  Section,
  dim,
  hairline,
  timeText,
} from "./parts";

const DAY_MS = 24 * 60 * 60_000;
/** Calls and favourites shown at most */
const MAX_FOUND = 8;

const PRESENCES = ["Online", "Idle", "Focus", "Busy", "Invisible"] as const;

/**
 * Konkord: the Home page's layout chosen by this person, and how to change it
 * @returns Layout (always complete) and its setter
 */
export function useHomeLayout() {
  const state = useState();
  const layout = createMemo(() =>
    homeLayout(state.settings.getValue("konkord:home")),
  );
  const change = (next: HomeLayout) =>
    state.settings.setValue("konkord:home", next);
  return [layout, change] as const;
}

/**
 * Konkord: greeting, how many friends are around and the "Customise" button
 */
export function Greeting(props: { editing: boolean; onEdit: () => void }) {
  const { t } = useLingui();
  const client = useClient();
  const activity = useFriendsActivity(client);

  const greeting = () => {
    const hour = new Date().getHours();
    const name = client().user!.displayName;
    return hour < 5 || hour >= 18
      ? t`Good evening, ${name}`
      : hour < 12
        ? t`Good morning, ${name}`
        : t`Good afternoon, ${name}`;
  };

  const summary = () => {
    const friends = client()
      .users.toList()
      .filter((user) => user.relationship === "Friend" && user.online).length;
    const games = activity().now.filter(
      (entry) => entry.user !== client().user?.id,
    ).length;
    const online =
      friends === 1 ? t`1 friend online` : t`${friends} friends online`;
    return games ? `${online} · ${t`${games} playing now`}` : online;
  };

  return (
    <div class={greetingRow}>
      <div class={css({ minWidth: 0, flexGrow: 1, flexBasis: 0 })}>
        <h1
          class={css({ margin: "0 0 4px", fontSize: "24px", fontWeight: 700 })}
        >
          {greeting()}
        </h1>
        <p class={dim}>{summary()}</p>
      </div>
      <Chip
        data-home-customise
        aria-pressed={props.editing}
        onClick={() => props.onEdit()}
      >
        <Symbol size={16}>tune</Symbol>
        <Trans>Customise</Trans>
      </Chip>
    </div>
  );
}

/**
 * Konkord: ourselves at the top of the Home page: status, the game we play,
 * the call we are in, and the buttons that go with them
 */
export function YouBlock() {
  const { t } = useLingui();
  const client = useClient();
  const state = useState();
  const voice = useVoice();
  const navigate = useNavigate();
  const { openModal } = useModals();

  const me = () => client().user!;
  const presenceName = (presence: API.Presence) =>
    ({
      Online: t`Online`,
      Idle: t`Idle`,
      Focus: t`Focus`,
      Busy: t`Do Not Disturb`,
      Invisible: t`Invisible`,
    })[presence];
  const playing = (name: string) => t`Playing ${name}`;
  const callLine = () => {
    const channel = voice.channel();
    if (!channel) return;
    const place = callPlace(channel);
    return voice.screenshare()
      ? t`Streaming in ${place}`
      : t`In a call in ${place}`;
  };
  /** only the desktop app can tell which game is open */
  const findsGames = !!(window as { native?: { activity?: unknown } }).native
    ?.activity;

  return (
    <Panel class={you} data-home-block="you">
      <div class={youHead}>
        <Avatar
          size={56}
          src={me().animatedAvatarURL}
          fallback={me().displayName}
          holepunch="bottom-right"
          overlay={<UserStatus.Graphic status={me().presence} />}
        />
        <div class={css({ minWidth: 0, flexGrow: 1, flexBasis: 0 })}>
          <OverflowingText class={css({ fontSize: "18px", fontWeight: 700 })}>
            {me().displayName}
          </OverflowingText>
          <button
            class={statusText}
            data-home-status
            onClick={() =>
              openModal({ type: "custom_status", client: client() })
            }
          >
            <OverflowingText title={me().status?.text ?? undefined}>
              {me().status?.text || t`Add status text`}
            </OverflowingText>
            <Symbol size={14}>edit</Symbol>
          </button>
        </div>
        <div class={presences} role="group" aria-label={t`Status`}>
          <For each={PRESENCES}>
            {(presence) => (
              <button
                class={presenceDot}
                data-on={me().presence === presence ? "" : undefined}
                data-home-presence={presence}
                title={presenceName(presence)}
                aria-label={presenceName(presence)}
                aria-pressed={me().presence === presence}
                onClick={() => void me().edit({ status: { presence } })}
              >
                <UserStatus size="12" status={presence} />
                <span class={presenceLabel}>{presenceName(presence)}</span>
              </button>
            )}
          </For>
        </div>
      </div>

      {/* Konkord: only when we're in a call or a game */}
      <Show when={callLine() || myGame()}>
        <div class={youLines}>
          <Show when={callLine()}>
            {(line) => (
              <div class={youLine} data-home-my-call>
                <Symbol size={18}>
                  {voice.screenshare() ? "tv" : "volume_up"}
                </Symbol>
                <OverflowingText class={css({ flexGrow: 1 })}>
                  {line()}
                </OverflowingText>
                <Chip accent onClick={() => navigate(voice.channel()!.path)}>
                  <Trans>Back to the call</Trans>
                </Chip>
              </div>
            )}
          </Show>
          <Show when={myGame()}>
            {(game) => (
              <div class={youLine} data-home-my-game>
                <GameIcon game={game()} size={22} />
                <OverflowingText class={css({ flexGrow: 1 })}>
                  {playing(game().name)}
                </OverflowingText>
              </div>
            )}
          </Show>
        </div>
      </Show>

      {/* Konkord: whether games are shared is in the settings */}
      <Show when={!findsGames}>
        <div class={youFoot}>
          <span class={dim}>
            <Trans>Games are only found by the computer app.</Trans>
          </span>
        </div>
      </Show>
    </Panel>
  );
}

/**
 * Konkord: our own week: total playtime, a bar per day and our top games
 */
export function MyWeekBlock() {
  const { t, i18n } = useLingui();
  const client = useClient();
  const state = useState();
  const { openModal } = useModals();
  const activity = useFriendsActivity(client);

  // a gateway that doesn't send our week yet: our share of the friends' week
  const games = createMemo(() => {
    const me = client().user?.id;
    return (
      activity().mine?.games ??
      activity()
        .week.map((entry) => ({
          game: entry.game,
          ms: entry.players.find((player) => player.user === me)?.ms ?? 0,
        }))
        .filter((entry) => entry.ms > 0)
        .sort((a, b) => b.ms - a.ms)
    );
  });
  // with the days, the total is theirs (every game, the same 7 days)
  const total = () =>
    (activity().mine?.days ?? games().map((entry) => entry.ms)).reduce(
      (sum, ms) => sum + ms,
      0,
    );

  const days = createMemo(() => {
    const list = activity().mine?.days;
    if (!list || list.length !== 7) return;
    const heights = barHeights(list);
    return list.map((ms, index) => {
      const date = new Date(Date.now() - (6 - index) * DAY_MS);
      return {
        ms,
        height: heights[index],
        today: index === 6,
        name: dateText(date, i18n().locale, { weekday: "short" }),
        full: dateText(date, i18n().locale, {
          weekday: "long",
          day: "numeric",
          month: "long",
        }),
      };
    });
  });

  return (
    <div data-home-block="myWeek">
      <Section>
        <Trans>Your week</Trans>
      </Section>
      <Show
        when={total() > 0}
        fallback={
          <Show
            when={state.settings.getValue("konkord:share_activity")}
            fallback={
              <div class={offLine} data-home-week-off>
                <span class={dim}>
                  <Trans>
                    Your games aren't being counted: showing your games is off
                    in the settings.
                  </Trans>
                </span>
                <Chip
                  onClick={() =>
                    openModal({
                      type: "settings",
                      config: "user",
                      context: { page: "advanced" },
                    })
                  }
                >
                  <Symbol size={16}>settings</Symbol>
                  <Trans>Open settings</Trans>
                </Chip>
              </div>
            }
          >
            <p class={dim}>
              <Trans>
                Nothing played in the last 7 days. Games count while the
                computer app is open.
              </Trans>
            </p>
          </Show>
        }
      >
        <Panel class={week}>
          <div class={weekTotal}>
            <strong data-home-week-total>{timeText(total())}</strong>
            <span class={dim}>
              <Trans>played in the last 7 days</Trans>
            </span>
          </div>
          <Show when={days()}>
            {(list) => (
              <div class={bars} data-home-week-days>
                <For each={list()}>
                  {(day) => (
                    <div
                      class={barColumn}
                      title={`${day.full} · ${timeText(day.ms)}`}
                    >
                      <span class={barTrack}>
                        <span
                          class={bar}
                          data-today={day.today ? "" : undefined}
                          style={{ height: `${day.height * 100}%` }}
                        />
                      </span>
                      <span
                        class={dim}
                        style={{ "font-size": "11px" }}
                        data-today={day.today ? "" : undefined}
                      >
                        {day.name.replace(".", "")}
                      </span>
                    </div>
                  )}
                </For>
              </div>
            )}
          </Show>
          <div class={topGames}>
            <For each={games().slice(0, 3)}>
              {(entry) => (
                <div class={topGame}>
                  <GameIcon game={entry.game} size={28} />
                  <div class={css({ minWidth: 0, flexGrow: 1, flexBasis: 0 })}>
                    <OverflowingText
                      class={css({ fontSize: "14px" })}
                      title={entry.game.name}
                    >
                      {entry.game.name}
                    </OverflowingText>
                    <span class={thinTrack}>
                      <span
                        class={thinFill}
                        style={{
                          width: `${Math.max(2, (entry.ms / games()[0].ms) * 100)}%`,
                        }}
                      />
                    </span>
                  </div>
                  <span class={dim}>{timeText(entry.ms)}</span>
                </div>
              )}
            </For>
          </div>
        </Panel>
      </Show>
    </div>
  );
}

/**
 * A date in the app's language (the browser's if it doesn't know that one)
 */
function dateText(
  date: Date,
  locale: string,
  options: Intl.DateTimeFormatOptions,
) {
  try {
    return date.toLocaleDateString(locale, options);
  } catch {
    return date.toLocaleDateString(undefined, options);
  }
}

type Found = {
  pin: string;
  name: string;
  detail?: string;
  picture: () => JSX.Element;
  open: () => void;
};

/**
 * Konkord: friends, servers and channels pinned to the Home page
 */
export function FavoritesBlock() {
  const { t } = useLingui();
  const client = useClient();
  const navigate = useNavigate();
  const [layout, change] = useHomeLayout();
  const [picking, setPicking] = createSignal(false);
  // the list opens to the left when it wouldn't fit to the right of "Add"
  const [toLeft, setToLeft] = createSignal(false);
  const [query, setQuery] = createSignal("");
  let picker: HTMLDivElement | undefined;

  /**
   * What a pin points to, if we still have it (a server we left drops out)
   */
  function find(pin: string): Found | undefined {
    const [kind, id] = pin.split(":");
    if (kind === "user") {
      const user = client().users.get(id);
      if (!user) return;
      return {
        pin,
        name: user.displayName,
        detail: t`Friend`,
        picture: () => (
          <Avatar
            size={28}
            src={user.animatedAvatarURL}
            fallback={user.displayName}
            holepunch={user.online ? "bottom-right" : "none"}
            overlay={
              <Show when={user.online}>
                <UserStatus.Graphic status={user.presence} />
              </Show>
            }
          />
        ),
        open: () =>
          void user.openDM().then((channel) => navigate(channel.path)),
      };
    }
    if (kind === "server") {
      const server = client().servers.get(id);
      if (!server) return;
      return {
        pin,
        name: server.name,
        detail: t`Server`,
        picture: () => (
          <Avatar
            size={28}
            shape="rounded-square"
            src={server.animatedIconURL}
            fallback={server.name}
          />
        ),
        open: () => navigate(server.path),
      };
    }
    const channel = client().channels.get(id);
    if (!channel?.server) return;
    return {
      pin,
      name: channel.name ?? "",
      detail: channel.server.name,
      picture: () => (
        <span class={channelIcon}>
          <Symbol size={16}>{channel.isVoice ? "volume_up" : "tag"}</Symbol>
        </span>
      ),
      open: () => navigate(channel.path),
    };
  }

  const pins = createMemo(() =>
    layout()
      .pins.map(find)
      .filter((found): found is Found => !!found),
  );

  // what can still be pinned: friends, then servers, then their channels
  // (channels only once something is typed: there are too many)
  const found = createMemo(() => {
    const text = query().trim().toLowerCase();
    const taken = new Set(layout().pins);
    const matching = (list: string[]) =>
      list
        .filter((pin) => !taken.has(pin))
        .map(find)
        .filter(
          (item): item is Found =>
            !!item && (!text || item.name.toLowerCase().includes(text)),
        )
        .sort((a, b) => a.name.localeCompare(b.name))
        .slice(0, MAX_FOUND);
    return [
      ...matching(
        client()
          .users.toList()
          .filter((user) => user.relationship === "Friend")
          .map((user) => `user:${user.id}`),
      ),
      ...matching(
        client()
          .servers.toList()
          .map((server) => `server:${server.id}`),
      ),
      ...(text
        ? matching(
            client()
              .servers.toList()
              .flatMap((server) => server.channels)
              .map((channel) => `channel:${channel.id}`),
          )
        : []),
    ];
  });

  // only what still exists counts: a pin of a server we left has no chip
  // to remove it by, and is dropped the next time the list changes
  const full = () => pins().length >= MAX_PINS;
  const alive = () => ({ ...layout(), pins: pins().map((item) => item.pin) });
  const close = () => {
    setPicking(false);
    setQuery("");
  };

  // a click anywhere else closes the list
  const outside = (event: PointerEvent) => {
    if (picking() && picker && !picker.contains(event.target as Node)) close();
  };
  onMount(() => document.addEventListener("pointerdown", outside));
  onCleanup(() => document.removeEventListener("pointerdown", outside));

  return (
    <div data-home-block="favorites">
      <Section>
        <Trans>Favourites</Trans>
      </Section>
      <div class={pinList}>
        <For each={pins()}>
          {(item) => (
            <span class={pinChip} data-home-pin={item.pin}>
              <button
                class={pinOpen}
                title={
                  item.detail ? `${item.name} · ${item.detail}` : item.name
                }
                onClick={item.open}
              >
                {item.picture()}
                <OverflowingText>{item.name}</OverflowingText>
              </button>
              <button
                class={pinRemove}
                data-pin-remove
                title={t`Remove from favourites`}
                aria-label={t`Remove from favourites`}
                onClick={() => change(removePin(alive(), item.pin))}
              >
                <Symbol size={14}>close</Symbol>
              </button>
            </span>
          )}
        </For>
        <div class={css({ position: "relative" })} ref={picker}>
          <Chip
            data-home-add-pin
            disabled={full()}
            title={full() ? t`The favourites are full` : undefined}
            aria-expanded={picking()}
            onClick={() => {
              if (picking()) return close();
              const from = picker?.getBoundingClientRect();
              const edge =
                picker?.closest("[data-home-block]")?.getBoundingClientRect()
                  .right ?? window.innerWidth;
              setToLeft(!!from && from.left + 300 > edge);
              setPicking(true);
            }}
          >
            <Symbol size={16}>add</Symbol>
            <Trans>Add</Trans>
          </Chip>
          <Show when={picking()}>
            <Panel
              class={pickerBox}
              data-home-picker
              data-to-left={toLeft() ? "" : undefined}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  close();
                }
              }}
            >
              <input
                class={search}
                ref={(el) => setTimeout(() => el.focus())}
                placeholder={t`Search a friend, server or channel`}
                value={query()}
                onInput={(e) => setQuery(e.currentTarget.value)}
              />
              <div class={pickerList}>
                <For
                  each={found()}
                  fallback={
                    <p class={dim} style={{ padding: "8px" }}>
                      <Trans>Nothing found.</Trans>
                    </p>
                  }
                >
                  {(item) => (
                    <button
                      class={pickerItem}
                      data-home-pick={item.pin}
                      disabled={full()}
                      onClick={() => change(addPin(alive(), item.pin))}
                    >
                      {item.picture()}
                      <OverflowingText
                        class={css({ flexGrow: 1 })}
                        title={item.name}
                      >
                        {item.name}
                      </OverflowingText>
                      <span class={dim}>{item.detail}</span>
                    </button>
                  )}
                </For>
              </div>
            </Panel>
          </Show>
        </div>
      </div>
      <Show when={!pins().length}>
        <p class={dim} style={{ "margin-top": "8px" }}>
          <Trans>
            Pin the friends, servers and channels you open the most.
          </Trans>
        </p>
      </Show>
    </div>
  );
}

/**
 * Konkord: choose which blocks the Home page shows and in which order
 */
export function Customise(props: { onClose: () => void }) {
  const { t } = useLingui();
  const [layout, change] = useHomeLayout();

  const names = (): Record<HomeBlockOrSide, string> => ({
    you: t`You`,
    myWeek: t`Your week`,
    favorites: t`Favourites`,
    online: t`Online now`,
    games: t`Played in the last week`,
    shortcuts: t`Shortcuts`,
    activeNow: t`Active Now (side panel)`,
  });
  const shown = (id: HomeBlockOrSide) => !layout().hidden.includes(id);
  const untouched = () =>
    !layout().hidden.length &&
    layout().order.every((id, index) => id === HOME_BLOCKS[index]);

  // index: where the block is now (it changes as blocks move)
  const row = (id: HomeBlockOrSide, index?: () => number) => (
    <div class={editRow} data-home-edit={id}>
      <Checkbox
        checked={shown(id)}
        onChange={(e) =>
          change(showBlock(layout(), id, e.currentTarget.checked))
        }
      >
        {names()[id]}
      </Checkbox>
      <Show when={index}>
        <span class={css({ display: "flex", gap: "4px" })}>
          <Chip
            round
            title={t`Move up`}
            aria-label={t`Move up`}
            disabled={index!() === 0}
            onClick={() => change(moveBlock(layout(), id as HomeBlock, -1))}
          >
            <Symbol size={16}>arrow_upward</Symbol>
          </Chip>
          <Chip
            round
            title={t`Move down`}
            aria-label={t`Move down`}
            disabled={index!() === layout().order.length - 1}
            onClick={() => change(moveBlock(layout(), id as HomeBlock, 1))}
          >
            <Symbol size={16}>arrow_downward</Symbol>
          </Chip>
        </span>
      </Show>
    </div>
  );

  return (
    <Panel
      class={editor}
      data-home-editor
      tabIndex={-1}
      ref={(el) => setTimeout(() => el.focus())}
      onKeyDown={(e) => {
        if (e.key === "Escape") props.onClose();
      }}
    >
      <strong>
        <Trans>Customise the Home page</Trans>
      </strong>
      <p class={dim}>
        <Trans>
          Choose what shows up and in which order. It is saved with your
          account.
        </Trans>
      </p>
      <For each={layout().order}>{(id, index) => row(id, index)}</For>
      {row(SIDE_BLOCK)}
      <div class={editFoot}>
        <Chip
          disabled={untouched()}
          onClick={() => change({ ...homeLayout(), pins: layout().pins })}
        >
          <Trans>Restore the default</Trans>
        </Chip>
        <Chip accent onClick={() => props.onClose()}>
          <Trans>Done</Trans>
        </Chip>
      </div>
    </Panel>
  );
}

const greetingRow = css({
  display: "flex",
  alignItems: "flex-start",
  gap: "12px",
});

const you = css({
  display: "flex",
  flexDirection: "column",
  gap: "12px",
  marginTop: "20px",
  padding: "16px",
});

const youHead = css({
  display: "flex",
  alignItems: "center",
  gap: "14px",
  minWidth: 0,
  // on a phone the status buttons go under the name, which keeps its room
  _phone: { flexWrap: "wrap" },
});

const statusText = css({
  display: "flex",
  alignItems: "center",
  gap: "6px",
  maxWidth: "100%",
  padding: "2px 6px",
  marginLeft: "-6px",
  border: "none",
  borderRadius: "6px",
  font: "inherit",
  fontSize: "13px",
  color: "color-mix(in srgb, var(--md-sys-color-on-surface) 65%, transparent)",
  background: "transparent",
  cursor: "pointer",
  transition: "background 0.12s ease-out",
  "&:hover, &:focus-visible": {
    outline: "none",
    background:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent)",
  },
});

const presences = css({
  display: "flex",
  gap: "4px",
  flexShrink: 0,
  padding: "4px",
  borderRadius: "999px",
  border: hairline,
  _phone: { flexBasis: "100%", gap: 0, borderRadius: "14px" },
});

/** Konkord: a finger has no tooltip: the names are written on a phone */
const presenceLabel = css({
  display: "none",
  _phone: { display: "block" },
  fontSize: "10.5px",
  lineHeight: 1.2,
  color: "var(--md-sys-color-on-surface)",
});

const presenceDot = css({
  display: "grid",
  placeItems: "center",
  width: "26px",
  height: "26px",
  // a finger needs more than a mouse
  _phone: {
    flex: "1 1 0",
    minWidth: "min-content",
    height: "auto",
    minHeight: "52px",
    alignContent: "start",
    gap: "6px",
    padding: "8px 4px",
    borderRadius: "10px",
  },
  padding: 0,
  border: "none",
  borderRadius: "50%",
  background: "transparent",
  cursor: "pointer",
  opacity: 0.55,
  transition: "background 0.12s ease-out, opacity 0.12s ease-out",
  "&:hover, &:focus-visible": {
    outline: "none",
    opacity: 1,
    background:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 10%, transparent)",
  },
  "&[data-on]": {
    opacity: 1,
    background:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 16%, transparent)",
  },
});

const youLines = css({
  display: "flex",
  flexDirection: "column",
  gap: "8px",
});

const youLine = css({
  display: "flex",
  alignItems: "center",
  gap: "10px",
  minWidth: 0,
  fontSize: "14px",
});

const offLine = css({
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: "8px 12px",
});

const youFoot = css({
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: "4px 16px",
  paddingTop: "10px",
  borderTop: hairline,
  fontSize: "14px",
});

const week = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "stretch",
  gap: "16px 28px",
  padding: "16px",
});

const weekTotal = css({
  display: "flex",
  flexDirection: "column",
  justifyContent: "center",
  gap: "2px",
  minWidth: "120px",
  "& strong": { fontSize: "26px", fontWeight: 700, lineHeight: 1.1 },
});

const bars = css({
  display: "flex",
  alignItems: "flex-end",
  gap: "8px",
  height: "92px",
});

const barColumn = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "4px",
  width: "30px",
  height: "100%",
  "& [data-today]": { color: "var(--md-sys-color-primary)" },
});

const barTrack = css({
  display: "flex",
  alignItems: "flex-end",
  flexGrow: 1,
  width: "100%",
  borderRadius: "6px",
  overflow: "hidden",
  background:
    "color-mix(in srgb, var(--md-sys-color-on-surface) 7%, transparent)",
});

const bar = css({
  display: "block",
  width: "100%",
  borderRadius: "6px",
  background:
    "color-mix(in srgb, var(--md-sys-color-primary) 55%, transparent)",
  transition: "height 0.2s ease-out",
  "&[data-today]": { background: "var(--md-sys-color-primary)" },
});

const topGames = css({
  display: "flex",
  flexDirection: "column",
  justifyContent: "center",
  gap: "10px",
  flex: "1 1 220px",
  minWidth: 0,
});

const topGame = css({
  display: "flex",
  alignItems: "center",
  gap: "10px",
  minWidth: 0,
});

const thinTrack = css({
  display: "block",
  height: "4px",
  marginTop: "4px",
  borderRadius: "2px",
  overflow: "hidden",
  background:
    "color-mix(in srgb, var(--md-sys-color-on-surface) 10%, transparent)",
});

const thinFill = css({
  display: "block",
  height: "100%",
  borderRadius: "2px",
  background: "var(--md-sys-color-primary)",
});

const pinList = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "8px",
});

const pinRemove = css({
  display: "grid",
  placeItems: "center",
  width: "22px",
  height: "22px",
  marginRight: "4px",
  padding: 0,
  border: "none",
  borderRadius: "50%",
  color: "inherit",
  background: "transparent",
  cursor: "pointer",
  opacity: 0,
  transition: "opacity 0.12s ease-out, background 0.12s ease-out",
  "&:hover, &:focus-visible": {
    outline: "none",
    opacity: 1,
    background:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 16%, transparent)",
  },
  // Konkord: on a touch screen it's always shown, and big enough for a finger
  "@media (hover: none)": {
    opacity: 0.7,
    width: "36px",
    height: "36px",
    marginRight: "2px",
  },
});

const pinChip = css({
  display: "inline-flex",
  alignItems: "center",
  maxWidth: "220px",
  height: "40px",
  borderRadius: "999px",
  border: hairline,
  background: "var(--md-sys-color-surface-container)",
  transition: "background 0.12s ease-out",
  "&:hover, &:focus-within": {
    background: "var(--md-sys-color-surface-container-high)",
  },
  "&:hover [data-pin-remove], &:focus-within [data-pin-remove]": {
    opacity: 0.7,
  },
});

const pinOpen = css({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  minWidth: 0,
  height: "100%",
  padding: "0 6px 0 6px",
  border: "none",
  borderRadius: "999px",
  font: "inherit",
  fontSize: "14px",
  fontWeight: 500,
  color: "var(--md-sys-color-on-surface)",
  background: "transparent",
  cursor: "pointer",
  "&:focus-visible": { outline: "none" },
});

const channelIcon = css({
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: "28px",
  height: "28px",
  borderRadius: "50%",
  background:
    "color-mix(in srgb, var(--md-sys-color-on-surface) 10%, transparent)",
});

const pickerBox = css({
  position: "absolute",
  top: "36px",
  left: 0,
  zIndex: 5,
  width: "300px",
  maxWidth: "80vw",
  "&[data-to-left]": { left: "auto", right: 0 },
  padding: "8px",
  background: "var(--md-sys-color-surface-container-high)",
  boxShadow: "0 8px 24px rgba(0, 0, 0, 0.4)",
});

const search = css({
  width: "100%",
  height: "34px",
  padding: "0 10px",
  border: hairline,
  borderRadius: "8px",
  font: "inherit",
  fontSize: "14px",
  color: "var(--md-sys-color-on-surface)",
  background: "var(--md-sys-color-surface-container)",
  "&:focus": {
    outline: "none",
    borderColor: "var(--md-sys-color-primary)",
  },
});

const pickerList = css({
  display: "flex",
  flexDirection: "column",
  maxHeight: "280px",
  marginTop: "6px",
  overflowY: "auto",
  scrollbarWidth: "thin",
  scrollbarColor: "var(--md-sys-color-outline-variant) transparent",
});

const pickerItem = css({
  display: "flex",
  alignItems: "center",
  gap: "10px",
  minWidth: 0,
  padding: "6px 8px",
  border: "none",
  borderRadius: "8px",
  font: "inherit",
  fontSize: "14px",
  textAlign: "left",
  color: "var(--md-sys-color-on-surface)",
  background: "transparent",
  cursor: "pointer",
  transition: "background 0.12s ease-out",
  "&:hover, &:focus-visible": {
    outline: "none",
    background:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent)",
  },
  "&:disabled": { opacity: 0.4, cursor: "default" },
});

const editor = css({
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  marginTop: "16px",
  padding: "16px",
  borderColor: "var(--md-sys-color-primary)",
  "&:focus": { outline: "none" },
});

const editRow = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "12px",
  minHeight: "36px",
  paddingTop: "4px",
  borderTop: hairline,
  fontSize: "14px",
});

const editFoot = css({
  display: "flex",
  justifyContent: "space-between",
  gap: "8px",
  marginTop: "8px",
});
