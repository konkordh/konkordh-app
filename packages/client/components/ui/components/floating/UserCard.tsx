import { useQuery } from "@tanstack/solid-query";
import { JSX, onMount, Show } from "solid-js";
import { css, cva, cx } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useDevice } from "@revolt/common";
import { useModals } from "@revolt/modal";

import { cosmeticsOf } from "@revolt/rtc/cosmetics";

import { Profile } from "../features";
import {
  cardColorProps,
  ProfileEffect,
  ProfileFrame,
} from "../features/profiles/ProfileCosmetics";
import {
  bannerPreviewOf,
  directBannerUrl,
  loadProfile,
} from "../features/profiles/profileCache";

/**
 * Konkord: the card's width (the profile frame is drawn at its scale); the
 * same number is written in `base` (Panda reads styles when building)
 */
const CARD_WIDTH = 340;

/**
 * Base element for the card
 */
const base = cva({
  base: {
    // padding: "var(--gap-md)",

    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-high)",
    boxShadow: "var(--md-sys-elevation-2)",

    width: "340px",
    maxHeight: "min(600px, calc(100vh - 32px))",

    borderRadius: "var(--borderRadius-xl)",
  },
});

/**
 * User Card
 */
export function UserCard(
  props: JSX.Directives["floating"]["userCard"] &
    object & { onClose: () => void },
) {
  const { isMobile } = useDevice();
  const { openModal } = useModals();

  function openFull() {
    openModal({ type: "user_profile", user: props.user, member: props.member });
    props.onClose();
  }

  onMount(() => {
    if (isMobile) openFull();
  });

  return (
    <Show when={!isMobile}>
      <UserCardContent
        user={props.user}
        member={props.member}
        bot={props.bot}
        onClose={props.onClose}
        openFull={openFull}
      />
    </Show>
  );
}

/** Konkord: the preview's animated banners bigger than this show still */
const ANIMATED_BANNER_MAX_BYTES = 3_000_000;

/**
 * Konkord: what the card shows. The click card, and the card of the mouse,
 * as a preview:
 * everything the click card shows, without its buttons (the mouse can't
 * reach it: it lets the mouse through and closes on a click, which opens
 * the click card in its place)
 */
export function UserCardContent(
  props: Pick<
    NonNullable<JSX.Directives["floating"]["userCard"]>,
    "user" | "member" | "bot"
  > & {
    preview?: boolean;
    onClose?: () => void;
    openFull?: () => void;
  },
) {
  const query = useQuery(() => ({
    queryKey: ["profile", props.user.id],
    // Konkord: shared with the hover that came before the click
    queryFn: () => loadProfile(props.user),
  }));
  const close = () => props.onClose?.();
  /** Konkord: the card's colour (free) */
  const tint = () => cardColorProps(cosmeticsOf(props.user.id)?.cardcolor);
  const bannerUrl = () =>
    props.preview &&
    (query.data?.banner?.size ?? Infinity) > ANIMATED_BANNER_MAX_BYTES
      ? undefined
      : directBannerUrl(query.data);

  return (
    <>
      {/* Konkord: the card's profile effect and frame sit over it, outside
          its scrolling */}
      <div
        class={cx(shell, tint().class)}
        style={tint().style}
        data-rainbow={tint()["data-rainbow"]}
      >
        <div
          use:invisibleScrollable={{ class: base() }}
          // Konkord: its own layer (will-change) kept the text under the
          // frame and effect whatever its z-index (see Sections); with a
          // colour, the card's grey gives way to it
          style={{
            "will-change": "auto",
            background: tint().class ? "transparent" : undefined,
          }}
          on:pointerdown={(e) => {
            e.preventDefault();
          }}
        >
          <Body>
            <Profile.Banner
              user={props.user}
              member={props.member}
              bannerUrl={bannerUrl()}
              bannerPreviewUrl={bannerPreviewOf(query.data)}
              onClick={props.preview ? undefined : props.openFull}
              actions={
                props.preview ? undefined : (
                  <Profile.Actions
                    user={props.user}
                    member={props.member}
                    onClose={close}
                  />
                )
              }
            />
            <Sections>
              <Profile.Status user={props.user} plain />
              <Profile.Activity user={props.user} onClose={close} />
              <Profile.Bio
                content={query.data?.content}
                onClick={props.openFull}
                plain
              />
              <Profile.Roles member={props.member} plain />
              <Profile.InCommon user={props.user} member={props.member} />
              <Profile.Badges user={props.user} plain />
              <Show when={props.bot}>
                <Profile.Owner bot={props.bot!} />
              </Show>
            </Sections>
          </Body>
        </div>
        <ProfileEffect effect={cosmeticsOf(props.user.id)?.effect} />
        <ProfileFrame
          frame={cosmeticsOf(props.user.id)?.frame}
          width={CARD_WIDTH}
        />
      </div>
    </>
  );
}

const Body = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    padding: "var(--gap-sm)",
  },
});

const Sections = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-md)",
    padding: "var(--gap-md)",
    // Konkord: the text over the profile effect and frame
    // (coins and hearts hid "Em comum"); the banner and photo stay under them
    position: "relative",
    zIndex: 4,
    // nothing to show, no empty space
    "&:empty": { display: "none" },
  },
});

const shell = css({
  position: "relative",
  borderRadius: "var(--borderRadius-xl)",
});
