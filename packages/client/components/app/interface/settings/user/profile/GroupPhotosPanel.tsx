import { For, Show, createSignal, onCleanup } from "solid-js";

import { css } from "styled-system/css";

import type { Server } from "@stoat/lib";

import { useClient } from "@revolt/client";
import { useInstance } from "@revolt/instance";
import { useModals } from "@revolt/modal";
import {
  keepOriginal,
  originalKey,
} from "@revolt/modal/modals/decorate/pictures";
import { Avatar, Button, CategoryButton, Symbol, Text } from "@revolt/ui";
import { isBroken } from "@revolt/ui/components/utils/brokenPictures";

import { splitByOwnPhoto } from "./groupPhotos";

/** Asking about every group at once */
const ALL = "all";

/**
 * Konkord: the profile in each group (Server Identities). Stoat keeps them
 * (its file server, not ours): one photo for the account, the general one,
 * shown everywhere and in any group joined later, and optionally another
 * per group, shown there instead (the call, the member list, the profile
 * card). A photo changed in one place and the old one kept
 * showing in a group, with no hint why.
 *
 * Groups with a photo of their own are always in sight, each with its photo
 * and the two ways to make them one: use the general photo there, or make
 * that group's photo the general one. The other groups are in a closed list,
 * to give one of them a photo of its own (a click opens its name and photo).
 */
export function GroupPhotos() {
  const client = useClient();
  const instance = useInstance();
  const { openModal } = useModals();
  /** The action ("<group>:<what>" or ALL) waiting for a second click */
  const [asking, setAsking] = createSignal<string>();
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal<string>();
  let forget: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(forget));

  const groups = () =>
    splitByOwnPhoto(client().servers.filter((group) => !!group.member));

  /** First click asks, the second one (within a few seconds) does it */
  function ask(key: string, action: () => Promise<unknown>, error: string) {
    clearTimeout(forget);
    if (asking() !== key) {
      setAsking(key);
      forget = setTimeout(() => setAsking(undefined), 6000);
      return;
    }
    setAsking(undefined);
    setBusy(true);
    setFailed(undefined);
    void action()
      .catch(() => setFailed(error))
      .finally(() => setBusy(false));
  }

  /** The group shows the general photo again */
  const useGeneral = (group: Server) =>
    group.member!.edit({ remove: ["Avatar"] });

  const everywhere = async () => {
    const results = await Promise.allSettled(groups().own.map(useGeneral));
    if (results.some((result) => result.status === "rejected"))
      throw new Error("some groups kept their photo");
  };

  /**
   * The group's photo becomes the general one (a copy: a file on Stoat's
   * server belongs to one place), and the group then follows it
   */
  const makeGeneral = async (group: Server) => {
    const photo = group.member!.avatar!;
    const response = await fetch(photo.originalUrl);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    const file = new File([blob], photo.filename || "foto", {
      type: photo.contentType || blob.type,
    });
    const user = client().user!;
    const id = await client().uploadFile("avatars", file, instance.mediaUrl);
    await user.edit({ avatar: id });
    // (the photo kept for the frames was the old general one's)
    keepOriginal(originalKey(user.id, "avatar"), file, id).catch(() => {});
    await useGeneral(group);
  };

  const summary = () =>
    groups().others.length === 1
      ? "1 grupo usa a geral"
      : `${groups().others.length} grupos usam a geral`;

  return (
    <Show when={groups().own.length + groups().others.length}>
      <Show when={groups().own.length}>
        <div class={box} data-group-photos>
          <div class={head}>
            <span>
              {groups().own.length === 1
                ? "Este grupo usa outra foto, no lugar da geral:"
                : `${groups().own.length} grupos usam outra foto, no lugar da geral:`}
            </span>
            <Show when={groups().own.length > 1}>
              <Button
                size="sm"
                variant="text"
                isDisabled={busy()}
                onPress={() =>
                  ask(
                    ALL,
                    everywhere,
                    "Algum grupo não deixou trocar a foto. Tente de novo.",
                  )
                }
              >
                {asking() === ALL
                  ? "Confirmar: a geral em todos"
                  : "Usar a geral em todos"}
              </Button>
            </Show>
          </div>
          <For each={groups().own}>
            {(group) => {
              const photo = () => group.member?.avatar?.createFileURL(true);
              const broken = () => isBroken(photo());
              return (
                <div class={row} data-group-photo={group.id}>
                  <Avatar
                    src={broken() ? undefined : photo()}
                    size={40}
                    fallback="?"
                  />
                  <div class={label}>
                    <span class={name} title={group.name}>
                      {group.name}
                    </span>
                    <span class={hint}>
                      {broken()
                        ? "Esta foto está com defeito no servidor"
                        : "Foto só deste grupo"}
                    </span>
                  </div>
                  <div class={actions}>
                    <Button
                      size="sm"
                      variant="tonal"
                      isDisabled={busy()}
                      onPress={() =>
                        ask(
                          `${group.id}:general`,
                          () => useGeneral(group),
                          `Não deu para trocar a foto em ${group.name}: o grupo pode não deixar. Tente de novo.`,
                        )
                      }
                    >
                      {asking() === `${group.id}:general`
                        ? "Confirmar"
                        : "Usar a geral aqui"}
                    </Button>
                    <Show when={!broken()}>
                      <Button
                        size="sm"
                        variant="text"
                        isDisabled={busy()}
                        onPress={() =>
                          ask(
                            `${group.id}:make`,
                            () => makeGeneral(group),
                            "Não deu para usar esta foto como a geral. Tente de novo.",
                          )
                        }
                      >
                        {asking() === `${group.id}:make`
                          ? "Confirmar: virar a geral"
                          : "Usar como a geral"}
                      </Button>
                    </Show>
                  </div>
                </div>
              );
            }}
          </For>
          <span class={hint}>
            A geral aparece em todo lugar e nos grupos em que você entrar
            depois.
          </span>
        </div>
      </Show>
      <Show when={failed()}>
        <Text class="label">{failed()}</Text>
      </Show>
      <Show when={groups().others.length}>
        <CategoryButton.Group>
          <CategoryButton.Collapse
            icon={<Symbol size={22}>groups</Symbol>}
            title="Foto só para um grupo"
            description={summary()}
            scrollable
          >
            <For each={groups().others}>
              {(group) => (
                <CategoryButton
                  icon={
                    <Avatar
                      src={group.animatedIconURL}
                      size={24}
                      fallback={group.name}
                    />
                  }
                  description="Usa a foto geral"
                  action="chevron"
                  onClick={() =>
                    openModal({
                      type: "server_identity",
                      member: group.member!,
                    })
                  }
                >
                  {group.name}
                </CategoryButton>
              )}
            </For>
          </CategoryButton.Collapse>
        </CategoryButton.Group>
      </Show>
    </Show>
  );
}

const box = css({
  display: "flex",
  flexDirection: "column",
  gap: "var(--gap-md)",
  padding: "var(--gap-md)",
  borderRadius: "var(--borderRadius-xl)",
  background: "var(--md-sys-color-surface-container)",
});

const head = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "var(--gap-sm)",
  fontSize: "13px",
  fontWeight: 600,
});

const row = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "var(--gap-md)",
});

const label = css({
  display: "flex",
  flexDirection: "column",
  flex: "1 1 120px",
  minWidth: 0,
});

const name = css({
  fontSize: "14px",
  fontWeight: 600,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

const hint = css({
  fontSize: "12px",
  color: "var(--md-sys-color-on-surface-variant)",
});

const actions = css({
  display: "flex",
  flexWrap: "wrap",
  gap: "var(--gap-sm)",
});
