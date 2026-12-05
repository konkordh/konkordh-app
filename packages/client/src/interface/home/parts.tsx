import { Show, createSignal } from "solid-js";

import { css, cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import { cosmeticsOf } from "@revolt/rtc/cosmetics";
import { gameCovers, playTime } from "@revolt/rtc/friendsActivity";
import type { ActivityGame } from "@revolt/rtc/konkordVoice";
import { Avatar, Symbol } from "@revolt/ui";
import { StyledName } from "@revolt/ui/components/features/profiles/NameStyle";

/**
 * Konkord: pieces shared by the blocks of the Home page
 */

export const hairline =
  "1px solid color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent)";

export const dim = css({
  margin: 0,
  fontSize: "13px",
  color: "color-mix(in srgb, var(--md-sys-color-on-surface) 60%, transparent)",
});

/**
 * Title of a block
 */
export const Section = styled("div", {
  base: {
    margin: "24px 0 8px",
    fontSize: "12px",
    fontWeight: 600,
    letterSpacing: "0.04em",
    textTransform: "uppercase",
    color:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 60%, transparent)",
  },
});

/**
 * Bordered box of a block
 */
export const Panel = styled("div", {
  base: {
    borderRadius: "12px",
    border: hairline,
    background: "var(--md-sys-color-surface-container)",
  },
});

/**
 * Small round button with an icon or a short text
 */
export const Chip = styled("button", {
  base: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    flexShrink: 0,
    height: "30px",
    padding: "0 12px",
    border: hairline,
    borderRadius: "999px",
    font: "inherit",
    fontSize: "13px",
    fontWeight: 500,
    color: "var(--md-sys-color-on-surface)",
    background:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 6%, transparent)",
    cursor: "pointer",
    transition: "background 0.12s ease-out, opacity 0.12s ease-out",
    "&:hover, &:focus-visible": {
      outline: "none",
      background:
        "color-mix(in srgb, var(--md-sys-color-on-surface) 14%, transparent)",
    },
    "&:disabled": { opacity: 0.4, cursor: "default" },
  },
  variants: {
    accent: {
      true: {
        border: "none",
        color: "var(--md-sys-color-on-primary)",
        background: "var(--md-sys-color-primary)",
        "&:hover, &:focus-visible": {
          background:
            "color-mix(in srgb, var(--md-sys-color-primary) 85%, white)",
        },
      },
    },
    round: {
      true: { width: "30px", padding: 0, justifyContent: "center" },
    },
  },
});

/**
 * Duration for a total that may be nothing ("0 min", "45 min", "3 h 10 min")
 * @param ms Milliseconds
 * @returns Text
 */
export function timeText(ms: number) {
  return ms < 30_000 ? "0 min" : playTime(ms);
}

/**
 * The first of a game's pictures that loads (see gameCovers)
 * @param game Game
 * @returns Picture to show (none: every one failed) and its error handler
 */
function useGamePicture(game: () => ActivityGame) {
  const [failed, setFailed] = createSignal<string[]>([]);
  const src = () => gameCovers(game()).find((url) => !failed().includes(url));
  const onError = () => {
    const url = src();
    if (url) setFailed((list) => [...list, url]);
  };
  return { src, onError };
}

/**
 * Small square picture of a game
 */
export function GameIcon(props: { game: ActivityGame; size?: number }) {
  const picture = useGamePicture(() => props.game);

  return (
    <Show when={picture.src()}>
      {(src) => (
        <img
          class={gameIcon}
          src={src()}
          alt={props.game.name}
          title={props.game.name}
          width={props.size ?? 22}
          height={props.size ?? 22}
          style={{
            width: `${props.size ?? 22}px`,
            height: `${props.size ?? 22}px`,
          }}
          loading="lazy"
          onError={picture.onError}
        />
      )}
    </Show>
  );
}

/**
 * Konkord: picture of a game beside its name: Steam art keeps its wide shape
 * (cut to a square it lost the game's logo), a program icon stays square
 */
export function GameArt(props: { game: ActivityGame }) {
  const picture = useGamePicture(() => props.game);

  return (
    <Show
      when={picture.src()}
      fallback={
        // no picture at all: the same square, so the name stays in line
        // with the other cards'
        <span class={gameArtEmpty}>
          <Symbol size={20}>sports_esports</Symbol>
        </span>
      }
    >
      {(src) => (
        <img
          class={gameIcon}
          src={src()}
          alt=""
          style={{
            width: src() === props.game.icon ? "36px" : "77px",
            height: "36px",
          }}
          loading="lazy"
          onError={picture.onError}
        />
      )}
    </Show>
  );
}

/**
 * Wide picture of a game, or its name over the accent when there's none
 */
export function Cover(props: { game: ActivityGame }) {
  const picture = useGamePicture(() => props.game);

  return (
    <Show
      when={picture.src()}
      fallback={<div class={coverEmpty}>{props.game.name}</div>}
    >
      {(src) => (
        <Show
          when={src() === props.game.icon}
          fallback={
            <img
              class={cover()}
              src={src()}
              alt=""
              loading="lazy"
              onError={picture.onError}
            />
          }
        >
          {/* Konkord: a small icon alone on a flat band looked unfinished */}
          <div class={iconCover}>
            <img class={iconCoverBack} src={src()} alt="" />
            <img
              class={iconCoverFront}
              src={src()}
              alt=""
              onError={picture.onError}
            />
          </div>
        </Show>
      )}
    </Show>
  );
}

/**
 * Someone we know (ourselves included), or nothing
 * @param id User id
 * @returns The user
 */
export function usePerson(id: () => string) {
  const client = useClient();
  return () =>
    id() === client().user?.id ? client().user : client().users.get(id());
}

/**
 * Picture of someone who played a game this week. Konkord: the app's own
 * tooltip, at once, with
 * the name in its name style, instead of the browser's slow plain one
 */
export function Face(props: { id: string; ms: number }) {
  const user = usePerson(() => props.id);

  return (
    <Show when={user()}>
      {(who) => (
        <span
          data-home-face
          use:floating={{
            tooltip: {
              placement: "top",
              aria: `${who().displayName} · ${playTime(props.ms)}`,
              content: () => (
                <span class={faceTip}>
                  <Avatar size={20} src={who().animatedAvatarURL} />
                  <span class={faceTipName}>
                    <StyledName
                      style={cosmeticsOf(who().id)?.namestyle?.style}
                      name={who().displayName}
                      fallback={who().displayName}
                    />
                  </span>
                  <span class={faceTipTime}>{playTime(props.ms)}</span>
                </span>
              ),
            },
          }}
        >
          <Avatar size={22} src={who().animatedAvatarURL} />
        </span>
      )}
    </Show>
  );
}

const faceTip = css({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  whiteSpace: "nowrap",
});

const faceTipName = css({
  fontWeight: 700,
  fontSize: "14px",
  maxWidth: "220px",
  overflow: "hidden",
  textOverflow: "ellipsis",
});

const faceTipTime = css({
  color: "var(--md-sys-color-on-surface-variant)",
  fontSize: "12px",
});

/**
 * Steam art fills the top; a program icon sits centred on a tinted band
 */
const cover = cva({
  base: {
    display: "block",
    width: "100%",
    height: "72px",
    objectFit: "cover",
  },
});

const iconCover = css({
  position: "relative",
  display: "grid",
  placeItems: "center",
  height: "72px",
  overflow: "hidden",
  background: "var(--md-sys-color-surface-container-high)",
});

const iconCoverBack = css({
  position: "absolute",
  inset: "-40%",
  width: "180%",
  height: "180%",
  objectFit: "cover",
  filter: "blur(18px) saturate(1.5) brightness(0.75)",
});

const iconCoverFront = css({
  position: "relative",
  width: "44px",
  height: "44px",
  objectFit: "contain",
  filter: "drop-shadow(0 2px 6px rgba(0, 0, 0, 0.5))",
});

const coverEmpty = css({
  display: "grid",
  placeItems: "center",
  height: "72px",
  padding: "0 12px",
  fontWeight: 700,
  textAlign: "center",
  background:
    "linear-gradient(135deg, var(--md-sys-color-primary-container), var(--md-sys-color-surface-container-high))",
});

const gameArtEmpty = css({
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: "36px",
  height: "36px",
  borderRadius: "8px",
  border: hairline,
  color: "color-mix(in srgb, var(--md-sys-color-on-surface) 60%, transparent)",
  background:
    "color-mix(in srgb, var(--md-sys-color-on-surface) 6%, transparent)",
});

const gameIcon = css({
  flexShrink: 0,
  objectFit: "cover",
  borderRadius: "8px",
  border: hairline,
});
