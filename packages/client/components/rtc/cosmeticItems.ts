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
  /**
   * Konkord: the moving picture at the size it usually shows (a
   * decoration 120 px, a nameplate 320, an effect 340 wide), for the app to
   * decode less where it is enough (smallPicture)
   */
  small?: string;
  slice?: FrameSlice;
  /**
   * a frame: how deep the painted part of each side goes, [top, right,
   * bottom, left] in the picture's pixels (see frameInsets)
   */
  depth?: FrameDepth;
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

export type FrameDepth = [number, number, number, number];

/** a frame's painted depth, if it makes sense for its border sizes */
export function depthFrom(
  value: unknown,
  slice: FrameSlice | undefined,
): FrameDepth | undefined {
  if (!slice || !Array.isArray(value) || value.length !== 4) return undefined;
  // (each within its own side's border)
  return value.every(
    (n, i) =>
      typeof n === "number" &&
      Number.isFinite(n) &&
      n >= 0 &&
      n <= slice[i + 1],
  )
    ? (value as FrameDepth)
    : undefined;
}

/** how much of a frame's border sits outside the card, by default */
export const FRAME_OUTSIDE = 0.85;
/** how far a frame's paint may enter the card (the top, over the banner, more) */
export const FRAME_MAX_IN = 12;
export const FRAME_MAX_IN_TOP = 28;

/**
 * Konkord: where a frame's border goes around a card `width` px wide: the
 * inset of each side ([top, right, bottom, left], px, negative = outside)
 * and the border's width. Without its painted depth, a share of the border
 * (FRAME_OUTSIDE, or the frame's own 6th number) sits outside. With it (the
 * standard of "o aro não tampa"), the painted part touches
 * the card and enters it at most FRAME_MAX_IN px (FRAME_MAX_IN_TOP on top);
 * the transparent margin around the paint goes outside
 */
export function frameInsets(
  slice: FrameSlice,
  width: number,
  depth?: FrameDepth,
): { insets: number[]; borders: number[] } {
  const scale = width / slice[0];
  const outside = (slice[5] ?? FRAME_OUTSIDE * 100) / 100;
  const borders = slice.slice(1, 5).map((side) => side * scale);
  const insets = borders.map((border, i) => {
    // (a side painted only at its corners, depth 0: as before)
    if (!depth || !border || !depth[i]) return -border * outside;
    const paint = depth[i] * scale;
    // (at least 1 px over it: a hairline of the page between them otherwise)
    const inside = Math.min(
      Math.max(paint - border * outside, 1),
      i === 0 ? FRAME_MAX_IN_TOP : FRAME_MAX_IN,
    );
    // the paint's outer edge `paint` px from the border's outer edge: it sits
    // `inside` px over the card
    return inside - paint;
  });
  return { insets, borders };
}

/** a frame's pixel counted as paint (anything fainter is clear) */
const FRAME_PAINT_ALPHA = 40;
/** a frame's pixel that hides the card under it (a glow over the opening doesn't) */
const FRAME_COVER_ALPHA = 128;
/** the most a card's corner is rounded for a frame (a corner left open) */
export const FRAME_CORNER_MAX = 64;

/**
 * Konkord: how round each corner of a card `width`×`height` px is under
 * its frame ([top-left, top-right, bottom-right, bottom-left], px): the card
 * follows the curve of the frame's opening. A frame's opening has round
 * corners; the card's banner and boxes have square ones, which showed over
 * the frame's inner edge. The frame drawn as the page draws it (CSS
 * border-image: corners at scale, sides stretched), from its picture's
 * alpha (`w`×`h`, one byte per pixel); near each corner, the clear pixels
 * reached from the frame's outer edge are outside it, those reached from
 * further in are its opening. Where `frameInsets` puts the card, its corner
 * is rounded as far as it goes without cutting into the opening (what it
 * cuts is under the frame's paint, or outside it), at most FRAME_CORNER_MAX
 * px. `least`: nothing to measure
 */
export function frameCorners(
  alpha: ArrayLike<number>,
  w: number,
  h: number,
  slice: FrameSlice,
  width: number,
  height: number,
  depth: FrameDepth | undefined,
  least: number,
): [number, number, number, number] {
  const scale = width / slice[0];
  const [, top, right, bottom, left] = slice;
  const { insets, borders } = frameInsets(slice, width, depth);
  // the frame's box, and where a point of it comes from in the picture
  const W = width - insets[1] - insets[3];
  const H = height - insets[0] - insets[2];
  const [bt, br, bb, bl] = borders;
  if (!(W > bl + br && H > bt + bb) || w < left + right || h < top + bottom)
    return [least, least, least, least];
  const fromX = (x: number) =>
    x < bl
      ? x / scale
      : x >= W - br
        ? w - (W - x) / scale
        : left + ((x - bl) * (w - left - right)) / (W - bl - br);
  const fromY = (y: number) =>
    y < bt
      ? y / scale
      : y >= H - bb
        ? h - (H - y) / scale
        : top + ((y - bt) * (h - top - bottom)) / (H - bt - bb);
  const pick = (x: number, y: number) => {
    const px = Math.min(w - 1, Math.max(0, Math.floor(fromX(x + 0.5))));
    const py = Math.min(h - 1, Math.max(0, Math.floor(fromY(y + 0.5))));
    return alpha[py * w + px];
  };
  const corners: [boolean, boolean, number, number][] = [
    [false, false, insets[3], insets[0]],
    [true, false, insets[1], insets[0]],
    [true, true, insets[1], insets[2]],
    [false, true, insets[3], insets[2]],
  ];
  return corners.map(([flipX, flipY, insetX, insetY]) => {
    // the card's corner, from the frame box's corner
    const X = Math.max(0, -insetX);
    const Y = Math.max(0, -insetY);
    // the piece of the frame where that corner's rounding can reach
    const pw = Math.min(Math.ceil(X + FRAME_CORNER_MAX + 2), Math.floor(W / 2));
    const ph = Math.min(Math.ceil(Y + FRAME_CORNER_MAX + 2), Math.floor(H / 2));
    if (pw < 1 || ph < 1) return least;
    const piece = new Uint8Array(pw * ph);
    for (let v = 0; v < ph; v++)
      for (let u = 0; u < pw; u++)
        piece[v * pw + u] = pick(flipX ? W - 1 - u : u, flipY ? H - 1 - v : v);
    /** pixels under `below` joined to the seeds */
    const reach = (
      below: number,
      seeds: [number, number][],
      skip?: Uint8Array,
    ) => {
      const seen = new Uint8Array(pw * ph);
      const stack: number[] = [];
      const add = (u: number, v: number) => {
        const i = v * pw + u;
        if (seen[i] || skip?.[i] || piece[i] >= below) return;
        seen[i] = 1;
        stack.push(i);
      };
      for (const [u, v] of seeds) add(u, v);
      while (stack.length) {
        const i = stack.pop()!;
        const u = i % pw;
        const v = (i - u) / pw;
        if (u > 0) add(u - 1, v);
        if (u < pw - 1) add(u + 1, v);
        if (v > 0) add(u, v - 1);
        if (v < ph - 1) add(u, v + 1);
      }
      return seen;
    };
    const edge: [number, number][] = [];
    const inner: [number, number][] = [];
    for (let u = 0; u < pw; u++) {
      edge.push([u, 0]);
      inner.push([u, ph - 1]);
    }
    for (let v = 0; v < ph; v++) {
      edge.push([0, v]);
      inner.push([pw - 1, v]);
    }
    const outside = reach(FRAME_PAINT_ALPHA, edge);
    const opening = reach(FRAME_COVER_ALPHA, inner, outside);
    // a corner rounded by r leaves out a point (dx, dy) from it when
    // r > dx + dy + √(2·dx·dy)
    let r = FRAME_CORNER_MAX;
    for (let v = Math.floor(Y); v < ph; v++)
      for (let u = Math.floor(X); u < pw; u++)
        if (opening[v * pw + u]) {
          const dx = Math.max(0, u - X);
          const dy = Math.max(0, v - Y);
          r = Math.min(r, dx + dy + Math.sqrt(2 * dx * dy));
        }
    return Math.max(0, Math.floor(r));
  }) as [number, number, number, number];
}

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
  /** VIP now: a star after the name */
  vip?: true;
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

/**
 * Konkord: a decoration's small copy (120 px) when it shows at most about
 * that size on this screen (`size`: the photo's; the decoration is 120 %
 * of it, or 150 % when big); undefined: the full one
 */
export function smallDecoration(
  decoration: { small?: string; big?: boolean },
  size: number | undefined,
) {
  if (!decoration.small || !size) return undefined;
  const shown =
    size * (decoration.big ? 1.5 : 1.2) * (globalThis.devicePixelRatio || 1);
  return shown <= 132 ? decoration.small : undefined;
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
      if (typeof item.small === "string" && COSMETIC_FILE.test(item.small))
        worn[slot].small = item.small;
      const slice = sliceFrom(item.slice);
      if (slice) worn[slot].slice = slice;
      const depth = depthFrom(item.depth, slice);
      if (depth) worn[slot].depth = depth;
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
        ...(typeof item.small === "string" && COSMETIC_FILE.test(item.small)
          ? { small: item.small }
          : {}),
        // a frame's border sizes (without them it isn't drawn)
        ...(slice ? { slice } : {}),
        ...(depthFrom(item.depth, slice) ? { depth: item.depth } : {}),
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
