import { Show } from "solid-js";

import { Trans } from "@lingui/solid/macro";
import { Server } from "@stoat/lib";
import { useMutation } from "@tanstack/solid-query";
import { styled } from "styled-system/jsx";

import { useModals } from "@revolt/modal";
import {
  Avatar,
  Button,
  CategoryButton,
  Column,
  Draggable,
  Row,
  Symbol,
  Text,
} from "@revolt/ui";
import { createDragHandle } from "@revolt/ui/components/utils/Draggable";

import { css } from "styled-system/css";
import { useSettingsNavigation } from "../../Settings";

/**
 * Menu to see all roles
 */
export function ServerRoleOverview(props: { context: Server }) {
  const { navigate } = useSettingsNavigation();
  const { openModal, showError } = useModals();

  const change = useMutation(() => ({
    mutationFn: (order: string[]) => props.context.setRoleOrdering(order),
    onError: showError,
  }));

  function createRole() {
    openModal({
      type: "create_role",
      server: props.context,
      callback(roleId) {
        navigate(`roles/${roleId}`);
      },
    });
  }

  return (
    <Column gap="lg">
      {/* Konkord: a named button at the top, like the invites' */}
      <Button group="standard" onPress={createRole}>
        <Trans>Create Role</Trans>
      </Button>
      <Column gap="sm">
        <Text class="label">
          <Trans>Server Roles</Trans>
          <Show when={change.isPending}>
            {" "}
            <Trans>(changes are being saved…)</Trans>
          </Show>
        </Text>
        <div class={css({ marginTop: "var(--gap-sm)" })}>
          <Draggable
            dragHandles
            items={props.context.orderedRoles}
            onChange={change.mutate}
          >
            {(entry) => (
              <ItemContainer>
                <Symbol
                  {...createDragHandle(
                    entry.dragDisabled,
                    entry.setDragDisabled,
                  )}
                >
                  drag_indicator
                </Symbol>

                <CategoryButton
                  icon={
                    <RoleIcon
                      style={{
                        background: entry.item.colour || "transparent",
                        border: entry.item.colour
                          ? undefined
                          : "2px dashed var(--md-sys-color-on-surface-variant)",
                      }}
                    />
                  }
                  iconBackground={!!entry.item.colour}
                  action="chevron"
                  onClick={() => navigate(`roles/${entry.item.id}`)}
                >
                  <Row>
                    {entry.item.name}{" "}
                    <Show when={entry.item.icon}>
                      <Avatar
                        shape="rounded-square"
                        src={entry.item.icon!.previewUrl}
                        size={24}
                      />
                    </Show>
                  </Row>
                </CategoryButton>
              </ItemContainer>
            )}
          </Draggable>
          <ItemContainer>
            <DragHandleSpacer />
            <CategoryButton
              icon={<Symbol size={20}>public</Symbol>}
              action="chevron"
              description={
                <Trans>Permissions available without any role</Trans>
              }
              onClick={() => navigate("roles/default")}
            >
              <Trans>Everyone</Trans>
            </CategoryButton>
          </ItemContainer>
        </div>
      </Column>
    </Column>
  );
}

const RoleIcon = styled("div", {
  base: {
    width: "100%",
    height: "100%",
    aspectRatio: "1/1",
    borderRadius: "100%",
  },
});

const ItemContainer = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-md)",
    paddingBottom: "var(--gap-md)",

    // grow the button to full width
    "& > :nth-child(2)": {
      flexGrow: 1,
    },
  },
});

const DragHandleSpacer = styled("div", {
  base: {
    width: "24px",
    flexShrink: 0,
  },
});
