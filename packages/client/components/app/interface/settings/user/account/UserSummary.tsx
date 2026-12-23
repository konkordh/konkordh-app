import { Show } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { User } from "@stoat/lib";
import { styled } from "styled-system/jsx";

import { useTime } from "@revolt/i18n";
import { Avatar, CategoryButton, IconButton, Symbol } from "@revolt/ui";

export function UserSummary(props: {
  user: User;
  showBadges?: boolean;
  bannerUrl?: string;
  onEdit?: () => void;
}) {
  const dayjs = useTime();
  const { t } = useLingui();
  const bannerStyle = () =>
    props.bannerUrl
      ? {
          "background-image": `linear-gradient(color-mix(in srgb, var(--md-sys-color-surface-container-low) 70%, transparent), color-mix(in srgb, var(--md-sys-color-surface-container-high) 70%, transparent)), url("${props.bannerUrl}")`,
          color: "var(--md-sys-color-on-surface)",
        }
      : {
          background: `var(--md-sys-color-primary-container)`,
          color: "var(--md-sys-color-on-primary-container)",
        };

  return (
    <CategoryButton.Group>
      <AccountBox style={bannerStyle()}>
        <ProfileDetails>
          <Avatar src={props.user.animatedAvatarURL} size={58} />
          <Username>
            <span>{props.user.displayName}</span>
            <span>
              {props.user.username}#{props.user.discriminator}
            </span>
          </Username>
          {/* Konkord: the edit button with the account's age right under it */}
          <Actions>
            <Show when={props.onEdit}>
              <IconButton
                variant="filled"
                shape="square"
                aria-label={t`Profile`}
                onPress={props.onEdit}
              >
                <Symbol>edit</Symbol>
              </IconButton>
            </Show>
            <Show when={props.showBadges}>
              <ProfileBadges>
                <span
                  use:floating={{
                    tooltip: {
                      placement: "left",
                      content: dayjs(props.user.createdAt).format(
                        "[Conta criada em] D [de] MMMM [de] YYYY [às] HH:mm",
                      ),
                    },
                  }}
                >
                  <Symbol size={14} fill>
                    cake
                  </Symbol>
                </span>
              </ProfileBadges>
            </Show>
          </Actions>
        </ProfileDetails>
      </AccountBox>
    </CategoryButton.Group>
  );
}

const AccountBox = styled("div", {
  base: {
    display: "flex",
    padding: "var(--gap-lg)",
    flexDirection: "column",

    backgroundSize: "cover",
    backgroundPosition: "center",
  },
});

const ProfileDetails = styled("div", {
  base: {
    display: "flex",
    gap: "var(--gap-lg)",
    alignItems: "center",
  },
});

const Username = styled("div", {
  base: {
    flexGrow: 1,

    display: "flex",
    flexDirection: "column",

    // Display Name
    "& :nth-child(1)": {
      fontSize: "18px",
      fontWeight: 600,
    },

    // Username#Discrim
    "& :nth-child(2)": {
      fontSize: "14px",
      fontWeight: 400,
    },
  },
});

const Actions = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "var(--gap-sm)",
  },
});

const ProfileBadges = styled("div", {
  base: {
    display: "flex",
    gap: "var(--gap-sm)",
    width: "fit-content",
    padding: "var(--gap-md)",
    borderRadius: "var(--borderRadius-md)",

    color: "var(--md-sys-color-on-secondary)",
    background: "var(--md-sys-color-secondary)",
  },
});
