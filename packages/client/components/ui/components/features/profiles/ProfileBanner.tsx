import { type JSX, Show, createSignal } from "solid-js";

import { ServerMember, User } from "@stoat/lib";
import { css } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useLingui } from "@lingui/solid/macro";
import { cosmeticsOf } from "@revolt/rtc/cosmetics";
import { OverflowingText, Tooltip } from "@revolt/ui";
import { Avatar, Ripple, UserStatus, typography } from "../../design";
import { Row } from "../../layout";
import { firstWorking } from "../../utils/brokenPictures";
import { StyledName } from "./NameStyle";
import { ProfileHint } from "./ProfileHint";
import { VipBadge } from "./VipBadge";

export function ProfileBanner(props: {
  user: User;
  member?: ServerMember;
  bannerUrl?: string;
  /** Konkord: painted under the banner while the (heavier) animated one loads */
  bannerPreviewUrl?: string;
  /** Konkord: the buttons, beside the photo */
  actions?: JSX.Element;
  onClick?: (e: MouseEvent) => void;
  onClickAvatar?: (e: MouseEvent) => void;
  width?: 2 | 3;
  /** Konkord: the photo moves in light mode too (the card of the mouse) */
  playing?: boolean;
}) {
  const { t } = useLingui();

  const [isCopied, setIsCopied] = createSignal(false);

  function copyUsername() {
    navigator.clipboard.writeText(
      `${props.user.username}#${props.user.discriminator}`,
    );
  }

  function onUsernameClick(e: MouseEvent) {
    e.stopPropagation();
    copyUsername();
    setIsCopied(true);

    setTimeout(() => {
      setIsCopied(false);
    }, 2000);
  }

  const pronouns = () => props.member?.pronouns ?? props.user.pronouns;

  return (
    <Hero width={props.width}>
      <Banner
        style={
          props.bannerUrl || props.bannerPreviewUrl
            ? {
                // Konkord: the small preview shows under the banner while it
                // loads; no banner yet, no request for a picture "undefined"
                "background-image": [props.bannerUrl, props.bannerPreviewUrl]
                  .filter(Boolean)
                  .map((url) => `url('${url}')`)
                  .join(", "),
              }
            : undefined
        }
        isLink={typeof props.onClick !== "undefined"}
        onClick={props.onClick}
      >
        <Show when={typeof props.onClick !== "undefined"}>
          <Ripple />
        </Show>
      </Banner>

      <Under>
        <AvatarRing>
          <Avatar
            // Konkord: inside a server the member's server avatar, like the
            // member list and messages show (it falls back to the user's own,
            // also when the file server can't give the group's)
            src={firstWorking(
              props.member?.animatedAvatarURL,
              props.user.animatedAvatarURL,
            )}
            size={88}
            holepunch="bottom-right"
            onClick={props.onClickAvatar}
            interactive={props.user.avatar && !!props.onClickAvatar}
            overlay={<UserStatus.Graphic status={props.user.presence} />}
            // Konkord: the decoration around the photo, playing (open profile)
            decoration={cosmeticsOf(props.user.id)?.decoration}
            animateDecoration
            playing={props.playing}
          />
        </AvatarRing>
        {props.actions}
      </Under>

      <UserDetails>
        <span class={bigName}>
          <StyledName
            style={cosmeticsOf(props.user.id)?.namestyle?.style}
            name={props.member?.displayName ?? props.user.displayName}
            fallback={props.member?.displayName ?? props.user.displayName}
          />
          <VipBadge userId={props.user.id} size={20} />
        </span>
        <Row>
          <UsernameContainer>
            <Tooltip
              content={isCopied() ? t`Copied!` : t`Click to copy username`}
              placement="top"
            >
              <Username onClick={onUsernameClick}>
                {props.user.username}
                <LowEmphasis>#{props.user.discriminator}</LowEmphasis>
              </Username>
            </Tooltip>
          </UsernameContainer>
          <Pronouns>
            <OverflowingText>
              <LowEmphasis>{pronouns() ?? ""}</LowEmphasis>
            </OverflowingText>
          </Pronouns>
        </Row>
        <Show when={props.actions}>
          <ProfileHint user={props.user} />
        </Show>
      </UserDetails>
    </Hero>
  );
}

const Hero = styled("div", {
  base: {
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
  },
  variants: {
    width: {
      3: {
        gridColumn: "1 / 4",
      },
      2: {
        gridColumn: "1 / 3",
      },
    },
  },
});

const Banner = styled("div", {
  base: {
    // for <Ripple />:
    position: "relative",
    overflow: "hidden",
    userSelect: "none",
    height: "116px",
    backgroundColor: "var(--md-sys-color-primary-container)",
    backgroundSize: "cover",
    backgroundPosition: "center",
    borderRadius: "var(--borderRadius-lg)",
  },
  variants: {
    isLink: {
      true: {
        cursor: "pointer",
      },
    },
  },
});

/** The photo over the banner's edge, the buttons beside it */
const Under = styled("div", {
  base: {
    display: "flex",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: "var(--gap-md)",
    minHeight: "48px",
    padding: "0 var(--gap-md)",
    position: "relative",
    // Konkord: over the profile effect and frame (z 2 and 3,
    // ProfileCosmetics.tsx), like the text below (UserCard's Sections)
    zIndex: 4,
    // Konkord: on a phone the buttons go below the name, the whole width for
    // them (beside the photo they were cut to "Add...", the hint squeezed)
    _phone: { display: "contents" },
  },
});

const AvatarRing = styled("div", {
  base: {
    position: "relative",
    // Konkord: over the profile effect and frame (z 2 and 3,
    // ProfileCosmetics.tsx), like the text below (UserCard's Sections)
    zIndex: 4,
    flexShrink: 0,
    display: "flex",
    marginTop: "-48px",
    padding: "4px",
    borderRadius: "50%",
    // Konkord: on a coloured card, the card's colour (ProfileCosmetics.tsx)
    background:
      "var(--konkord-ring, var(--md-sys-color-surface-container-high))",
    _phone: { alignSelf: "flex-start", marginLeft: "var(--gap-md)" },
  },
});

const bigName = css({
  fontSize: "20px",
  lineHeight: "1.25",
  fontWeight: 700,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

const UserDetails = styled("div", {
  base: {
    ...typography.raw(),

    minWidth: 0,
    display: "flex",
    lineHeight: "1.25",
    gap: "2px",
    flexDirection: "column",
    padding: "var(--gap-sm) var(--gap-md) 0",
    position: "relative",
    // Konkord: over the profile effect and frame (z 2 and 3,
    // ProfileCosmetics.tsx), like the text below (UserCard's Sections)
    zIndex: 4,
    // Konkord: above the buttons on a phone (see Under)
    _phone: { order: 1 },
  },
});

const UsernameContainer = styled("div", {
  base: {
    flexShrink: 0,
  },
});

const Username = styled("span", {
  base: {
    _hover: {
      textDecoration: "underline",
    },
  },
});

const LowEmphasis = styled("span", {
  base: {
    fontWeight: 200,
  },
});

const Pronouns = styled("div", {
  base: {
    ...typography.raw(),
    minWidth: 0,
    flexGrow: 1,
    lineHeight: "1rem",
    gap: "var(--gap-xs)",
    textAlign: "right",
  },
});
