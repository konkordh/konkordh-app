import { Show, createSignal, onCleanup, onMount } from "solid-js";

import { css } from "styled-system/css";

import { konkordVoice } from "@revolt/rtc/konkordVoice";
import { Dialog } from "@revolt/ui";

/** Konkord: ask our server again this often while it hasn't answered (the
 * session may not be ready when the app opens) */
const RETRY_MS = 15_000;

/**
 * Konkord: asks the birth date (calls from 14 years old). Shown when the app
 * opens without one, and again when someone tries to join a call; "Depois"
 * lets them use the chat meanwhile. A wrong date can be corrected a few
 * times (our server counts them).
 */
export function AgeGate() {
  const [date, setDate] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [dismissed, setDismissed] = createSignal(false);
  /** correcting a date already told */
  const [editing, setEditing] = createSignal(false);

  onMount(() => {
    void konkordVoice.loadAge();
    const timer = setInterval(() => {
      if (!konkordVoice.age()) void konkordVoice.loadAge();
    }, RETRY_MS);
    onCleanup(() => clearInterval(timer));
  });

  const age = () => konkordVoice.age();
  const missing = () => !!age() && !age()!.told;
  const underAge = () => !!age()?.told && !age()!.allowed;
  const asking = () => missing() || editing();
  const show = () =>
    editing() ||
    (missing() && (!dismissed() || konkordVoice.askAge())) ||
    (underAge() && konkordVoice.askAge());

  function close() {
    setDismissed(true);
    setEditing(false);
    setError("");
    konkordVoice.setAskAge(false);
  }

  async function confirm() {
    if (!date()) {
      setError("Escolha a data.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const saved = await konkordVoice.saveBirthdate(date());
      setEditing(false);
      // under 14: the dialog turns into the explanation
      konkordVoice.setAskAge(!!saved && !saved.allowed);
    } catch (e) {
      setError(
        e instanceof Error && e.message === "no corrections left"
          ? "A data já foi corrigida o máximo de vezes permitido."
          : "Não deu para salvar agora. Confira a data e tente de novo.",
      );
    } finally {
      setBusy(false);
    }
  }

  const today = () => new Date().toISOString().slice(0, 10);
  const corrections = () => age()?.correctionsLeft ?? 0;

  // Konkord: mounted only while shown: a Dialog kept with show=false leaves
  // its full-screen surface catching every click
  return (
    <Show when={show()}>
      <Dialog
        show
        onClose={close}
        title={
          asking() ? "Sua data de nascimento" : "Chamadas a partir de 14 anos"
        }
        actions={
          asking()
            ? [
                { text: editing() ? "Cancelar" : "Depois" },
                {
                  text: busy() ? "Salvando…" : "Confirmar",
                  isDisabled: busy(),
                  onClick: () => {
                    void confirm();
                    return false;
                  },
                },
              ]
            : [
                ...(corrections() > 0
                  ? [
                      {
                        text: "Corrigir a data",
                        onClick: () => {
                          setDate("");
                          setError("");
                          setEditing(true);
                          return false as const;
                        },
                      },
                    ]
                  : []),
                { text: "Entendi" },
              ]
        }
      >
        <Show
          when={asking()}
          fallback={
            <p class={text}>
              Pela data informada, você ainda não pode entrar em chamadas no
              Konkordh. O chat continua liberado.
              <Show
                when={corrections() > 0}
                fallback={
                  " Se a data estiver errada, peça ajuda no canal #ajuda do grupo Konkordh."
                }
              >
                {" "}
                Se a data estiver errada, dá para corrigir.
              </Show>
            </p>
          }
        >
          <div class={layout}>
            <p class={text}>
              Para entrar em chamadas no Konkordh é preciso ter 14 anos ou mais.
              A data não sai do seu aparelho: só guardamos se você já pode
              entrar.
              <Show
                when={editing()}
                fallback={" Se errar, dá para corrigir depois."}
              >
                {` Correções restantes: ${corrections()}.`}
              </Show>
            </p>
            <input
              type="date"
              class={input}
              min="1900-01-01"
              max={today()}
              value={date()}
              onInput={(event) => setDate(event.currentTarget.value)}
            />
            <Show when={error()}>
              <p class={errorText}>{error()}</p>
            </Show>
          </div>
        </Show>
      </Dialog>
    </Show>
  );
}

const layout = css({
  display: "flex",
  flexDirection: "column",
  gap: "var(--gap-md)",
  maxWidth: "420px",
});

const text = css({
  fontSize: "14px",
  lineHeight: 1.5,
});

const input = css({
  padding: "10px 12px",
  borderRadius: "var(--borderRadius-md)",
  border: "1px solid var(--md-sys-color-outline)",
  background: "var(--md-sys-color-surface-container-high)",
  color: "var(--md-sys-color-on-surface)",
  fontSize: "16px",
  colorScheme: "dark",
});

const errorText = css({
  fontSize: "13px",
  color: "var(--md-sys-color-error)",
});
