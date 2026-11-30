import { For } from "solid-js";
import { cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useSound } from "@revolt/client";
import { useState } from "@revolt/state";
import type { TypeSounds } from "@revolt/state/stores/Sounds";
import { Column, Slider, Text } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

/**
 * Konkord: sounds a call plays, each can be turned off
 */
const CALL_SOUNDS: { id: keyof TypeSounds; name: string; icon: string }[] = [
  { id: "userJoinVoice", name: "Alguém entrou na chamada", icon: "login" },
  { id: "userLeaveVoice", name: "Alguém saiu da chamada", icon: "logout" },
  { id: "userMoved", name: "Você trocou de chamada", icon: "swap_horiz" },
  { id: "mute", name: "Microfone desligado", icon: "mic_off" },
  { id: "unmute", name: "Microfone ligado", icon: "mic" },
  { id: "deafen", name: "Áudio desligado", icon: "headset_off" },
  { id: "undeafen", name: "Áudio ligado", icon: "headphones" },
  { id: "streamStart", name: "Transmissão começou", icon: "screen_share" },
  { id: "streamEnd", name: "Transmissão terminou", icon: "stop_screen_share" },
  {
    id: "streamViewerJoin",
    name: "Alguém começou a ver sua transmissão",
    icon: "visibility",
  },
  {
    id: "streamViewerLeave",
    name: "Alguém parou de ver sua transmissão",
    icon: "visibility_off",
  },
];

/**
 * Konkord: silence the call sounds (all at once or one by one) and the
 * message notification sound, from the voice settings: one icon per sound,
 * the name in the tooltip
 */
export function CallSoundsOptions() {
  const { sounds, voice } = useState();
  const soundController = useSound();

  const allOff = () => CALL_SOUNDS.every(({ id }) => !sounds.enabled(id));

  /**
   * Turn every call sound off, or all back on
   */
  function toggleAll() {
    const on = allOff();
    for (const { id } of CALL_SOUNDS) sounds.setEnabled(id, on);
  }

  /**
   * Turn one sound on / off, playing it when it comes back on
   */
  function toggle(id: keyof TypeSounds) {
    sounds.toggle(id);
    if (sounds.enabled(id) && id !== "soundboard")
      soundController.playSound(id, true);
  }

  return (
    <Column>
      <Text class="title">Sons da chamada</Text>
      <VolumeRow>
        <Slider
          min={0}
          max={1}
          step={0.05}
          value={voice.soundVolume}
          onInput={(event) => (voice.soundVolume = event.currentTarget.value)}
          onChange={() => soundController.playSound("userJoinVoice", true)}
          labelFormatter={(value) => `${Math.round(value * 100)}%`}
        />
      </VolumeRow>
      <Chips>
        <button
          class={chip({ on: !allOff(), master: true })}
          aria-pressed={allOff()}
          aria-label="Silenciar todos os sons da chamada"
          onClick={toggleAll}
          use:floating={{
            tooltip: {
              placement: "top",
              content: allOff()
                ? "Ligar todos os sons da chamada"
                : "Silenciar todos os sons da chamada",
            },
          }}
        >
          <Symbol size={22}>{allOff() ? "volume_off" : "volume_up"}</Symbol>
        </button>
        <Divider />
        <For each={CALL_SOUNDS}>
          {(sound) => (
            <button
              class={chip({ on: sounds.enabled(sound.id) })}
              aria-pressed={sounds.enabled(sound.id)}
              aria-label={sound.name}
              onClick={() => toggle(sound.id)}
              use:floating={{
                tooltip: {
                  placement: "top",
                  content: `${sound.name}: ${sounds.enabled(sound.id) ? "ligado" : "desligado"}`,
                },
              }}
            >
              <Symbol size={22}>{sound.icon}</Symbol>
            </button>
          )}
        </For>
        <Divider />
        <button
          class={chip({ on: sounds.enabled("message") })}
          aria-pressed={sounds.enabled("message")}
          aria-label="Som de mensagem nova"
          onClick={() => toggle("message")}
          use:floating={{
            tooltip: {
              placement: "top",
              content: `Som de mensagem nova (dentro e fora da chamada): ${sounds.enabled("message") ? "ligado" : "desligado"}`,
            },
          }}
        >
          <Symbol size={22}>notifications</Symbol>
        </button>
        <button
          class={chip({ on: sounds.enabled("soundboard") })}
          aria-pressed={sounds.enabled("soundboard")}
          aria-label="Efeitos sonoros que os outros tocam na chamada"
          onClick={() => toggle("soundboard")}
          use:floating={{
            tooltip: {
              placement: "top",
              content: `Efeitos sonoros que os outros tocam na chamada: ${sounds.enabled("soundboard") ? "ligado" : "desligado"}`,
            },
          }}
        >
          <Symbol size={22}>music_note</Symbol>
        </button>
      </Chips>
      <Text class="label">
        Clique para ligar ou desligar; passe o mouse para ver cada som
      </Text>
    </Column>
  );
}

const VolumeRow = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-md)",
    "& > *": { flexGrow: 1 },
  },
});

const Chips = styled("div", {
  base: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "8px",
  },
});

const Divider = styled("div", {
  base: {
    width: "1px",
    height: "28px",
    marginInline: "4px",
    background: "var(--md-sys-color-outline-variant)",
  },
});

/**
 * Konkord: one sound, lit when on, dimmed and struck through when off
 */
const chip = cva({
  base: {
    position: "relative",
    display: "grid",
    placeItems: "center",
    width: "44px",
    height: "44px",
    borderRadius: "12px",
    border: "1px solid var(--md-sys-color-outline-variant)",
    cursor: "pointer",
    transition:
      "background-color .15s ease-out, color .15s ease-out, opacity .15s ease-out",
    "&:focus-visible": {
      outline: "2px solid var(--md-sys-color-primary)",
      outlineOffset: "2px",
    },
  },
  variants: {
    on: {
      true: {
        background: "var(--md-sys-color-secondary-container)",
        color: "var(--md-sys-color-on-secondary-container)",
        borderColor: "transparent",
        "&:hover": {
          background:
            "color-mix(in srgb, var(--md-sys-color-secondary-container) 85%, var(--md-sys-color-on-secondary-container))",
        },
      },
      false: {
        background: "transparent",
        color: "var(--md-sys-color-outline)",
        "&:hover": {
          background:
            "color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent)",
        },
        // struck through
        "&::after": {
          content: '""',
          position: "absolute",
          width: "28px",
          height: "2px",
          borderRadius: "1px",
          background: "currentColor",
          transform: "rotate(-45deg)",
        },
      },
    },
    master: {
      true: {},
    },
  },
  compoundVariants: [
    {
      on: false,
      master: true,
      // the master switch shows its own "off" icon, no strike
      css: {
        background: "var(--md-sys-color-error-container)",
        color: "var(--md-sys-color-on-error-container)",
        borderColor: "transparent",
        "&::after": { display: "none" },
      },
    },
  ],
});
