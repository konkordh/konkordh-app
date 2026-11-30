import { Show, createEffect, createSignal, onCleanup } from "solid-js";
import { Portal } from "solid-js/web";

import type { ServerMember, User } from "stoat.js";
import { css } from "styled-system/css";

import { floatingElements } from "../../../directives/floating";
import { UserCardContent } from "../../floating/UserCard";

import { loadProfile } from "./profileCache";

/**
 * Konkord: a person's photo in the lists (conversations, members, people in
 * a call), all the same size (a bit bigger than the 32 px
 * of the members, the call's 24 px as big as them)
 */
export const PERSON_AVATAR = 36;

/** Konkord: the mouse stopped this long on a person: load the profile */
const HOVER_INTENT_MS = 150;
/** Konkord: the card's width, the click card's (its height follows what it
 * shows, measured once drawn) */
export const CARD_WIDTH = 340;
/** the height assumed before it is measured */
export const CARD_HEIGHT = 240;
/** Gap between the list and the card */
const GAP = 10;
/** Konkord: phones and tablets have no hover: no card */
const CAN_HOVER =
  typeof window !== "undefined" &&
  window.matchMedia?.("(hover: hover)").matches !== false;

export type CardPlace = { left: number; top: number; side: "right" | "left" };

/**
 * Konkord: where the card goes: beside the list the row is in (right of the
 * left-hand lists, left of the member list), at the row's height, kept on
 * screen. The card used to open over the conversation list
 * and hid the other conversations.
 * @param row the row under the mouse
 * @param side which side of the list
 * @param screen the window's size
 */
export function placeBeside(
  row: Pick<DOMRect, "left" | "right" | "top">,
  edge: Pick<DOMRect, "left" | "right"> | undefined,
  side: "right" | "left",
  screen: { width: number; height: number },
): CardPlace {
  const from = edge ?? row;
  const wanted =
    side === "right" ? from.right + GAP : from.left - GAP - CARD_WIDTH;
  const left = Math.max(8, Math.min(wanted, screen.width - CARD_WIDTH - 8));
  const top = Math.max(8, Math.min(row.top, screen.height - CARD_HEIGHT - 8));
  return { left, top, side };
}

/**
 * Konkord: the person's card while the mouse is on their row (a conversation,
 * someone in a call, a member). Everything the click card shows (banner, photo, name,
 * status, activity, about, roles, in common, badges), without its buttons.
 * The profile is asked for only after a short stop (not for every row the
 * mouse crosses) and comes from the same cache as the click card. The card
 * lets the mouse through; a click, a scroll or a resize closes it (a click
 * opens the click card in its place).
 * @param user whose card
 * @param member who they are in the group the row is in: the card shows the
 * photo and the name the row shows (someone with a photo of
 * their own in that group; the card showed the profile's)
 * @param side which side of the list it opens on
 */
export function useProfileHover(props: {
  user: () => User | undefined;
  member?: () => ServerMember | undefined;
  side: "right" | "left";
}) {
  const [hover, setHover] = createSignal(false);
  const [loadedFor, setLoadedFor] = createSignal<string>();
  const [place, setPlace] = createSignal<CardPlace>();
  let intent: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(intent));

  const close = () => {
    clearTimeout(intent);
    setHover(false);
  };
  createEffect(() => {
    if (!hover()) return;
    document.addEventListener("scroll", close, true);
    document.addEventListener("pointerdown", close, true);
    window.addEventListener("resize", close);
    onCleanup(() => {
      document.removeEventListener("scroll", close, true);
      document.removeEventListener("pointerdown", close, true);
      window.removeEventListener("resize", close);
    });
  });

  function enter(event: MouseEvent) {
    const user = props.user();
    if (!user || !CAN_HOVER) return;
    const row = event.currentTarget as HTMLElement;
    const list = row.closest("[data-hover-card-edge]") as HTMLElement | null;
    setPlace(
      placeBeside(
        row.getBoundingClientRect(),
        list?.getBoundingClientRect(),
        props.side,
        { width: window.innerWidth, height: window.innerHeight },
      ),
    );
    setHover(true);
    // Konkord: the mouse on another person: the card opened
    // by a click on someone else closes (it stayed beside the new one)
    for (const open of floatingElements()) {
      const clicked = open.show()?.userCard;
      if (clicked && clicked.user.id !== user.id) open.hide();
    }
    if (loadedFor() === user.id) return;
    clearTimeout(intent);
    intent = setTimeout(() => {
      loadProfile(user)
        .catch(() => undefined)
        .finally(() => setLoadedFor(user.id));
    }, HOVER_INTENT_MS);
  }

  const card = () => (
    <Show when={hover() && place() && loadedFor() === props.user()?.id}>
      <Portal>
        <ProfileHoverCard
          place={place()!}
          user={props.user()!}
          member={props.member?.()}
        />
      </Portal>
    </Show>
  );

  return { enter, leave: close, hover, card };
}

function ProfileHoverCard(props: {
  place: CardPlace;
  user: User;
  member?: ServerMember;
}) {
  const [shown, setShown] = createSignal(false);
  /** moved up when it would end below the window (its height measured) */
  const [top, setTop] = createSignal(props.place.top);
  let card: HTMLDivElement | undefined;
  const frame = requestAnimationFrame(() => {
    const height = card?.getBoundingClientRect().height ?? 0;
    if (height)
      setTop(
        Math.max(8, Math.min(props.place.top, window.innerHeight - height - 8)),
      );
    setShown(true);
  });
  onCleanup(() => cancelAnimationFrame(frame));
  return (
    <div
      ref={card}
      class={hoverCard}
      classList={{ [hoverCardShown]: shown() }}
      aria-hidden="true"
      data-testid="profile-hover-card"
      style={{
        left: `${props.place.left}px`,
        top: `${top()}px`,
        "transform-origin":
          props.place.side === "right" ? "left center" : "right center",
      }}
    >
      <UserCardContent user={props.user} member={props.member} preview />
    </div>
  );
}

const hoverCard = css({
  position: "fixed",
  zIndex: 50,
  width: `${CARD_WIDTH}px`,
  borderRadius: "var(--borderRadius-xl)",
  pointerEvents: "none",
  color: "var(--md-sys-color-on-surface)",
  opacity: 0,
  transform: "scale(0.97)",
  transition: "opacity .15s ease-out, transform .15s ease-out",
});

const hoverCardShown = css({
  opacity: 1,
  transform: "scale(1)",
});
