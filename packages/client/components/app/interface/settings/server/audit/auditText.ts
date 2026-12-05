import type { API } from "@stoat/lib";

/**
 * Konkord: the group's audit record as sentences. Stoat keeps
 * the record itself (GET /servers/:id/audit_logs: who did what, with what was
 * there before and after); this turns each entry into the words on screen.
 * Konkord's own texts are written in Portuguese (as the rest of our pages).
 */

export type AuditEntry = API.AuditLogEntry;

/** A piece of a sentence: plain words, or someone / something with a name */
export type Part =
  | string
  | { user: string }
  | { role: string; name?: string }
  | { channel: string; name?: string }
  | { strong: string };

export type Line = {
  /** icon name (all in the app's icon font already) */
  icon: string;
  group: AuditGroup;
  /** bad news (a ban, something deleted) is tinted */
  danger?: boolean;
  /** the sentence, after the author's name */
  parts: Part[];
  /** smaller lines under it: what changed */
  details: Part[][];
};

export type AuditGroup =
  | "members"
  | "roles"
  | "channels"
  | "messages"
  | "server"
  | "invites"
  | "extras";

/** The filters on the page, and Stoat's entry types each one asks for */
export const GROUPS: { id: AuditGroup; label: string; types: string[] }[] = [
  {
    id: "members",
    label: "Membros",
    types: ["BanCreate", "BanDelete", "MemberKick", "MemberEdit"],
  },
  {
    id: "roles",
    label: "Cargos",
    types: ["RoleCreate", "RoleEdit", "RoleDelete", "RolesReorder"],
  },
  {
    id: "channels",
    label: "Canais",
    types: [
      "ChannelCreate",
      "ChannelEdit",
      "ChannelRolePermissionsEdit",
      "ChannelDelete",
    ],
  },
  {
    id: "messages",
    label: "Mensagens",
    types: ["MessageDelete", "MessageBulkDelete", "MessagePin", "MessageUnpin"],
  },
  { id: "server", label: "Grupo", types: ["ServerEdit"] },
  { id: "invites", label: "Convites", types: ["InviteCreate", "InviteDelete"] },
  {
    id: "extras",
    label: "Emojis e webhooks",
    types: [
      "EmojiCreate",
      "EmojiUpdate",
      "EmojiDelete",
      "WebhookCreate",
      "WebhookDelete",
    ],
  },
];

/** Stoat's permissions by bit, in the words of our permission pages */
const PERMISSIONS: [number, string][] = [
  [0, "Gerenciar canais"],
  [1, "Gerenciar o grupo"],
  [2, "Gerenciar permissões"],
  [3, "Gerenciar cargos"],
  [4, "Gerenciar emojis"],
  [6, "Expulsar membros"],
  [7, "Banir membros"],
  [8, "Silenciar membros por um tempo"],
  [9, "Dar cargos"],
  [10, "Mudar o próprio apelido"],
  [11, "Mudar apelidos dos outros"],
  [12, "Mudar a própria foto no grupo"],
  [13, "Tirar fotos dos outros"],
  [20, "Ver o canal"],
  [21, "Ler o histórico"],
  [22, "Enviar mensagens"],
  [23, "Gerenciar mensagens"],
  [24, "Gerenciar webhooks"],
  [25, "Convidar pessoas"],
  [26, "Enviar links com prévia"],
  [27, "Enviar arquivos"],
  [28, "Usar outro nome e foto na mensagem"],
  [29, "Reagir"],
  [30, "Entrar em chamadas"],
  [31, "Falar"],
  [32, "Câmera e transmissão"],
  [33, "Silenciar membros na chamada"],
  [34, "Ensurdecer membros na chamada"],
  [35, "Mover membros entre calls"],
  [36, "Ouvir"],
  [37, "Mencionar todos"],
  [38, "Mencionar cargos"],
  [39, "Ignorar o modo lento"],
  [40, "Ver o registro de auditoria"],
  [41, "Usar emojis de outros grupos"],
];

/** The names of the permissions set in a number (as Stoat stores them) */
export function permissionNames(value: unknown): string[] {
  let bits: bigint;
  try {
    bits = BigInt(typeof value === "number" ? Math.trunc(value) : 0);
  } catch {
    return [];
  }
  return PERMISSIONS.filter(([bit]) => (bits >> BigInt(bit)) & 1n).map(
    ([, name]) => name,
  );
}

type Override = { a: number; d: number };

/** Stoat writes an override as { a, d } or { allow, deny }, a default as a number */
function override(value: unknown): Override | undefined {
  if (typeof value === "number") return { a: value, d: 0 };
  if (!value || typeof value !== "object") return undefined;
  const v = value as Record<string, unknown>;
  const a = v.a ?? v.allow;
  const d = v.d ?? v.deny;
  if (typeof a !== "number" && typeof d !== "number") return undefined;
  return { a: typeof a === "number" ? a : 0, d: typeof d === "number" ? d : 0 };
}

const list = (names: string[]) =>
  names.length > 6
    ? `${names.slice(0, 6).join(", ")} e mais ${names.length - 6}`
    : names.join(", ");

/** What an override allows and denies, as detail lines */
function overrideLines(value: unknown): Part[][] {
  const o = override(value);
  if (!o) return [];
  const lines: Part[][] = [];
  const allowed = permissionNames(o.a);
  const denied = permissionNames(o.d);
  if (allowed.length) lines.push([`Permite: ${list(allowed)}`]);
  if (denied.length) lines.push([`Nega: ${list(denied)}`]);
  if (!lines.length) lines.push(["Nada permitido nem negado (segue o padrão)"]);
  return lines;
}

/** What changed between two sets of permissions, as detail lines */
function permissionChange(before: unknown, after: unknown): Part[][] {
  const b = override(before) ?? { a: 0, d: 0 };
  const a = override(after) ?? { a: 0, d: 0 };
  const names = (x: number, y: number) =>
    permissionNames(Number(BigInt(Math.trunc(x)) & ~BigInt(Math.trunc(y))));
  const lines: Part[][] = [];
  const allowed = names(a.a, b.a);
  const noLongerAllowed = names(b.a, a.a);
  const denied = names(a.d, b.d);
  const noLongerDenied = names(b.d, a.d);
  if (allowed.length) lines.push([`Passou a permitir: ${list(allowed)}`]);
  if (noLongerAllowed.length)
    lines.push([`Deixou de permitir: ${list(noLongerAllowed)}`]);
  if (denied.length) lines.push([`Passou a negar: ${list(denied)}`]);
  if (noLongerDenied.length)
    lines.push([`Deixou de negar: ${list(noLongerDenied)}`]);
  return lines;
}

const text = (value: unknown) =>
  typeof value === "string" && value.trim()
    ? value.length > 120
      ? `${value.slice(0, 120)}…`
      : value
    : undefined;

/** "before → after" for a text field that changed */
function textChange(
  label: string,
  before: unknown,
  after: unknown,
): Part[] | undefined {
  const b = text(before);
  const a = text(after);
  if (b === a) return undefined;
  if (b && a) return [`${label}: `, { strong: b }, " → ", { strong: a }];
  if (a) return [`${label}: `, { strong: a }];
  return [`${label} apagado (era `, { strong: b! }, ")"];
}

/** Other fields of an edit, by the words we use for them */
const FIELDS: Record<string, string> = {
  description: "descrição",
  icon: "ícone",
  banner: "capa",
  categories: "organização dos canais",
  system_messages: "canais dos avisos de entrada e saída",
  nsfw: "marca de conteúdo adulto",
  discoverable: "aparecer na busca de grupos",
  analytics: "estatísticas",
  flags: "marcas do grupo",
  voice: "configuração da chamada",
  slowmode: "modo lento",
  colour: "cor",
  hoist: "aparecer separado na lista de membros",
  rank: "posição",
  avatar: "foto no grupo",
  can_publish: "pode falar",
  can_receive: "pode ouvir",
  name: "nome",
  nickname: "apelido",
  timeout: "silêncio por um tempo",
  pronouns: "pronomes",
  permissions: "permissões",
  default_permissions: "permissões de todos",
  role_permissions: "permissões dos cargos",
  owner: "dono",
  active: "ativo",
  roles: "cargos",
};

/** The fields that differ between an edit's before and after */
function changed(before: unknown, after: unknown) {
  const b = (before && typeof before === "object" ? before : {}) as Record<
    string,
    unknown
  >;
  const a = (after && typeof after === "object" ? after : {}) as Record<
    string,
    unknown
  >;
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter(
    (key) => JSON.stringify(b[key]) !== JSON.stringify(a[key]),
  );
  return { b, a, keys };
}

/** "também mudou: x, y" for the fields with no line of their own */
function otherFields(keys: string[], shown: string[]): Part[][] {
  const rest = keys
    .filter((key) => !shown.includes(key))
    .map((key) => FIELDS[key] ?? key);
  return rest.length ? [[`Mudou: ${rest.join(", ")}`]] : [];
}

const ids = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((one): one is string => typeof one === "string")
    : [];

function memberEdit(
  action: Extract<API.AuditLogEntryAction, { type: "MemberEdit" }>,
): Line {
  const who = { user: action.user };
  const { b, a, keys: all } = changed(action.before, action.after);
  // (roles are told by what was given and taken, never as "changed: roles":
  // Stoat writes an edit that cleared no role as `[]` before and nothing after)
  const keys = all.filter((key) => key !== "roles");
  const details: Part[][] = [];
  const base = { icon: "badge", group: "members" as const };

  // roles: what was given and what was taken
  if ("roles" in b || "roles" in a) {
    const before = ids(b.roles);
    const after = ids(a.roles);
    const given = after.filter((role) => !before.includes(role));
    const taken = before.filter((role) => !after.includes(role));
    const names = (roles: string[]): Part[] =>
      roles.flatMap((role, i) => (i ? [", ", { role }] : [{ role }]));
    const rest = otherFields(keys, []);
    if (given.length && !taken.length)
      return {
        ...base,
        parts: [
          given.length > 1 ? " deu os cargos " : " deu o cargo ",
          ...names(given),
          " a ",
          who,
        ],
        details: rest,
      };
    if (taken.length && !given.length)
      return {
        ...base,
        parts: [
          taken.length > 1 ? " tirou os cargos " : " tirou o cargo ",
          ...names(taken),
          " de ",
          who,
        ],
        details: rest,
      };
    if (given.length && taken.length)
      return {
        ...base,
        parts: [" mudou os cargos de ", who],
        details: [
          ["Deu: ", ...names(given)],
          ["Tirou: ", ...names(taken)],
          ...rest,
        ],
      };
  }

  if (keys.includes("timeout")) {
    const until = typeof a.timeout === "string" ? Date.parse(a.timeout) : NaN;
    if (Number.isFinite(until))
      return {
        icon: "timer",
        group: "members",
        danger: true,
        parts: [" silenciou ", who, " por um tempo"],
        details: [
          [`Até ${new Date(until).toLocaleString("pt-BR")}`],
          ...otherFields(keys, ["timeout"]),
        ],
      };
    return {
      icon: "timer",
      group: "members",
      parts: [" tirou o silêncio de ", who],
      details: otherFields(keys, ["timeout"]),
    };
  }

  if (keys.includes("nickname")) {
    const line = textChange("Apelido", b.nickname, a.nickname);
    if (line) details.push(line);
    return {
      ...base,
      parts: [" mudou o apelido de ", who],
      details: [...details, ...otherFields(keys, ["nickname"])],
    };
  }

  return {
    ...base,
    parts: [" editou ", who, " no grupo"],
    details: otherFields(keys, []),
  };
}

/**
 * The words for one entry of the record
 * @param action Stoat's entry action (a type this page doesn't know yet gets
 * a plain line with its name)
 */
export function describe(action: API.AuditLogEntryAction): Line {
  switch (action.type) {
    case "MessageDelete":
      return {
        icon: "delete",
        group: "messages",
        danger: true,
        parts: [
          " apagou uma mensagem de ",
          { user: action.author },
          " em ",
          { channel: action.channel },
        ],
        details: [],
      };
    case "MessageBulkDelete":
      return {
        icon: "delete",
        group: "messages",
        danger: true,
        parts: [
          action.count === 1
            ? " apagou 1 mensagem em "
            : ` apagou ${Number.isFinite(action.count) ? action.count : "várias"} mensagens em `,
          { channel: action.channel },
        ],
        details: [],
      };
    case "MessagePin":
    case "MessageUnpin":
      return {
        icon: "forum",
        group: "messages",
        parts: [
          action.type === "MessagePin"
            ? " fixou uma mensagem de "
            : " desafixou uma mensagem de ",
          { user: action.author },
          " em ",
          { channel: action.channel },
        ],
        details: [],
      };
    case "BanCreate":
      return {
        icon: "gavel",
        group: "members",
        danger: true,
        parts: [" baniu ", { user: action.user }],
        details: [],
      };
    case "BanDelete":
      return {
        icon: "gavel",
        group: "members",
        parts: [" tirou o banimento de ", { user: action.user }],
        details: [],
      };
    case "MemberKick":
      return {
        icon: "person_remove",
        group: "members",
        danger: true,
        parts: [" expulsou ", { user: action.user }],
        details: [],
      };
    case "MemberEdit":
      return memberEdit(action);
    case "ChannelCreate":
      return {
        icon: "tag",
        group: "channels",
        parts: [
          " criou o canal ",
          { channel: action.channel, name: action.name },
        ],
        details: [],
      };
    case "ChannelDelete":
      return {
        icon: "delete",
        group: "channels",
        danger: true,
        parts: [
          " apagou o canal ",
          { channel: action.channel, name: action.name },
        ],
        details: [],
      };
    case "ChannelEdit": {
      const { b, a, keys } = changed(action.before, action.after);
      const details: Part[][] = [];
      const name = textChange("Nome", b.name, a.name);
      if (name) details.push(name);
      if (keys.includes("default_permissions"))
        details.push(
          ["Permissões de todos no canal:"],
          ...permissionChange(b.default_permissions, a.default_permissions),
        );
      return {
        icon: "edit",
        group: "channels",
        parts: [" editou o canal ", { channel: action.channel }],
        details: [
          ...details,
          ...otherFields(keys, ["name", "default_permissions"]),
        ],
      };
    }
    case "ChannelRolePermissionsEdit":
      return {
        icon: "shield",
        group: "channels",
        parts: [
          " definiu as permissões do cargo ",
          { role: action.role },
          " no canal ",
          { channel: action.channel },
        ],
        details: overrideLines(action.permissions),
      };
    case "ServerEdit": {
      const { b, a, keys } = changed(action.before, action.after);
      const details: Part[][] = [];
      const name = textChange("Nome", b.name, a.name);
      if (name) details.push(name);
      if (keys.includes("default_permissions"))
        details.push(
          ["Permissões de todos:"],
          ...permissionChange(b.default_permissions, a.default_permissions),
        );
      if (keys.includes("owner") && typeof a.owner === "string")
        details.push(["Novo dono: ", { user: a.owner }]);
      return {
        icon: "settings",
        group: "server",
        parts: [" editou o grupo"],
        details: [
          ...details,
          ...otherFields(keys, ["name", "default_permissions", "owner"]),
        ],
      };
    }
    case "RoleCreate":
      return {
        icon: "flag",
        group: "roles",
        parts: [" criou o cargo ", { role: action.role, name: action.name }],
        details: [],
      };
    case "RoleDelete":
      return {
        icon: "delete",
        group: "roles",
        danger: true,
        parts: [" apagou o cargo ", { role: action.role, name: action.name }],
        details: [],
      };
    case "RoleEdit": {
      const { b, a, keys } = changed(action.before, action.after);
      const details: Part[][] = [];
      const name = textChange("Nome", b.name, a.name);
      if (name) details.push(name);
      if (keys.includes("permissions"))
        details.push(...permissionChange(b.permissions, a.permissions));
      return {
        icon: "flag",
        group: "roles",
        parts: [
          " editou o cargo ",
          {
            role: action.role,
            name: text(a.name) ?? text(b.name),
          },
        ],
        details: [...details, ...otherFields(keys, ["name", "permissions"])],
      };
    }
    case "RolesReorder":
      return {
        icon: "flag",
        group: "roles",
        parts: [" mudou a ordem dos cargos"],
        details: [],
      };
    case "InviteCreate":
      return {
        icon: "link",
        group: "invites",
        parts: [" criou um convite para ", { channel: action.channel }],
        details: [],
      };
    case "InviteDelete":
      return {
        icon: "link",
        group: "invites",
        danger: true,
        parts: [" apagou um convite de ", { channel: action.channel }],
        details: [],
      };
    case "WebhookCreate":
    case "WebhookDelete":
      return {
        icon: "webhook",
        group: "extras",
        danger: action.type === "WebhookDelete",
        parts: [
          action.type === "WebhookCreate"
            ? " criou o webhook "
            : " apagou o webhook ",
          { strong: action.name || "(sem nome)" },
          " em ",
          { channel: action.channel },
        ],
        details: [],
      };
    case "EmojiCreate":
    case "EmojiDelete":
      return {
        icon: "mood",
        group: "extras",
        danger: action.type === "EmojiDelete",
        parts: [
          action.type === "EmojiCreate"
            ? " adicionou o emoji "
            : " apagou o emoji ",
          { strong: `:${action.name}:` },
        ],
        details: [],
      };
    case "EmojiUpdate": {
      const { b, a } = changed(action.before, action.after);
      const name = textChange("Nome", b.name, a.name);
      return {
        icon: "mood",
        group: "extras",
        parts: [" editou um emoji"],
        details: name ? [name] : [],
      };
    }
    default:
      return {
        icon: "history",
        group: "server",
        parts: [
          " fez uma mudança (",
          { strong: String((action as { type?: unknown }).type ?? "?") },
          ")",
        ],
        details: [],
      };
  }
}

/** Every user an entry names, for looking up their names */
export function usersOf(entry: AuditEntry): string[] {
  const found = new Set<string>([entry.user]);
  if (entry.target) found.add(entry.target);
  const walk = (parts: Part[]) => {
    for (const part of parts)
      if (typeof part === "object" && "user" in part) found.add(part.user);
  };
  const line = describe(entry.action);
  walk(line.parts);
  line.details.forEach(walk);
  return [...found];
}
