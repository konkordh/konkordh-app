import {
  type JSX,
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  onMount,
} from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { createResizeObserver } from "@solid-primitives/resize-observer";
import { type Participant, Track } from "livekit-client";
import { cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useUser } from "@revolt/markdown/users";
import { useVoice } from "@revolt/rtc";
import {
  type Difficulty,
  DIFFICULTIES,
  FLAG,
  OPEN,
  flagsPlaced,
  playTime,
} from "@revolt/rtc/games/minesweeper";
import { type GameRecord, SEATS, canPlay } from "@revolt/rtc/games/record";
import {
  NEXT_MS,
  REQUEST_AGAIN_MS,
  TAKE_OVER_AFTER_MS,
  TURN_MS,
  callGames,
  playersOf,
} from "@revolt/rtc/games/session";
import { useState } from "@revolt/state";
import { Avatar } from "@revolt/ui/components/design/Avatar";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { CallMembers } from "../callCard/CallMembers";
import { DirectVideo } from "../callCard/DirectVideo";

import { GameNotices, showOnCall, shownOnCall } from "./GameNotices";

import { FlagIcon, MineIcon, MinesweeperBoard } from "./MinesweeperBoard";
import {
  gameSounds,
  setGameSoundOutput,
  setSoundOn,
  soundOn,
} from "./gameSounds";

const MINI_KEY = "konkord.games.mini.v2";
const MINI_MIN = 160;
/** Konkord: size of the call members' pictures in the full screen games */
const MEMBER_FACE = 48;

/**
 * Where the small streams sit on the games screen (top left corner and
 * width, px), kept on the device; drawn inside the screen whatever its size
 */
type MiniPlace = { left: number; top: number; width: number };

function readMiniPlace(): MiniPlace | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(MINI_KEY) ?? "null");
    if (
      value &&
      [value.left, value.top, value.width].every(
        (n) => typeof n === "number" && Number.isFinite(n) && n >= 0,
      )
    ) {
      return value;
    }
  } catch {
    // fall through
  }
}

function saveMiniPlace(place: MiniPlace) {
  try {
    localStorage.setItem(MINI_KEY, JSON.stringify(place));
  } catch {
    // kept until the app closes
  }
}

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

const MIN_CELL = 18;
const MAX_CELL = 44;

/** A clock that ticks every second while shown */
function useNow() {
  const [now, setNow] = createSignal(Date.now());
  const timer = setInterval(() => setNow(Date.now()), 1000);
  onCleanup(() => clearInterval(timer));
  return now;
}

const clock = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;
};

function Name(props: { id: string }) {
  // eslint-disable-next-line solid/reactivity
  const user = useUser(props.id);
  return <>{user().username ?? "…"}</>;
}

function Face(props: { id: string; size?: number }) {
  // eslint-disable-next-line solid/reactivity
  const user = useUser(props.id);
  return (
    <Avatar
      src={user().avatar}
      fallback={user().username}
      size={props.size ?? 24}
    />
  );
}

/**
 * Konkord: which of the streams we watch shows while we play (one at a time,
 * the first unless we switched) and whether we hid it. The others aren't
 * shown anywhere, so their direct copies pause until shown again; hiding it
 * pauses that one too. Kept while the games screen is open: going back to
 * the call shows every stream as before.
 */
function useShownLive() {
  const voice = useVoice();
  const [picked, setPicked] = createSignal<string>();
  const [hidden, setHidden] = createSignal(false);
  const lives = createMemo(
    () => [...voice.watching()].filter((id) => voice.directStream(id)),
    undefined,
    {
      equals: (a, b) =>
        a.length === b.length && a.every((id, index) => id === b[index]),
    },
  );
  const current = createMemo(() => {
    const list = lives();
    const choice = picked();
    return choice && list.includes(choice) ? choice : list[0];
  });
  const next = () => {
    const list = lives();
    if (list.length < 2) return;
    setPicked(list[(list.indexOf(current()!) + 1) % list.length]);
  };
  return { lives, current, next, hidden, setHidden };
}

type ShownLive = ReturnType<typeof useShownLive>;

/**
 * Konkord: games in the call, shown in place of the participants
 */
export function CallGamesView() {
  const voice = useVoice();
  const { t } = useLingui();
  const live = useShownLive();
  const game = () => {
    const id = callGames.selected();
    return id ? callGames.games()[id] : undefined;
  };

  // Konkord: the games' sounds come out where the call does (they always
  // played on the system's default device)
  createEffect(() => setGameSoundOutput(voice.outputDevice()));

  // Konkord: full screen has room for the stream beside the board and for
  // the people in the call below it
  const fullscreen = () => voice.layout() === "fullscreen";
  // everyone in the call (one camera placeholder each)
  const members = createMemo(() => {
    const seen = new Set<string>();
    const list: Participant[] = [];
    for (const track of voice.vidTracks()) {
      if (track.source !== Track.Source.Camera) continue;
      if (seen.has(track.participant.identity)) continue;
      seen.add(track.participant.identity);
      list.push(track.participant);
    }
    return list;
  });

  return (
    <Screen>
      <Main>
        <Content>
          <Show when={game()} fallback={<Lobby />}>
            {(current) => <MinesweeperGame game={current()} />}
          </Show>
        </Content>
        <Show when={fullscreen()}>
          <SideLive live={live} />
        </Show>
      </Main>
      <Show when={fullscreen() && members().length}>
        <CallMembers members={members()} maxSize={MEMBER_FACE} />
      </Show>
      <Show when={!fullscreen()}>
        <MiniLives live={live} />
      </Show>
      {/* Konkord: the hidden stream comes back from here */}
      <Show when={live.hidden() && live.lives().length}>
        <button
          type="button"
          class={showLiveButton()}
          onClick={() => live.setHidden(false)}
        >
          <Symbol size={18}>visibility</Symbol>
          {t`Show stream`}
        </button>
      </Show>
      {/* invitations and the others' games (this one has its own banners) */}
      <GameNotices except={callGames.selected()} bottom />
    </Screen>
  );
}

/**
 * Konkord: switch to the next stream we watch, and hide the stream (it stops
 * coming while hidden); plain buttons, the tooltip directive doesn't run on
 * styled ones, and a press on them doesn't start dragging the small stream
 */
function LiveButtons(props: { live: ShownLive; onVideo?: boolean }) {
  const { t } = useLingui();
  const position = () =>
    `${props.live.lives().indexOf(props.live.current()!) + 1}/${
      props.live.lives().length
    }`;

  return (
    <>
      <Show when={props.live.lives().length > 1}>
        <button
          type="button"
          class={liveButton({ onVideo: props.onVideo })}
          use:floating={{
            tooltip: { placement: "top", content: t`Next stream` },
          }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            props.live.next();
          }}
        >
          {position()}
          <Symbol size={16}>skip_next</Symbol>
        </button>
      </Show>
      <button
        type="button"
        class={liveButton({ onVideo: props.onVideo })}
        use:floating={{
          tooltip: {
            placement: "top",
            content: t`Hide the stream (it stops coming while hidden)`,
          },
        }}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          props.live.setHidden(true);
        }}
      >
        <Symbol size={16}>visibility_off</Symbol>
      </button>
    </>
  );
}

/**
 * Konkord: in full screen the stream sits in a column beside the board
 * instead of over it; a click on it goes back to the call
 */
function SideLive(props: { live: ShownLive }) {
  const voice = useVoice();
  const { t } = useLingui();

  return (
    <Show when={!props.live.hidden() && props.live.current()} keyed>
      {(id) => (
        <Show when={voice.directStream(id)}>
          {(stream) => (
            <SideColumn>
              <div
                class={sideVideo()}
                title={t`Click to go back to the call`}
                onClick={() => callGames.setOpen(false)}
              >
                <DirectVideo
                  identity={id}
                  stream={stream()}
                  style={{
                    width: "100%",
                    height: "100%",
                    "object-fit": "contain",
                  }}
                />
              </div>
              <SideBar>
                <SideName>
                  <Symbol size={16}>desktop_windows</Symbol>
                  <Name id={id} />
                </SideName>
                <LiveButtons live={props.live} />
              </SideBar>
            </SideColumn>
          )}
        </Show>
      )}
    </Show>
  );
}

/**
 * Konkord: the stream we watch keeps playing small in a corner while we play
 * (shown, so it doesn't pause); a click goes back to the call
 */
function MiniLives(props: { live: ShownLive }) {
  const voice = useVoice();
  const { t } = useLingui();
  // undefined: bottom right corner (the first time)
  const [place, setPlace] = createSignal(readMiniPlace());
  const [area, setArea] = createSignal({ width: 0, height: 0 });
  // while resizing only a zoom is shown: the video keeps its size (and the
  // streamer its resolution) until the end
  const [zoom, setZoom] = createSignal(1);
  let box: HTMLDivElement | undefined;

  onMount(() => {
    const parent = box?.parentElement;
    if (!parent) return;
    const observer = new ResizeObserver(() =>
      setArea({ width: parent.clientWidth, height: parent.clientHeight }),
    );
    observer.observe(parent);
    onCleanup(() => observer.disconnect());
  });

  // Konkord: one stream at a time, so the box is one 16:9 picture tall and
  // reaches every corner of the games screen
  const heightFor = (width: number) => width * (9 / 16);
  // the biggest width that still fits from `top` down
  const widthFits = (top: number) => (area().height - top) * (16 / 9);

  // where it is drawn: always inside the screen
  const shown = createMemo(() => {
    const { width: areaWidth, height: areaHeight } = area();
    const wanted = place() ?? { left: Infinity, top: Infinity, width: 240 };
    if (!areaWidth || !areaHeight)
      return { left: 0, top: 0, width: wanted.width };
    const width = clamp(
      wanted.width,
      MINI_MIN,
      Math.max(MINI_MIN, Math.min(areaWidth, widthFits(0))),
    );
    return {
      width,
      left: clamp(wanted.left, 0, Math.max(0, areaWidth - width)),
      top: clamp(wanted.top, 0, Math.max(0, areaHeight - heightFor(width))),
    };
  });

  // Konkord: drag it anywhere, resize it from its bottom right corner; a
  // click without moving goes back to the call
  function drag(event: PointerEvent, resize: boolean) {
    if (event.button !== 0 || !box) return;
    event.preventDefault();
    event.stopPropagation();
    const start = { x: event.clientX, y: event.clientY, ...shown() };
    let moved = false;
    let frame = 0;
    let last = event;
    let width = start.width;

    const apply = () => {
      frame = 0;
      const dx = last.clientX - start.x;
      const dy = last.clientY - start.y;
      if (resize) {
        // follow whichever way the pointer went further
        const wanted = Math.max(start.width + dx, start.width + dy * (16 / 9));
        width = clamp(
          wanted,
          MINI_MIN,
          Math.max(
            MINI_MIN,
            Math.min(area().width - start.left, widthFits(start.top)),
          ),
        );
        setZoom(width / start.width);
      } else {
        setPlace({
          width: start.width,
          left: start.left + dx,
          top: start.top + dy,
        });
      }
    };
    const move = (e: PointerEvent) => {
      last = e;
      if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4)
        return;
      moved = true;
      frame ||= requestAnimationFrame(apply);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (frame) {
        cancelAnimationFrame(frame);
        apply();
      }
      if (resize) {
        setZoom(1);
        if (moved) setPlace({ left: start.left, top: start.top, width });
      }
      if (moved) saveMiniPlace(shown());
      else if (!resize) callGames.setOpen(false);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  return (
    // always there (empty while hidden): it measures the screen it moves in
    <Minis
      ref={box}
      style={{
        left: `${shown().left}px`,
        top: `${shown().top}px`,
        width: `${shown().width}px`,
        transform: zoom() === 1 ? undefined : `scale(${zoom()})`,
      }}
    >
      {/* keyed: switching streams makes a new video (the old one reports
          it is shown nowhere, so its copy pauses) */}
      <Show when={!props.live.hidden() && props.live.current()} keyed>
        {(id) => (
          <Show when={voice.directStream(id)}>
            {(stream) => (
              <div
                class={mini()}
                title={t`Drag to move · click to go back to the call`}
                onPointerDown={(event) => drag(event, false)}
              >
                <DirectVideo
                  identity={id}
                  stream={stream()}
                  style={{
                    width: "100%",
                    height: "100%",
                    "object-fit": "contain",
                  }}
                />
                <MiniName>
                  <Symbol size={14}>desktop_windows</Symbol>
                  <Name id={id} />
                </MiniName>
                <div class={miniButtons()}>
                  <LiveButtons live={props.live} onVideo />
                </div>
                <span
                  class={resizeHandle()}
                  title={t`Drag to resize`}
                  onPointerDown={(event) => drag(event, true)}
                />
              </div>
            )}
          </Show>
        )}
      </Show>
    </Minis>
  );
}

function Lobby() {
  const { t } = useLingui();
  const now = useNow();
  const live = createMemo(() =>
    Object.values(callGames.games())
      // also a finished match the next one is about to start from
      .filter((game) => callGames.atTable(game))
      .sort((a, b) => b.updatedAt - a.updatedAt),
  );

  const difficultyName = (difficulty: Difficulty) =>
    difficulty === "easy"
      ? t`Easy`
      : difficulty === "medium"
        ? t`Medium`
        : t`Hard`;

  const status = (game: GameRecord) => {
    const { board } = game;
    if (board.status === "won") return t`Cleared`;
    if (board.status === "lost") return t`Exploded`;
    if (game.paused) return t`Paused`;
    if (!callGames.present().has(game.host)) return t`Waiting for the player`;
    if (board.status === "ready") return t`Starting`;
    return t`Playing · ${clock(playTime(board, now()))}`;
  };

  // one table per call: while a match goes on, no new one starts
  const table = () => callGames.table();

  const progress = (game: GameRecord) => {
    const open = game.board.cells.filter((c) => c & OPEN).length;
    return Math.round(
      (open / (game.board.cells.length - game.board.mines)) * 100,
    );
  };

  return (
    <LobbyLayout>
      <TopBar>
        <Title>
          <Symbol>sports_esports</Symbol>
          {t`Games`}
        </Title>
        <IconAction
          title={t`Back to the call`}
          onClick={() => callGames.setOpen(false)}
        >
          <Symbol>close</Symbol>
        </IconAction>
      </TopBar>

      <GameCard>
        <GameArt>
          <MineIcon />
        </GameArt>
        <div>
          <CardTitle>{t`Minesweeper`}</CardTitle>
          <Muted>
            {t`Open every cell without a mine. Two play at a time; the others in the call watch and wait in line for the next match.`}
          </Muted>
          <Show
            when={!table()}
            fallback={
              <Difficulties>
                <Muted>{t`There is a match in the call already: watch it or wait in line.`}</Muted>
              </Difficulties>
            }
          >
            <Difficulties>
              <For each={Object.keys(DIFFICULTIES) as Difficulty[]}>
                {(difficulty) => (
                  <button
                    type="button"
                    class={pill({ tone: "accent" })}
                    onClick={() => callGames.create(difficulty)}
                  >
                    <strong>{difficultyName(difficulty)}</strong>
                    <small>
                      {DIFFICULTIES[difficulty].width}×
                      {DIFFICULTIES[difficulty].height} ·{" "}
                      {t`${DIFFICULTIES[difficulty].mines} mines`}
                    </small>
                  </button>
                )}
              </For>
            </Difficulties>
          </Show>
        </div>
      </GameCard>

      <Show when={live().length}>
        <Section>{t`In the call now`}</Section>
        <For each={live()}>
          {(game) => (
            <Row>
              <Face id={game.owner} size={32} />
              <RowText>
                <strong>
                  <Name id={game.owner} />
                  <Show when={game.players.length}>
                    {" "}
                    {t`and`} <Name id={game.players[0]} />
                  </Show>{" "}
                  · {difficultyName(game.board.difficulty)}
                </strong>
                <Muted>{status(game)}</Muted>
              </RowText>
              <button
                type="button"
                class={pill({ tone: "accent" })}
                onClick={() => {
                  callGames.select(game.id);
                  // watching it keeps it on the call screen; playing doesn't
                  if (!canPlay(game, callGames.me)) showOnCall(game.id, true);
                }}
              >
                {canPlay(game, callGames.me) ? t`Open` : t`Watch`}
              </button>
            </Row>
          )}
        </For>
      </Show>

      <Show when={callGames.saved().length}>
        <Section>{t`Your saved games`}</Section>
        <For each={callGames.saved()}>
          {(game) => (
            <Row>
              <Face id={game.owner} size={32} />
              <RowText>
                <strong>
                  {difficultyName(game.board.difficulty)} · {progress(game)}% ·{" "}
                  {clock(playTime(game.board))}
                </strong>
                <Muted>
                  {new Date(game.updatedAt).toLocaleString([], {
                    day: "2-digit",
                    month: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </Muted>
              </RowText>
              <button
                type="button"
                class={pill({ tone: "accent" })}
                disabled={!!table()}
                title={
                  table() ? t`There is a match in the call already` : undefined
                }
                onClick={() => callGames.takeOver(game.id)}
              >
                {t`Continue`}
              </button>
              <Show when={game.owner === callGames.me}>
                <IconAction
                  title={t`Delete this game`}
                  onClick={() => callGames.close(game.id)}
                >
                  <Symbol>delete</Symbol>
                </IconAction>
              </Show>
            </Row>
          )}
        </For>
      </Show>
    </LobbyLayout>
  );
}

function MinesweeperGame(props: { game: GameRecord }) {
  const { t } = useLingui();
  const now = useNow();
  const [flagMode, setFlagMode] = createSignal(false);
  const [playersOpen, setPlayersOpen] = createSignal(false);
  let replayButton: HTMLButtonElement | undefined;
  let bannerHolder: HTMLDivElement | undefined;

  // Konkord: give up / end ask once more before doing it (a second click)
  const [confirming, setConfirming] = createSignal<"leave" | "end">();
  let confirmTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(confirmTimer));
  function confirmThen(what: "leave" | "end") {
    clearTimeout(confirmTimer);
    if (confirming() !== what) {
      setConfirming(what);
      confirmTimer = setTimeout(() => setConfirming(undefined), 3000);
      return;
    }
    setConfirming(undefined);
    callGames.act(props.game.id, { type: what });
  }

  // a finished game of ours goes away once we leave it, unless the next
  // match starts from it (play again makes a new one)
  // Konkord: read before it goes: inside the cleanup props.game throws when the
  // game has just left the list, and the screen froze
  let finished: string | undefined;
  createEffect(() => {
    finished =
      ended() && owner() && !callGames.nextStarts(props.game)
        ? props.game.id
        : undefined;
  });
  onCleanup(() => {
    if (finished) callGames.close(finished);
  });

  // Konkord: clicking a board that can't be played says why
  function blocked() {
    gameSounds.nope();
    const target = ended() ? replayButton : bannerHolder;
    target?.animate(
      [
        { transform: "scale(1)", filter: "brightness(1)" },
        { transform: "scale(1.08)", filter: "brightness(1.4)" },
        { transform: "scale(1)", filter: "brightness(1)" },
      ],
      { duration: 380, iterations: 2, easing: "ease-out" },
    );
  }
  const appState = useState();
  const [area, setArea] = createSignal({ width: 0, height: 0 });
  let boardArea: HTMLDivElement | undefined;

  createResizeObserver(
    () => boardArea,
    ({ width, height }) => setArea({ width, height }),
  );

  const board = () => props.game.board;
  const me = () => callGames.me;
  const mayPlay = () => canPlay(props.game, me());
  const owner = () => props.game.owner === me();
  const hostHere = () => callGames.present().has(props.game.host);
  const ended = () => board().status === "won" || board().status === "lost";
  const awaySince = () => callGames.away()[props.game.id];

  // Konkord: the space bar pauses and resumes (same as the pause button)
  const canPause = () =>
    mayPlay() && hostHere() && board().status === "playing";
  const togglePause = () =>
    callGames.act(props.game.id, { type: "pause", paused: !props.game.paused });
  let layout: HTMLDivElement | undefined;
  onMount(() => {
    let handled = false;
    const isSpace = (event: KeyboardEvent) =>
      event.code === "Space" &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.metaKey &&
      !event.shiftKey;
    const onDown = (event: KeyboardEvent) => {
      if (!isSpace(event)) return;
      // typing (the call chat) keeps its spaces
      const target = event.target as HTMLElement | null;
      if (
        target?.closest?.("input, textarea, select, [contenteditable='true']")
      )
        return;
      // a menu of the game or a window over it keeps its own keys
      if (
        target &&
        target !== document.body &&
        (!layout?.contains(target) || target.closest("[data-game-menu]"))
      )
        return;
      // the space bar may be someone's push to talk / push to mute key
      const voice = appState.voice;
      // (push to mute only counts with push to talk off, as in the call)
      if (
        voice.pushToTalk
          ? voice.pushToTalkKey === "Space"
          : voice.pushToMute && voice.pushToMuteKey === "Space"
      )
        return;
      if (!canPause()) return;
      // not also a click on whatever button has the focus
      event.preventDefault();
      if (event.repeat) return;
      handled = true;
      togglePause();
    };
    const onUp = (event: KeyboardEvent) => {
      if (handled && event.code === "Space") event.preventDefault();
      handled = false;
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    onCleanup(() => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    });
  });

  const takeOverIn = () =>
    owner()
      ? 0
      : Math.max(
          0,
          Math.ceil(
            ((awaySince() ?? now()) + TAKE_OVER_AFTER_MS - now()) / 1000,
          ),
        );

  const cell = createMemo(() => {
    const { width, height } = area();
    // grid padding and gaps
    const fit = Math.floor(
      Math.min(
        (width - 12 - board().width * 2) / board().width,
        (height - 12 - board().height * 2) / board().height,
      ),
    );
    return Math.max(MIN_CELL, Math.min(MAX_CELL, fit || MIN_CELL));
  });

  const requestPending = () => {
    const at = callGames.requested()[props.game.id];
    return !!at && now() - at < REQUEST_AGAIN_MS;
  };
  const requests = () => callGames.requests()[props.game.id] ?? [];

  // the people at the table who are in the call now
  const seated = () =>
    playersOf(props.game).filter((id) => callGames.present().has(id));
  // turns (only old games): only with someone else at the table
  const turns = () => props.game.mode === "turns" && seated().length > 1;
  const myTurn = () => !turns() || props.game.turn === me();
  const turnLeft = () =>
    Math.max(
      0,
      Math.ceil(((props.game.turnAt ?? now()) + TURN_MS - now()) / 1000),
    );
  // the scoreboard counts once more than one person plays: who is in the
  // call now (someone who gave up keeps the score); nobody from other days
  const ranking = createMemo(() =>
    [...new Set([...playersOf(props.game), ...Object.keys(props.game.scores)])]
      .filter((id) => callGames.present().has(id))
      .map((id) => ({ id, score: props.game.scores[id] ?? 0 }))
      .sort((a, b) => b.score - a.score),
  );
  const several = () => ranking().length > 1;

  // Konkord: the line for the next match
  const queue = () =>
    (props.game.queue ?? []).filter((id) => callGames.present().has(id));
  const inLine = () => queue().indexOf(me()) + 1;
  const lineup = createMemo(() => callGames.lineup(props.game));
  const nextStarts = () => callGames.nextStarts(props.game);
  const nextIn = () =>
    Math.max(
      0,
      Math.ceil(
        ((props.game.endedAt ?? props.game.updatedAt) + NEXT_MS - now()) / 1000,
      ),
    );
  const seatFree = () => callGames.seatFree(props.game);

  // Konkord: sounds for what happens on the board (everyone looking hears them)
  createEffect(
    on(
      () => props.game,
      (game, previous) => {
        if (!previous || previous.id !== game.id) return;
        const before = previous.board;
        const after = game.board;
        // gave up or ended: no mine went off
        if (after.status === "lost" && game.ending) return;
        if (after.status === "lost" && before.status !== "lost")
          return gameSounds.boom();
        if (after.status === "won" && before.status !== "won")
          return gameSounds.win();
        let opened = 0;
        let flags = 0;
        let unflags = 0;
        after.cells.forEach((cell, i) => {
          const was = before.cells[i];
          if (cell & OPEN && !(was & OPEN)) opened++;
          if (cell & FLAG && !(was & FLAG)) flags++;
          if (!(cell & FLAG) && was & FLAG) unflags++;
        });
        if (opened) gameSounds.open(opened);
        else if (flags) gameSounds.flag();
        else if (unflags || after.cells.some((c, i) => c !== before.cells[i]))
          gameSounds.unflag();
        if (
          game.mode === "turns" &&
          game.turn === me() &&
          previous.turn !== me() &&
          !(after.status === "won" || after.status === "lost")
        )
          setTimeout(() => gameSounds.turn(), 150);
      },
    ),
  );

  const others = createMemo(() =>
    [...callGames.present()].filter((id) => id !== props.game.owner),
  );

  const banner = (): JSX.Element | undefined => {
    if (board().status === "won")
      return (
        <Banner tone="good">
          <Symbol fill>celebration</Symbol>
          <span>{t`Cleared in ${clock(playTime(board()))}!`}</span>
          <Show when={several()}>
            <span>
              · {t`Most cells`}: <Name id={ranking()[0].id} /> (
              {ranking()[0].score})
            </span>
          </Show>
        </Banner>
      );
    if (board().status === "lost" && props.game.ending)
      return (
        <Banner tone="wait">
          <Symbol fill>flag</Symbol>
          <span>
            <Name id={props.game.endedBy ?? props.game.owner} />{" "}
            {props.game.ending === "gaveup" ? t`gave up` : t`ended the match`}
          </span>
          <Show when={several()}>
            <span>
              · {t`Most cells`}: <Name id={ranking()[0].id} /> (
              {ranking()[0].score})
            </span>
          </Show>
        </Banner>
      );
    if (board().status === "lost")
      return (
        <Banner tone="bad">
          <Symbol fill>local_fire_department</Symbol>
          <Show
            when={several() && props.game.explodedBy}
            fallback={<span>{t`Boom! A mine went off.`}</span>}
          >
            {(by) => (
              <span>
                <Name id={by()} /> {t`opened a mine!`}
              </span>
            )}
          </Show>
          <Show when={several()}>
            <span>
              · {t`Most cells`}: <Name id={ranking()[0].id} /> (
              {ranking()[0].score})
            </span>
          </Show>
        </Banner>
      );
    if (!hostHere())
      return (
        <Banner tone="wait">
          <Symbol>hourglass_top</Symbol>
          <span>
            {t`Waiting for`} <Name id={props.game.host} />
          </span>
          <Show when={mayPlay()}>
            <button
              type="button"
              class={pill({ tone: "accent" })}
              disabled={takeOverIn() > 0}
              onClick={() => callGames.takeOver(props.game.id)}
            >
              <Show
                when={takeOverIn() > 0}
                fallback={owner() ? t`Continue` : t`Continue without them`}
              >
                {t`Continue without them (${takeOverIn()})`}
              </Show>
            </button>
          </Show>
        </Banner>
      );
    if (
      turns() &&
      props.game.turn &&
      board().status !== "won" &&
      !props.game.paused
    ) {
      if (props.game.turn === me())
        return (
          <Banner tone="good">
            <Symbol fill>touch_app</Symbol>
            <span>
              {t`Your turn!`} · {turnLeft()} s
            </span>
          </Banner>
        );
      if (mayPlay())
        return (
          <Banner tone="info">
            <Symbol>hourglass_top</Symbol>
            <span>
              {t`Turn of`} <Name id={props.game.turn} /> · {turnLeft()} s
            </span>
          </Banner>
        );
    }
    if (!mayPlay())
      return (
        <Banner tone="info">
          <Symbol>visibility</Symbol>
          <span>
            {t`Watching`} <Name id={seated()[0] ?? props.game.owner} />
            <Show when={seated()[1]}>
              {(second) => (
                <>
                  {" "}
                  {t`and`} <Name id={second()} />
                </>
              )}
            </Show>
          </span>
          <Show
            when={seatFree() && callGames.present().has(props.game.owner)}
            fallback={<QueueButton />}
          >
            <Show
              when={!callGames.declined()[props.game.id]}
              fallback={<span>· {t`They said not now`}</span>}
            >
              <button
                type="button"
                class={pill({ tone: "accent" })}
                disabled={requestPending()}
                onClick={() => callGames.requestPlay(props.game.id)}
              >
                <Symbol>front_hand</Symbol>
                {requestPending() ? t`Asked to play` : t`Ask to play`}
              </button>
            </Show>
          </Show>
        </Banner>
      );
  };

  // Konkord: wait in line for the next match, or stop waiting
  function QueueButton() {
    // the line is kept by whoever runs the game: without them nobody hears it
    return (
      <Show when={hostHere()}>
        <Show
          when={inLine()}
          fallback={
            <button
              type="button"
              class={pill({ tone: "accent" })}
              onClick={() =>
                callGames.act(props.game.id, { type: "queue", join: true })
              }
            >
              <Symbol>group_add</Symbol>
              {t`Play the next match`}
            </button>
          }
        >
          <span>· {t`You are number ${inLine()} in line`}</span>
          <button
            type="button"
            class={pill()}
            onClick={() =>
              callGames.act(props.game.id, { type: "queue", join: false })
            }
          >
            {t`Leave the line`}
          </button>
        </Show>
      </Show>
    );
  }

  // Konkord: who waits for the next match, and when it starts
  const lineBanner = (): JSX.Element | undefined => {
    if (ended() && nextStarts())
      return (
        <Banner tone="info">
          <Symbol>skip_next</Symbol>
          <span>
            {t`Next match in ${nextIn()} s`}: <Name id={lineup().players[0]} />
            <Show when={lineup().players[1]}>
              {(second) => (
                <>
                  {" "}
                  {t`and`} <Name id={second()} />
                </>
              )}
            </Show>
          </span>
          <Show when={lineup().players.includes(me())}>
            <button
              type="button"
              class={pill({ tone: "accent" })}
              onClick={() => callGames.rematch(props.game.id)}
            >
              <Symbol>play_arrow</Symbol>
              {t`Start now`}
            </button>
          </Show>
          <Show when={!lineup().players.includes(me()) && !mayPlay()}>
            <QueueButton />
          </Show>
        </Banner>
      );
    if (ended() && !mayPlay())
      return (
        <Banner tone="info">
          <Symbol>group_add</Symbol>
          <span>{t`Want to play?`}</span>
          <QueueButton />
        </Banner>
      );
    if (!queue().length) return;
    return (
      <Banner tone="info">
        <Symbol>group</Symbol>
        <span>{t`In line`}:</span>
        <Line>
          <For each={queue()}>
            {(id, index) => (
              <LinePerson me={id === me()}>
                <small>{index() + 1}</small>
                <Face id={id} size={20} />
                <Name id={id} />
              </LinePerson>
            )}
          </For>
        </Line>
      </Banner>
    );
  };

  return (
    <GameLayout ref={layout}>
      <TopBar>
        <button
          type="button"
          class={pill()}
          title={t`The game keeps going: open it again with the games button`}
          onClick={() => callGames.setOpen(false)}
        >
          <Symbol>arrow_back</Symbol>
          {t`Back to the call`}
        </button>
        <Stats>
          <Stat title={t`Mines left`}>
            <StatIcon>
              <MineIcon />
            </StatIcon>
            {board().mines - flagsPlaced(board())}
          </Stat>
          <Stat title={t`Time`}>
            <Symbol>timer</Symbol>
            {clock(playTime(board(), now()))}
          </Stat>
          <Players>
            <For each={several() ? ranking().map((entry) => entry.id) : []}>
              {(id) => (
                <Player
                  turn={turns() && props.game.turn === id && !ended()}
                  away={!canPlay(props.game, id)}
                  title={
                    canPlay(props.game, id)
                      ? t`Cells opened`
                      : t`Stopped playing`
                  }
                >
                  <Face id={id} />
                  <span>{props.game.scores[id] ?? 0}</span>
                </Player>
              )}
            </For>
          </Players>
        </Stats>
        <Actions>
          <Show when={!mayPlay() && !ended()}>
            <IconAction
              title={
                shownOnCall(props.game)
                  ? t`Shown on the call screen: click to hide it`
                  : t`Hidden from the call screen: click to show it`
              }
              active={shownOnCall(props.game)}
              onClick={() =>
                showOnCall(props.game.id, !shownOnCall(props.game))
              }
            >
              <Symbol>
                {shownOnCall(props.game) ? "visibility" : "visibility_off"}
              </Symbol>
            </IconAction>
          </Show>
          <IconAction
            title={soundOn() ? t`Sounds on` : t`Sounds off`}
            onClick={() => setSoundOn(!soundOn())}
          >
            <Symbol>{soundOn() ? "volume_up" : "volume_off"}</Symbol>
          </IconAction>
          <Show when={mayPlay() && !ended()}>
            <IconAction
              title={
                flagMode()
                  ? t`Flag mode on: taps place flags`
                  : t`Flag mode (for touch screens)`
              }
              active={flagMode()}
              onClick={() => setFlagMode(!flagMode())}
            >
              <StatIcon>
                <FlagIcon />
              </StatIcon>
            </IconAction>
            <Show when={board().status === "playing" && hostHere()}>
              <IconAction
                title={
                  props.game.paused
                    ? t`Resume (space bar)`
                    : t`Pause (space bar)`
                }
                onClick={togglePause}
              >
                <Symbol>{props.game.paused ? "play_arrow" : "pause"}</Symbol>
              </IconAction>
            </Show>
          </Show>
          <Show when={owner() && hostHere() && seatFree()}>
            <Anchor>
              <IconAction
                title={t`Invite to play`}
                active={playersOpen()}
                onClick={() => setPlayersOpen(!playersOpen())}
              >
                <Symbol>person_add</Symbol>
              </IconAction>
              <Show when={playersOpen()}>
                <PlayersMenu
                  game={props.game}
                  people={others()}
                  onClose={() => setPlayersOpen(false)}
                />
              </Show>
            </Anchor>
          </Show>
          <Show when={mayPlay() && ended() && !nextStarts()}>
            <button
              ref={replayButton}
              type="button"
              class={pill({ tone: "accent" })}
              onClick={() => callGames.rematch(props.game.id)}
            >
              <Symbol>replay</Symbol>
              {t`Play again`}
            </button>
          </Show>
          {/* Konkord: give up (the other player goes on) and end the match
              (owner, for everyone); alone they are the same: only "end" */}
          <Show
            when={mayPlay() && !ended() && hostHere() && seated().length > 1}
          >
            <button
              type="button"
              class={pill({
                tone: confirming() === "leave" ? "danger" : undefined,
              })}
              title={t`Leave this match: the other player goes on`}
              onClick={() => confirmThen("leave")}
            >
              <Symbol>flag</Symbol>
              {confirming() === "leave" ? t`Give up?` : t`Give up`}
            </button>
          </Show>
          <Show when={owner() && !ended() && hostHere()}>
            <button
              type="button"
              class={pill({
                tone: confirming() === "end" ? "danger" : undefined,
              })}
              title={t`End the match for everyone`}
              onClick={() => confirmThen("end")}
            >
              <Symbol>stop_circle</Symbol>
              {confirming() === "end" ? t`End it?` : t`End match`}
            </button>
          </Show>
          <Show
            when={
              !owner() &&
              mayPlay() &&
              !ended() &&
              hostHere() &&
              seated().length <= 1
            }
          >
            <button
              type="button"
              class={pill({
                tone: confirming() === "leave" ? "danger" : undefined,
              })}
              title={t`End the match`}
              onClick={() => confirmThen("leave")}
            >
              <Symbol>stop_circle</Symbol>
              {confirming() === "leave" ? t`End it?` : t`End match`}
            </button>
          </Show>
        </Actions>
      </TopBar>

      <div ref={bannerHolder}>{banner()}</div>
      {lineBanner()}

      {/* Konkord: people asking to play this game (the owner answers) */}
      <For each={owner() ? requests() : []}>
        {(user) => (
          <Banner tone="info">
            <Face id={user} />
            <span>
              <strong>
                <Name id={user} />
              </strong>{" "}
              {t`wants to play with you`}
            </span>
            <button
              type="button"
              class={pill({ tone: "accent" })}
              onClick={() => callGames.answer(props.game.id, user, true)}
            >
              {t`Accept`}
            </button>
            <IconAction
              title={t`Decline`}
              onClick={() => callGames.answer(props.game.id, user, false)}
            >
              <Symbol>close</Symbol>
            </IconAction>
          </Banner>
        )}
      </For>

      <BoardArea ref={boardArea}>
        <BoardHolder blurred={props.game.paused && !ended()}>
          <MinesweeperBoard
            board={board()}
            cell={cell()}
            canPlay={mayPlay() && hostHere() && !props.game.paused && myTurn()}
            flagMode={flagMode()}
            onMove={(move) =>
              callGames.act(props.game.id, { type: "move", move })
            }
            onBlocked={blocked}
          />
        </BoardHolder>
        <Show when={props.game.paused && !ended()}>
          <PausedCard>
            <Symbol fill size={40}>
              pause_circle
            </Symbol>
            <strong>{t`Paused`}</strong>
            <Show when={mayPlay() && hostHere()}>
              <button
                type="button"
                class={pill({ tone: "accent" })}
                onClick={() =>
                  callGames.act(props.game.id, { type: "pause", paused: false })
                }
              >
                {t`Resume`}
              </button>
            </Show>
          </PausedCard>
        </Show>
      </BoardArea>
    </GameLayout>
  );
}

/**
 * Konkord: the owner picks who in the call may click too
 */
function PlayersMenu(props: {
  game: GameRecord;
  people: string[];
  onClose: () => void;
}) {
  const { t } = useLingui();
  let menu: HTMLDivElement | undefined;

  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") props.onClose();
  };
  const onPointer = (event: PointerEvent) => {
    if (menu && !menu.parentElement?.contains(event.target as Node))
      props.onClose();
  };
  window.addEventListener("keydown", onKey);
  window.addEventListener("pointerdown", onPointer);
  onCleanup(() => {
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("pointerdown", onPointer);
  });

  return (
    <Menu ref={menu} data-game-menu>
      <MenuTitle>{t`Invite to play`}</MenuTitle>
      <Show
        when={props.people.length}
        fallback={<Muted>{t`Nobody else is in the call.`}</Muted>}
      >
        <For each={props.people}>
          {(id) => {
            const allowed = () => props.game.players.includes(id);
            return (
              <MenuRow
                type="button"
                // two seats: one more player at most
                disabled={!allowed() && playersOf(props.game).length >= SEATS}
                onClick={() =>
                  callGames.act(props.game.id, {
                    type: "allow",
                    user: id,
                    allow: !allowed(),
                  })
                }
              >
                <Face id={id} />
                <RowText>
                  <Name id={id} />
                </RowText>
                <Symbol fill={allowed()}>
                  {allowed() ? "check_circle" : "radio_button_unchecked"}
                </Symbol>
              </MenuRow>
            );
          }}
        </For>
      </Show>
    </Menu>
  );
}

const Screen = styled("div", {
  base: {
    position: "relative",
    flexGrow: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    padding: "var(--gap-md)",
    color: "var(--md-sys-color-on-surface)",
  },
});

/** Konkord: the game and, in full screen, the stream column beside it */
const Main = styled("div", {
  base: {
    display: "flex",
    gap: "var(--gap-md)",
    flexGrow: 1,
    minHeight: 0,
  },
});

const Content = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    flexGrow: 1,
    minWidth: 0,
    minHeight: 0,
  },
});

const SideColumn = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    gap: "var(--gap-sm)",
    flexShrink: 0,
    width: "clamp(260px, 34%, 640px)",
    minHeight: 0,
  },
});

const sideVideo = cva({
  base: {
    width: "100%",
    aspectRatio: "16 / 9",
    borderRadius: "12px",
    overflow: "hidden",
    background: "#000",
    cursor: "pointer",
    boxShadow:
      "0 6px 24px rgba(0, 0, 0, 0.5), inset 0 0 0 1px rgba(255, 255, 255, 0.08)",
    transition: "box-shadow 150ms ease-out",
    _hover: {
      boxShadow:
        "0 6px 24px rgba(0, 0, 0, 0.5), inset 0 0 0 2px rgba(139, 92, 246, 0.8)",
    },
  },
});

const SideBar = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
  },
});

const SideName = styled("span", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    flexGrow: 1,
    minWidth: 0,
    fontSize: "13px",
    fontWeight: 600,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
});

/** Konkord: next stream / hide, on the small stream or below the column one */
const liveButton = cva({
  base: {
    display: "inline-flex",
    alignItems: "center",
    gap: "2px",
    height: "26px",
    minWidth: "26px",
    justifyContent: "center",
    padding: "0 6px",
    border: "none",
    borderRadius: "8px",
    fontFamily: "inherit",
    fontSize: "12px",
    fontWeight: 600,
    color: "inherit",
    background: "rgba(255, 255, 255, 0.06)",
    cursor: "pointer",
    transition: "background 150ms ease-out, transform 120ms ease-out",
    _hover: { background: "rgba(139, 92, 246, 0.85)", color: "#fff" },
    _active: { transform: "scale(0.94)" },
  },
  variants: {
    onVideo: {
      true: { color: "#fff", background: "#000000a6" },
    },
  },
});

const miniButtons = cva({
  base: {
    position: "absolute",
    top: "6px",
    right: "6px",
    display: "flex",
    gap: "4px",
    opacity: 0.75,
    transition: "opacity 150ms ease-out",
    _hover: { opacity: 1 },
  },
});

/** Konkord: brings the hidden stream back */
const showLiveButton = cva({
  base: {
    position: "absolute",
    right: "var(--gap-md)",
    bottom: "var(--gap-md)",
    zIndex: 4,
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "6px 12px",
    border: "none",
    borderRadius: "999px",
    fontFamily: "inherit",
    fontSize: "13px",
    fontWeight: 600,
    color: "#fff",
    background: "rgba(20, 20, 30, 0.85)",
    boxShadow:
      "0 4px 16px rgba(0, 0, 0, 0.45), inset 0 0 0 1px rgba(255, 255, 255, 0.1)",
    cursor: "pointer",
    transition: "background 150ms ease-out, transform 120ms ease-out",
    _hover: { background: "rgba(139, 92, 246, 0.9)" },
    _active: { transform: "scale(0.96)" },
  },
});

const LobbyLayout = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-md)",
    width: "100%",
    maxWidth: "640px",
    margin: "0 auto",
    overflowY: "auto",
    minHeight: 0,
  },
});

const GameLayout = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-md)",
    flexGrow: 1,
    minHeight: 0,
  },
});

const TopBar = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-md)",
    flexWrap: "wrap",
  },
});

const Title = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-sm)",
    fontSize: "18px",
    fontWeight: 700,
    flexGrow: 1,
  },
});

const GameCard = styled("div", {
  base: {
    display: "flex",
    gap: "var(--gap-lg)",
    padding: "var(--gap-lg)",
    borderRadius: "16px",
    background:
      "linear-gradient(135deg, rgba(139, 92, 246, 0.16), rgba(255, 255, 255, 0.03))",
    boxShadow: "inset 0 0 0 1px rgba(167, 139, 250, 0.18)",
  },
});

const GameArt = styled("div", {
  base: {
    flexShrink: 0,
    display: "grid",
    placeItems: "center",
    width: "64px",
    height: "64px",
    borderRadius: "14px",
    color: "#e2e8f0",
    background:
      "linear-gradient(160deg, rgba(167, 139, 250, 0.4), rgba(124, 58, 237, 0.25))",
  },
});

const CardTitle = styled("div", {
  base: { fontSize: "16px", fontWeight: 700, marginBottom: "2px" },
});

const Muted = styled("div", {
  base: {
    fontSize: "13px",
    color: "var(--md-sys-color-on-surface-variant)",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
});

const Difficulties = styled("div", {
  base: {
    display: "flex",
    flexWrap: "wrap",
    gap: "var(--gap-sm)",
    marginTop: "var(--gap-md)",
  },
});

const Section = styled("div", {
  base: {
    marginTop: "var(--gap-sm)",
    fontSize: "12px",
    fontWeight: 700,
    letterSpacing: "0.04em",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const Row = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-md)",
    padding: "var(--gap-sm) var(--gap-md)",
    borderRadius: "12px",
    background: "rgba(255, 255, 255, 0.03)",
  },
});

const RowText = styled("div", {
  base: {
    flexGrow: 1,
    minWidth: 0,
    fontSize: "14px",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
});

const Stats = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-md)",
    flexGrow: 1,
  },
});

const Stat = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    padding: "4px 10px",
    borderRadius: "999px",
    fontVariantNumeric: "tabular-nums",
    fontWeight: 700,
    fontSize: "14px",
    background: "rgba(255, 255, 255, 0.05)",
  },
});

const StatIcon = styled("span", {
  base: {
    display: "grid",
    placeItems: "center",
    width: "20px",
    height: "20px",
    "& svg": { width: "100%", height: "100%" },
  },
});

const Players = styled("div", {
  base: {
    display: "flex",
    gap: "6px",
  },
});

const Player = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    padding: "2px 8px 2px 2px",
    borderRadius: "999px",
    fontVariantNumeric: "tabular-nums",
    fontWeight: 700,
    fontSize: "13px",
    background: "rgba(255, 255, 255, 0.05)",
    boxShadow: "0 0 0 2px transparent",
    transition: "box-shadow 200ms ease-out",
  },
  variants: {
    turn: {
      true: {
        boxShadow: "0 0 0 2px #8b5cf6, 0 0 12px rgba(139, 92, 246, 0.6)",
      },
    },
    away: {
      true: { opacity: 0.5 },
    },
  },
});

const Actions = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-sm)",
  },
});

const Anchor = styled("div", {
  base: { position: "relative" },
});

const BoardArea = styled("div", {
  base: {
    position: "relative",
    flexGrow: 1,
    minHeight: 0,
    display: "grid",
    placeItems: "center",
    overflow: "auto",
  },
});

const BoardHolder = styled("div", {
  base: {
    transition: "filter 200ms ease-out",
  },
  variants: {
    blurred: {
      true: { filter: "blur(8px) saturate(0.6)", pointerEvents: "none" },
    },
  },
});

const PausedCard = styled("div", {
  base: {
    position: "absolute",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "var(--gap-sm)",
    padding: "var(--gap-lg) var(--gap-xl)",
    borderRadius: "16px",
    background: "rgba(10, 10, 14, 0.85)",
    boxShadow: "0 8px 30px rgba(0, 0, 0, 0.4)",
    fontSize: "16px",
  },
});

const Banner = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-sm)",
    padding: "8px 14px",
    borderRadius: "12px",
    fontSize: "14px",
    fontWeight: 600,
  },
  variants: {
    tone: {
      good: { background: "rgba(74, 222, 128, 0.14)", color: "#86efac" },
      bad: { background: "rgba(244, 63, 94, 0.14)", color: "#fda4af" },
      wait: { background: "rgba(251, 191, 36, 0.12)", color: "#fcd34d" },
      info: {
        background: "rgba(255, 255, 255, 0.05)",
        color: "var(--md-sys-color-on-surface-variant)",
      },
    },
  },
});

const Menu = styled("div", {
  base: {
    position: "absolute",
    top: "calc(100% + 6px)",
    right: 0,
    zIndex: 10,
    minWidth: "220px",
    maxHeight: "320px",
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    padding: "var(--gap-sm)",
    borderRadius: "12px",
    background: "var(--md-sys-color-surface-container-high)",
    boxShadow: "0 8px 30px rgba(0, 0, 0, 0.45)",
  },
});

const MenuTitle = styled("div", {
  base: {
    padding: "4px 8px 6px",
    fontSize: "12px",
    fontWeight: 700,
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const MenuRow = styled("button", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-md)",
    padding: "6px 8px",
    border: "none",
    borderRadius: "8px",
    background: "transparent",
    color: "inherit",
    fontFamily: "inherit",
    fontSize: "14px",
    textAlign: "left",
    cursor: "pointer",
    transition: "background 150ms ease-out",
    _hover: { background: "rgba(255, 255, 255, 0.06)" },
    _disabled: {
      opacity: 0.45,
      cursor: "default",
      _hover: { background: "transparent" },
    },
  },
});

const Line = styled("div", {
  base: {
    display: "flex",
    flexWrap: "wrap",
    gap: "6px",
    minWidth: 0,
  },
});

const LinePerson = styled("span", {
  base: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "2px 10px 2px 4px",
    borderRadius: "999px",
    background: "rgba(255, 255, 255, 0.05)",
    color: "var(--md-sys-color-on-surface)",
    maxWidth: "180px",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    "& small": { fontSize: "11px", opacity: 0.7, paddingLeft: "4px" },
  },
  variants: {
    me: {
      true: { boxShadow: "inset 0 0 0 1px rgba(139, 92, 246, 0.8)" },
    },
  },
});

const IconAction = styled("button", {
  base: {
    display: "grid",
    placeItems: "center",
    width: "36px",
    height: "36px",
    border: "none",
    borderRadius: "10px",
    background: "rgba(255, 255, 255, 0.05)",
    color: "inherit",
    cursor: "pointer",
    transition: "background 150ms ease-out, transform 120ms ease-out",
    _hover: { background: "rgba(255, 255, 255, 0.1)" },
    _active: { transform: "scale(0.94)" },
  },
  variants: {
    active: {
      true: {
        background: "rgba(139, 92, 246, 0.35)",
        _hover: { background: "rgba(139, 92, 246, 0.45)" },
      },
    },
  },
});

const Minis = styled("div", {
  base: {
    position: "absolute",
    zIndex: 4,
    display: "flex",
    flexDirection: "column",
    touchAction: "none",
    transformOrigin: "top left",
  },
});

const resizeHandle = cva({
  base: {
    position: "absolute",
    right: 0,
    bottom: 0,
    zIndex: 1,
    width: "22px",
    height: "22px",
    cursor: "nwse-resize",
    borderBottomRightRadius: "10px",
    background:
      "linear-gradient(315deg, rgba(255, 255, 255, 0.8) 0 2px, transparent 2px 5px, rgba(255, 255, 255, 0.8) 5px 7px, transparent 7px 10px, rgba(255, 255, 255, 0.8) 10px 12px, transparent 12px)",
    opacity: 0,
    transition: "opacity 150ms ease-out",
  },
});

const mini = cva({
  base: {
    position: "relative",
    display: "block",
    width: "100%",
    aspectRatio: "16 / 9",
    padding: 0,
    border: "none",
    borderRadius: "10px",
    overflow: "hidden",
    background: "#000",
    boxShadow:
      "0 6px 24px rgba(0, 0, 0, 0.5), inset 0 0 0 1px rgba(255, 255, 255, 0.08)",
    cursor: "grab",
    userSelect: "none",
    transition: "box-shadow 150ms ease-out",
    _hover: {
      boxShadow:
        "0 6px 24px rgba(0, 0, 0, 0.5), inset 0 0 0 2px rgba(139, 92, 246, 0.8)",
      "& > span:last-child": { opacity: 1 },
    },
  },
});

const MiniName = styled("span", {
  base: {
    position: "absolute",
    left: "6px",
    bottom: "6px",
    display: "flex",
    alignItems: "center",
    gap: "4px",
    maxWidth: "calc(100% - 12px)",
    padding: "2px 6px",
    borderRadius: "6px",
    fontSize: "12px",
    fontWeight: 600,
    color: "#fff",
    background: "#000000a6",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
});

const pill = cva({
  base: {
    display: "inline-flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "2px",
    padding: "8px 14px",
    border: "none",
    borderRadius: "10px",
    fontFamily: "inherit",
    fontSize: "14px",
    fontWeight: 600,
    whiteSpace: "nowrap",
    cursor: "pointer",
    transition: "background 150ms ease-out, transform 120ms ease-out",
    _active: { transform: "scale(0.96)" },
    _disabled: { opacity: 0.55, cursor: "default" },
    color: "inherit",
    background: "rgba(255, 255, 255, 0.06)",
    _hover: { background: "rgba(255, 255, 255, 0.12)" },
    "& small": { fontSize: "11px", fontWeight: 500, opacity: 0.8 },
    "&:has(.material-symbols-outlined)": { flexDirection: "row", gap: "6px" },
  },
  variants: {
    tone: {
      accent: {
        background: "rgba(139, 92, 246, 0.85)",
        color: "#fff",
        _hover: { background: "rgba(139, 92, 246, 1)" },
      },
      danger: {
        background: "rgba(225, 29, 72, 0.85)",
        color: "#fff",
        _hover: { background: "rgba(225, 29, 72, 1)" },
      },
    },
  },
});
