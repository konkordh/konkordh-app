import { For, Match, Show, Switch, createSignal } from "solid-js";

import { css } from "styled-system/css";

import {
  type ReportLevel,
  DEFAULT_LEVEL,
  pickedReportLevel,
  sentReports,
  setReportLevel,
} from "@revolt/rtc/errorReports";
import { konkordVoice } from "@revolt/rtc/konkordVoice";

/**
 * Konkord: how much the app tells our server when something goes wrong (see
 * rtc/errorReports.ts). The person picks, and sees what each choice sends.
 */
const LEVELS: { level: ReportLevel; title: string; sends: string }[] = [
  {
    level: "full",
    title: "Completo",
    sends:
      "Erros do app e como as lives e as ligações diretas foram (quadros por segundo, travadas), sempre em faixas, e do que o computador é feito: placa de vídeo, monitores (tamanho, taxa, HDR), sistema, processador e memória.",
  },
  {
    level: "essential",
    title: "Só o essencial",
    sends: "Só quando algo quebra: o tipo do erro, a parte do app e a versão.",
  },
  {
    level: "off",
    title: "Nada",
    sends: "Nenhum diagnóstico sai deste computador.",
  },
];

/**
 * The three choices, each saying what it sends
 */
export function DiagnosticsChoice(props: { onPick?: () => void }) {
  return (
    <div class={choices} role="radiogroup" aria-label="Diagnósticos">
      <For each={LEVELS}>
        {(item) => (
          <button
            type="button"
            role="radio"
            class={choice}
            data-diagnostics={item.level}
            // nobody picked: the default goes
            aria-checked={(pickedReportLevel() ?? DEFAULT_LEVEL) === item.level}
            onClick={() => {
              setReportLevel(item.level);
              props.onPick?.();
            }}
          >
            <strong>{item.title}</strong>
            <span>{item.sends}</span>
          </button>
        )}
      </For>
    </div>
  );
}

/** What never goes, whatever the choice */
export const NEVER_SENT =
  "Nunca vão: seu nome, sua conta, mensagens, o que aparece na tela, endereços de internet ou nomes de arquivos.";

/**
 * Settings: the choice, what never goes, and what this app sent since it
 * opened
 */
export function DiagnosticsSettings() {
  const time = (at: number) =>
    new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  return (
    <div class={section} data-diagnostics-settings>
      <strong>Diagnósticos</strong>
      <span class={dim}>
        Ajudam a achar erros do Konkordh. Você escolhe quanto enviar.{" "}
        {NEVER_SENT}
      </span>
      <DiagnosticsChoice />
      <details class={sent}>
        <summary>
          Ver o que este app enviou desde que abriu ({sentReports().length})
        </summary>
        <Show
          when={sentReports().length}
          fallback={<span class={dim}>Nada foi enviado.</span>}
        >
          <ul data-diagnostics-sent>
            <For each={sentReports()}>
              {(report) => (
                <li>
                  {time(report.at)} · {report.text}
                </li>
              )}
            </For>
          </ul>
        </Show>
      </details>
      <SendLog />
    </div>
  );
}

type LogBridge = { log?: { tail?: () => Promise<string> } };

/**
 * Konkord: desktop app only: send us the end of the app's log by hand, for a
 * problem that leaves no error (a window that flickers). The answer is a
 * short code to pass on to whoever asked
 */
function SendLog() {
  const native = (window as { native?: LogBridge }).native;
  const [state, setState] = createSignal<
    | { step: "idle" | "sending" | "failed" | "limit" }
    | { step: "sent"; code: string }
  >({ step: "idle" });

  const sendLog = async () => {
    if (state().step === "sending") return;
    setState({ step: "sending" });
    const text = await native?.log?.tail?.().catch(() => "");
    const code = text ? await konkordVoice.sendLog(text) : undefined;
    setState(
      code === "limit"
        ? { step: "limit" }
        : code
          ? { step: "sent", code }
          : { step: "failed" },
    );
  };

  return (
    <Show when={native?.log?.tail}>
      <div class={sendLogRow} data-diagnostics-log>
        <button
          type="button"
          class={sendLogButton}
          disabled={state().step === "sending"}
          onClick={sendLog}
        >
          {state().step === "sending" ? "Enviando…" : "Enviar registro do app"}
        </button>
        <span class={dim} role="status">
          <Switch fallback="Para um problema que não aparece como erro (tela piscando, travada): envia o final do registro do app, sem endereços nem nomes de pastas.">
            <Match when={state().step === "sent"}>
              Enviado. Passe este código para quem pediu:{" "}
              <strong data-diagnostics-code>
                {(state() as { code: string }).code}
              </strong>
            </Match>
            <Match when={state().step === "limit"}>
              Limite de envios atingido. Tente de novo mais tarde.
            </Match>
            <Match when={state().step === "failed"}>
              Não foi possível enviar agora. Tente de novo em instantes.
            </Match>
          </Switch>
        </span>
      </div>
    </Show>
  );
}

const sendLogRow = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "10px",
});

const sendLogButton = css({
  flexShrink: 0,
  padding: "8px 14px",
  font: "inherit",
  fontSize: "13px",
  color: "var(--md-sys-color-on-surface)",
  background: "transparent",
  borderRadius: "10px",
  border:
    "1px solid color-mix(in srgb, var(--md-sys-color-on-surface) 18%, transparent)",
  cursor: "pointer",
  transition: "background 0.12s ease-out, border-color 0.12s ease-out",
  "&:hover:not(:disabled)": {
    background:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent)",
  },
  "&:disabled": { opacity: 0.6, cursor: "default" },
});

const section = css({
  display: "flex",
  flexDirection: "column",
  gap: "8px",
});

const dim = css({
  fontSize: "13px",
  color: "color-mix(in srgb, var(--md-sys-color-on-surface) 70%, transparent)",
});

const choices = css({
  display: "flex",
  flexWrap: "wrap",
  gap: "8px",
});

const choice = css({
  flex: "1 1 180px",
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  padding: "10px 12px",
  textAlign: "left",
  font: "inherit",
  fontSize: "13px",
  color: "var(--md-sys-color-on-surface)",
  background: "transparent",
  borderRadius: "10px",
  border:
    "1px solid color-mix(in srgb, var(--md-sys-color-on-surface) 18%, transparent)",
  cursor: "pointer",
  transition: "background 0.12s ease-out, border-color 0.12s ease-out",
  "& span": {
    color:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 70%, transparent)",
  },
  "&:hover, &:focus-visible": {
    outline: "none",
    background:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent)",
  },
  "&[aria-checked=true]": {
    borderColor: "var(--md-sys-color-primary)",
    background:
      "color-mix(in srgb, var(--md-sys-color-primary) 16%, transparent)",
  },
});

const sent = css({
  fontSize: "13px",
  "& summary": { cursor: "pointer" },
  "& ul": {
    margin: "6px 0 0",
    paddingLeft: "18px",
    maxHeight: "220px",
    overflowY: "auto",
    overflowWrap: "anywhere",
    fontFamily: "var(--fonts-monospace, monospace)",
    fontSize: "12px",
  },
});
