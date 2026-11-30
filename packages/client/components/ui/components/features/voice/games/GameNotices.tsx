import {
  createEffect,
  createMemo,
  createRoot,
  createSignal,
  For,
  Show,
} from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useUser } from "@revolt/markdown/users";
import { type GameRecord, canPlay } from "@revolt/rtc/games/record";
import { callGames } from "@revolt/rtc/games/session";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

function Name(props: { id: string }) {
  // eslint-disable-next-line solid/reactivity
  const user = useUser(props.id);
  return <>{user().username ?? "…"}</>;
}

// Konkord: the games this person keeps on the call screen, as one more tile:
// the ones they chose to watch, until they hide them. Nobody else's choice
const [onCall, setOnCall] = createSignal<ReadonlySet<string>>(new Set());

/**
 * Konkord: show (or hide) a game of the call as a tile on the call screen
 */
export function showOnCall(id: string, show: boolean) {
  const game = callGames.games()[id];
  // hiding a next match hides the one it came from too (it shows through it)
  const ids = show ? [id] : [id, game?.rematchOf ?? id];
  if (ids.every((each) => onCall().has(each) === show)) return;
  const next = new Set(onCall());
  for (const each of ids) {
    if (show) next.add(each);
    else next.delete(each);
  }
  setOnCall(next);
}

/**
 * Konkord: whether a game is a tile on my call screen: I chose to watch it
 * (or the match before it) and I'm not playing it (the players have the games
 * screen; back on the call they see the call)
 */
export function shownOnCall(game: GameRecord) {
  return (
    (onCall().has(game.id) ||
      (!!game.rematchOf && onCall().has(game.rematchOf))) &&
    !canPlay(game, callGames.me)
  );
}

// Konkord: the next match of a game I watch stays on my call screen too
// (followed all the time: the call screen is away while the games one is open)
createRoot(() =>
  createEffect(() => {
    for (const game of Object.values(callGames.games())) {
      if (game.rematchOf && onCall().has(game.rematchOf)) {
        showOnCall(game.id, true);
      }
    }
  }),
);

/**
 * Konkord: open a game of the call on the games screen. Watching it keeps it
 * on the call screen afterwards (players never see their own there)
 */
export function openGame(id: string) {
  callGames.select(id);
  callGames.setOpen(true);
  const game = callGames.games()[id];
  if (game && !canPlay(game, callGames.me)) showOnCall(id, true);
}

/**
 * Konkord: notices over the call while the games screen is closed: someone
 * started a game, someone asks to play one of ours
 */
export function GameNotices(props: { except?: string; bottom?: boolean }) {
  const { t } = useLingui();

  const requests = createMemo(() =>
    Object.entries(callGames.requests())
      .filter(([id]) => id !== props.except)
      .flatMap(([id, users]) => users.map((user) => ({ id, user }))),
  );
  const announcement = () => {
    const value = callGames.announcement();
    return value &&
      callGames.games()[value.id] &&
      value.id !== props.except &&
      // on the games screen the list already shows it ("Watch")
      !props.bottom &&
      // the invitation to it says more
      callGames.invitation()?.id !== value.id
      ? value
      : undefined;
  };
  const invitation = () => {
    const value = callGames.invitation();
    return value && callGames.games()[value.id] ? value : undefined;
  };

  return (
    <Stack bottom={props.bottom}>
      <Show when={invitation()}>
        {(value) => (
          <Notice>
            <Symbol size={18}>sports_esports</Symbol>
            <Show
              when={!value().next}
              fallback={<span>{t`Your turn to play Minesweeper!`}</span>}
            >
              <span>
                <strong>
                  <Name id={value().from} />
                </strong>{" "}
                {t`invited you to play Minesweeper`}
              </span>
            </Show>
            <button
              type="button"
              class={action({ tone: "accent" })}
              onClick={() => callGames.answerInvitation(true)}
            >
              {t`Play`}
            </button>
            <button
              type="button"
              class={action()}
              onClick={() => callGames.answerInvitation(false)}
            >
              {t`Not now`}
            </button>
          </Notice>
        )}
      </Show>
      <For each={requests()}>
        {(request) => (
          <Notice>
            <Symbol size={18}>sports_esports</Symbol>
            <span>
              <strong>
                <Name id={request.user} />
              </strong>{" "}
              {t`wants to play Minesweeper with you`}
            </span>
            <button
              type="button"
              class={action({ tone: "accent" })}
              onClick={() => callGames.answer(request.id, request.user, true)}
            >
              {t`Accept`}
            </button>
            <button
              type="button"
              class={action()}
              onClick={() => callGames.answer(request.id, request.user, false)}
            >
              {t`Decline`}
            </button>
          </Notice>
        )}
      </For>
      <Show when={announcement()}>
        {(value) => (
          <Notice>
            <Symbol size={18}>sports_esports</Symbol>
            <span>
              <strong>
                <Name id={value().from} />
              </strong>{" "}
              {t`started Minesweeper`}
            </span>
            <button
              type="button"
              class={action({ tone: "accent" })}
              onClick={() => openGame(value().id)}
            >
              {t`Watch`}
            </button>
          </Notice>
        )}
      </Show>
    </Stack>
  );
}

/**
 * Konkord: "playing Minesweeper" on someone's tile; opens their game
 */
export function GameChip(props: { userId: string }) {
  const { t } = useLingui();
  return (
    <Show when={callGames.playing(props.userId)}>
      {(game) => (
        <button
          type="button"
          class={chip()}
          title={t`Watch the game`}
          onClick={(event) => {
            event.stopPropagation();
            openGame(game().id);
          }}
        >
          <Symbol size={14}>sports_esports</Symbol>
          {t`Minesweeper`}
        </button>
      )}
    </Show>
  );
}

const Stack = styled("div", {
  base: {
    position: "absolute",
    top: "var(--gap-md)",
    left: "50%",
    transform: "translateX(-50%)",
    zIndex: 5,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "var(--gap-sm)",
    maxWidth: "calc(100% - 32px)",
    pointerEvents: "none",
  },
  variants: {
    // on the games screen the top holds the game's own bar
    bottom: {
      true: { top: "auto", bottom: "var(--gap-lg)" },
    },
  },
});

const Notice = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-md)",
    maxWidth: "100%",
    padding: "6px 6px 6px 12px",
    borderRadius: "12px",
    fontSize: "14px",
    color: "#fff",
    background: "rgba(20, 16, 30, 0.92)",
    boxShadow:
      "0 6px 24px rgba(0, 0, 0, 0.45), inset 0 0 0 1px rgba(167, 139, 250, 0.25)",
    pointerEvents: "auto",
    "& > span": {
      minWidth: 0,
      overflow: "hidden",
      textOverflow: "ellipsis",
      whiteSpace: "nowrap",
    },
  },
});

const action = cva({
  base: {
    flexShrink: 0,
    padding: "6px 12px",
    border: "none",
    borderRadius: "8px",
    fontFamily: "inherit",
    fontSize: "13px",
    fontWeight: 600,
    color: "#fff",
    background: "rgba(255, 255, 255, 0.08)",
    cursor: "pointer",
    transition: "background 150ms ease-out, transform 120ms ease-out",
    _hover: { background: "rgba(255, 255, 255, 0.14)" },
    _active: { transform: "scale(0.96)" },
  },
  variants: {
    tone: {
      accent: {
        background: "rgba(139, 92, 246, 0.85)",
        _hover: { background: "rgba(139, 92, 246, 1)" },
      },
    },
  },
});

const chip = cva({
  base: {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    flexShrink: 0,
    padding: "3px 8px",
    border: "none",
    borderRadius: "6px",
    fontFamily: "inherit",
    fontSize: "12px",
    fontWeight: 600,
    color: "#fff",
    background: "rgba(124, 58, 237, 0.85)",
    cursor: "pointer",
    transition: "background 150ms ease-out",
    _hover: { background: "rgba(139, 92, 246, 1)" },
  },
});
