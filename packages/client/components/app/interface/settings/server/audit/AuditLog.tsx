import {
  For,
  Match,
  Show,
  Switch,
  createSignal,
  onCleanup,
  onMount,
} from "solid-js";

import { Server } from "@stoat/lib";
import { cva } from "styled-system/css";
import { styled } from "styled-system/jsx";
import { decodeTime } from "ulid";

import { useClient } from "@revolt/client";
import { useTime } from "@revolt/i18n";
import { Avatar, Button, CircularProgress, Symbol } from "@revolt/ui";

import {
  type AuditEntry,
  type AuditGroup,
  type Part,
  GROUPS,
  describe,
} from "./auditText";
import { InviteTree } from "./InviteTree";

/** Entries asked of Stoat at a time (its most) */
const PAGE = 100;
/** With a filter on, more pages are read by themselves until this many show */
const ENOUGH = 15;
/** …but no more than this many pages in a row (the button reads on) */
const PAGES_IN_A_ROW = 4;

/**
 * Konkord: the group's audit record: who banned or kicked
 * whom, roles given and taken, what changed in roles, channels and the group,
 * messages deleted by moderators. Stoat keeps it (whoever did it, in any app)
 * and shows it to the owner and to roles with "Ver o registro de auditoria";
 * its own app has no page for it yet.
 */
export function AuditLog(props: { server: Server }) {
  const client = useClient();
  const time = useTime();

  const [entries, setEntries] = createSignal<AuditEntry[]>([]);
  const [more, setMore] = createSignal(true);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal<string>();
  const [group, setGroup] = createSignal<AuditGroup | "all">("all");
  /** only what this person did */
  const [by, setBy] = createSignal<string>();
  /** what robots did (roles given by themselves and the like) is noise */
  const [robots, setRobots] = createSignal(false);
  /** who came in by whose invite, instead of Stoat's record */
  const [invites, setInvites] = createSignal(false);
  /** a filter changed while a page was on its way: that page is dropped */
  let round = 0;

  const isRobot = (id: string) => !!client().users.get(id)?.bot;

  const shown = () => {
    const types =
      group() === "all"
        ? undefined
        : GROUPS.find((one) => one.id === group())?.types;
    return entries().filter(
      (entry) =>
        (!types || types.includes(entry.action.type)) &&
        (robots() || by() === entry.user || !isRobot(entry.user)),
    );
  };

  async function load(reset: boolean) {
    const mine = reset ? ++round : round;
    if (reset) {
      setEntries([]);
      setMore(true);
    } else if (loading() || !more()) return;
    setLoading(true);
    setError(undefined);
    try {
      for (let page = 0; page < PAGES_IN_A_ROW; page++) {
        const last = entries()[entries().length - 1];
        const got = await props.server.getAuditLogs({
          limit: PAGE,
          before: last?._id,
          user: by(),
        } as never);
        if (mine !== round) return;
        // newest first, whatever order Stoat sends a page in (the last one
        // is where the next page starts); none twice
        const known = new Set(entries().map((entry) => entry._id));
        const fresh = got.audit_logs
          .filter((entry) => !known.has(entry._id))
          .sort((a, b) => (a._id < b._id ? 1 : a._id > b._id ? -1 : 0));
        setEntries((old) => [...old, ...fresh]);
        if (got.audit_logs.length < PAGE) {
          setMore(false);
          break;
        }
        if (shown().length >= ENOUGH) break;
      }
    } catch (err) {
      if (mine !== round) return;
      setError(reason(err));
    } finally {
      if (mine === round) setLoading(false);
    }
  }

  onMount(() => void load(true));
  // the settings closed while a page was on its way: nothing more is asked
  onCleanup(() => round++);

  const userName = (id: string) =>
    client().users.get(id)?.displayName ?? "alguém que não está mais aqui";

  /** One piece of a sentence (a plain function: an entry never changes) */
  function partView(value: Part) {
    if (typeof value === "string") return <>{value}</>;
    if ("user" in value) return <Name>{userName(value.user)}</Name>;
    if ("role" in value)
      return (
        <Name>
          {props.server.roles.get(value.role)?.name ??
            value.name ??
            "(apagado)"}
        </Name>
      );
    if ("channel" in value)
      return (
        <Name>
          #
          {client().channels.get(value.channel)?.name ??
            value.name ??
            "(apagado)"}
        </Name>
      );
    return <Name>{value.strong}</Name>;
  }

  return (
    <Page>
      <Filters>
        <button
          type="button"
          class={chip({ active: !invites() && group() === "all" })}
          onClick={() => {
            setInvites(false);
            setGroup("all");
          }}
        >
          Tudo
        </button>
        <For each={GROUPS}>
          {(one) => (
            <button
              type="button"
              class={chip({ active: !invites() && group() === one.id })}
              onClick={() => {
                setInvites(false);
                setGroup(one.id);
                if (shown().length < ENOUGH) void load(false);
              }}
            >
              {one.label}
            </button>
          )}
        </For>
        <button
          type="button"
          class={chip({ active: robots() })}
          title="Mostrar também o que os robôs fizeram (cargos dados sozinhos e afins)"
          onClick={() => {
            setRobots((on) => !on);
            if (shown().length < ENOUGH) void load(false);
          }}
        >
          <Symbol size={14}>smart_toy</Symbol> Robôs
        </button>
        <button
          type="button"
          class={chip({ active: invites() })}
          title="Quem entrou pelo convite de quem, em árvore"
          onClick={() => setInvites((on) => !on)}
        >
          <Symbol size={14}>account_tree</Symbol> Quem convidou
        </button>
      </Filters>

      <Show when={!invites()} fallback={<InviteTree server={props.server} />}>
        <Show when={by()}>
          {(id) => (
            <OnlyBy>
              Só o que <Name>{userName(id())}</Name> fez
              <button
                type="button"
                class={chip()}
                onClick={() => {
                  setBy(undefined);
                  void load(true);
                }}
              >
                Ver de todos
              </button>
            </OnlyBy>
          )}
        </Show>

        <List>
          <For each={shown()}>
            {(entry) => {
              const line = describe(entry.action);
              const at = decodeTime(entry._id);
              const author = () => client().users.get(entry.user);
              return (
                <Row data-audit={entry.action.type}>
                  <Avatar
                    src={author()?.animatedAvatarURL}
                    fallback={author()?.displayName ?? "?"}
                    size={32}
                  />
                  <Body>
                    <Sentence>
                      <AuthorButton
                        type="button"
                        title="Ver só o que esta pessoa fez"
                        onClick={() => {
                          setBy(entry.user);
                          void load(true);
                        }}
                      >
                        {userName(entry.user)}
                      </AuthorButton>
                      <For each={line.parts}>{(part) => partView(part)}</For>
                    </Sentence>
                    <For each={line.details}>
                      {(detail) => (
                        <Detail>
                          <For each={detail}>{(part) => partView(part)}</For>
                        </Detail>
                      )}
                    </For>
                    <Show when={entry.reason}>
                      <Detail>Motivo: {entry.reason}</Detail>
                    </Show>
                    <When title={time(at).format("LLLL")}>
                      {time(at).calendar()}
                    </When>
                  </Body>
                  <Icon danger={!!line.danger}>
                    <Symbol size={20}>{line.icon}</Symbol>
                  </Icon>
                </Row>
              );
            }}
          </For>
        </List>

        <Switch>
          <Match when={error()}>
            <Note>
              {error()}{" "}
              <button
                type="button"
                class={chip()}
                onClick={() => void load(!entries().length)}
              >
                Tentar de novo
              </button>
            </Note>
          </Match>
          <Match when={loading()}>
            <Note>
              <CircularProgress />
            </Note>
          </Match>
          <Match when={more()}>
            <Note>
              <Show when={!shown().length}>
                Nada desse tipo nos registros mais recentes.{" "}
              </Show>
              <Button variant="tonal" onPress={() => void load(false)}>
                Carregar mais antigos
              </Button>
            </Note>
          </Match>
          <Match when={!shown().length}>
            <Note>
              {entries().length
                ? "Nada desse tipo no registro."
                : "Nada registrado ainda. Banimentos, expulsões, cargos e mudanças no grupo aparecem aqui."}
            </Note>
          </Match>
          <Match when={true}>
            <Note>Fim do registro.</Note>
          </Match>
        </Switch>
      </Show>
    </Page>
  );
}

/** Why Stoat refused, in our words */
function reason(err: unknown) {
  let type: unknown;
  try {
    const said = typeof err === "string" ? JSON.parse(err) : err;
    type = said?.type;
    // (asked too much in a row: Stoat says how long to wait, nothing else)
    if (said?.retry_after !== undefined)
      return "Muitos pedidos seguidos: espere uns segundos e tente de novo.";
  } catch {
    type = undefined;
  }
  if (type === "MissingPermission")
    return 'Você não tem a permissão "Ver o registro de auditoria" neste grupo.';
  if (type === "NotFound") return "Este grupo não tem registro de auditoria.";
  return "Não deu para ler o registro agora.";
}

const chip = cva({
  base: {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    padding: "6px 12px",
    border: "1px solid var(--md-sys-color-outline-variant)",
    borderRadius: "var(--borderRadius-full)",
    background: "transparent",
    color: "inherit",
    fontSize: "13px",
    cursor: "pointer",
    whiteSpace: "nowrap",
    transition: "background-color .15s ease-out",
    "&:hover": {
      background: "var(--md-sys-color-surface-container-high)",
    },
  },
  variants: {
    active: {
      true: {
        borderColor: "transparent",
        color: "var(--md-sys-color-on-primary)",
        background: "var(--md-sys-color-primary)",
        "&:hover": { background: "var(--md-sys-color-primary)" },
      },
    },
  },
});

const Page = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-md)",
    minWidth: 0,
  },
});

const Filters = styled("div", {
  base: {
    display: "flex",
    flexWrap: "wrap",
    gap: "var(--gap-sm)",
  },
});

const OnlyBy = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "var(--gap-sm)",
    fontSize: "13px",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const List = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-sm)",
  },
});

const Row = styled("div", {
  base: {
    display: "flex",
    alignItems: "flex-start",
    gap: "var(--gap-md)",
    padding: "var(--gap-md)",
    borderRadius: "var(--borderRadius-lg)",
    background: "var(--md-sys-color-surface-container-low)",
    minWidth: 0,
  },
});

const Body = styled("div", {
  base: {
    flex: 1,
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    overflowWrap: "anywhere",
  },
});

const Sentence = styled("div", {
  base: {
    fontSize: "14px",
    lineHeight: "20px",
    color: "var(--md-sys-color-on-surface)",
  },
});

const Name = styled("span", {
  base: { fontWeight: 600 },
});

const AuthorButton = styled("button", {
  base: {
    padding: 0,
    border: "none",
    background: "transparent",
    color: "inherit",
    font: "inherit",
    fontWeight: 600,
    cursor: "pointer",
    "&:hover": { textDecoration: "underline" },
  },
});

const Detail = styled("div", {
  base: {
    fontSize: "13px",
    lineHeight: "18px",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const When = styled("div", {
  base: {
    fontSize: "12px",
    color: "var(--md-sys-color-outline)",
  },
});

const Icon = styled("div", {
  base: {
    display: "flex",
    color: "var(--md-sys-color-on-surface-variant)",
  },
  variants: {
    danger: {
      true: { color: "var(--md-sys-color-error)" },
    },
  },
});

const Note = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexWrap: "wrap",
    gap: "var(--gap-md)",
    padding: "var(--gap-lg)",
    fontSize: "13px",
    color: "var(--md-sys-color-on-surface-variant)",
    textAlign: "center",
  },
});
