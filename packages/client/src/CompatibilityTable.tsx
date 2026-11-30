import { For } from "solid-js";

import { styled } from "styled-system/jsx";

/**
 * Konkord: what each platform can do, as measured. ⚠️ with a
 * note: works in part, or not tested yet; ❌: the device doesn't allow it
 */
// short, so the table fits a phone screen without scrolling sideways
const COLUMNS = ["Chat", "Voz", "Assistir", "Transmitir", "Câmera"];

type Cell = "yes" | "part" | "no";
/** notes: column index → note number (NOTES below) */
type Row = { name: string; cells: Cell[]; notes?: Record<number, number> };

const ROWS: Row[] = [
  { name: "App para Windows", cells: ["yes", "yes", "yes", "yes", "yes"] },
  {
    name: "Chrome, Edge, Opera, Brave",
    cells: ["yes", "yes", "yes", "yes", "yes"],
  },
  {
    name: "Firefox",
    cells: ["yes", "yes", "yes", "yes", "yes"],
  },
  {
    name: "Linux (Chrome)",
    cells: ["yes", "yes", "yes", "yes", "yes"],
  },
  {
    name: "Android (celular)",
    cells: ["yes", "yes", "yes", "no", "yes"],
    notes: { 3: 1 },
  },
  {
    name: "iPhone e iPad",
    cells: ["yes", "part", "yes", "no", "part"],
    notes: { 1: 3, 3: 1, 4: 2 },
  },
  {
    name: "Mac (Safari)",
    cells: ["part", "part", "part", "part", "part"],
    notes: { 0: 2, 1: 2, 2: 2, 3: 2, 4: 2 },
  },
];

const NOTES = [
  "O celular não deixa o navegador compartilhar a tela: transmita pelo computador.",
  "Ainda não testado.",
  "Ouvir funciona (testado); falar ainda não foi testado.",
];

const SYMBOL: Record<Cell, string> = { yes: "✅", part: "⚠️", no: "❌" };
const LABEL: Record<Cell, string> = {
  yes: "funciona",
  part: "em parte",
  no: "não dá",
};

/**
 * Konkord: the table of what Konkord does on each platform
 */
export function CompatibilityTable() {
  return (
    <Wrap>
      <Table>
        <thead>
          <tr>
            <th scope="col" />
            <For each={COLUMNS}>
              {(column) => <th scope="col">{column}</th>}
            </For>
          </tr>
        </thead>
        <tbody>
          <For each={ROWS}>
            {(row) => (
              <tr>
                <th scope="row">{row.name}</th>
                <For each={row.cells}>
                  {(cell, i) => (
                    <td aria-label={LABEL[cell]}>
                      {SYMBOL[cell]}
                      {row.notes?.[i()] ? <sup>{row.notes[i()]}</sup> : null}
                    </td>
                  )}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </Table>
      <Notes>
        <For each={NOTES}>
          {(note, i) => (
            <li>
              <sup>{i() + 1}</sup> {note}
            </li>
          )}
        </For>
      </Notes>
    </Wrap>
  );
}

const Wrap = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-sm)",
    maxWidth: "100%",
    overflowX: "auto",
  },
});

const Table = styled("table", {
  base: {
    borderCollapse: "collapse",
    fontSize: "12px",
    "& th, & td": {
      padding: "4px 3px",
      textAlign: "center",
      borderBottom: "1px solid var(--md-sys-color-outline-variant)",
      whiteSpace: "nowrap",
    },
    "& thead th": {
      fontSize: "11px",
      fontWeight: 600,
      color: "var(--md-sys-color-on-surface-variant)",
    },
    // the platform names wrap, the marks stay on one line
    "& tbody th": {
      maxWidth: "104px",
      textAlign: "start",
      fontWeight: 500,
      whiteSpace: "normal",
    },
    "& sup": { fontSize: "9px", marginInlineStart: "1px" },
  },
});

const Notes = styled("ol", {
  base: {
    margin: 0,
    padding: 0,
    listStyle: "none",
    fontSize: "11px",
    color: "var(--md-sys-color-on-surface-variant)",
    "& sup": { fontSize: "9px" },
  },
});
