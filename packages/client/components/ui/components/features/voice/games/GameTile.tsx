import { createEffect, createSignal, For, onCleanup, onMount } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { useUser } from "@revolt/markdown/users";
import {
  counts,
  FLAG,
  MARK,
  MINE,
  OPEN,
  playTime,
} from "@revolt/rtc/games/minesweeper";
import { type GameRecord } from "@revolt/rtc/games/record";
import { callGames } from "@revolt/rtc/games/session";
import { Avatar } from "@revolt/ui/components/design/Avatar";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { openGame, showOnCall } from "./GameNotices";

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

function Face(props: { id: string }) {
  // eslint-disable-next-line solid/reactivity
  const user = useUser(props.id);
  return <Avatar src={user().avatar} fallback={user().username} size={20} />;
}

function Name(props: { id: string }) {
  // eslint-disable-next-line solid/reactivity
  const user = useUser(props.id);
  return <>{user().username ?? "…"}</>;
}

const clock = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;
};

/**
 * Konkord: a game of the call shown like one more person in the call: its
 * board, small and live; a click opens it
 */
export function GameTile(props: { game: GameRecord; class: string }) {
  const { t } = useLingui();
  let holder!: HTMLDivElement;
  let canvas!: HTMLCanvasElement;

  function draw() {
    const { board } = props.game;
    const rect = holder.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const ratio = window.devicePixelRatio || 1;
    // room for the labels above and below
    const size = Math.floor(
      Math.min(
        (rect.width * 0.92) / board.width,
        (rect.height - 56) / board.height,
      ),
    );
    if (size < 2) return;
    const width = size * board.width;
    const height = size * board.height;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    const number = counts(board);
    const lost = board.status === "lost";
    const gap = size > 8 ? 1 : 0;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `800 ${Math.floor(size * 0.62)}px system-ui, sans-serif`;
    board.cells.forEach((cell, i) => {
      const x = (i % board.width) * size;
      const y = Math.floor(i / board.width) * size;
      const open = cell & OPEN;
      ctx.fillStyle =
        board.exploded === i ? "#e11d48" : open ? "#141218" : "#3b2c66";
      ctx.fillRect(x + gap, y + gap, size - gap * 2, size - gap * 2);
      if (open && number[i] && size >= 9) {
        ctx.fillStyle = NUMBER_COLOURS[number[i]];
        ctx.fillText(String(number[i]), x + size / 2, y + size / 2 + 1);
      } else if (cell & FLAG) {
        // Konkord: a little flag (the same drawing as on the board)
        const unit = (size * 0.8) / 24;
        const left = x + (size - 24 * unit) / 2 + unit;
        const top = y + (size - 24 * unit) / 2;
        const at = (px: number, py: number) =>
          [left + px * unit, top + py * unit] as const;
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = Math.max(1, 2.2 * unit);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(...at(6, 3));
        ctx.lineTo(...at(6, 21));
        ctx.moveTo(...at(3.5, 21));
        ctx.lineTo(...at(9.5, 21));
        ctx.stroke();
        ctx.fillStyle = "#f43f5e";
        ctx.beginPath();
        ctx.moveTo(...at(7, 3.5));
        ctx.lineTo(...at(18, 8));
        ctx.lineTo(...at(7, 12.5));
        ctx.closePath();
        ctx.fill();
      } else if (cell & MARK && size >= 9) {
        ctx.fillStyle = "#fbbf24";
        ctx.fillText("?", x + size / 2, y + size / 2 + 1);
      } else if (lost && cell & MINE) {
        ctx.fillStyle = "#e2e8f0";
        ctx.beginPath();
        ctx.arc(x + size / 2, y + size / 2, size * 0.22, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  onMount(() => {
    const observer = new ResizeObserver(() => draw());
    observer.observe(holder);
    onCleanup(() => observer.disconnect());
  });
  createEffect(() => {
    void props.game.board;
    draw();
  });

  const [now, setNow] = createSignal(Date.now());
  const ticker = setInterval(() => setNow(Date.now()), 1000);
  onCleanup(() => clearInterval(ticker));

  // the people at the table who are in the call now (nobody from other days)
  const seated = () =>
    [props.game.owner, ...props.game.players].filter((id) =>
      callGames.present().has(id),
    );

  const status = () => {
    const { game } = props;
    if (game.paused) return t`Paused`;
    // turns (only old games) count with someone else at the table
    if (game.mode === "turns" && game.turn && seated().length > 1) {
      if (game.turn === callGames.me) return t`Your turn!`;
    }
    return clock(playTime(game.board, now()));
  };

  return (
    <div
      ref={holder}
      class={props.class}
      role="button"
      title={t`Open the game`}
      onClick={() => openGame(props.game.id)}
      style={{
        position: "relative",
        background: "linear-gradient(160deg, #1b1430, #0e0c14)",
      }}
    >
      <Board>
        <canvas ref={canvas} />
      </Board>
      <Top>
        <Chip>
          <Symbol size={14}>sports_esports</Symbol>
          {t`Minesweeper`}
        </Chip>
        <Right>
          <Chip>{status()}</Chip>
          <HideButton
            type="button"
            title={t`Hide from the call screen (Watch shows it again)`}
            onClick={(event) => {
              event.stopPropagation();
              showOnCall(props.game.id, false);
            }}
          >
            <Symbol size={16}>visibility_off</Symbol>
          </HideButton>
        </Right>
      </Top>
      <Bottom>
        <Label>
          <Name id={props.game.owner} />
        </Label>
        <Scores style={{ display: seated().length > 1 ? undefined : "none" }}>
          <For each={seated()}>
            {(id) => (
              <Score
                turn={props.game.mode === "turns" && props.game.turn === id}
              >
                <Face id={id} />
                {props.game.scores[id] ?? 0}
              </Score>
            )}
          </For>
        </Scores>
      </Bottom>
    </div>
  );
}

const Board = styled("div", {
  base: {
    gridArea: "1/1",
    display: "grid",
    placeItems: "center",
    pointerEvents: "none",
  },
});

const Top = styled("div", {
  base: {
    gridArea: "1/1",
    alignSelf: "start",
    display: "flex",
    justifyContent: "space-between",
    gap: "6px",
    padding: "var(--gap-md)",
    pointerEvents: "none",
  },
});

const Bottom = styled("div", {
  base: {
    gridArea: "1/1",
    alignSelf: "end",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "var(--gap-sm)",
    padding: "var(--gap-md) var(--gap-lg)",
    pointerEvents: "none",
  },
});

const Right = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
  },
});

const HideButton = styled("button", {
  base: {
    display: "inline-grid",
    placeItems: "center",
    width: "26px",
    height: "24px",
    border: "none",
    borderRadius: "6px",
    color: "#fff",
    background: "#000000a6",
    cursor: "pointer",
    pointerEvents: "auto",
    transition: "background 0.15s ease-out",
    _hover: { background: "#000000d9" },
  },
});

const Chip = styled("span", {
  base: {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    padding: "3px 8px",
    borderRadius: "6px",
    fontSize: "12px",
    fontWeight: 600,
    color: "#fff",
    background: "#000000a6",
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
  },
});

const Label = styled("span", {
  base: {
    padding: "3px 8px",
    borderRadius: "6px",
    fontSize: "13px",
    fontWeight: 600,
    color: "#fff",
    background: "#000000a6",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
});

const Scores = styled("div", {
  base: {
    display: "flex",
    gap: "4px",
  },
});

const Score = styled("span", {
  base: {
    display: "inline-flex",
    alignItems: "center",
    gap: "3px",
    padding: "2px 6px 2px 2px",
    borderRadius: "999px",
    fontSize: "12px",
    fontWeight: 700,
    color: "#fff",
    background: "#000000a6",
    boxShadow: "0 0 0 2px transparent",
  },
  variants: {
    turn: {
      true: { boxShadow: "0 0 0 2px #8b5cf6" },
    },
  },
});
