import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import { css, cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import {
  BUILTIN_SOUNDS,
  MAX_SOUND_FILE_BYTES,
  MAX_SOUND_SECONDS,
  SOUNDBOARD_COOLDOWN_MS,
  SoundboardSound,
  soundboard,
} from "@revolt/rtc/soundboard";
import { useState } from "@revolt/state";
import { Symbol } from "@revolt/ui/components/utils/Symbol";
import { scrollableStyles } from "@revolt/ui/directives";

/**
 * Konkord: how long an audio file plays, or undefined if it can't be read
 */
function audioSeconds(file: File) {
  return new Promise<number | undefined>((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const done = (seconds?: number) => {
      URL.revokeObjectURL(url);
      resolve(seconds);
    };
    audio.addEventListener("loadedmetadata", () => done(audio.duration), {
      once: true,
    });
    audio.addEventListener("error", () => done(), { once: true });
    audio.preload = "metadata";
    audio.src = url;
  });
}

function base64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/**
 * Konkord: the soundboard tray over the call controls: Konkord's sounds, ours
 * (with adding / deleting) and the ones each person in the call saved. Click
 * plays for everyone, right click only for you.
 */
export function SoundboardTray() {
  const client = useClient();
  const state = useState();
  const [cooling, setCooling] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string>();
  let panel: HTMLDivElement | undefined;
  let fileInput: HTMLInputElement | undefined;
  let coolTimer: ReturnType<typeof setTimeout> | undefined;

  const me = () => client()?.user?.id ?? "";
  const nameOf = (id: string) => {
    const user = client()?.users.get(id);
    return user?.displayName ?? user?.username ?? "alguém";
  };
  const others = () =>
    Object.entries(soundboard.saved()).filter(
      ([id, list]) => id !== me() && list.length,
    );
  const mine = () => soundboard.saved()[me()] ?? [];

  async function send(sound: SoundboardSound) {
    if (!(await soundboard.send(sound))) return;
    setCooling(true);
    clearTimeout(coolTimer);
    coolTimer = setTimeout(() => setCooling(false), SOUNDBOARD_COOLDOWN_MS);
  }

  async function add(file: File) {
    setError();
    if (file.size > MAX_SOUND_FILE_BYTES) {
      setError("Arquivo grande demais (até 300 KB).");
      return;
    }
    const seconds = await audioSeconds(file);
    if (seconds === undefined) {
      setError("Não consegui ler esse áudio (use ogg, mp3, wav ou m4a).");
      return;
    }
    if (seconds > MAX_SOUND_SECONDS + 0.5) {
      setError(`Som longo demais (até ${MAX_SOUND_SECONDS} segundos).`);
      return;
    }
    const name =
      file.name
        .replace(/\.[^.]+$/, "")
        .slice(0, 32)
        .trim() || "Som";
    setBusy(true);
    try {
      await soundboard.add(name, await base64(file));
    } catch (err) {
      setError(
        String(err).includes("too-many")
          ? "Você já tem o máximo de sons (12). Apague um para salvar outro."
          : "Não deu para salvar o som. Tente de novo.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setError();
    try {
      await soundboard.remove(id);
    } catch {
      setError("Não deu para apagar o som. Tente de novo.");
    }
  }

  // Esc and a click outside close the tray (the toggle button handles itself)
  onMount(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") soundboard.setOpen(false);
    };
    const onDown = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (
        panel &&
        target &&
        !panel.contains(target) &&
        !target.closest("[data-soundboard-toggle]")
      )
        soundboard.setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    onCleanup(() => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
      clearTimeout(coolTimer);
    });
  });

  return (
    <Panel ref={panel} class={scrollableStyles()}>
      <Header>
        <Symbol size={20}>music_note</Symbol>
        <span>Sons</span>
        <Hint>clique: todos ouvem · botão direito: só você</Hint>
        <button
          class={iconOnly}
          aria-label="Fechar"
          onClick={() => soundboard.setOpen(false)}
          use:floating={{
            tooltip: { placement: "top", content: "Fechar (Esc)" },
          }}
        >
          <Symbol size={18}>close</Symbol>
        </button>
      </Header>

      <Show when={!state.sounds.enabled("soundboard")}>
        <Notice>
          Você silenciou os sons dos outros.{" "}
          <LinkButton onClick={() => state.sounds.toggle("soundboard")}>
            Ouvir de novo
          </LinkButton>
        </Notice>
      </Show>

      <Section>Konkordh</Section>
      <Grid>
        <For each={BUILTIN_SOUNDS}>
          {(sound) => (
            <button
              class={pad({ cooling: cooling() })}
              onClick={() => void send({ kind: "builtin", id: sound.id })}
              onContextMenu={(event) => {
                event.preventDefault();
                soundboard.preview({ kind: "builtin", id: sound.id });
              }}
              use:floating={{
                tooltip: { placement: "top", content: sound.name },
              }}
            >
              <Symbol size={20}>{sound.icon}</Symbol>
              <PadName>{sound.name}</PadName>
            </button>
          )}
        </For>
      </Grid>

      <Section>Meus sons</Section>
      <Grid>
        <For each={mine()}>
          {(sound) => (
            <PadHolder>
              <button
                class={pad({ cooling: cooling() })}
                onClick={() =>
                  void send({ kind: "saved", owner: me(), id: sound.id })
                }
                onContextMenu={(event) => {
                  event.preventDefault();
                  soundboard.preview({
                    kind: "saved",
                    owner: me(),
                    id: sound.id,
                  });
                }}
                use:floating={{
                  tooltip: { placement: "top", content: sound.name },
                }}
              >
                <Symbol size={20}>graphic_eq</Symbol>
                <PadName>{sound.name}</PadName>
              </button>
              <button
                class={deleteSound}
                aria-label={`Apagar ${sound.name}`}
                onClick={() => void remove(sound.id)}
                use:floating={{
                  tooltip: { placement: "top", content: "Apagar" },
                }}
              >
                <Symbol size={14}>close</Symbol>
              </button>
            </PadHolder>
          )}
        </For>
        <button
          class={pad({ add: true })}
          disabled={busy()}
          onClick={() => fileInput?.click()}
          use:floating={{
            tooltip: {
              placement: "top",
              content: `Salvar um som seu (até ${MAX_SOUND_SECONDS} s, 300 KB): todos na chamada poderão tocar`,
            },
          }}
        >
          <Symbol size={20}>{busy() ? "hourglass_top" : "add"}</Symbol>
          <PadName>{busy() ? "Salvando…" : "Adicionar"}</PadName>
        </button>
      </Grid>
      <input
        ref={fileInput}
        type="file"
        accept="audio/*,.ogg,.mp3,.wav,.m4a,.webm"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void add(file);
        }}
      />
      <Show when={error()}>
        <ErrorText>{error()}</ErrorText>
      </Show>

      <For each={others()}>
        {([owner, list]) => (
          <>
            <Section>Sons de {nameOf(owner)}</Section>
            <Grid>
              <For each={list}>
                {(sound) => (
                  <button
                    class={pad({ cooling: cooling() })}
                    onClick={() =>
                      void send({ kind: "saved", owner, id: sound.id })
                    }
                    onContextMenu={(event) => {
                      event.preventDefault();
                      soundboard.preview({
                        kind: "saved",
                        owner,
                        id: sound.id,
                      });
                    }}
                    use:floating={{
                      tooltip: { placement: "top", content: sound.name },
                    }}
                  >
                    <Symbol size={20}>graphic_eq</Symbol>
                    <PadName>{sound.name}</PadName>
                  </button>
                )}
              </For>
            </Grid>
          </>
        )}
      </For>
    </Panel>
  );
}

const Panel = styled("div", {
  base: {
    position: "absolute",
    bottom: "calc(100% + var(--gap-md))",
    right: "var(--gap-md)",
    zIndex: 10,
    width: "420px",
    maxWidth: "calc(100vw - 32px)",
    maxHeight: "min(420px, 60vh)",
    overflowY: "auto",

    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-sm)",
    padding: "var(--gap-md) var(--gap-lg) var(--gap-lg)",

    borderRadius: "var(--borderRadius-lg)",
    background: "var(--md-sys-color-surface-container-high)",
    color: "var(--md-sys-color-on-surface)",
    boxShadow: "0 8px 24px rgba(0, 0, 0, 0.35)",
  },
});

const Header = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-sm)",
    fontWeight: 600,
  },
});

const Hint = styled("span", {
  base: {
    flexGrow: 1,
    minWidth: 0,
    fontSize: "11px",
    fontWeight: 400,
    color: "var(--md-sys-color-outline)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
});

const iconOnly = css({
  display: "grid",
  placeItems: "center",
  width: "28px",
  height: "28px",
  borderRadius: "50%",
  border: "none",
  background: "transparent",
  color: "inherit",
  cursor: "pointer",
  transition: "background-color .15s ease-out",
  "&:hover": {
    background:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 10%, transparent)",
  },
});

const Section = styled("div", {
  base: {
    marginTop: "var(--gap-sm)",
    fontSize: "12px",
    fontWeight: 600,
    color: "var(--md-sys-color-outline)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
});

const Grid = styled("div", {
  base: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(88px, 1fr))",
    gap: "6px",
  },
});

const PadHolder = styled("div", {
  base: {
    position: "relative",
    display: "flex",
    "& > button:first-child": { flexGrow: 1 },
    "&:hover > button:last-child": { opacity: 1 },
  },
});

const pad = cva({
  base: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "2px",
    minWidth: 0,
    height: "56px",
    padding: "4px 6px",
    borderRadius: "10px",
    border: "none",
    background: "var(--md-sys-color-surface-container-highest)",
    color: "var(--md-sys-color-on-surface)",
    cursor: "pointer",
    transition:
      "background-color .15s ease-out, opacity .15s ease-out, transform .1s ease-out",
    "&:hover": {
      background:
        "color-mix(in srgb, var(--md-sys-color-primary) 22%, var(--md-sys-color-surface-container-highest))",
    },
    "&:active": { transform: "scale(0.96)" },
    "&:focus-visible": {
      outline: "2px solid var(--md-sys-color-primary)",
      outlineOffset: "1px",
    },
  },
  variants: {
    cooling: {
      true: { opacity: 0.5, cursor: "wait" },
    },
    add: {
      true: {
        background: "transparent",
        border: "1px dashed var(--md-sys-color-outline-variant)",
        color: "var(--md-sys-color-outline)",
      },
    },
  },
});

const PadName = styled("span", {
  base: {
    maxWidth: "100%",
    fontSize: "11px",
    lineHeight: "14px",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
});

const deleteSound = css({
  position: "absolute",
  top: "-4px",
  right: "-4px",
  display: "grid",
  placeItems: "center",
  width: "18px",
  height: "18px",
  borderRadius: "50%",
  border: "none",
  background: "var(--md-sys-color-error)",
  color: "var(--md-sys-color-on-error)",
  cursor: "pointer",
  opacity: 0,
  transition: "opacity .15s ease-out",
  "&:focus-visible": { opacity: 1 },
});

const Notice = styled("div", {
  base: {
    fontSize: "12px",
    color: "var(--md-sys-color-outline)",
  },
});

const LinkButton = styled("button", {
  base: {
    border: "none",
    background: "transparent",
    padding: 0,
    color: "var(--md-sys-color-primary)",
    cursor: "pointer",
    font: "inherit",
    textDecoration: "underline",
  },
});

const ErrorText = styled("div", {
  base: {
    fontSize: "12px",
    color: "var(--md-sys-color-error)",
  },
});
