import { For, Show, createMemo, createSignal } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import type { Channel, User } from "@stoat/lib";
import { css } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import { useModals } from "@revolt/modal";
import { useNavigate } from "@revolt/routing";
import { useVoice } from "@revolt/rtc";
import { playTime, useFriendsActivity } from "@revolt/rtc/friendsActivity";
import type { ActivityGame } from "@revolt/rtc/konkordVoice";
import {
  Avatar,
  Initials,
  OverflowingText,
  Symbol,
  UserStatus,
} from "@revolt/ui";
import { callGroups } from "@revolt/ui/components/features/voice/friendCalls";
import { useFriendCalls } from "@revolt/ui/components/features/voice/serverCalls";

import {
  Chip,
  Cover,
  Face,
  GameArt,
  GameIcon,
  Panel,
  Section,
  dim,
  hairline,
  usePerson,
} from "./parts";

/**
 * Konkord: friends online now, each with their game and their call, and
 * buttons to write to them or join their call without opening the profile
 */
export function OnlineBlock() {
  const { t } = useLingui();
  const client = useClient();
  const activity = useFriendsActivity(client);
  const calls = useFriendCalls(client);

  const playing = createMemo(
    () => new Map(activity().now.map((entry) => [entry.user, entry])),
  );
  const inCall = createMemo(
    () => new Map(calls().map((call) => [call.id, call])),
  );

  const online = createMemo(() =>
    client()
      .users.toList()
      .filter((user) => user.relationship === "Friend" && user.online)
      .sort(
        (a, b) =>
          Number(inCall().has(b.id)) - Number(inCall().has(a.id)) ||
          Number(playing().has(b.id)) - Number(playing().has(a.id)) ||
          a.displayName.localeCompare(b.displayName),
      ),
  );

  return (
    <div data-home-block="online">
      <Section>
        <Trans>Online now</Trans> — {online().length}
      </Section>
      <Show
        when={online().length}
        fallback={
          <p class={dim}>{t`None of your friends is online right now.`}</p>
        }
      >
        <For each={online().slice(0, 12)}>
          {(user) => (
            <FriendRow
              user={user}
              game={playing().get(user.id)}
              call={inCall().get(user.id)}
            />
          )}
        </For>
      </Show>
    </div>
  );
}

/**
 * Konkord: the games our friends and we played in the last 7 days; a click
 * on one shows who played it and for how long
 */
export function GamesBlock() {
  const { t } = useLingui();
  const client = useClient();
  const activity = useFriendsActivity(client);
  const [open, setOpen] = createSignal<string>();

  const players = (count: number) =>
    count === 1 ? t`1 player` : t`${count} players`;
  const chosen = () =>
    activity().week.find((entry) => entry.game.key === open());
  const toggle = (key: string) =>
    setOpen((current) => (current === key ? undefined : key));

  return (
    <Show when={activity().week.length}>
      <div data-home-block="games">
        <Section>
          <Trans>Played in the last week</Trans>
        </Section>
        <Week>
          <For each={activity().week}>
            {(entry) => (
              <Card
                role="button"
                tabIndex={0}
                aria-expanded={open() === entry.game.key}
                data-open={open() === entry.game.key ? "" : undefined}
                onClick={() => toggle(entry.game.key)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    toggle(entry.game.key);
                  } else if (e.key === "Escape") setOpen(undefined);
                }}
              >
                <Cover game={entry.game} />
                <div class={cardInfo}>
                  <OverflowingText
                    class={css({ fontWeight: 600 })}
                    title={entry.game.name}
                  >
                    {entry.game.name}
                  </OverflowingText>
                  <span class={dim}>
                    {playTime(entry.ms)} · {players(entry.players.length)}
                  </span>
                  <Faces>
                    <For each={entry.players.slice(0, 6)}>
                      {(player) => <Face id={player.user} ms={player.ms} />}
                    </For>
                  </Faces>
                </div>
              </Card>
            )}
          </For>
        </Week>
        <Show when={chosen()}>
          {(entry) => (
            <Panel class={whoPlayed} data-home-who-played>
              <div class={whoHead}>
                <GameIcon game={entry().game} size={28} />
                <OverflowingText class={css({ fontWeight: 600, flexGrow: 1 })}>
                  {entry().game.name}
                </OverflowingText>
                <Chip
                  round
                  title={t`Close`}
                  aria-label={t`Close`}
                  onClick={() => setOpen(undefined)}
                >
                  <Symbol size={16}>close</Symbol>
                </Chip>
              </div>
              <For each={entry().players}>
                {(player) => (
                  <PlayerRow
                    id={player.user}
                    ms={player.ms}
                    share={player.ms / Math.max(1, entry().players[0].ms)}
                  />
                )}
              </For>
            </Panel>
          )}
        </Show>
      </div>
    </Show>
  );
}

/**
 * Someone who played a game this week, with a bar against who played most
 */
function PlayerRow(props: { id: string; ms: number; share: number }) {
  const { t } = useLingui();
  const { openModal } = useModals();
  const user = usePerson(() => props.id);

  return (
    <Show when={user()}>
      {(who) => (
        <button
          class={playerRow}
          onClick={() => openModal({ type: "user_profile", user: who() })}
        >
          <Avatar
            size={28}
            src={who().animatedAvatarURL}
            fallback={who().displayName}
          />
          <OverflowingText class={css({ width: "140px", flexShrink: 0 })}>
            {who().self ? t`You` : who().displayName}
          </OverflowingText>
          <span class={track}>
            <span
              class={fill}
              style={{ width: `${Math.max(2, props.share * 100)}%` }}
            />
          </span>
          <span class={dim} style={{ width: "86px", "text-align": "right" }}>
            {playTime(props.ms)}
          </span>
        </button>
      )}
    </Show>
  );
}

/**
 * Konkord: friends playing right now (Home and Friends pages)
 */
export function ActiveNow() {
  const { t } = useLingui();
  const client = useClient();
  const activity = useFriendsActivity(client);
  const calls = useFriendCalls(client, true);
  const navigate = useNavigate();
  const { openModal } = useModals();

  const games = createMemo(
    () => new Map(activity().now.map((entry) => [entry.user, entry])),
  );

  // Konkord: one card per call, under the group's picture and
  // the call's name, with every friend in it (another call of the same group
  // is a card of its own); streamed calls first, then the bigger
  // (you show in the card of a call you are in, but a call
  // with only you in it is no card)
  const together = createMemo(() =>
    callGroups(
      calls().filter((call) => client().users.get(call.id)),
      (channel) => channel.id,
    ).filter((group) =>
      group.people.some((person) => person.id !== client().user?.id),
    ),
  );

  // then one card per friend only playing
  const now = createMemo(() => {
    const inCall = new Set(calls().map((call) => call.id));
    return activity()
      .now.filter(
        (entry) => !inCall.has(entry.user) && entry.user !== client().user?.id,
      )
      .map((entry) => ({
        user: entry.user,
        played: entry,
        who: client().users.get(entry.user),
      }))
      .filter((entry) => entry.who);
  });

  const callLine = (call: { streaming: boolean; channel: Channel }) => {
    const place = call.channel.name ?? "";
    return call.streaming ? t`Streaming in ${place}` : t`In a call in ${place}`;
  };

  return (
    <>
      <h2
        class={css({ margin: "4px 0 16px", fontSize: "20px", fontWeight: 700 })}
      >
        <Trans>Active Now</Trans>
      </h2>
      <For each={together()}>
        {(group) => (
          <ActiveCard
            onClick={() => navigate(group.channel.path)}
            data-active-call={group.channel.id}
          >
            <div class={activeRow}>
              <Avatar
                size={40}
                shape="rounded-square"
                src={
                  group.channel.server?.animatedIconURL ??
                  group.channel.animatedIconURL
                }
                fallback={
                  <Initials
                    input={group.channel.server?.name ?? group.channel.name}
                  />
                }
              />
              <div class={css({ minWidth: 0, flexGrow: 1 })}>
                <OverflowingText
                  class={css({ fontWeight: 600 })}
                  title={group.channel.server?.name ?? group.channel.name}
                >
                  {group.channel.server?.name ?? group.channel.name}
                </OverflowingText>
                <span class={callLineStyle} title={callLine(group)}>
                  <Symbol size={16}>
                    {group.streaming ? "tv" : "volume_up"}
                  </Symbol>
                  <OverflowingText>{callLine(group)}</OverflowingText>
                </span>
              </div>
            </div>
            <div class={members}>
              <For each={group.people}>
                {(person) => (
                  <CallMember
                    id={person.id}
                    streaming={person.streaming}
                    played={games().get(person.id)}
                  />
                )}
              </For>
            </div>
          </ActiveCard>
        )}
      </For>
      <Show
        when={now().length || together().length}
        fallback={
          <Quiet>
            <strong>
              <Trans>It's quiet for now...</Trans>
            </strong>
            <span>
              <Trans>
                When a friend starts playing a game or joins a call, it will
                show up here.
              </Trans>
            </span>
          </Quiet>
        }
      >
        <For each={now()}>
          {(entry) => (
            <ActiveCard
              onClick={() =>
                openModal({ type: "user_profile", user: entry.who! })
              }
              data-active-now={entry.user}
            >
              {/* Konkord: who on top, their game below with
                  its time on a line of its own: on one line with the game's
                  name, a long name pushed the time out of the card */}
              <div class={activeRow}>
                <Avatar
                  size={40}
                  src={entry.who!.animatedAvatarURL}
                  fallback={entry.who!.displayName}
                />
                <div class={css({ minWidth: 0, flexGrow: 1 })}>
                  <OverflowingText
                    class={css({ fontWeight: 600 })}
                    title={entry.who!.displayName}
                  >
                    {entry.who!.displayName}
                  </OverflowingText>
                </div>
              </div>
              <Show when={entry.played}>
                {(played) => (
                  <div class={activeRow} data-active-game>
                    <GameArt game={played().game} />
                    <div class={css({ minWidth: 0, flexGrow: 1 })}>
                      <OverflowingText
                        class={css({ fontSize: "14px", fontWeight: 500 })}
                        title={played().game.name}
                      >
                        {played().game.name}
                      </OverflowingText>
                      <span class={timeLine} data-active-time>
                        <Symbol size={14}>schedule</Symbol>
                        {playTime(Date.now() - played().since)}
                      </span>
                    </div>
                  </div>
                )}
              </Show>
            </ActiveCard>
          )}
        </For>
      </Show>
    </>
  );
}

/**
 * Konkord: a user in a call's card: their picture, name,
 * whether they stream, and the game they play with its time
 */
function CallMember(props: {
  id: string;
  streaming: boolean;
  played?: { game: ActivityGame; since: number };
}) {
  const { t } = useLingui();
  const user = usePerson(() => props.id);

  return (
    <Show when={user()}>
      {(who) => (
        <div class={activeRow} data-active-now={props.id}>
          <Avatar
            size={28}
            src={who().animatedAvatarURL}
            fallback={who().displayName}
          />
          <div class={css({ minWidth: 0, flexGrow: 1 })}>
            <span class={memberName}>
              <OverflowingText
                class={css({ fontWeight: 600, fontSize: "14px" })}
                title={who().displayName}
              >
                {who().displayName}
              </OverflowingText>
              <Show when={props.streaming}>
                <span
                  class={callLineStyle}
                  title={t`Streaming`}
                  data-active-streaming
                >
                  <Symbol size={16}>tv</Symbol>
                </span>
              </Show>
            </span>
            <Show when={props.played}>
              {(played) => (
                <span class={timeLine} data-active-game>
                  <GameIcon game={played().game} size={16} />
                  <OverflowingText title={played().game.name}>
                    {played().game.name}
                  </OverflowingText>
                  <span class={css({ flexShrink: 0 })} data-active-time>
                    · {playTime(Date.now() - played().since)}
                  </span>
                </span>
              )}
            </Show>
          </div>
        </div>
      )}
    </Show>
  );
}

/**
 * Where a call is ("channel · server")
 * @param channel Voice channel
 * @returns Text
 */
export function callPlace(channel: Channel) {
  return channel.server
    ? `${channel.name} · ${channel.server.name}`
    : (channel.name ?? "");
}

/**
 * Online friend, with the game they play and the call they are in
 */
function FriendRow(props: {
  user: User;
  game?: { game: ActivityGame; since: number };
  call?: { streaming: boolean; channel: Channel };
}) {
  const { t } = useLingui();
  const { openModal } = useModals();
  const navigate = useNavigate();
  const voice = useVoice();
  const playingNow = (name: string) => t`Playing ${name}`;

  const callLine = (call: { streaming: boolean; channel: Channel }) => {
    const place = callPlace(call.channel);
    return call.streaming ? t`Streaming in ${place}` : t`In a call in ${place}`;
  };
  const canJoin = () =>
    !!props.call &&
    voice.channel()?.id !== props.call.channel.id &&
    props.call.channel.havePermission("Connect");

  /**
   * Run a button's action without the row's own click (the profile)
   */
  const only = (action: () => void) => (event: MouseEvent) => {
    event.stopPropagation();
    action();
  };

  return (
    <Row
      role="button"
      tabIndex={0}
      data-home-friend={props.user.id}
      onClick={() => openModal({ type: "user_profile", user: props.user })}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target === e.currentTarget)
          openModal({ type: "user_profile", user: props.user });
      }}
    >
      <Avatar
        size={36}
        src={props.user.animatedAvatarURL}
        holepunch="bottom-right"
        overlay={
          <UserStatus.Graphic
            status={props.user.status?.presence ?? "Online"}
          />
        }
      />
      <div class={css({ minWidth: 0, flexGrow: 1 })}>
        <OverflowingText
          class={css({ fontWeight: 600 })}
          title={props.user.displayName}
        >
          {props.user.displayName}
        </OverflowingText>
        <Show when={props.call}>
          {(call) => (
            <span class={callLineStyle} title={callLine(call())}>
              <Symbol size={16}>{call().streaming ? "tv" : "volume_up"}</Symbol>
              <OverflowingText>{callLine(call())}</OverflowingText>
            </span>
          )}
        </Show>
        <Show
          when={props.game}
          fallback={
            <Show when={!props.call}>
              <OverflowingText class={dim}>
                {props.user.status?.text || t`Online`}
              </OverflowingText>
            </Show>
          }
        >
          {(game) => (
            // (the time never cut: only the game's name gives way)
            <span
              class={`${props.call ? dim : gameLine} ${nameAndTime}`}
              title={game().game.name}
            >
              <OverflowingText>{playingNow(game().game.name)}</OverflowingText>
              <span data-home-game-time>
                · {playTime(Date.now() - game().since)}
              </span>
            </span>
          )}
        </Show>
      </div>
      <span class={rowActions} data-row-actions>
        <Show when={canJoin()}>
          <Chip
            accent
            data-home-join
            onClick={only(() => {
              const channel = props.call!.channel;
              void voice.connect(channel);
              navigate(channel.path);
            })}
          >
            <Symbol size={16}>call</Symbol>
            <Trans>Join</Trans>
          </Chip>
        </Show>
        <Chip
          round
          title={t`Message`}
          aria-label={t`Message`}
          data-home-message
          onClick={only(
            () =>
              void props.user
                .openDM()
                .then((channel) => navigate(channel.path)),
          )}
        >
          <Symbol size={16}>chat_bubble</Symbol>
        </Chip>
      </span>
      <Show when={props.game}>
        {(game) => <GameIcon game={game().game} size={34} />}
      </Show>
    </Row>
  );
}

const gameLine = css({
  color: "var(--md-sys-color-primary)",
  fontSize: "13px",
});

const nameAndTime = css({
  display: "flex",
  gap: "4px",
  minWidth: 0,
  "& > :last-child": { flexShrink: 0, whiteSpace: "nowrap" },
});

const rowActions = css({
  display: "flex",
  alignItems: "center",
  gap: "6px",
  flexShrink: 0,
  opacity: 0,
  transition: "opacity 0.12s ease-out",
  // no mouse to hover with: always there
  "@media (hover: none)": { opacity: 1 },
});

const Row = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    padding: "8px 10px",
    marginInline: "-10px",
    borderRadius: "8px",
    borderTop: hairline,
    cursor: "pointer",
    transition: "background 0.12s ease-out",
    "&:hover, &:focus-visible, &:focus-within": {
      outline: "none",
      background:
        "color-mix(in srgb, var(--md-sys-color-on-surface) 6%, transparent)",
    },
    "&:hover [data-row-actions], &:focus-within [data-row-actions]": {
      opacity: 1,
    },
  },
});

const Week = styled("div", {
  base: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
    gap: "12px",
    // Konkord (phone): one short row per game
    "@media (max-width: 600px)": { gap: "8px" },
  },
});

const Card = styled("div", {
  base: {
    overflow: "hidden",
    borderRadius: "10px",
    border: hairline,
    background: "var(--md-sys-color-surface-container)",
    cursor: "pointer",
    // Konkord: the card itself never moves under the pointer. It went up
    // 2px, which took it from under a pointer resting on its edge, so it
    // came back down, went up again... and shook for as long as the pointer
    // stayed there
    transition: "border-color 0.12s ease-out, box-shadow 0.12s ease-out",
    "&:hover, &:focus-visible": {
      outline: "none",
      boxShadow: "0 4px 12px rgba(0, 0, 0, 0.3)",
      borderColor:
        "color-mix(in srgb, var(--md-sys-color-on-surface) 24%, transparent)",
    },
    "&[data-open]": { borderColor: "var(--md-sys-color-primary)" },
    // Konkord: on a phone the picture goes small on the left, the name, the
    // time and the faces beside it (a tall card per game took the screen)
    "@media (max-width: 600px)": {
      display: "grid",
      gridTemplateColumns: "88px minmax(0, 1fr)",
      alignItems: "stretch",
      "& > :first-child": {
        width: "100%",
        height: "100%",
        minHeight: "60px",
      },
    },
  },
});

const cardInfo = css({
  display: "flex",
  flexDirection: "column",
  gap: "2px",
  padding: "8px 10px 10px",
  minWidth: 0,
  "@media (max-width: 600px)": {
    justifyContent: "center",
    padding: "6px 10px",
    fontSize: "14px",
  },
});

const Faces = styled("div", {
  base: {
    display: "flex",
    gap: "2px",
    marginTop: "6px",
    "@media (max-width: 600px)": { marginTop: "2px" },
  },
});

const whoPlayed = css({
  display: "flex",
  flexDirection: "column",
  gap: "2px",
  marginTop: "12px",
  padding: "12px",
});

const whoHead = css({
  display: "flex",
  alignItems: "center",
  gap: "10px",
  marginBottom: "6px",
  minWidth: 0,
});

const playerRow = css({
  display: "flex",
  alignItems: "center",
  gap: "10px",
  padding: "6px 8px",
  border: "none",
  borderRadius: "8px",
  font: "inherit",
  fontSize: "14px",
  textAlign: "left",
  color: "inherit",
  background: "transparent",
  cursor: "pointer",
  transition: "background 0.12s ease-out",
  "&:hover, &:focus-visible": {
    outline: "none",
    background:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 6%, transparent)",
  },
});

const track = css({
  flexGrow: 1,
  minWidth: "40px",
  height: "6px",
  borderRadius: "3px",
  overflow: "hidden",
  background:
    "color-mix(in srgb, var(--md-sys-color-on-surface) 10%, transparent)",
});

const fill = css({
  display: "block",
  height: "100%",
  borderRadius: "3px",
  background: "var(--md-sys-color-primary)",
});

const activeRow = css({
  display: "flex",
  alignItems: "center",
  gap: "10px",
  minWidth: 0,
});

const members = css({
  display: "flex",
  flexDirection: "column",
  gap: "8px",
  paddingTop: "10px",
  borderTop: hairline,
});

const memberName = css({
  display: "flex",
  alignItems: "center",
  gap: "6px",
  minWidth: 0,
});

const timeLine = css({
  display: "flex",
  alignItems: "center",
  gap: "4px",
  fontSize: "13px",
  whiteSpace: "nowrap",
  color: "color-mix(in srgb, var(--md-sys-color-on-surface) 60%, transparent)",
});

const ActiveCard = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    padding: "12px",
    marginBottom: "10px",
    borderRadius: "10px",
    border: hairline,
    cursor: "pointer",
    background: "var(--md-sys-color-surface-container)",
    transition: "background 0.12s ease-out",
    "&:hover": {
      background: "var(--md-sys-color-surface-container-high)",
    },
  },
});

const callLineStyle = css({
  display: "flex",
  alignItems: "center",
  gap: "4px",
  minWidth: 0,
  fontSize: "13px",
  color: "var(--md-sys-color-primary)",
});

const Quiet = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    padding: "16px",
    textAlign: "center",
    fontSize: "14px",
    "& span": {
      opacity: 0.65,
    },
  },
});
