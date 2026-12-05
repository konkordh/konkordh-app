import { For, Show, createMemo } from "solid-js";

import { Trans } from "@lingui/solid/macro";
import { ServerMember } from "@stoat/lib";
import { css } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { isHiddenRole } from "@revolt/common/hiddenRoles";
import { useModals } from "@revolt/modal";

import { Ripple, Text, typography } from "../../design";
import { Row } from "../../layout";

import { ProfileCard } from "./ProfileCard";
import { section, sectionTitle } from "./sections";

/** Konkord: how many tags before "+ N" */
const MOST_TAGS = 8;

export function ProfileRoles(props: {
  member?: ServerMember;
  /** Konkord: coloured tags without a box, on the small card */
  plain?: boolean;
}) {
  const { openModal } = useModals();

  const visibleRoles = createMemo(() =>
    props.member
      ? props.member.orderedRoles.filter(
          (r) =>
            !isHiddenRole(r.id) &&
            (props.member?.server ? props.member.server.roles.has(r.id) : true),
        )
      : [],
  );

  function openRoles() {
    openModal({ type: "user_profile_roles", member: props.member! });
  }

  const tags = () => visibleRoles().toReversed();

  return (
    <Show when={visibleRoles().length}>
      <Show when={props.plain}>
        <div class={section} data-profile-roles>
          <span class={sectionTitle}>Cargos</span>
          <div class={tagList}>
            <For each={tags().slice(0, MOST_TAGS)}>
              {(role) => {
                const colour = () =>
                  role.colour ?? "var(--md-sys-color-outline-variant)";
                return (
                  <button
                    type="button"
                    class={tag}
                    onClick={openRoles}
                    style={{
                      background: `color-mix(in srgb, ${
                        /gradient/.test(colour()) ? "#888" : colour()
                      } 22%, transparent)`,
                    }}
                  >
                    <span class={tagDot} style={{ background: colour() }} />
                    {role.name}
                  </button>
                );
              }}
            </For>
            <Show when={tags().length > MOST_TAGS}>
              <button type="button" class={tag} onClick={openRoles}>
                + {tags().length - MOST_TAGS}
              </button>
            </Show>
          </div>
        </div>
      </Show>
      <Show when={!props.plain}>
        <ProfileCard isLink onClick={openRoles}>
          <Ripple />

          <Text class="title" size="large">
            <Trans>Roles</Trans>
          </Text>
          <div use:invisibleScrollable>
            <For each={visibleRoles().toReversed()}>
              {(role) => (
                <Row align>
                  <Role>{role.name}</Role>
                  <RoleIcon
                    style={{
                      background:
                        role.colour ?? "var(--md-sys-color-outline-variant)",
                    }}
                  />
                </Row>
              )}
            </For>
          </div>
        </ProfileCard>
      </Show>
    </Show>
  );
}

const tagList = css({
  display: "flex",
  flexWrap: "wrap",
  gap: "4px",
});

const tag = css({
  display: "inline-flex",
  alignItems: "center",
  gap: "5px",
  maxWidth: "100%",
  padding: "2px 8px",
  border: "none",
  borderRadius: "var(--borderRadius-full)",
  fontSize: "12px",
  fontWeight: 600,
  color: "inherit",
  background: "var(--md-sys-color-surface-container)",
  cursor: "pointer",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  transition: "filter .15s ease-out",
  "&:hover": { filter: "brightness(1.25)" },
});

const tagDot = css({
  width: "8px",
  height: "8px",
  flexShrink: 0,
  borderRadius: "50%",
});

const Role = styled("span", {
  base: {
    flexGrow: 1,
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    ...typography.raw({ class: "label" }),
  },
});

const RoleIcon = styled("div", {
  base: {
    width: "8px",
    height: "8px",
    aspectRatio: "1/1",
    borderRadius: "100%",
  },
});
