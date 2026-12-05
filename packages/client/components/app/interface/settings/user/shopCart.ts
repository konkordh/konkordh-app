import type {
  CosmeticBundle,
  CosmeticItem,
  CosmeticKit,
  CosmeticPack,
  NameStyleItem,
  ShopGoods,
} from "@revolt/rtc";

/**
 * Konkord: the shop's cart: pieces, packs and bundles (a category,
 * everything) paid at once. Our server prices and checks it again
 * (cosmetics.mjs cartOffer): nothing here is trusted there.
 */
export type CartLine = { kind: "item" | "pack" | "bundle"; id: string };

/** as many lines as our server takes in one cart (cosmetics.mjs) */
export const CART_MAX = 30;

export type ShopCatalog = {
  pieces: (CosmeticItem | NameStyleItem)[];
  packs: CosmeticPack[];
  bundles: CosmeticBundle[];
  /** pieces of my choice at one price */
  kit?: CosmeticKit;
};

/** what a thing costs this account: the VIP's price when there is one */
export const payOf = (thing: { price: number; pay?: number }) =>
  thing.pay ?? thing.price;

const same = (a: CartLine, b: CartLine) => a.kind === b.kind && a.id === b.id;

/** the packs a line pays for: the pack, or the ones a bundle still gives */
function packsOf(line: CartLine, catalog: ShopCatalog) {
  if (line.kind === "pack") return [line.id];
  if (line.kind === "bundle")
    return catalog.bundles.find((one) => one.id === line.id)?.missing ?? [];
  return [];
}

const pieceOf = (line: CartLine, catalog: ShopCatalog) =>
  line.kind === "item"
    ? catalog.pieces.find((one) => one.id === line.id)
    : undefined;

/** whether this can be bought now: for sale, and not mine already */
export function buyable(line: CartLine, catalog: ShopCatalog) {
  if (line.kind === "item") {
    const piece = pieceOf(line, catalog);
    return !!piece && piece.price > 0 && !piece.owned;
  }
  if (line.kind === "pack") {
    const pack = catalog.packs.find((one) => one.id === line.id);
    return !!pack && !pack.owned;
  }
  return !!catalog.bundles.find((one) => one.id === line.id)?.sold;
}

/** how a line reads in the cart */
export function lineName(line: CartLine, catalog: ShopCatalog) {
  if (line.kind === "item") return pieceOf(line, catalog)?.name ?? line.id;
  if (line.kind === "pack") {
    const pack = catalog.packs.find((one) => one.id === line.id);
    return pack ? `Pack ${pack.name}` : line.id;
  }
  return catalog.bundles.find((one) => one.id === line.id)?.name ?? line.id;
}

/**
 * the piece that pictures a line in the cart: the piece itself; a pack: the piece that
 * tells its theme best (see PICTURES); several packs: none (see bundleArt)
 */
export function lineArt(line: CartLine, catalog: ShopCatalog) {
  if (line.kind === "item") return pieceOf(line, catalog);
  if (line.kind !== "pack") return undefined;
  const inPack = catalog.pieces.filter((one) => one.pack === line.id);
  return (
    PICTURES.map((slot) => inPack.find((one) => one.slot === slot)).find(
      Boolean,
    ) ?? inPack[0]
  );
}

/**
 * The kinds of piece, from the one that tells a theme apart best to the one
 * that does it least: the nameplate has the theme's scene and figure, the
 * effect its figures; the rings around the photo and the card's frames look
 * alike from one theme to the next
 */
const PICTURES = ["nameplate", "effect", "decoration", "frame"];

/**
 * what buying a bundle gives, pictured: each pack it still gives, with that pack's
 * drawn piece (a pack of name styles alone has none: left out)
 */
export function bundleArt(id: string, catalog: ShopCatalog) {
  const bundle = catalog.bundles.find((one) => one.id === id);
  return (bundle?.missing ?? []).flatMap((pack) => {
    const piece = lineArt({ kind: "pack", id: pack }, catalog);
    const name = catalog.packs.find((one) => one.id === pack)?.name ?? pack;
    return piece && piece.slot !== "namestyle"
      ? [{ id: pack, name, piece }]
      : [];
  });
}

/** one thing inside a cart line: a pack of a bundle, a piece of a pack */
export type LinePart = {
  kind: "pack" | "item";
  id: string;
  name: string;
  /** what pictures it (a pack: its drawn piece) */
  piece?: CosmeticItem | NameStyleItem;
  /** a pack: how many pieces */
  count?: number;
  /** what it costs this account on its own; 0: not sold on its own */
  cents: number;
  /** mine already: buying the line doesn't pay for it */
  owned: boolean;
};

/**
 * Konkord: what a pack or a bundle in the cart gives, each with
 * its own price, what they would cost one by one, and the line's price.
 * A piece alone: nothing to open (null)
 */
export function lineContents(line: CartLine, catalog: ShopCatalog) {
  if (line.kind === "item") return null;
  if (line.kind === "bundle") {
    const bundle = catalog.bundles.find((one) => one.id === line.id);
    if (!bundle) return null;
    const parts: LinePart[] = bundle.missing.map((id) => {
      const pack = catalog.packs.find((one) => one.id === id);
      return {
        kind: "pack",
        id,
        name: pack?.name ?? id,
        piece: lineArt({ kind: "pack", id }, catalog),
        count: pack?.count,
        cents: pack ? payOf(pack) : 0,
        owned: !!pack?.owned,
      };
    });
    return { parts, apart: bundle.apart, cents: payOf(bundle) };
  }
  const pack = catalog.packs.find((one) => one.id === line.id);
  if (!pack) return null;
  const parts: LinePart[] = catalog.pieces
    .filter((one) => one.pack === line.id)
    .map((one) => ({
      kind: "item",
      id: one.id,
      name: one.name,
      piece: one,
      cents: one.price > 0 ? payOf(one) : 0,
      owned: one.owned,
    }));
  const apart = parts
    .filter((one) => !one.owned)
    .reduce((sum, one) => sum + one.cents, 0);
  return { parts, apart, cents: payOf(pack) };
}

/** what a line costs this account, and the catalog's price */
export function linePrice(line: CartLine, catalog: ShopCatalog) {
  const thing =
    line.kind === "item"
      ? pieceOf(line, catalog)
      : line.kind === "pack"
        ? catalog.packs.find((one) => one.id === line.id)
        : catalog.bundles.find((one) => one.id === line.id);
  return thing
    ? { cents: payOf(thing), full: thing.price }
    : { cents: 0, full: 0 };
}

/**
 * One more thing in the cart, never the same thing twice (our server
 * refuses a cart that pays twice for one thing):
 * - "has": it is there already; "covered": a pack or bundle in the cart
 *   gives it; "full": the cart takes no more; "no": it can't be bought;
 * - a pack takes its own pieces out of the cart, a bundle its packs, their
 *   pieces and any other bundle sharing a pack with it ("replaced").
 */
export function addToCart(
  lines: CartLine[],
  line: CartLine,
  catalog: ShopCatalog,
): {
  lines: CartLine[];
  said?: "has" | "covered" | "full" | "no" | "replaced";
} {
  if (lines.some((one) => same(one, line))) return { lines, said: "has" };
  if (!buyable(line, catalog)) return { lines, said: "no" };
  const inCart = new Set(lines.flatMap((one) => packsOf(one, catalog)));
  if (line.kind === "item") {
    const pack = pieceOf(line, catalog)?.pack;
    if (pack && inCart.has(pack)) return { lines, said: "covered" };
  }
  if (
    line.kind === "pack" &&
    lines.some(
      (one) => one.kind === "bundle" && packsOf(one, catalog).includes(line.id),
    )
  )
    return { lines, said: "covered" };
  const mine = new Set(packsOf(line, catalog));
  const kept = lines.filter((one) => {
    if (one.kind === "item") {
      const pack = pieceOf(one, catalog)?.pack;
      return !(pack && mine.has(pack));
    }
    // (a pack line only meets a bundle here; a bundle, another bundle)
    return !packsOf(one, catalog).some((id) => mine.has(id));
  });
  if (kept.length >= CART_MAX) return { lines, said: "full" };
  return {
    lines: [...kept, { kind: line.kind, id: line.id }],
    ...(kept.length < lines.length ? { said: "replaced" as const } : {}),
  };
}

export const removeFromCart = (lines: CartLine[], line: CartLine) =>
  lines.filter((one) => !same(one, line));

/** the lines that can still be bought (the rest was bought, or left the shop) */
export const pruneCart = (lines: CartLine[], catalog: ShopCatalog) =>
  lines.filter((line) => buyable(line, catalog));

/**
 * What the pieces of a cart cost together, as our server charges them
 * (cosmetics.mjs piecesCost). The kit: every `kit.count` of them cost the
 * kit's price instead of their own, the dearest first, when that is less
 * @param prices What each piece costs this account
 */
function piecesCost(prices: number[], kit?: CosmeticKit) {
  const each = [...prices].sort((a, b) => b - a);
  const sum = (list: number[]) => list.reduce((total, one) => total + one, 0);
  if (!kit) return { cents: sum(each), kits: 0 };
  let cents = 0;
  let kits = 0;
  for (let at = 0; at < each.length; at += kit.count) {
    const group = each.slice(at, at + kit.count);
    const asKit = group.length === kit.count && payOf(kit) < sum(group);
    cents += asKit ? payOf(kit) : sum(group);
    if (asKit) kits++;
  }
  return { cents, kits };
}

/**
 * What the cart costs this account (`cents`, the kit taken off), what it
 * would cost piece by piece at the catalog's prices (`full`), and how many
 * kits are in it
 */
export function cartTotal(lines: CartLine[], catalog: ShopCatalog) {
  let cents = 0;
  let full = 0;
  const pieces: number[] = [];
  for (const line of lines) {
    const price = linePrice(line, catalog);
    if (line.kind === "item") pieces.push(price.cents);
    else cents += price.cents;
    full += price.full;
  }
  const together = piecesCost(pieces, catalog.kit);
  return { cents: cents + together.cents, full, kits: together.kits };
}

/** how many more pieces close the cart's next kit (0: none, or no kit) */
export function kitMissing(lines: CartLine[], catalog: ShopCatalog) {
  const count = catalog.kit?.count;
  if (!count) return 0;
  const pieces = lines.filter((line) => line.kind === "item").length;
  return pieces ? (count - (pieces % count)) % count : 0;
}

/** what is asked of our server: the one thing, or a cart of them */
export function cartGoods(lines: CartLine[]): ShopGoods | undefined {
  if (!lines.length) return undefined;
  if (lines.length === 1) return { kind: lines[0].kind, id: lines[0].id };
  return {
    kind: "cart",
    lines: lines.map((line) => ({ kind: line.kind, id: line.id })),
  };
}

const KINDS = ["item", "pack", "bundle"];

/** a cart kept in this browser, as it was written; nonsense: empty */
export function cartFrom(saved: unknown): CartLine[] {
  if (!Array.isArray(saved)) return [];
  const lines: CartLine[] = [];
  for (const line of saved.slice(0, CART_MAX)) {
    if (
      line &&
      typeof line === "object" &&
      KINDS.includes(line.kind) &&
      typeof line.id === "string" &&
      /^[a-z0-9-]{1,40}$/.test(line.id) &&
      !lines.some((one) => same(one, line))
    )
      lines.push({ kind: line.kind, id: line.id });
  }
  return lines;
}
