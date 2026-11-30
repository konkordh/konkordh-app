/**
 * Konkord: profile customizations as the app gets them from our server;
 * no other imports, for the tests
 */
export const COSMETIC_SLOTS = [
  "decoration",
  "nameplate",
  "effect",
  "frame",
] as const;
export type CosmeticSlot = (typeof COSMETIC_SLOTS)[number];
/**
 * an item as worn: its animated picture and its first frame; a frame also
 * says how thick its border is ([picture width, top, right, bottom, left]
 * in the picture's pixels, then maybe how much of it sits outside the card,
 * in %)
 */
export type WornItem = {
  id: string;
  file: string;
  still: string;
  slice?: FrameSlice;
  /**
   * drawn past its usual box: a decoration at 150 % of the picture (not
   * 120 %), a nameplate leaping out of its row (the picture half as tall
   * again, the row in its middle)
   */
  big?: boolean;
};
const BIG_SLOTS: CosmeticSlot[] = ["decoration", "nameplate"];
export type FrameSlice =
  | [number, number, number, number, number]
  | [number, number, number, number, number, number];

/** the border sizes, if they make sense (each side under half the width) */
export function sliceFrom(value: unknown): FrameSlice | undefined {
  if (!Array.isArray(value) || (value.length !== 5 && value.length !== 6))
    return undefined;
  if (!value.every((n) => typeof n === "number" && Number.isFinite(n)))
    return undefined;
  const [width, top, right, bottom, left, outside = 85] = value as number[];
  if (!(width > 0 && width <= 8192)) return undefined;
  if (!(outside >= 0 && outside <= 100)) return undefined;
  return [top, right, bottom, left].every((n) => n >= 0 && n < width / 2)
    ? (value as FrameSlice)
    : undefined;
}
/**
 * Konkord: a name style: the name in
 * an animated colour, wherever it shows. No picture: the app's own CSS
 * (features/profiles/NameStyle.tsx), one per name here; one the app doesn't
 * know is left out (an older app, a newer server)
 */
export const NAME_STYLES = [
  "fogo",
  "lava",
  "gelo",
  "raio",
  "galaxia",
  "aurora",
  "planeta",
  "neon",
  "pulso",
  "glitch",
  "metal",
  "terminal",
  "pixel",
  "pula",
  "floresta",
  "sakura",
  "mar",
  "doce",
  "coracao",
  "rosa",
  "gotico",
  "caveira",
  "fantasma",
  "ouro",
  "prata",
  "arco",
  "arcorapido",
  "holo",
  "sol",
  "uva",
  "menta",
  "onda",
  "brasa",
  "neve",
  "tempestade",
  "estrelas",
  "vhs",
  "scanner",
  "arcade",
  "mare",
  "paixao",
  "veneno",
  "luar",
  "algodao",
  "vagalume",
  "rubi",
  "esmeralda",
  "safira",
  "vitral",
  "petalas",
  "pelucia",
  "ronrom",
  "ritmo",
  "disco",
  "dragao",
  "escamas",
  "tropical",
  "hibisco",
  "cogumelo",
  "esporos",
  "raposa",
  "outono",
  "astronauta",
  "gravidade",
  "fliperama",
  "placar",
  "brasil",
  "canarinho",
  "eua",
  "liberdade",
  "psicodelico",
  "tiedye",
  "paz",
  "luz",
  "xadrez",
  "baralho",
  "quarentena",
  "alcoolgel",
  "vaquinha",
  "leite",
  "natal",
  "presente",
  "junina",
  "pacoca",
  "carnaval",
  "folia",
  "gramado",
  "torcida",
  "capivara",
  "deboa",
  "reveillon",
  "champanhe",
] as const;
export type NameStyleId = (typeof NAME_STYLES)[number];
export type NameStyle = { id: string; style: NameStyleId };
export const isNameStyle = (value: unknown): value is NameStyleId =>
  typeof value === "string" &&
  (NAME_STYLES as readonly string[]).includes(value);

export type Worn = Partial<Record<CosmeticSlot, WornItem>> & {
  namestyle?: NameStyle;
  /** the profile card's colour (free for everyone): #rrggbb or the rainbow */
  cardcolor?: CardColor;
};

/**
 * Konkord: the card's
 * colour, as the server keeps it (only this reaches the page's style)
 */
export const CARD_COLOR = /^(#[0-9a-f]{6}|rainbow)$/;
export type CardColor = string;
/** the ready ones (any other colour can be picked too) */
export const CARD_COLORS: { color: CardColor; name: string }[] = [
  { color: "#e5484d", name: "Vermelho" },
  { color: "#f76b15", name: "Laranja" },
  { color: "#ffc53d", name: "Amarelo" },
  { color: "#46a758", name: "Verde" },
  { color: "#12a594", name: "Água" },
  { color: "#0090ff", name: "Azul" },
  { color: "#3e63dd", name: "Anil" },
  { color: "#8e4ec6", name: "Roxo" },
  { color: "#d6409f", name: "Rosa" },
  { color: "#a18072", name: "Café" },
  { color: "#8b8d98", name: "Cinza" },
  { color: "#1c2024", name: "Noite" },
];
type ForSale = {
  name: string;
  /** centavos; 0: not sold on its own */
  price: number;
  /** what it costs this account, when less (the VIP's discount) */
  pay?: number;
  /** comes with VIP */
  vip: boolean;
  owned: boolean;
  /** bought, or VIP's and I am VIP */
  usable: boolean;
  /** the pack it is sold in (each theme a pack) */
  pack?: string;
};
export type CosmeticItem = WornItem & { slot: CosmeticSlot } & ForSale;
export type NameStyleItem = NameStyle & { slot: "namestyle" } & ForSale;
/** a pack in the shop: all of a theme's pieces together */
export type CosmeticPack = {
  id: string;
  name: string;
  /** centavos */
  price: number;
  /** what it costs this account, when less (the VIP's discount) */
  pay?: number;
  /** how many pieces */
  count: number;
  /** every piece in it is mine */
  owned: boolean;
};
/**
 * Several packs for one price: a category, or everything in
 * the shop that day (what comes to the shop later isn't in it)
 */
export type CosmeticBundle = {
  id: string;
  name: string;
  /** centavos */
  price: number;
  /** what it costs this account, when less (the VIP's discount) */
  pay?: number;
  /** every pack in it */
  packs: string[];
  /** the ones I don't have yet: what buying it gives */
  missing: string[];
  /** what those cost one by one, at my prices */
  apart: number;
  /** every pack in it is mine */
  owned: boolean;
  /** sold to me now (cheaper than its missing packs one by one) */
  sold: boolean;
};
/**
 * The kit: `count` pieces of my choice, in one cart, for
 * `price` instead of their own (our server's cosmetics.mjs piecesCost)
 */
export type CosmeticKit = {
  count: number;
  /** centavos */
  price: number;
  /** what it costs this account, when less (the VIP's discount) */
  pay?: number;
};
/** `pay`, when our server said a price under the catalog's */
const payOf = (thing: { price: number; pay?: unknown }) =>
  Number.isInteger(thing.pay) &&
  (thing.pay as number) > 0 &&
  (thing.pay as number) < thing.price
    ? { pay: thing.pay as number }
    : {};

/** the shop's kit as the server sent it; none, or nonsense: undefined */
export function kitFrom(value: unknown): CosmeticKit | undefined {
  const kit = value as CosmeticKit | null;
  if (
    !kit ||
    typeof kit !== "object" ||
    !Number.isInteger(kit.count) ||
    kit.count < 2 ||
    !Number.isInteger(kit.price) ||
    kit.price <= 0
  )
    return undefined;
  return { count: kit.count, price: kit.price, ...payOf(kit) };
}
const PACK_ID = /^[a-z0-9-]{1,30}$/;
const packOf = (value: unknown) =>
  typeof value === "string" && PACK_ID.test(value) ? { pack: value } : {};

/** the shop's packs as the server sent them, odd ones left out */
export function packsFrom(value: unknown): CosmeticPack[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (pack: CosmeticPack) =>
        typeof pack?.id === "string" &&
        PACK_ID.test(pack.id) &&
        typeof pack.name === "string" &&
        !!pack.name &&
        Number.isInteger(pack.price) &&
        pack.price > 0 &&
        Number.isInteger(pack.count) &&
        pack.count > 0,
    )
    .map((pack: CosmeticPack) => ({
      id: pack.id,
      name: pack.name,
      price: pack.price,
      ...payOf(pack),
      count: pack.count,
      owned: !!pack.owned,
    }));
}

const packIds = (value: unknown) =>
  Array.isArray(value)
    ? value.filter(
        (id): id is string => typeof id === "string" && PACK_ID.test(id),
      )
    : [];

/** the shop's bundles as the server sent them, odd ones left out */
export function bundlesFrom(value: unknown): CosmeticBundle[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (bundle: CosmeticBundle) =>
        typeof bundle?.id === "string" &&
        PACK_ID.test(bundle.id) &&
        typeof bundle.name === "string" &&
        !!bundle.name &&
        Number.isInteger(bundle.price) &&
        bundle.price > 0,
    )
    .map((bundle: CosmeticBundle) => ({
      id: bundle.id,
      name: bundle.name,
      price: bundle.price,
      ...payOf(bundle),
      packs: packIds(bundle.packs),
      missing: packIds(bundle.missing),
      apart: Number.isInteger(bundle.apart) ? bundle.apart : 0,
      owned: !!bundle.owned,
      sold: bundle.sold === true,
    }));
}

/** only the app's own pictures, never an address from elsewhere */
export const COSMETIC_FILE = /^\/cosmetics\/[\w-][\w.-]*$/;

/** what someone wears, as the server said it; null: nothing (or nonsense) */
export function wornFrom(value: unknown): Worn | null {
  if (!value || typeof value !== "object") return null;
  const worn: Worn = {};
  for (const slot of COSMETIC_SLOTS) {
    const item = (value as Record<string, Partial<WornItem>>)[slot];
    if (
      typeof item?.id === "string" &&
      typeof item.file === "string" &&
      COSMETIC_FILE.test(item.file) &&
      typeof item.still === "string" &&
      COSMETIC_FILE.test(item.still)
    ) {
      worn[slot] = { id: item.id, file: item.file, still: item.still };
      const slice = sliceFrom(item.slice);
      if (slice) worn[slot].slice = slice;
      if (item.big === true && BIG_SLOTS.includes(slot)) worn[slot].big = true;
    }
  }
  // a frame can't be drawn without its border sizes
  if (worn.frame && !worn.frame.slice) delete worn.frame;
  const name = (value as Record<string, Partial<NameStyle>>).namestyle;
  if (typeof name?.id === "string" && isNameStyle(name.style))
    worn.namestyle = { id: name.id, style: name.style };
  const card = (value as Record<string, unknown>).cardcolor;
  if (typeof card === "string" && CARD_COLOR.test(card)) worn.cardcolor = card;
  return Object.keys(worn).length ? worn : null;
}

/** the store's name styles as the server sent them (only those the app draws) */
export function nameStylesFrom(value: unknown): NameStyleItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (item: NameStyleItem) =>
        item?.slot === "namestyle" &&
        typeof item.id === "string" &&
        typeof item.name === "string" &&
        isNameStyle(item.style) &&
        Number.isInteger(item.price),
    )
    .map((item: NameStyleItem) => ({
      id: item.id,
      slot: "namestyle" as const,
      style: item.style,
      name: item.name,
      price: item.price,
      ...payOf(item),
      vip: !!item.vip,
      owned: !!item.owned,
      usable: !!item.usable,
      ...packOf(item.pack),
    }));
}

/** the store's list as the server sent it, odd items left out */
export function catalogFrom(value: unknown): CosmeticItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (item: CosmeticItem) =>
        typeof item?.id === "string" &&
        COSMETIC_SLOTS.includes(item.slot) &&
        typeof item.name === "string" &&
        typeof item.file === "string" &&
        COSMETIC_FILE.test(item.file) &&
        typeof item.still === "string" &&
        COSMETIC_FILE.test(item.still) &&
        Number.isInteger(item.price),
    )
    .map((item: CosmeticItem) => {
      const slice = sliceFrom(item.slice);
      return {
        id: item.id,
        slot: item.slot,
        name: item.name,
        file: item.file,
        still: item.still,
        // a frame's border sizes (without them it isn't drawn)
        ...(slice ? { slice } : {}),
        // drawn past its box (a decoration or nameplate only)
        ...(item.big === true && BIG_SLOTS.includes(item.slot)
          ? { big: true }
          : {}),
        price: item.price,
        ...payOf(item),
        vip: !!item.vip,
        owned: !!item.owned,
        usable: !!item.usable,
        ...packOf(item.pack),
      };
    });
}
