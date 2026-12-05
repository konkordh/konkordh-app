import { For, Show, createSignal } from "solid-js";

import { css } from "styled-system/css";

import {
  type Checked,
  EXAMPLES,
  FORMATS,
  checkInternet,
  delayWord,
  viewersFor,
} from "@revolt/rtc/internetCheck";
import { UPLOAD_SHARE } from "@revolt/rtc/uploadSpeed";
import { Symbol } from "@revolt/ui";

import { VERDICTS } from "./voice/NetworkTestOptions";

const mega = (bps: number) =>
  bps >= 10_000_000
    ? `${Math.round(bps / 1_000_000)} Mega`
    : `${(bps / 1_000_000).toFixed(1).replace(".", ",")} Mega`;

const people = (n: number) => (n === 1 ? "1 pessoa" : `${n} pessoas`);

/** A table cell: nobody is a dash, lighter than a zero */
const cell = (n: number) => (n ? String(n) : "—");

/** What this upload gives, in one sentence */
function uploadSentence(upload: number) {
  const best = FORMATS.find((format) => viewersFor(upload, format) > 0);
  if (!best)
    return "Para transmitir, o envio está curto (uns 3 Mega já dão). Assistir funciona normal: usa o download, que costuma ser bem maior.";
  const n = viewersFor(upload, best);
  if (best === FORMATS[0] && n >= 8)
    return "Sobra internet: Full HD 60 para até 8 pessoas, o máximo de uma live.";
  return `Dá para transmitir em ${best.name} para ${people(n)} ao mesmo tempo.`;
}

/**
 * Konkord: how a stream works, in a few light words, what
 * usual internets give, and a check of this one. Nothing here changes a
 * setting: the measured upload is the one the next stream would measure
 */
export function InternetLive() {
  const [step, setStep] = createSignal<string>();
  const [checked, setChecked] = createSignal<Checked>();

  async function run() {
    if (step()) return;
    setChecked(undefined);
    try {
      setChecked(await checkInternet(setStep));
    } finally {
      setStep(undefined);
    }
  }

  const upload = () => checked()?.upload;

  return (
    <div class={page}>
      <section class={card}>
        <h3 class={heading}>Como a live funciona</h3>
        <div class={diagram} aria-hidden="true">
          <span class={you}>
            <Symbol size={20}>computer</Symbol>Você
          </span>
          <span class={arrows}>
            <Symbol size={18}>east</Symbol>
          </span>
          <span class={friends}>
            <For each={[1, 2, 3]}>
              {(n) => (
                <span class={friend}>
                  <Symbol size={18}>person</Symbol>Amigo {n}
                </span>
              )}
            </For>
          </span>
        </div>
        <p class={text}>
          Sua live vai direto do seu computador para cada amigo, sem passar por
          um servidor no meio: chega mais rápido e ninguém no caminho vê.
        </p>
        <p class={text}>
          Por isso cada pessoa assistindo usa um pouco do seu <b>envio</b> (o
          "upload" da internet). Para assistir, quem conta é o download, que
          quase toda internet tem de sobra.
        </p>
      </section>

      <section class={card}>
        <h3 class={heading}>O app cuida disso sozinho</h3>
        <ul class={list}>
          <li>
            <Symbol size={18}>speed</Symbol>
            Mede sua internet quando a live começa.
          </li>
          <li>
            <Symbol size={18}>sports_esports</Symbol>
            Usa no máximo {Math.round(UPLOAD_SHARE * 100)} % do seu envio: o
            jogo e a conversa continuam leves.
          </li>
          <li>
            <Symbol size={18}>tune</Symbol>
            Se a internet oscilar, baixa um pouco os quadros e volta sozinho
            quando melhora.
          </li>
          <li>
            <Symbol size={18}>group_add</Symbol>
            Se mais gente quiser assistir do que o combinado, avisa e mostra
            onde aumentar.
          </li>
          <li>
            <Symbol size={18}>alt_route</Symbol>
            Se a ligação direta não fechar com alguém, só para essa pessoa a
            live passa pelo servidor do Stoat, em qualidade menor.
          </li>
        </ul>
      </section>

      <section class={card}>
        <h3 class={heading}>Teste a sua internet</h3>
        <p class={soft}>
          Leva uns 10 segundos e gasta pouco (alguns MB). Não muda nenhuma
          configuração.
        </p>
        <button
          type="button"
          class={button}
          data-internet-test
          disabled={!!step()}
          onClick={run}
        >
          <Symbol size={18}>network_check</Symbol>
          {step() ?? (checked() ? "Testar de novo" : "Testar agora")}
        </button>

        <Show when={checked()}>
          {(result) => (
            <div class={results} data-internet-result>
              <div class={row}>
                <Symbol size={20}>upload</Symbol>
                <div>
                  <b>
                    Envio:{" "}
                    {result().upload !== undefined
                      ? mega(result().upload!)
                      : "não deu para medir agora"}
                  </b>
                  <Show when={result().upload !== undefined}>
                    <p class={soft}>{uploadSentence(result().upload!)}</p>
                  </Show>
                </div>
              </div>

              <Show when={result().rest !== undefined}>
                <div class={row}>
                  <Symbol size={20}>timer</Symbol>
                  <div>
                    <b>
                      Atraso: {Math.round(result().rest!)} ms (
                      {delayWord(result().rest!)})
                    </b>
                    <p class={soft}>
                      {result().swing === undefined || result().swing! < 10
                        ? "Estável: quase não oscila."
                        : result().swing! < 30
                          ? "Oscila um pouco, normal no Wi-Fi."
                          : "Oscila bastante. Se for Wi-Fi, ficar mais perto do roteador (ou usar cabo) ajuda."}
                    </p>
                    <Show when={result().busy !== undefined}>
                      <p class={soft}>
                        {result().busy! - result().rest! > 60
                          ? `Com o envio cheio, o atraso sobe para ${Math.round(result().busy!)} ms. É por isso que a live nunca usa o envio todo.`
                          : "Mesmo com o envio cheio, o atraso quase não muda: ótimo sinal."}
                      </p>
                    </Show>
                  </div>
                </div>
              </Show>

              <Show when={result().direct}>
                {(direct) => (
                  <div class={row}>
                    <Symbol size={20}>{VERDICTS[direct().verdict].icon}</Symbol>
                    <div>
                      <b>Ligação direta</b>
                      <p class={soft}>{VERDICTS[direct().verdict].text}</p>
                      <Show when={direct().verdict === "limited"}>
                        <p class={soft} data-internet-nat={result().nat}>
                          {result().nat === "block" || result().nat === "random"
                            ? "Sua operadora troca a porta a cada conexão: com outra rede fechada, a ligação direta não fecha."
                            : null}
                        </p>
                      </Show>
                    </div>
                  </div>
                )}
              </Show>
            </div>
          )}
        </Show>
      </section>

      <section class={card}>
        <h3 class={heading}>Quantas pessoas cada internet aguenta</h3>
        <p class={soft}>
          Assistindo ao mesmo tempo, direto do seu computador. O envio é o
          upload do plano: na fibra costuma ser metade do download; no cabo e no
          celular, bem menos.
        </p>
        <div class={tableWrap}>
          <table class={table}>
            <thead>
              <tr>
                <th>Internet</th>
                <th>Envio</th>
                <For each={FORMATS}>{(format) => <th>{format.name}</th>}</For>
              </tr>
            </thead>
            <tbody>
              <Show when={upload() !== undefined}>
                <tr class={mine} data-internet-mine>
                  <td>Sua internet</td>
                  <td>{mega(upload()!)}</td>
                  <For each={FORMATS}>
                    {(format) => <td>{cell(viewersFor(upload()!, format))}</td>}
                  </For>
                </tr>
              </Show>
              <For each={EXAMPLES}>
                {(example) => (
                  <tr>
                    <td>{example.name}</td>
                    <td>{mega(example.upload)}</td>
                    <For each={FORMATS}>
                      {(format) => (
                        <td>{cell(viewersFor(example.upload, format))}</td>
                      )}
                    </For>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
        <p class={soft}>
          Quem mostra a live numa tela menor recebe uma versão menor, que gasta
          menos: na prática cabe um pouco mais de gente.
        </p>
      </section>
    </div>
  );
}

const page = css({
  display: "flex",
  flexDirection: "column",
  gap: "16px",
});

const card = css({
  display: "flex",
  flexDirection: "column",
  gap: "10px",
  padding: "16px",
  borderRadius: "14px",
  background: "var(--md-sys-color-surface-container)",
  border: "1px solid var(--md-sys-color-outline-variant)",
});

const heading = css({
  margin: 0,
  fontSize: "16px",
  fontWeight: 700,
});

const text = css({ margin: 0, lineHeight: 1.5 });

const soft = css({
  margin: 0,
  lineHeight: 1.5,
  fontSize: "14px",
  color: "var(--md-sys-color-on-surface-variant)",
});

const diagram = css({
  display: "flex",
  alignItems: "center",
  gap: "12px",
  flexWrap: "wrap",
  padding: "8px 0",
});

const chip = {
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  padding: "6px 12px",
  borderRadius: "999px",
  fontSize: "14px",
  fontWeight: 600,
} as const;

const you = css({
  ...chip,
  color: "var(--md-sys-color-on-primary)",
  background: "var(--md-sys-color-primary)",
});

const friend = css({
  ...chip,
  background: "var(--md-sys-color-surface-container-highest)",
});

const friends = css({
  display: "flex",
  flexDirection: "column",
  gap: "6px",
});

const arrows = css({
  color: "var(--md-sys-color-primary)",
  display: "inline-flex",
});

const list = css({
  margin: 0,
  padding: 0,
  listStyle: "none",
  display: "flex",
  flexDirection: "column",
  gap: "8px",
  "& li": {
    display: "flex",
    alignItems: "flex-start",
    gap: "8px",
    lineHeight: 1.5,
  },
  "& li > :first-child": {
    color: "var(--md-sys-color-primary)",
    marginTop: "2px",
  },
});

const button = css({
  alignSelf: "flex-start",
  display: "inline-flex",
  alignItems: "center",
  gap: "8px",
  padding: "8px 18px",
  border: "none",
  borderRadius: "999px",
  fontWeight: 600,
  fontSize: "14px",
  cursor: "pointer",
  color: "var(--md-sys-color-on-primary)",
  background: "var(--md-sys-color-primary)",
  transition: "transform 0.15s ease-out, filter 0.15s ease-out",
  "&:hover:not(:disabled)": { filter: "brightness(1.1)" },
  "&:active:not(:disabled)": { transform: "scale(0.97)" },
  "&:disabled": { opacity: 0.7, cursor: "default" },
});

const results = css({
  display: "flex",
  flexDirection: "column",
  gap: "12px",
  marginTop: "4px",
});

const row = css({
  display: "flex",
  alignItems: "flex-start",
  gap: "10px",
  "& > :first-child": {
    color: "var(--md-sys-color-primary)",
    marginTop: "2px",
  },
});

const tableWrap = css({ overflowX: "auto" });

const table = css({
  width: "100%",
  borderCollapse: "collapse",
  fontSize: "14px",
  "& th, & td": {
    padding: "6px 6px",
    textAlign: "left",
    whiteSpace: "nowrap",
    borderBottom: "1px solid var(--md-sys-color-outline-variant)",
  },
  // (a phone: the names and the headers wrap, the numbers stay in sight)
  "& th, & td:first-child": { whiteSpace: "normal" },
  "& th": {
    fontWeight: 600,
    verticalAlign: "bottom",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const mine = css({
  fontWeight: 700,
  color: "var(--md-sys-color-primary)",
});
