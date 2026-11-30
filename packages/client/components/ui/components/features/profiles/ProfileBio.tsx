import { Show } from "solid-js";

import { Trans } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { Markdown } from "@revolt/markdown";

import { Ripple, Text, typography } from "../../design";

import { ProfileCard } from "./ProfileCard";
import { clamped, section, sectionTitle } from "./sections";

interface Props {
  full?: boolean;
  /** Konkord: a few lines without a box, on the small card */
  plain?: boolean;
  content?: string;
  onClick?: () => void;
}

/**
 * Profile biography
 */
export function ProfileBio(props: Props) {
  return (
    <Show when={props.content}>
      <Show when={props.plain}>
        <div
          class={section}
          data-profile-about
          onClick={() => props.onClick?.()}
        >
          <span class={sectionTitle}>Sobre mim</span>
          <div class={clamped}>
            <Bio>
              <Markdown content={props.content} />
            </Bio>
          </div>
        </div>
      </Show>
      <Show when={!props.plain}>
        <ProfileCard
          onClick={props.onClick}
          isLink={typeof props.onClick !== "undefined"}
          width={props.full ? 3 : 2}
          constraint={props.full ? undefined : "half"}
        >
          <Show when={props.onClick}>
            <Ripple />
          </Show>

          <Text class="title" size="large">
            <Trans>Bio</Trans>
          </Text>

          <Bio>
            <Markdown content={props.content} />
          </Bio>
        </ProfileCard>
      </Show>
    </Show>
  );
}

const Bio = styled("span", {
  base: {
    ...typography.raw({ class: "_messages" }),
    userSelect: "text",
  },
});
