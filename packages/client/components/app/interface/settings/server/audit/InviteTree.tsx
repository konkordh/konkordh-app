import { For, Match, Show, Switch, createMemo, createResource } from "solid-js";

import { Server } from "@stoat/lib";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import { useTime } from "@revolt/i18n";
import { konkordVoice } from "@revolt/rtc/konkordVoice";
import { Avatar, CircularProgress } from "@revolt/ui";

import { inviteTree } from "./inviteTreeData";

/** deeper than this, a branch only says how many more there are */
const MAX_DEPTH = 8;
/** a refused read is tried again once, this much later */
const RETRY_MS = 3000;

/**
 * Konkord: who came into the group by whose invite, as
 * a tree. Kept by our voice server from invites used in this app, also for
 * someone who left the group or deleted the account
 */
export function InviteTree(props: { server: Server }) {
  const client = useClient();
  const time = useTime();
  // once more by itself a moment later: Stoat says "wait" to an account
  // that looked up members a few times in a row (5 per 10 s)
  const [entries, { refetch }] = createResource(
    async () =>
      (await konkordVoice.inviteLog(props.server.id)) ??
      (await new Promise((done) => setTimeout(done, RETRY_MS)).then(() =>
        konkordVoice.inviteLog(props.server.id),
      )),
  );

  const tree = createMemo(() => inviteTree(entries() ?? []));
  const branches = () => tree().branches;
  const roots = () => tree().roots;
  const size = (key: string) => tree().size(key);

  const nameOf = (key: string) => {
    if (key.startsWith("name:")) {
      const name = key.slice(5);
      return name === "?" ? "convite sem dono conhecido" : `@${name}`;
    }
    const first = (entries() ?? []).find((entry) => entry.inviter === key);
    return (
      client().users.get(key)?.displayName ??
      (first?.inviterName
        ? `@${first.inviterName}`
        : "alguém que não está mais aqui")
    );
  };

  function Branch(branch: {
    inviter: string;
    depth: number;
    seen: Set<string>;
  }) {
    const people = () => branches().get(branch.inviter) ?? [];
    return (
      <Children>
        <For each={people()}>
          {(entry) => {
            const user = () => client().users.get(entry.user);
            const name = () =>
              user()?.displayName ?? entry.name ?? "conta apagada";
            const below = () =>
              branches().has(entry.user) && !branch.seen.has(entry.user);
            return (
              <li>
                <Person>
                  <Avatar
                    src={user()?.animatedAvatarURL}
                    fallback={name()}
                    size={24}
                  />
                  <span class="name">{name()}</span>
                  <span class="when" title={time(entry.at).format("LLLL")}>
                    entrou {time(entry.at).format("L")}
                    <Show when={entry.again}> · voltou {entry.again}x</Show>
                  </span>
                  <Show when={below()}>
                    <span class="count">trouxe {size(entry.user)}</span>
                  </Show>
                </Person>
                <Show when={below()}>
                  <Show
                    when={branch.depth < MAX_DEPTH}
                    fallback={<More>… mais {size(entry.user)}</More>}
                  >
                    <Branch
                      inviter={entry.user}
                      depth={branch.depth + 1}
                      seen={new Set([...branch.seen, entry.user])}
                    />
                  </Show>
                </Show>
              </li>
            );
          }}
        </For>
      </Children>
    );
  }

  return (
    <Switch>
      <Match when={entries.loading}>
        <Note>
          <CircularProgress />
        </Note>
      </Match>
      <Match when={entries() === null}>
        <Note>
          Não deu para ler os convites agora.{" "}
          <button type="button" onClick={() => void refetch()}>
            Tentar de novo
          </button>
        </Note>
      </Match>
      <Match when={!entries()?.length}>
        <Note>
          Ninguém entrou por convite ainda. Conta quem entra por um convite
          aberto no app Konkordh (desde 30/11/2026), mesmo que depois saia do
          grupo ou apague a conta.
        </Note>
      </Match>
      <Match when={true}>
        <Note>
          {entries()!.length}{" "}
          {entries()!.length === 1 ? "pessoa entrou" : "pessoas entraram"} por
          convite. Quem saiu do grupo ou apagou a conta continua aqui.
        </Note>
        <Tree>
          <For each={roots()}>
            {(key) => (
              <li>
                <Person data-root>
                  <span class="name">{nameOf(key)}</span>
                  <span class="count">trouxe {size(key)}</span>
                </Person>
                <Branch inviter={key} depth={1} seen={new Set([key])} />
              </li>
            )}
          </For>
        </Tree>
      </Match>
    </Switch>
  );
}

const Tree = styled("ul", {
  base: {
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-md)",
  },
});

const Children = styled("ul", {
  base: {
    listStyle: "none",
    margin: "4px 0 0 11px",
    padding: "0 0 0 14px",
    borderLeft: "2px solid var(--md-sys-color-outline-variant)",
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  },
});

const Person = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    minWidth: 0,
    padding: "4px 8px",
    borderRadius: "10px",
    color: "var(--md-sys-color-on-surface)",
    "&[data-root]": {
      background: "var(--md-sys-color-surface-container)",
      fontWeight: 600,
    },
    "& .name": {
      overflow: "hidden",
      textOverflow: "ellipsis",
      whiteSpace: "nowrap",
    },
    "& .when": {
      fontSize: "12px",
      color: "var(--md-sys-color-on-surface-variant)",
      whiteSpace: "nowrap",
    },
    "& .count": {
      marginLeft: "auto",
      fontSize: "12px",
      fontWeight: 600,
      color: "var(--md-sys-color-primary)",
      whiteSpace: "nowrap",
    },
  },
});

const More = styled("div", {
  base: {
    marginLeft: "25px",
    fontSize: "12px",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const Note = styled("div", {
  base: {
    padding: "var(--gap-md) 0",
    color: "var(--md-sys-color-on-surface-variant)",
    fontSize: "14px",
    "& button": {
      color: "var(--md-sys-color-primary)",
      background: "none",
      border: "none",
      cursor: "pointer",
      font: "inherit",
      textDecoration: "underline",
    },
  },
});
