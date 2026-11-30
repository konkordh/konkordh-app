import { createEffect, createMemo, For, on } from "solid-js";

import { cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import {
  FLAG,
  MARK,
  MINE,
  type Minesweeper,
  type MinesweeperMove,
  OPEN,
  counts,
} from "@revolt/rtc/games/minesweeper";

/** Holding a finger this long on a cell places a flag */
const LONG_PRESS_MS = 380;

const NUMBER_COLOURS = [
  "",
  "#60a5fa",
  "#4ade80",
  "#f87171",
  "#a78bfa",
  "#fb923c",
  "#2dd4bf",
  "#f472b6",
  "#e5e7eb",
];

/**
 * Konkord: the minesweeper board. Click opens, right click (or a long press,
 * or the flag mode) flags, clicking a number with its flags placed opens
 * around it.
 */
export function MinesweeperBoard(props: {
  board: Minesweeper;
  /** px per cell */
  cell: number;
  canPlay: boolean;
  flagMode: boolean;
  onMove: (move: MinesweeperMove) => void;
  /** a click that can't play (game over, not our turn) */
  onBlocked?: () => void;
}) {
  const number = createMemo(() => counts(props.board));
  const ended = () =>
    props.board.status === "won" || props.board.status === "lost";
  const indices = createMemo(() => [...props.board.cells.keys()]);
  // cells open in a wave away from the last click
  let lastClick = 0;

  function press(cell: number, flag: boolean) {
    if (!props.canPlay || ended()) {
      props.onBlocked?.();
      return;
    }
    lastClick = cell;
    const value = props.board.cells[cell];
    if (value & OPEN) {
      if (number()[cell] > 0) props.onMove({ action: "chord", cell });
    } else if (flag || props.flagMode) {
      props.onMove({ action: "flag", cell });
    } else if (!(value & FLAG)) {
      props.onMove({ action: "open", cell });
    }
  }

  return (
    <Grid
      style={{
        "grid-template-columns": `repeat(${props.board.width}, ${props.cell}px)`,
        "grid-auto-rows": `${props.cell}px`,
        "--cell": `${props.cell}px`,
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <For each={indices()}>
        {(cell) => {
          let element: HTMLButtonElement | undefined;
          let timer: ReturnType<typeof setTimeout> | undefined;
          let longPressed = false;
          const value = () => props.board.cells[cell];
          const open = () => !!(value() & OPEN);
          const flagged = () => !!(value() & FLAG);
          const marked = () => !!(value() & MARK);
          const mine = () => !!(value() & MINE);
          const exploded = () => props.board.exploded === cell;
          const showMine = () =>
            props.board.status === "lost" && mine() && !flagged();
          const wrongFlag = () =>
            props.board.status === "lost" && flagged() && !mine();

          createEffect(
            on(open, (isOpen, wasOpen) => {
              if (!isOpen || wasOpen === undefined || !element) return;
              const w = props.board.width;
              const distance = Math.max(
                Math.abs((cell % w) - (lastClick % w)),
                Math.abs(Math.floor(cell / w) - Math.floor(lastClick / w)),
              );
              element.animate(
                [
                  { transform: "scale(0.55)", opacity: 0.2 },
                  { transform: "scale(1)", opacity: 1 },
                ],
                {
                  duration: 200,
                  delay: Math.min(distance, 12) * 18,
                  easing: "ease-out",
                  fill: "backwards",
                },
              );
            }),
          );
          createEffect(
            on(exploded, (boom) => {
              if (!boom || !element) return;
              element.animate(
                [
                  { transform: "scale(1)" },
                  { transform: "scale(1.35)" },
                  { transform: "scale(1)" },
                ],
                { duration: 420, easing: "ease-out" },
              );
            }),
          );

          return (
            <button
              ref={element}
              type="button"
              class={tile({
                state: exploded()
                  ? "exploded"
                  : open()
                    ? "open"
                    : showMine() || wrongFlag()
                      ? "revealed"
                      : "hidden",
                interactive: props.canPlay && !ended() && !open(),
              })}
              style={
                open() && number()[cell]
                  ? { color: NUMBER_COLOURS[number()[cell]] }
                  : undefined
              }
              onClick={() => {
                if (longPressed) {
                  longPressed = false;
                  return;
                }
                press(cell, false);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                press(cell, true);
              }}
              onPointerDown={(event) => {
                if (event.pointerType !== "touch") return;
                longPressed = false;
                timer = setTimeout(() => {
                  longPressed = true;
                  navigator.vibrate?.(15);
                  press(cell, true);
                }, LONG_PRESS_MS);
              }}
              onPointerUp={() => clearTimeout(timer)}
              onPointerLeave={() => clearTimeout(timer)}
              onPointerCancel={() => clearTimeout(timer)}
            >
              {exploded() || showMine() ? (
                <MineIcon />
              ) : wrongFlag() ? (
                <WrongFlag>
                  <FlagIcon />
                </WrongFlag>
              ) : flagged() ? (
                <FlagIcon />
              ) : marked() && !open() ? (
                <Question>?</Question>
              ) : open() && number()[cell] ? (
                number()[cell]
              ) : null}
            </button>
          );
        }}
      </For>
    </Grid>
  );
}

export function MineIcon() {
  return (
    <svg viewBox="0 0 24 24" width="62%" height="62%" aria-hidden="true">
      <g stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
        <line x1="12" y1="2.5" x2="12" y2="21.5" />
        <line x1="2.5" y1="12" x2="21.5" y2="12" />
        <line x1="5.3" y1="5.3" x2="18.7" y2="18.7" />
        <line x1="18.7" y1="5.3" x2="5.3" y2="18.7" />
      </g>
      <circle cx="12" cy="12" r="6.6" fill="currentColor" />
      <circle cx="9.8" cy="9.8" r="1.8" fill="#fff" opacity="0.75" />
    </svg>
  );
}

export function FlagIcon() {
  return (
    <svg viewBox="0 0 24 24" width="58%" height="58%" aria-hidden="true">
      <path d="M6 3v18" stroke="#cbd5e1" stroke-width="2.2" stroke-linecap="round" />
      <path d="M7 3.5l11 4.5-11 4.5z" fill="#f43f5e" />
      <path d="M3.5 21h6" stroke="#cbd5e1" stroke-width="2.2" stroke-linecap="round" />
    </svg>
  );
}

const Grid = styled("div", {
  base: {
    display: "grid",
    gap: "2px",
    padding: "6px",
    borderRadius: "14px",
    background: "rgba(0, 0, 0, 0.35)",
    boxShadow: "inset 0 0 0 1px rgba(255, 255, 255, 0.05)",
    userSelect: "none",
    touchAction: "manipulation",
  },
});

const Question = styled("span", {
  base: {
    color: "#fbbf24",
    fontWeight: 800,
  },
});

const WrongFlag = styled("span", {
  base: {
    position: "relative",
    display: "grid",
    placeItems: "center",
    width: "100%",
    height: "100%",
    opacity: 0.6,
    _after: {
      content: '""',
      position: "absolute",
      width: "70%",
      height: "2px",
      background: "#f87171",
      transform: "rotate(-45deg)",
    },
  },
});

const tile = cva({
  base: {
    display: "grid",
    placeItems: "center",
    padding: 0,
    border: "none",
    borderRadius: "calc(var(--cell) * 0.18)",
    fontFamily: "inherit",
    fontWeight: 800,
    fontSize: "calc(var(--cell) * 0.56)",
    lineHeight: 1,
    cursor: "default",
    transition: "background 150ms ease-out, transform 120ms ease-out",
  },
  variants: {
    state: {
      hidden: {
        background:
          "linear-gradient(160deg, rgba(167, 139, 250, 0.30), rgba(124, 58, 237, 0.20))",
        boxShadow:
          "inset 0 1px 0 rgba(255, 255, 255, 0.14), inset 0 -2px 0 rgba(0, 0, 0, 0.25)",
      },
      open: {
        background: "rgba(255, 255, 255, 0.04)",
      },
      revealed: {
        background: "rgba(255, 255, 255, 0.06)",
        color: "#e2e8f0",
      },
      exploded: {
        background: "radial-gradient(circle, #f43f5e 0%, #9f1239 100%)",
        color: "#1a0a10",
        boxShadow: "0 0 14px rgba(244, 63, 94, 0.7)",
      },
    },
    interactive: {
      true: {
        cursor: "pointer",
        _hover: {
          background:
            "linear-gradient(160deg, rgba(196, 181, 253, 0.45), rgba(139, 92, 246, 0.32))",
        },
        _active: { transform: "scale(0.92)" },
      },
    },
  },
});
