import { useQuery } from "@tanstack/solid-query";
import { styled } from "styled-system/jsx";

import { Dialog, DialogProps, Profile } from "@revolt/ui";
import {
  bannerPreviewOf,
  directBannerUrl,
  loadProfile,
} from "@revolt/ui/components/features/profiles/profileCache";

import { useModals } from "..";
import { Modals } from "../types";

export function UserProfileModal(
  props: DialogProps & Modals & { type: "user_profile" },
) {
  const { openModal } = useModals();

  const query = useQuery(() => ({
    queryKey: ["profile", props.user.id],
    queryFn: () => loadProfile(props.user),
  }));

  return (
    <Dialog
      show={props.show}
      onClose={props.onClose}
      minWidth={560}
      padding={8}
    >
      <Grid>
        <Profile.Banner
          width={3}
          user={props.user}
          member={props.member}
          bannerUrl={directBannerUrl(query.data)}
          bannerPreviewUrl={bannerPreviewOf(query.data)}
          onClick={
            query.data?.banner
              ? () =>
                  openModal({ type: "image_viewer", file: query.data!.banner! })
              : undefined
          }
          actions={
            <Profile.Actions
              user={props.user}
              member={props.member}
              onClose={props.onClose}
            />
          }
          onClickAvatar={(e) => {
            e.stopPropagation();

            // Konkord: the picture the card shows (the server avatar first)
            const avatar = props.member?.avatar ?? props.user.avatar;
            if (avatar) {
              openModal({ type: "image_viewer", file: avatar });
            }
          }}
        />

        <Profile.Activity user={props.user} onClose={props.onClose} />
        <Profile.Roles member={props.member} />
        <Profile.Status user={props.user} />
        <Profile.Badges user={props.user} />
        <Profile.Joined user={props.user} member={props.member} />
        <Profile.Mutuals user={props.user} member={props.member} />
        <Profile.Bio content={query.data?.content} full />
      </Grid>
    </Dialog>
  );
}

const Grid = styled("div", {
  base: {
    display: "grid",
    gap: "var(--gap-md)",
    padding: "var(--gap-md)",
    gridTemplateColumns: "repeat(3, 1fr)",
    // Konkord: on a phone one card per row (three small squares broke
    // "Joined" and "Groups" letter by letter and cut the dates)
    _phone: {
      gridTemplateColumns: "minmax(0, 1fr)",
      "& > *": {
        gridColumn: "1 / -1 !important",
        aspectRatio: "auto !important",
      },
    },
  },
});
