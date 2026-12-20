import {
  type JSX,
  For,
  Match,
  Show,
  Switch,
  createEffect,
  createSignal,
  on,
  onCleanup,
  onMount,
} from "solid-js";
import { Portal } from "solid-js/web";

import { Trans, useLingui } from "@lingui/solid/macro";
import { css, cx } from "styled-system/css";

import { useClient } from "@revolt/client";
import { useDevice } from "@revolt/common";
import {
  type CosmeticBundle,
  type CosmeticItem,
  type CosmeticKit,
  type CosmeticPack,
  type CosmeticSlot,
  type NameStyleItem,
  type ShopGoods,
  type Worn,
  type WornItem,
  konkordVoice,
  setWorn,
} from "@revolt/rtc";
import { CARD_COLORS, smallDecoration } from "@revolt/rtc/cosmeticItems";
import { Avatar, Column, Text } from "@revolt/ui";
import {
  Nameplate,
  nameplateHost,
} from "@revolt/ui/components/features/profiles/Nameplate";
import { StyledName } from "@revolt/ui/components/features/profiles/NameStyle";
import {
  ProfileEffect,
  ProfileFrame,
  cardColorProps,
  useFrameCorners,
} from "@revolt/ui/components/features/profiles/ProfileCosmetics";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import {
  type CartLine,
  type ShopCatalog,
  CART_MAX,
  addToCart,
  bundleArt,
  cartFrom,
  cartGoods,
  cartTotal,
  kitMissing,
  lineArt,
  lineContents,
  lineName,
  linePrice,
  payOf,
  pruneCart,
  removeFromCart,
} from "./shopCart";
import {
  STOPPED_FOR_REFUNDS,
  bringAppToFront,
  inDesktopApp,
  openPayPage,
  payTab,
  settledCount,
  stoppedForRefunds,
  takeEnded,
  waitingOrder,
  watchOrder,
} from "./vipOrderWatch";

const money = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** the "pack" picked that lists the pieces of no pack (never a pack's id) */
const LOOSE = "(avulsas)";
/** the pack filter showing a whole category: this, then its id */
const IN_BUNDLE = "(categoria)";

const SLOT_ORDER: CosmeticSlot[] = [
  "decoration",
  "nameplate",
  "effect",
  "frame",
];

/** a piece's name in two: its theme ("Brasa") and its own ("fumaça") */
const nameParts = (name: string) => {
  const at = name.indexOf(" · ");
  return at < 0 ? ["", name] : [name.slice(0, at), name.slice(at + 3)];
};

/** what a thing costs: the catalog's price struck out when a VIP pays less */
function Price(props: { of: { price: number; pay?: number } }) {
  return (
    <Show when={props.of.pay !== undefined} fallback={money(props.of.price)}>
      <s class={oldPrice}>{money(props.of.price)}</s> {money(payOf(props.of))}
    </Show>
  );
}

/**
 * Konkord: in the list a piece shows
 * its first frame; the animated picture is fetched and played only while
 * the pointer is on its tile (all at once were ~100 MB, every one playing)
 */
function useHot(file: () => string) {
  const [hot, setHot] = createSignal(false);
  let over = false;
  return {
    hot,
    enter() {
      over = true;
      const picture = new Image();
      picture.onload = () => {
        if (over) setHot(true);
      };
      picture.src = file();
    },
    leave() {
      over = false;
      setHot(false);
    },
  };
}

/** the marks on a tile: worn now, mine, or its price */
/**
 * A tile's flags: "Em uso", "Seu", and the price. The price is always there;
 * a priced piece one may wear without
 * having bought it (his friends) says "Teste grátis" instead of "Seu"
 */
function TileMarks(props: {
  worn: boolean;
  item: { usable: boolean; owned: boolean; price: number };
  inCart: boolean;
  tag: JSX.Element;
}) {
  const trial = () =>
    props.item.usable && !props.item.owned && props.item.price > 0;
  return (
    <>
      <Show when={props.worn}>
        <span class={cx(tileMark, tileMarkWorn)}>Em uso</span>
      </Show>
      <Show when={props.item.usable && !props.worn}>
        <Show
          when={trial()}
          fallback={
            <span class={cx(tileMark, tileMarkMine)} data-owned>
              <Symbol size={13}>check</Symbol>
              Seu
            </span>
          }
        >
          <span class={cx(tileMark, tileMarkTrial)} data-trial>
            Teste grátis
          </span>
        </Show>
      </Show>
      <Show when={!props.item.usable}>
        <span class={tileLock}>
          <Symbol size={13}>{props.inCart ? "shopping_cart" : "lock"}</Symbol>
          {props.tag}
        </span>
      </Show>
      <Show when={trial()}>
        <span class={cx(tileLock, tilePriceOnly)} data-price>
          {props.tag}
        </span>
      </Show>
    </>
  );
}

/**
 * A piece wearing itself, in the shape it has on a profile: a ring around
 * the photo, a strip behind the name, a card
 * for an effect or a frame. `small`: in a row of examples
 */
function PieceArt(props: {
  item: CosmeticItem;
  animate?: boolean;
  photo?: string;
  who?: string;
  small?: boolean;
}) {
  return (
    <Switch
      fallback={
        <Avatar
          size={props.small ? 44 : TILE_PHOTO}
          src={props.photo}
          fallback={props.who}
          decoration={props.item}
          animateDecoration={!!props.animate}
        />
      }
    >
      <Match when={props.item.slot === "nameplate"}>
        <span
          class={cx(tilePlate, nameplateHost)}
          classList={{ [tilePlateSmall]: props.small }}
        >
          <Nameplate plate={props.item} animate={!!props.animate} />
          <span class={tilePlateName}>{props.who}</span>
        </span>
      </Match>
      <Match when={props.item.slot === "effect" || props.item.slot === "frame"}>
        <MiniCard
          width={props.small ? 40 : 64}
          height={props.small ? 52 : 84}
          effect={props.item.slot === "effect" ? props.item : undefined}
          frame={props.item.slot === "frame" ? props.item : undefined}
        />
      </Match>
    </Switch>
  );
}

/** the photo's size in a tile of the list */
const TILE_PHOTO = 68;

/** a piece in the list, wearing itself: still, playing under the pointer */
function PieceTile(props: {
  item: CosmeticItem;
  selected: boolean;
  worn: boolean;
  inCart: boolean;
  busy: boolean;
  tag: JSX.Element;
  photo?: string;
  who?: string;
  onPick: () => void;
}) {
  // (the picture the tile will draw: the small copy where it has one. The
  // full one fetched first, then the small one drawn: two downloads for a
  // hover)
  const { hot, enter, leave } = useHot(
    () =>
      (props.item.slot === "decoration"
        ? smallDecoration(props.item, TILE_PHOTO)
        : props.item.small) ?? props.item.file,
  );
  /** what is drawn: the piece, or (not under the pointer) only its still */
  const art = (): CosmeticItem =>
    hot()
      ? props.item
      : { ...props.item, file: props.item.still, small: undefined };
  const parts = () => nameParts(props.item.name);
  // (a tile turned off under the pointer is never told the pointer left)
  createEffect(() => {
    if (props.busy) leave();
  });
  // Konkord: a piece's picture comes when it nears the screen
  const [near, setNear] = createSignal(false);
  let button!: HTMLButtonElement;
  onMount(() => {
    if (typeof IntersectionObserver === "undefined") return setNear(true);
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setNear(true);
        seen.disconnect();
      },
      { rootMargin: "400px" },
    );
    seen.observe(button);
    onCleanup(() => seen.disconnect());
  });
  return (
    <button
      ref={button}
      type="button"
      class={tile}
      classList={{ [tileOn]: props.selected, [tileMine]: props.item.usable }}
      aria-selected={props.selected}
      title={props.item.name}
      data-cosmetic-host
      data-cosmetic-piece={props.item.id}
      disabled={props.busy}
      onPointerEnter={enter}
      onPointerLeave={leave}
      onFocus={enter}
      onBlur={leave}
      onClick={() => props.onPick()}
    >
      <span class={tileArt}>
        <Show when={near()}>
          <PieceArt
            item={art()}
            animate={hot()}
            photo={props.photo}
            who={props.who}
          />
        </Show>
      </span>
      <span class={tileText}>
        <Show when={parts()[0]}>
          <span class={tileTheme}>{parts()[0]}</span>
        </Show>
        <span class={tileName}>{parts()[1]}</span>
      </span>
      <TileMarks
        worn={props.worn}
        item={props.item}
        inCart={props.inCart}
        tag={props.tag}
      />
    </button>
  );
}

/**
 * Konkord: what
 * a cart line is, drawn small: the piece's still picture, a name in its
 * style (no more four pictures squeezed into one)
 */
function CartIcon(props: { piece?: CosmeticItem | NameStyleItem }) {
  return (
    <span class={cartIcon} aria-hidden="true" data-shop-cart-icon>
      <Switch fallback={<Symbol size={22}>grid_view</Symbol>}>
        <Match
          when={
            props.piece?.slot === "namestyle" && (props.piece as NameStyleItem)
          }
        >
          {(one) => (
            <StyledName
              style={one().style}
              name="Aa"
              fallback="Aa"
              play={false}
            />
          )}
        </Match>
        <Match when={props.piece as CosmeticItem | undefined}>
          {(one) => (
            <img
              class={one().slot === "nameplate" ? cartIconPlate : cartIconArt}
              src={one().still}
              alt=""
              draggable={false}
            />
          )}
        </Match>
      </Switch>
    </span>
  );
}

/**
 * Konkord: a soft light around what was just brought into
 * sight, for a couple of seconds (the page scrolls there first)
 */
function glow(el: HTMLElement) {
  const ring = "var(--md-sys-color-primary)";
  el.animate?.(
    [
      { boxShadow: `0 0 0 0 transparent` },
      { boxShadow: `0 0 0 3px ${ring}, 0 0 22px 4px ${ring}`, offset: 0.2 },
      { boxShadow: `0 0 0 3px ${ring}, 0 0 22px 4px ${ring}`, offset: 0.7 },
      { boxShadow: `0 0 0 0 transparent` },
    ],
    { duration: 2600, easing: "ease-out" },
  );
}

/** as many pictures as an offer's card draws (the rest are counted) */
const OFFER_ART = 8;

/**
 * Konkord: the packs an offer gives, pictured: a
 * piece of each with the pack's name under it; a click shows that pack.
 * The piece in its own shape, as on a profile
 */
function OfferArt(props: {
  of: { id: string; name: string; piece: CosmeticItem }[];
  photo?: string;
  who?: string;
  onPick: (id: string, piece: string) => void;
}) {
  return (
    <div class={offerArt} data-shop-offer-art>
      <For each={props.of.slice(0, OFFER_ART)}>
        {(one) => (
          <button
            type="button"
            class={offerTile}
            title={`Ver o pack ${one.name}`}
            data-shop-offer-piece={one.piece.id}
            onClick={() => props.onPick(one.id, one.piece.id)}
          >
            <PieceArt
              item={{ ...one.piece, file: one.piece.still, small: undefined }}
              photo={props.photo}
              who={props.who}
              small
            />
            <span class={cx(offerName, offerTileName)}>{one.name}</span>
          </button>
        )}
      </For>
      <Show when={props.of.length > OFFER_ART}>
        <span class={packInfo}>+{props.of.length - OFFER_ART} packs</span>
      </Show>
    </div>
  );
}

/** a change in the preview that isn't saved yet */
type Change = {
  slot: CosmeticSlot | "namestyle" | "cardcolor";
  /** null: nothing in that place */
  id: string | null;
  name: string;
  /** mine to wear (else it is only tried on) */
  usable: boolean;
};

/**
 * Konkord: profile customizations: a preview of how
 * others see you, and the pieces by kind. Our server decides what may be
 * worn (cosmetics.mjs). Sold in packs: each theme a pack with
 * all its pieces; a pack picked shows only its pieces.
 *
 * a click only shows the piece in the preview; nothing changes
 * for the others until "Salvar" ("Voltar ao que eu uso" drops the preview).
 * What is mine is marked. The shop: a piece, its pack, a category or
 * everything, bought at once or put in a cart and paid together; a VIP sees
 * the VIP's price.
 */
export function Cosmetics() {
  const { t } = useLingui();
  const client = useClient();
  const me = () => client()?.user;
  const [items, setItems] = createSignal<CosmeticItem[]>([]);
  const [nameStyles, setNameStyles] = createSignal<NameStyleItem[]>([]);
  const [packs, setPacks] = createSignal<CosmeticPack[]>([]);
  const [bundles, setBundles] = createSignal<CosmeticBundle[]>([]);
  /** Konkord: pieces of my choice at one price, in the cart */
  const [kit, setKit] = createSignal<CosmeticKit>();
  /** the VIP's discount in the shop (percent), and whether I have it now */
  const [discount, setDiscount] = createSignal(0);
  const [discounted, setDiscounted] = createSignal(false);
  /** the pack whose pieces are shown; "": every piece */
  const [pack, setPack] = createSignal("");
  const [mine, setMine] = createSignal<Worn>({});
  /** free for now: what I wear when charging starts stays mine */
  const [free, setFree] = createSignal(false);
  /** what the preview shows instead of what I wear, by kind; null: nothing */
  const [trying, setTrying] = createSignal<
    Partial<Record<CosmeticSlot, CosmeticItem | null>>
  >({});
  /** a name style in the preview; null: none */
  const [tryingName, setTryingName] = createSignal<NameStyleItem | null>();
  /** the card's colour in the preview (free for everyone); null: none */
  const [tryingCard, setTryingCard] = createSignal<string | null>();
  const [loaded, setLoaded] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [message, setMessage] = createSignal<string>();
  /**
   * Konkord (the shop): packs and pieces can be bought here
   * (our server says so: payments on, the free time over)
   */
  const [selling, setSelling] = createSignal(false);
  /**
   * the last thing looked at without having it: what the buy buttons offer.
   * Only ids: the piece and the pack are looked up in the catalog as it is
   * now
   */
  const [wanted, setWanted] = createSignal<{ item?: string; pack?: string }>();
  /** Mercado Pago's page of the order just made, should it not have opened */
  const [payLink, setPayLink] = createSignal<string>();
  /** the cart: things to pay for together (kept in this browser) */
  const [cart, setCart] = createSignal<CartLine[]>([]);
  /** the cart line opened to see what it gives */
  const [openLine, setOpenLine] = createSignal<string>();
  const lineKey = (line: CartLine) => `${line.kind}:${line.id}`;
  /**
   * Konkord: the piece just tapped, in a bar at the
   * bottom with its buttons: the preview and the buy buttons are screens
   * above the list, a tap seemed to do nothing
   */
  const [tapped, setTapped] = createSignal<string>();
  const device = useDevice();
  let alive = true;
  let packBannerRef: HTMLDivElement | undefined;
  let previewRef: HTMLDivElement | undefined;
  let loadedAt = 0;
  /**
   * the page back in sight: what I wear may have changed in
   * another tab, a price with my VIP: the catalog is asked again
   */
  const onBack = () => {
    if (
      document.visibilityState === "visible" &&
      loaded() &&
      !busy() &&
      Date.now() - loadedAt > 15_000
    )
      void load();
  };
  document.addEventListener("visibilitychange", onBack);
  window.addEventListener("focus", onBack);
  onCleanup(() => {
    alive = false;
    document.removeEventListener("visibilitychange", onBack);
    window.removeEventListener("focus", onBack);
  });

  const shop = (): ShopCatalog => ({
    pieces: [...items(), ...nameStyles()],
    packs: packs(),
    bundles: bundles(),
    kit: kit(),
  });
  /** what the cart costs, with its kits */
  const total = () => cartTotal(cart(), shop());
  /** what the kit's pieces cost one by one, when every piece costs the same */
  const kitApart = () => {
    const prices = new Set(
      shop()
        .pieces.filter((piece) => piece.price > 0)
        .map((piece) => payOf(piece)),
    );
    const one = kit();
    return one && prices.size === 1 ? one.count * [...prices][0] : undefined;
  };
  /**
   * An example for the kit: the first theme with a piece of each
   * kind still to buy, one of each
   */
  const kitArt = () => {
    const sold = items().filter((piece) => piece.price > 0 && !piece.owned);
    for (const pack of packs()) {
      const pieces = SLOT_ORDER.flatMap(
        (slot) =>
          sold.find((piece) => piece.pack === pack.id && piece.slot === slot) ??
          [],
      );
      if (pieces.length === SLOT_ORDER.length)
        return { theme: pack.name, pieces };
    }
  };
  /** (no account known yet: nothing kept, never a cart shared by accounts) */
  const cartKey = () => {
    const id = me()?.id;
    return id ? `konkord-shop-cart:${id}` : undefined;
  };
  function keepCart(lines: CartLine[]) {
    setCart(lines);
    try {
      const key = cartKey();
      if (!key) return;
      if (lines.length) localStorage.setItem(key, JSON.stringify(lines));
      else localStorage.removeItem(key);
    } catch {
      // (a browser without storage: the cart lasts while the page is open)
    }
  }

  /** @returns whether the catalog came */
  async function load() {
    try {
      const catalog = await konkordVoice.cosmeticsCatalog();
      if (!alive) return false;
      loadedAt = Date.now();
      setItems(catalog.items);
      setNameStyles(catalog.nameStyles);
      setPacks(catalog.packs);
      setBundles(catalog.bundles);
      setKit(catalog.kit);
      setDiscount(catalog.discount);
      setDiscounted(catalog.discounted);
      // (a change being saved right now is newer than this answer)
      if (!busy()) setMine(catalog.mine);
      setFree(catalog.free);
      setSelling(catalog.selling);
      // what is in the preview, as the catalog has it now (just bought: mine)
      const next: Partial<Record<CosmeticSlot, CosmeticItem | null>> = {};
      for (const [slot, tried] of Object.entries(trying()) as [
        CosmeticSlot,
        CosmeticItem | null,
      ][]) {
        if (!tried) next[slot] = tried;
        else {
          // (a piece that left the catalog leaves the preview too)
          const now = catalog.items.find((one) => one.id === tried.id);
          if (now) next[slot] = now;
        }
      }
      setTrying(next);
      const name = tryingName();
      if (name)
        setTryingName(catalog.nameStyles.find((one) => one.id === name.id));
      // the cart without what was bought meanwhile, or left the shop
      if (cart().length) keepCart(pruneCart(cart(), shop()));
      return true;
    } catch {
      return false;
    }
  }

  onMount(async () => {
    const came = await load();
    if (!alive) return;
    if (!came)
      setMessage(t`Couldn't load the customizations. Try again in a moment.`);
    else
      try {
        const key = cartKey();
        const saved = key && localStorage.getItem(key);
        if (saved) keepCart(pruneCart(cartFrom(JSON.parse(saved)), shop()));
      } catch {
        // (nothing kept, or it can't be read: an empty cart)
      }
    setLoaded(true);
    // (a purchase that ended while this page was closed)
    showEnded();
  });

  /** in the preview right now */
  const isTried = (id: string) =>
    Object.values(trying()).some((tried) => tried?.id === id) ||
    tryingName()?.id === id;

  /** the buy buttons for what is being looked at: the piece, and its pack */
  const offers = () => {
    const want = wanted();
    if (!selling() || !want) return [];
    const list: {
      goods: CartLine;
      label: string;
      what: string;
      of: { price: number; pay?: number };
    }[] = [];
    const item = want.item
      ? (items().find((one) => one.id === want.item) ??
        nameStyles().find((one) => one.id === want.item))
      : undefined;
    if (item && !item.usable && item.price && isTried(item.id))
      list.push({
        goods: { kind: "item", id: item.id },
        label: `Comprar ${item.name}`,
        what: item.name,
        of: item,
      });
    const packId = want.pack ?? item?.pack;
    const inPack = packs().find((p) => p.id === packId);
    if (inPack && !inPack.owned)
      list.push({
        goods: { kind: "pack", id: inPack.id },
        label: `Comprar o pack ${inPack.name} (${inPack.count} peças)`,
        what: `Pack ${inPack.name}`,
        of: inPack,
      });
    return list;
  };
  /** the pack on offer, when its pieces aren't the ones listed already */
  const offeredPack = () => {
    const id = offers().find((offer) => offer.goods.kind === "pack")?.goods.id;
    return id && id !== pack() ? packs().find((p) => p.id === id) : undefined;
  };
  const inCart = (kind: CartLine["kind"], id: string) =>
    cart().some((line) => line.kind === kind && line.id === id);
  /** a pack or a bundle in the cart gives this piece */
  const cartHas = (item: { id: string; pack?: string }) =>
    inCart("item", item.id) ||
    cart().some(
      (line) =>
        (line.kind === "pack" && line.id === item.pack) ||
        (line.kind === "bundle" &&
          !!item.pack &&
          !!bundles()
            .find((one) => one.id === line.id)
            ?.missing.includes(item.pack)),
    );

  function addCart(line: CartLine) {
    const out = addToCart(cart(), line, shop());
    keepCart(out.lines);
    setMessage(
      out.said === "has"
        ? "Isso já está no carrinho."
        : out.said === "covered"
          ? "Isso já vem num pack que está no carrinho."
          : out.said === "full"
            ? `O carrinho leva até ${CART_MAX} itens: pague este e faça outro.`
            : out.said === "no"
              ? "Isso não pode ser comprado agora."
              : out.said === "replaced"
                ? "No carrinho. Tirei dele o que já vem junto, para você não pagar duas vezes."
                : "No carrinho. Pode continuar escolhendo e pagar tudo de uma vez.",
    );
  }

  /**
   * Buying: our server makes the order at its own price and the page opened
   * is Mercado Pago's (as the VIP is bought, Vip.tsx)
   */
  async function buy(goods: ShopGoods, what: string) {
    if (busy()) return;
    setMessage();
    setPayLink();
    setBusy(true);
    // (a tab opened right away, on the click: one opened after waiting for
    // our server is blocked as a pop-up. The desktop app opens the browser)
    const tab = payTab();
    const shownPrice =
      goods.kind === "cart"
        ? cartTotal(goods.lines, shop()).cents
        : linePrice(goods, shop()).cents;
    try {
      const { order, url, cents } = await konkordVoice.shopOrder(goods);
      const opened = openPayPage(tab, url);
      watchOrder(
        order,
        {
          status: (id) => konkordVoice.vipOrderStatus(id),
          bringToFront: bringAppToFront,
        },
        { kind: "shop", what },
      );
      if (!alive) return;
      // (the link stays either way: a browser that blocked the page, a tab
      // closed by mistake. Review It said "opened" when nothing had)
      setPayLink(url);
      const changed =
        cents !== undefined && shownPrice > 0 && cents !== shownPrice;
      setMessage(
        (changed
          ? `Atenção: o valor desta compra é ${money(cents)} (o preço mudou desde que esta página abriu). `
          : "") +
          (opened || inDesktopApp()
            ? "A página do Mercado Pago abriu no navegador. Depois de pagar, volte aqui: a compra aparece sozinha."
            : "O navegador não deixou abrir a página do Mercado Pago. Use o link abaixo; depois de pagar, volte aqui: a compra aparece sozinha."),
      );
      if (changed) void load();
    } catch (err) {
      tab?.close();
      if (!alive) return;
      const status = (err as { status?: number }).status;
      setMessage(
        stoppedForRefunds(err)
          ? STOPPED_FOR_REFUNDS
          : status === 409
            ? "Algo disso já é seu, ou a compra já está sendo aberta. Espere uns segundos."
            : status === 429
              ? "Muitas compras abertas: espere um pouco ou pague uma delas."
              : status === 403
                ? "A compra não está disponível para esta conta. Fale com a gente no grupo Konkordh."
                : status === 400 && goods.kind === "cart"
                  ? "Algo no carrinho mudou na loja. Atualizei a lista: confira o carrinho e tente de novo."
                  : "Não deu para abrir o pagamento. Tente de novo em instantes.",
      );
      // (what is mine, or for sale, isn't what this page thought)
      if (status === 409 || status === 400) void load();
    } finally {
      if (alive) setBusy(false);
    }
  }

  function payCart() {
    const goods = cartGoods(cart());
    if (!goods) return;
    void buy(
      goods,
      cart().length === 1
        ? lineName(cart()[0], shop())
        : `o carrinho (${cart().length} itens)`,
    );
  }

  /**
   * Says how the purchases watched (vipOrderWatch.ts) ended, each by its
   * name, also the ones that ended while this page was closed
   */
  function showEnded() {
    if (!alive) return;
    const ended = takeEnded("shop");
    if (!ended.length) return;
    if (!waitingOrder("shop")) setPayLink();
    // (what was only tried on stays in the preview: now it can be saved)
    if (ended.some((end) => end.status === "paid")) setWanted();
    setMessage(
      ended
        .map((end) => {
          const what = end.what ?? "a compra";
          return end.status === "paid"
            ? `Compra confirmada: ${what}. Já é seu: escolha e clique em Salvar. Suas compras ficam em Configurações → Apoiador.`
            : end.status === "expired" || end.status === "failed"
              ? `O pagamento de ${what} não foi concluído. Pode tentar de novo.`
              : end.status === "unknown"
                ? `Não deu para confirmar o pagamento de ${what} agora. Veja em Configurações → Apoiador em alguns minutos.`
                : `A compra de ${what} não foi confirmada. Veja em Configurações → Apoiador ou fale com a gente no #ajuda do grupo Konkordh.`;
        })
        .join(" "),
    );
  }

  // an order watched was settled: what is mine changed
  createEffect(
    on(
      settledCount,
      async () => {
        await load();
        showEnded();
      },
      { defer: true },
    ),
  );

  const slotName = (slot: CosmeticSlot) =>
    slot === "decoration"
      ? t`Avatar decoration`
      : slot === "nameplate"
        ? t`Nameplate`
        : slot === "effect"
          ? t`Profile effect`
          : t`Profile frame`;
  /** Konkord: a kind in one word */
  const slotShort = (slot: CosmeticSlot) =>
    slot === "decoration"
      ? t`Decoration`
      : slot === "nameplate"
        ? t`Plate`
        : slot === "effect"
          ? t`Effect`
          : t`Frame`;

  /** Konkord: a category shown whole, all its packs' pieces */
  const pickedBundle = () =>
    pack().startsWith(IN_BUNDLE)
      ? bundles().find((one) => one.id === pack().slice(IN_BUNDLE.length))
      : undefined;
  const inPack = (item: { pack?: string }) =>
    !pack() ||
    (pack() === LOOSE
      ? !item.pack
      : pickedBundle()
        ? !!item.pack && pickedBundle()!.packs.includes(item.pack)
        : item.pack === pack());
  const shownItems = () => items().filter(inPack);
  const shownStyles = () => nameStyles().filter(inPack);
  const pickedPack = () => packs().find((p) => p.id === pack());

  /** how many pieces a category's packs have */
  const bundlePieces = (bundle: CosmeticBundle) =>
    packs()
      .filter((p) => bundle.packs.includes(p.id))
      .reduce((sum, p) => sum + p.count, 0);

  /** a category's pieces listed, its banner in sight, glowing a moment */
  function showBundle(id: string) {
    setPack(IN_BUNDLE + id);
    requestAnimationFrame(() => {
      if (!packBannerRef) return;
      packBannerRef.scrollIntoView({ block: "start", behavior: "smooth" });
      glow(packBannerRef);
    });
  }

  const slots = () =>
    SLOT_ORDER.filter((slot) =>
      shownItems().some((item) => item.slot === slot),
    );

  /** a pack's first piece of each kind, and its name style */
  function packPieces(p: CosmeticPack) {
    const next: Partial<Record<CosmeticSlot, CosmeticItem>> = {};
    for (const slot of SLOT_ORDER) {
      const first = items().find((i) => i.slot === slot && i.pack === p.id);
      if (first) next[slot] = first;
    }
    return { pieces: next, name: nameStyles().find((i) => i.pack === p.id) };
  }

  /** every piece of the pack can be put on (free for now, or owned) */
  const packUsable = (p: CosmeticPack) => {
    const { pieces, name } = packPieces(p);
    const all = [...Object.values(pieces), ...(name ? [name] : [])];
    return all.length > 0 && all.every((item) => item?.usable);
  };

  /** a pack on me in the preview: its first piece of each kind */
  function tryPack(p: CosmeticPack) {
    const next: Partial<Record<CosmeticSlot, CosmeticItem | null>> =
      packPieces(p).pieces;
    setTrying(next);
    // no name style in this pack: back to mine (not another pack's)
    setTryingName(nameStyles().find((i) => i.pack === p.id));
    setWanted({ pack: p.id });
    setMessage(
      packUsable(p)
        ? `O pack ${p.name} está na prévia. Clique em Salvar para usar.`
        : free()
          ? `Só provando o pack ${p.name}. Clique em cada peça para usar.`
          : selling()
            ? `Só provando: o pack ${p.name} custa ${money(payOf(p))}.`
            : t`Only trying it on: the ${p.name} pack will be sold in the shop for ${money(p.price)}.`,
    );
  }

  /**
   * the pack's pieces listed, the pack in sight (to look at each one).
   * With `piece`, that piece in sight, glowing for a moment
   */
  function showPack(id: string, piece?: string) {
    setPack(id);
    requestAnimationFrame(() => {
      const tile = piece
        ? document.querySelector<HTMLElement>(
            `[data-cosmetic-piece="${CSS.escape(piece)}"]`,
          )
        : null;
      const target = tile ?? packBannerRef;
      if (!target) return;
      target.scrollIntoView({
        block: tile ? "center" : "start",
        behavior: "smooth",
      });
      glow(target);
    });
  }

  /** what the preview shows in a kind: what is tried on, else what is worn */
  const shown = (slot: CosmeticSlot) => {
    const tried = trying()[slot];
    if (tried !== undefined) return tried ?? undefined;
    return mine()[slot];
  };
  const selected = (slot: CosmeticSlot) => shown(slot)?.id ?? null;
  const shownName = () => {
    const tried = tryingName();
    return tried !== undefined ? (tried ?? undefined) : mine().namestyle;
  };
  const myName = () => me()?.displayName ?? me()?.username ?? "";
  const shownCard = () => {
    const tried = tryingCard();
    return tried !== undefined ? (tried ?? undefined) : mine().cardcolor;
  };
  /** a colour in the preview (the one I wear again: nothing to save) */
  function pickCard(color: string | null) {
    setMessage();
    if ((mine().cardcolor ?? null) === color) setTryingCard(undefined);
    else setTryingCard(color);
  }

  function stopTrying(slot: CosmeticSlot) {
    const next = { ...trying() };
    delete next[slot];
    setTrying(next);
  }

  /** what the preview shows that isn't what I wear */
  const changes = (): Change[] => {
    const list: Change[] = [];
    for (const slot of SLOT_ORDER) {
      const tried = trying()[slot];
      if (
        tried === undefined ||
        (tried?.id ?? null) === (mine()[slot]?.id ?? null)
      )
        continue;
      list.push({
        slot,
        id: tried?.id ?? null,
        name: tried?.name ?? "",
        usable: !tried || tried.usable,
      });
    }
    const name = tryingName();
    if (
      name !== undefined &&
      (name?.id ?? null) !== (mine().namestyle?.id ?? null)
    )
      list.push({
        slot: "namestyle",
        id: name?.id ?? null,
        name: name?.name ?? "",
        usable: !name || name.usable,
      });
    const card = tryingCard();
    if (card !== undefined && card !== (mine().cardcolor ?? null))
      list.push({
        slot: "cardcolor",
        id: card,
        name: "cor do cartão",
        usable: true,
      });
    return list;
  };
  const toSave = () => changes().filter((change) => change.usable);
  const onlyTried = () => changes().filter((change) => !change.usable);

  /** back to what I wear: the preview dropped, nothing saved */
  function reset() {
    setTrying({});
    setTryingName(undefined);
    setTryingCard(undefined);
    setWanted();
    setMessage();
  }

  /** what is mine in the preview is put on for everyone to see */
  async function save() {
    if (busy()) return;
    setMessage();
    let failed = false;
    for (const change of toSave()) {
      if (!(await wear(change.slot, change.id))) {
        failed = true;
        continue;
      }
      if (!alive) return;
      if (change.slot === "namestyle") setTryingName(undefined);
      else if (change.slot === "cardcolor") setTryingCard(undefined);
      else stopTrying(change.slot);
    }
    if (!alive || failed) return;
    const left = onlyTried();
    setMessage(
      left.length
        ? `Salvo. Continua só na prévia o que ainda não é seu: ${left.map((change) => change.name).join(", ")}.`
        : "Salvo: todos já veem.",
    );
  }

  /** why a piece is only tried on: its price, VIP, or its pack */
  function onlyTrying(item: CosmeticItem | NameStyleItem) {
    const inPack = packs().find((p) => p.id === item.pack);
    // Konkord: the shop is open: the buttons below sell it
    if (selling() && (item.price || inPack))
      return item.price
        ? inPack
          ? `Só provando: ${item.name} custa ${money(payOf(item))}, ou vem no pack ${inPack.name} (${money(payOf(inPack))}).`
          : `Só provando: ${item.name} custa ${money(payOf(item))}.`
        : `Só provando: ${item.name} vem no pack ${inPack!.name} (${money(payOf(inPack!))}).`;
    return item.price
      ? t`Only trying it on: ${item.name} will be sold in the shop for ${money(item.price)}.`
      : item.vip || !inPack
        ? t`Only trying it on: ${item.name} comes with VIP.`
        : t`Only trying it on: ${item.name} comes in the ${inPack.name} pack (${money(inPack.price)}).`;
  }
  /** the price tag on a piece I can't use */
  const tag = (item: CosmeticItem | NameStyleItem) =>
    item.price ? money(payOf(item)) : item.vip || !item.pack ? "VIP" : t`Pack`;

  /** a click on a piece: into the preview, nothing saved */
  function pick(slot: CosmeticSlot, item: CosmeticItem | null) {
    setMessage();
    setTapped(item?.id);
    if ((mine()[slot]?.id ?? null) === (item?.id ?? null)) stopTrying(slot);
    else setTrying({ ...trying(), [slot]: item });
    if (item && !item.usable) {
      setWanted({ item: item.id });
      setMessage(onlyTrying(item));
    }
  }

  /** a name style: the same, without a picture */
  function pickName(item: NameStyleItem | null) {
    setMessage();
    setTapped(item?.id);
    if ((mine().namestyle?.id ?? null) === (item?.id ?? null))
      setTryingName(undefined);
    else setTryingName(item);
    if (item && !item.usable) {
      setWanted({ item: item.id });
      setMessage(onlyTrying(item));
    }
  }

  /** @returns whether it was saved */
  async function wear(
    slot: CosmeticSlot | "namestyle" | "cardcolor",
    item: string | null,
  ) {
    setBusy(true);
    try {
      const worn = await konkordVoice.wearCosmetic(slot, item);
      if (!alive) return false;
      setMine(worn);
      const id = me()?.id;
      if (id) setWorn(id, worn);
      return true;
    } catch {
      if (alive) setMessage(t`Couldn't change it. Try again in a moment.`);
      return false;
    } finally {
      if (alive) setBusy(false);
    }
  }

  /** a small "into the cart" button beside a buy button */
  const CartButton = (props: { line: CartLine }) => (
    <Show when={!inCart(props.line.kind, props.line.id)}>
      <button
        type="button"
        class={chip}
        disabled={busy()}
        title="Colocar no carrinho, para pagar tudo de uma vez"
        data-shop-add={`${props.line.kind}:${props.line.id}`}
        onClick={() => addCart(props.line)}
      >
        <Symbol size={16}>add_shopping_cart</Symbol>
        Carrinho
      </button>
    </Show>
  );

  /** the piece in the phone's bar: tapped, on a phone, still in the preview */
  const tappedNow = () => {
    const id = tapped();
    if (!id || device.layout() !== "phone" || !isTried(id)) return;
    return (
      items().find((one) => one.id === id) ??
      nameStyles().find((one) => one.id === id)
    );
  };

  return (
    // (data-settings-wide: the page takes the window's width, see Content.tsx)
    <Column gap="lg" data-settings-wide="">
      <Text>
        <Trans>
          Pieces that show around your photo and behind your name, for everyone
          using Konkordh. They go with your photo and banner from Stoat
          (including a group's own photo).
        </Trans>{" "}
        Clique numa peça para ver como fica; só muda para os outros quando você
        clicar em Salvar.
      </Text>

      {/* how others see you */}
      <div
        class={preview}
        data-cosmetic-host
        data-name-preview
        ref={previewRef}
      >
        <Avatar
          size={80}
          src={me()?.animatedAvatarURL}
          fallback={me()?.displayName}
          decoration={shown("decoration")}
          animateDecoration
        />
        <div class={cx(previewRow, nameplateHost)}>
          <Nameplate plate={shown("nameplate")} animate />
          <Avatar
            size={32}
            src={me()?.avatarURL}
            fallback={me()?.displayName}
            decoration={shown("decoration")}
            animateDecoration
          />
          <span class={previewName}>
            <StyledName
              style={shownName()?.style}
              name={myName()}
              fallback={myName()}
            />
          </span>
        </div>
        <MiniCard
          width={150}
          height={196}
          effect={shown("effect")}
          frame={shown("frame")}
          photo={me()?.avatarURL}
          name={me()?.displayName}
          nameStyle={shownName()?.style}
          cardColor={shownCard()}
        />
        {/* Konkord: nothing changes until it is saved */}
        <div class={previewActions}>
          <span class={packInfo} data-cosmetic-status>
            <Show
              when={changes().length}
              fallback="É assim que os outros veem você."
            >
              <Show
                when={toSave().length}
                fallback="Só provando: o que está na prévia ainda não é seu."
              >
                {toSave().length === 1
                  ? "1 mudança ainda não salva."
                  : `${toSave().length} mudanças ainda não salvas.`}
              </Show>
            </Show>
          </span>
          <button
            type="button"
            class={buyButton}
            disabled={busy() || !toSave().length}
            data-cosmetic-save
            onClick={() => void save()}
          >
            <Symbol size={16}>check</Symbol>
            Salvar
          </button>
          <button
            type="button"
            class={chip}
            disabled={busy() || !changes().length}
            data-cosmetic-reset
            onClick={reset}
          >
            <Symbol size={16}>undo</Symbol>
            Voltar ao que eu uso
          </button>
        </div>
      </div>

      <Show when={message()}>
        <Text>{message()}</Text>
      </Show>

      {/* Konkord: the shop: what is being tried on, for sale */}
      <Show when={offers().length || (selling() && waitingOrder("shop"))}>
        <div class={buyBar} data-shop-offers>
          <For each={offers()}>
            {(offer) => (
              <span class={buyPair}>
                <button
                  type="button"
                  class={buyButton}
                  disabled={busy()}
                  data-shop-buy={`${offer.goods.kind}:${offer.goods.id}`}
                  onClick={() => void buy(offer.goods, offer.what)}
                >
                  <Symbol size={16}>shopping_cart</Symbol>
                  {offer.label} · <Price of={offer.of} />
                </button>
                <CartButton line={offer.goods} />
              </span>
            )}
          </For>
          <Show when={offeredPack()}>
            {(p) => (
              <button
                type="button"
                class={chip}
                data-shop-see-pack={p().id}
                onClick={() => showPack(p().id)}
              >
                <Symbol size={16}>grid_view</Symbol>
                Ver as {p().count} peças do pack {p().name}
              </button>
            )}
          </Show>
          <Show when={waitingOrder("shop")}>
            <span class={packInfo}>
              Esperando o pagamento…
              <Show when={payLink()}>
                {" "}
                <a
                  href={payLink()}
                  target="_blank"
                  rel="noreferrer"
                  data-shop-pay-link
                >
                  A página não abriu? Clique aqui para pagar.
                </a>
              </Show>
            </span>
          </Show>
          <span class={packInfo}>
            Pagamento pelo Mercado Pago. Fica na sua conta. Arrependimento em
            até 7 dias: em Configurações → Apoiador (antes de usar) ou no #ajuda
            do grupo Konkordh.
          </span>
        </div>
      </Show>

      {/* Konkord: the cart: several things, one payment */}
      <Show when={selling() && cart().length}>
        <div class={cartBar} data-shop-cart>
          <span class={packTitle}>
            <Symbol size={18}>shopping_cart</Symbol> Carrinho ({cart().length})
          </span>
          <For each={cart()}>
            {(line) => (
              <span class={cartLine}>
                {/* (a category was four pictures squeezed
                    into one: one picture, the rest under "Detalhes") */}
                <CartIcon
                  piece={
                    lineArt(line, shop()) ??
                    bundleArt(line.id, shop())[0]?.piece
                  }
                />
                {lineName(line, shop())} ·{" "}
                {money(linePrice(line, shop()).cents)}
                <Show when={lineContents(line, shop())}>
                  <button
                    type="button"
                    class={cartDetails}
                    aria-expanded={openLine() === lineKey(line)}
                    data-shop-cart-details={lineKey(line)}
                    onClick={() =>
                      setOpenLine(
                        openLine() === lineKey(line)
                          ? undefined
                          : lineKey(line),
                      )
                    }
                  >
                    Detalhes
                    <Symbol size={14}>
                      {openLine() === lineKey(line)
                        ? "expand_less"
                        : "expand_more"}
                    </Symbol>
                  </button>
                </Show>
                <button
                  type="button"
                  class={cartRemove}
                  disabled={busy()}
                  title="Tirar do carrinho"
                  aria-label={`Tirar ${lineName(line, shop())} do carrinho`}
                  onClick={() => keepCart(removeFromCart(cart(), line))}
                >
                  <Symbol size={14}>close</Symbol>
                </button>
              </span>
            )}
          </For>
          {/* Konkord */}
          <Show
            when={(() => {
              const line = cart().find((one) => lineKey(one) === openLine());
              const inside = line && lineContents(line, shop());
              return line && inside ? { line, ...inside } : undefined;
            })()}
          >
            {(open) => (
              <div class={cartOpen} data-shop-cart-open>
                <span class={packInfo}>
                  {lineName(open().line, shop())}:{" "}
                  {open().line.kind === "bundle"
                    ? `${open().parts.length} packs`
                    : `${open().parts.length} peças`}
                </span>
                <div class={cartParts}>
                  <For each={open().parts}>
                    {(part) => (
                      <button
                        type="button"
                        class={cartPart}
                        classList={{ [cartPartMine]: part.owned }}
                        title={
                          part.kind === "pack"
                            ? `Ver o pack ${part.name}`
                            : part.name
                        }
                        data-shop-cart-part={part.id}
                        onClick={() =>
                          part.kind === "pack"
                            ? showPack(part.id)
                            : showPack(open().line.id, part.id)
                        }
                      >
                        <Show
                          when={part.piece?.slot !== "namestyle" && part.piece}
                          fallback={
                            <StyledName
                              style={(part.piece as NameStyleItem)?.style}
                              name={myName() || "Aa"}
                              fallback="Aa"
                              play={false}
                            />
                          }
                        >
                          <PieceArt
                            item={{
                              ...(part.piece as CosmeticItem),
                              file: (part.piece as CosmeticItem).still,
                            }}
                            photo={me()?.avatarURL}
                            who={myName()}
                            small
                          />
                        </Show>
                        <span class={offerName}>
                          {part.kind === "pack"
                            ? part.name
                            : nameParts(part.name)[1]}
                        </span>
                        <span class={cartPartPrice}>
                          {part.owned
                            ? "Já é seu"
                            : part.cents
                              ? `${part.count ? `${part.count} peças · ` : ""}${money(part.cents)}`
                              : "Só no pack"}
                        </span>
                      </button>
                    )}
                  </For>
                </div>
                <span class={packInfo} data-shop-cart-saving>
                  {open().line.kind === "bundle" ? "Um a um" : "Uma a uma"}{" "}
                  sairia {money(open().apart)} · {lineName(open().line, shop())}{" "}
                  por {money(open().cents)}
                  {open().apart > open().cents
                    ? ` · você economiza ${money(open().apart - open().cents)}`
                    : ""}
                </span>
              </div>
            )}
          </Show>
          {/* Konkord: the kit, said where it is paid */}
          <Show when={kit()}>
            {(one) => (
              <Show when={total().kits || kitMissing(cart(), shop())}>
                <span class={packInfo} data-shop-cart-kit>
                  {total().kits
                    ? `Pack montado por você: ${one().count} peças por ${money(payOf(one()))}${total().kits > 1 ? ` (${total().kits} packs)` : ""}. `
                    : ""}
                  {kitMissing(cart(), shop())
                    ? `Com mais ${kitMissing(cart(), shop())} ${kitMissing(cart(), shop()) === 1 ? "peça" : "peças"}, ${total().kits ? "outras " : ""}${one().count} saem por ${money(payOf(one()))}.`
                    : ""}
                </span>
              </Show>
            )}
          </Show>
          <span class={packSpace} />
          <button
            type="button"
            class={buyButton}
            disabled={busy()}
            data-shop-cart-pay
            onClick={payCart}
          >
            <Symbol size={16}>payments</Symbol>
            Pagar o carrinho ·{" "}
            <Price
              of={{
                price: total().full,
                ...(total().cents < total().full ? { pay: total().cents } : {}),
              }}
            />
          </button>
          <button
            type="button"
            class={chip}
            disabled={busy()}
            onClick={() => keepCart([])}
          >
            Esvaziar
          </button>
        </div>
      </Show>

      {/* Konkord: a category for one price, and everything */}
      <Show
        when={selling() && (kit() || bundles().some((bundle) => bundle.sold))}
      >
        <Column gap="sm">
          <Text class="title" size="small">
            Ofertas
          </Text>
          
          <Show when={bundles().some((bundle) => bundle.sold)}>
            <Text size="small">
              <span data-shop-bundle-note>
                Categoria e Tudo da loja valem para os packs que existem hoje;
                os lançados depois e as peças avulsas (sem pack) não entram.
              </span>
            </Text>
          </Show>
          <div class={bundleRow}>
            {/* Konkord: the kit, pieces of my choice; "a opção do próprio
                usuário montar seu pack" */}
            <Show when={kit()}>
              {(one) => (
                <div class={bundleCard} data-shop-kit>
                  <span class={packTitle}>Monte seu pack</span>
                  <span class={packInfo}>
                    {one().count} peças à sua escolha, de qualquer tema
                    <Show when={kitApart()}>
                      {(apart) => <> · uma a uma sairia {money(apart())}</>}
                    </Show>
                  </span>
                  <Show when={kitArt()}>
                    {(example) => (
                      <>
                        <span class={packInfo}>
                          Por exemplo, do tema {example().theme}:
                        </span>
                        <div class={kitRow} data-shop-kit-art>
                          <For each={example().pieces}>
                            {(piece) => (
                              <span
                                class={kitPiece}
                                classList={{
                                  [kitPlate]: piece.slot === "nameplate",
                                }}
                                title={piece.name}
                              >
                                <PieceArt
                                  item={{
                                    ...piece,
                                    file: piece.still,
                                    small: undefined,
                                  }}
                                  photo={me()?.avatarURL}
                                  who={myName()}
                                  small
                                />
                                {/* (the kind in one word fits under it:
                                    "Decoração", "Placa", "Efeito", "Moldura") */}
                                <span class={offerName}>
                                  {slotShort(piece.slot)}
                                </span>
                              </span>
                            )}
                          </For>
                        </div>
                      </>
                    )}
                  </Show>
                  <span class={packInfo}>
                    <Price of={one()} /> · ponha {one().count} peças no carrinho
                    e o preço já muda
                  </span>
                </div>
              )}
            </Show>
            <For each={bundles().filter((bundle) => bundle.sold)}>
              {(bundle) => (
                <div class={bundleCard} data-shop-bundle={bundle.id}>
                  <span class={packTitle}>{bundle.name}</span>
                  <span class={packInfo}>
                    {bundle.missing.length === bundle.packs.length
                      ? `${bundle.packs.length} packs`
                      : `os ${bundle.missing.length} packs que faltam para você`}{" "}
                    · um a um sairia {money(bundle.apart)}
                  </span>
                  <OfferArt
                    of={bundleArt(bundle.id, shop())}
                    photo={me()?.avatarURL}
                    who={myName()}
                    onPick={showPack}
                  />
                  {/* Konkord */}
                  <button
                    type="button"
                    class={chip}
                    data-shop-see-bundle={bundle.id}
                    onClick={() => showBundle(bundle.id)}
                  >
                    <Symbol size={16}>grid_view</Symbol>
                    Ver as {bundlePieces(bundle)} peças
                  </button>
                  <span class={buyPair}>
                    <button
                      type="button"
                      class={buyButton}
                      disabled={busy()}
                      data-shop-buy={`bundle:${bundle.id}`}
                      onClick={() =>
                        void buy({ kind: "bundle", id: bundle.id }, bundle.name)
                      }
                    >
                      <Symbol size={16}>shopping_cart</Symbol>
                      Comprar · <Price of={bundle} />
                    </button>
                    <CartButton line={{ kind: "bundle", id: bundle.id }} />
                  </span>
                </div>
              )}
            </For>
          </div>
          {/* (the Apoiador's discount is a surprise: told
              only to who has it) */}
          <Show when={discount() && discounted()}>
            <span class={packInfo} data-shop-vip-note>
              {`Você é Apoiador: ${discount()} % de desconto em tudo da loja, já nos preços acima.`}
            </span>
          </Show>
        </Column>
      </Show>

      {/* Konkord: no promise about what stays free once the
          shop opens, here or in the try-on message above */}
      <Show when={packs().length}>
        <Column gap="sm">
          <div class={packBar} role="tablist" aria-label={t`Packs`}>
            <button
              type="button"
              role="tab"
              class={chip}
              aria-selected={!pack()}
              onClick={() => setPack("")}
            >
              <Trans>All</Trans>
            </button>
            <For each={packs()}>
              {(p) => (
                <button
                  type="button"
                  role="tab"
                  class={chip}
                  aria-selected={pack() === p.id}
                  onClick={() => setPack(p.id)}
                >
                  {p.name}
                  <Show when={p.owned}>
                    <Symbol size={14}>check</Symbol>
                  </Show>
                </button>
              )}
            </For>
            {/* Konkord: the pieces sold one by one, in no pack */}
            <Show when={items().some((item) => !item.pack)}>
              <button
                type="button"
                role="tab"
                class={chip}
                aria-selected={pack() === LOOSE}
                data-shop-loose
                onClick={() => setPack(LOOSE)}
              >
                Avulsas
              </button>
            </Show>
          </div>
          <Show when={pickedPack()}>
            {(p) => (
              <div class={packBanner} ref={packBannerRef}>
                <span class={packTitle}>{p().name}</span>
                <span class={packInfo}>
                  {t`${p().count} pieces`} ·{" "}
                  {p().owned ? (
                    t`Yours`
                  ) : free() ? (
                    t`Free for now`
                  ) : (
                    <Price of={p()} />
                  )}
                </span>
                <span class={packSpace} />
                <Show when={selling() && !p().owned}>
                  <span class={buyPair}>
                    <button
                      type="button"
                      class={buyButton}
                      disabled={busy()}
                      data-shop-buy={`pack:${p().id}`}
                      onClick={() =>
                        void buy(
                          { kind: "pack", id: p().id },
                          `Pack ${p().name}`,
                        )
                      }
                    >
                      <Symbol size={16}>shopping_cart</Symbol>
                      Comprar · <Price of={p()} />
                    </button>
                    <CartButton line={{ kind: "pack", id: p().id }} />
                  </span>
                </Show>
                <button
                  type="button"
                  class={chip}
                  disabled={busy()}
                  data-cosmetic-try-pack
                  onClick={() => tryPack(p())}
                >
                  <Show
                    when={packUsable(p())}
                    fallback={<Trans>Try on the pack</Trans>}
                  >
                    Usar o pack
                  </Show>
                </button>
              </div>
            )}
          </Show>
          {/* Konkord: a whole category in the list */}
          <Show when={pickedBundle()}>
            {(b) => (
              <div
                class={packBanner}
                ref={packBannerRef}
                data-shop-bundle-banner={b().id}
              >
                <span class={packTitle}>{b().name}</span>
                <span class={packInfo}>
                  {b().packs.length} packs · {bundlePieces(b())} peças
                  <Show when={b().sold}>
                    {" "}
                    · <Price of={b()} /> (um a um {money(b().apart)})
                  </Show>
                </span>
                <span class={packSpace} />
                <Show when={b().sold}>
                  <span class={buyPair}>
                    <button
                      type="button"
                      class={buyButton}
                      disabled={busy()}
                      onClick={() =>
                        void buy({ kind: "bundle", id: b().id }, b().name)
                      }
                    >
                      <Symbol size={16}>shopping_cart</Symbol>
                      Comprar · <Price of={b()} />
                    </button>
                    <CartButton line={{ kind: "bundle", id: b().id }} />
                  </span>
                </Show>
                <div class={bundleChips}>
                  <For each={packs().filter((p) => b().packs.includes(p.id))}>
                    {(p) => (
                      <button
                        type="button"
                        class={chip}
                        title={`Só o pack ${p.name}`}
                        onClick={() => setPack(p.id)}
                      >
                        {p.name}
                        <Show when={p.owned}>
                          <Symbol size={14}>check</Symbol>
                        </Show>
                      </button>
                    )}
                  </For>
                </div>
              </div>
            )}
          </Show>
        </Column>
      </Show>

      <Show
        when={
          loaded() && !slots().length && !shownStyles().length && !message()
        }
      >
        <Text>
          <Trans>No pieces yet: they are on the way.</Trans>
        </Text>
      </Show>

      <For each={slots()}>
        {(slot) => (
          <Column gap="sm">
            <Text class="title" size="small">
              {slotName(slot)}
            </Text>
            <div class={grid} role="listbox" aria-label={slotName(slot)}>
              <button
                type="button"
                class={tile}
                classList={{ [tileOn]: selected(slot) === null }}
                aria-selected={selected(slot) === null}
                disabled={busy()}
                onClick={() => pick(slot, null)}
              >
                <span class={tileArt}>
                  <Symbol size={34}>block</Symbol>
                </span>
                <span class={tileText}>
                  <span class={tileName}>
                    <Trans>None</Trans>
                  </span>
                </span>
              </button>
              <For each={shownItems().filter((item) => item.slot === slot)}>
                {(item) => (
                  <PieceTile
                    item={item}
                    selected={selected(slot) === item.id}
                    worn={mine()[slot]?.id === item.id}
                    inCart={cartHas(item)}
                    busy={busy()}
                    tag={tag(item)}
                    photo={me()?.avatarURL}
                    who={myName()}
                    onPick={() => pick(slot, item)}
                  />
                )}
              </For>
            </div>
          </Column>
        )}
      </For>

      <Show when={shownStyles().length}>
        <Column gap="sm">
          <Text class="title" size="small">
            <Trans>Name style</Trans>
          </Text>
          <div class={grid} role="listbox" aria-label={t`Name style`}>
            <button
              type="button"
              class={tile}
              classList={{ [tileOn]: !shownName() }}
              aria-selected={!shownName()}
              disabled={busy()}
              onClick={() => pickName(null)}
            >
              <span class={tileArt}>
                <Symbol size={34}>block</Symbol>
              </span>
              <span class={tileText}>
                <span class={tileName}>
                  <Trans>None</Trans>
                </span>
              </span>
            </button>
            <For each={shownStyles()}>
              {(item) => (
                <button
                  type="button"
                  class={tile}
                  classList={{
                    [tileOn]: shownName()?.id === item.id,
                    [tileMine]: item.usable,
                  }}
                  aria-selected={shownName()?.id === item.id}
                  title={item.name}
                  data-cosmetic-host
                  disabled={busy()}
                  onClick={() => pickName(item)}
                >
                  <span class={cx(tileArt, tileNameArt)}>
                    {/* (still until the pointer is on its tile) */}
                    <StyledName
                      style={item.style}
                      name={myName() || item.name}
                      fallback={item.name}
                      play={false}
                    />
                  </span>
                  <span class={tileText}>
                    <span class={tileName}>{item.name}</span>
                  </span>
                  <TileMarks
                    worn={mine().namestyle?.id === item.id}
                    item={item}
                    inCart={cartHas(item)}
                    tag={tag(item)}
                  />
                </button>
              )}
            </For>
          </div>
        </Column>
      </Show>

      {/* Konkord */}
      <Column gap="sm">
        <Text class="title" size="small">
          Cor do cartão
        </Text>
        <Text size="small">
          Grátis para todos: o fundo do seu cartão de perfil.
        </Text>
        <div class={swatches} role="listbox" aria-label="Cor do cartão">
          <button
            type="button"
            class={swatch}
            classList={{ [swatchOn]: !shownCard() }}
            aria-selected={!shownCard()}
            title="Nenhuma"
            disabled={busy()}
            onClick={() => pickCard(null)}
          >
            <Symbol size={18}>block</Symbol>
          </button>
          <For each={CARD_COLORS}>
            {(one) => (
              <button
                type="button"
                class={swatch}
                classList={{ [swatchOn]: shownCard() === one.color }}
                aria-selected={shownCard() === one.color}
                title={one.name}
                style={{ background: one.color }}
                disabled={busy()}
                onClick={() => pickCard(one.color)}
              />
            )}
          </For>
          <button
            type="button"
            class={cx(swatch, swatchRainbow)}
            classList={{ [swatchOn]: shownCard() === "rainbow" }}
            aria-selected={shownCard() === "rainbow"}
            title="Arco-íris (animado)"
            disabled={busy()}
            onClick={() => pickCard("rainbow")}
          />
          {/* any other colour: the browser's own picker */}
          <label
            class={swatch}
            classList={{ [swatchOn]: isOwnColor(shownCard()) }}
            title="Escolher outra cor"
            style={
              isOwnColor(shownCard()) ? { background: shownCard() } : undefined
            }
          >
            <Symbol size={18}>colorize</Symbol>
            <input
              type="color"
              class={swatchInput}
              value={shownCard()?.startsWith("#") ? shownCard() : "#3e63dd"}
              disabled={busy()}
              onInput={(e) => pickCard(e.currentTarget.value.toLowerCase())}
            />
          </label>
        </div>
      </Column>

      {/* Konkord: the piece tapped and its buttons,
          in sight while the list goes on (a computer has the preview on top) */}
      <Show when={tappedNow()}>
        {(one) => (
          <>
            <div class={phoneSpace} />
            {/* (the settings window draws its page in a box of its own: a
                "fixed" bar there sat at the end of the list, not the screen) */}
            <Portal mount={document.getElementById("floating") ?? undefined}>
              <div class={phoneBar} data-shop-phone-bar>
                <span class={phoneArt} data-cosmetic-host>
                  <Show
                    when={one().slot !== "namestyle" && (one() as CosmeticItem)}
                    fallback={
                      <span class={tileNameArt}>
                        <StyledName
                          style={(one() as NameStyleItem).style}
                          name={myName() || one().name}
                          fallback={one().name}
                        />
                      </span>
                    }
                  >
                    {(piece) => (
                      <PieceArt
                        item={piece()}
                        animate
                        photo={me()?.avatarURL}
                        who={myName()}
                        small
                      />
                    )}
                  </Show>
                </span>
                <span class={phoneText}>
                  <span class={tileName}>{one().name}</span>
                  <span class={packInfo}>
                    {one().usable ? t`Yours` : tag(one())}
                  </span>
                </span>
                <button
                  type="button"
                  class={cartRemove}
                  aria-label={t`Close`}
                  onClick={() => setTapped()}
                >
                  <Symbol size={18}>close</Symbol>
                </button>
                <span class={phoneActions}>
                  <Show when={offers()[0]}>
                    {(offer) => (
                      <>
                        <button
                          type="button"
                          class={buyButton}
                          disabled={busy()}
                          data-shop-buy={`${offer().goods.kind}:${offer().goods.id}`}
                          onClick={() => void buy(offer().goods, offer().what)}
                        >
                          <Symbol size={16}>shopping_cart</Symbol>
                          {offer().goods.kind === "pack"
                            ? t`Buy the pack`
                            : t`Buy`}{" "}
                          · <Price of={offer().of} />
                        </button>
                        <CartButton line={offer().goods} />
                      </>
                    )}
                  </Show>
                  <Show when={one().usable && toSave().length}>
                    <button
                      type="button"
                      class={buyButton}
                      disabled={busy()}
                      onClick={() => void save()}
                    >
                      <Symbol size={16}>check</Symbol>
                      {t`Save`}
                    </button>
                  </Show>
                  <button
                    type="button"
                    class={chip}
                    data-shop-see-preview
                    onClick={() =>
                      previewRef?.scrollIntoView({
                        block: "start",
                        behavior: "smooth",
                      })
                    }
                  >
                    <Symbol size={16}>visibility</Symbol>
                    {t`See the preview`}
                  </button>
                </span>
              </div>
            </Portal>
          </>
        )}
      </Show>
    </Column>
  );
}

/**
 * A small profile card (banner, photo, name) wearing a profile effect and
 * frame, the way the open profile shows them
 */
function MiniCard(props: {
  width: number;
  height: number;
  effect?: WornItem;
  frame?: WornItem;
  photo?: string;
  name?: string;
  nameStyle?: string;
  /** the card's colour (free for everyone) */
  cardColor?: string;
}) {
  const tint = () => cardColorProps(props.cardColor);
  // Konkord: its corners follow its frame's opening
  const corners = useFrameCorners(
    () => props.frame,
    () => ({ width: props.width, height: props.height }),
    MINI_RADIUS,
  );
  return (
    <div
      class={cx(miniCard, tint().class)}
      data-rainbow={tint()["data-rainbow"]}
      style={{
        width: `${props.width}px`,
        height: `${props.height}px`,
        ...tint().style,
        "border-radius": corners(),
      }}
    >
      <div
        class={miniBanner}
        style={{
          "border-radius": corners()?.replace(/^(\S+) (\S+).*$/, "$1 $2 0 0"),
        }}
      />
      <Show when={props.name}>
        <div class={miniPhoto}>
          <Avatar size={40} src={props.photo} fallback={props.name} />
        </div>
        <span class={miniName}>
          <StyledName
            style={props.nameStyle}
            name={props.name}
            fallback={props.name}
          />
        </span>
      </Show>
      <ProfileEffect effect={props.effect} />
      <ProfileFrame frame={props.frame} width={props.width} />
    </div>
  );
}

/** a colour of my own (not one of the ready ones, nor the rainbow) */
const isOwnColor = (color?: string) =>
  !!color?.startsWith("#") && !CARD_COLORS.some((one) => one.color === color);

const swatches = css({
  display: "flex",
  flexWrap: "wrap",
  gap: "8px",
});

const swatch = css({
  position: "relative",
  display: "grid",
  placeItems: "center",
  width: "36px",
  height: "36px",
  borderRadius: "50%",
  border: "2px solid var(--md-sys-color-outline-variant)",
  background: "var(--md-sys-color-surface-container-highest)",
  color: "var(--md-sys-color-on-surface)",
  cursor: "pointer",
  transition: "transform 0.15s ease-out",
  _hover: { transform: "scale(1.08)" },
  _disabled: { cursor: "default", opacity: 0.6 },
});

const swatchOn = css({
  borderColor: "var(--md-sys-color-on-surface)",
  boxShadow: "0 0 0 2px var(--md-sys-color-primary)",
});

/** (the colours turn in a layer of their own: the "selected" ring stays put) */
const swatchRainbow = css({
  overflow: "hidden",
  "&::before": {
    content: '""',
    position: "absolute",
    inset: 0,
    background:
      "conic-gradient(#e5484d, #ffc53d, #46a758, #0090ff, #8e4ec6, #d6409f, #e5484d)",
    animation: "konkordHue 6s linear infinite",
    _motionReduce: { animation: "none" },
  },
});

/** the browser's colour picker, invisible over its circle */
const swatchInput = css({
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  opacity: 0,
  cursor: "pointer",
});

/** a preview card's corners, px */
const MINI_RADIUS = 10;

const miniCard = css({
  position: "relative",
  flexShrink: 0,
  borderRadius: `${MINI_RADIUS}px`,
  background: "var(--md-sys-color-surface-container-highest)",
});

const miniBanner = css({
  height: "34%",
  borderRadius: "10px 10px 0 0",
  background:
    "linear-gradient(135deg, var(--md-sys-color-primary-container), var(--md-sys-color-tertiary-container))",
});

const miniPhoto = css({
  position: "absolute",
  // over the effect and frame (ProfileCosmetics.tsx), like the card's
  zIndex: 4,
  left: "10px",
  top: "calc(34% - 20px)",
  borderRadius: "50%",
  padding: "3px",
  background:
    "var(--konkord-ring, var(--md-sys-color-surface-container-highest))",
});

const miniName = css({
  display: "block",
  position: "relative",
  zIndex: 4,
  margin: "30px 12px 0",
  fontWeight: 600,
  fontSize: "13px",
  overflow: "hidden",
  whiteSpace: "nowrap",
  textOverflow: "ellipsis",
});

const preview = css({
  display: "flex",
  alignItems: "center",
  gap: "24px",
  padding: "20px 24px",
  borderRadius: "var(--borderRadius-lg)",
  background: "var(--md-sys-color-surface-container)",
  flexWrap: "wrap",
  // (phone: "Ver a prévia" brings it whole into sight)
  scrollMarginTop: "12px",
  // Konkord: stays in sight while the pieces below scroll,
  // where there is room for it (below the fade at the pane's top edge)
  "@media (min-height: 640px) and (min-width: 600px)": {
    position: "sticky",
    top: "28px",
    zIndex: 3,
    boxShadow: "0 6px 18px rgba(0, 0, 0, 0.35)",
  },
});

const previewRow = css({
  display: "flex",
  alignItems: "center",
  gap: "10px",
  flex: "1 1 220px",
  maxWidth: "320px",
  height: "48px",
  padding: "0 10px",
  borderRadius: "var(--borderRadius-md)",
});

const previewName = css({
  fontWeight: 600,
  // (room for a name's letters to hop: the box cuts what leaves it)
  padding: "3px 4px 2px",
  overflow: "hidden",
  whiteSpace: "nowrap",
  textOverflow: "ellipsis",
});

// Konkord: save, or go back to what I wear
const previewActions = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: "8px",
  flex: "1 1 180px",
  minWidth: "180px",
});

// Konkord: bigger tiles, the whole name in sight
const grid = css({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(152px, 1fr))",
  gap: "12px",
});

const tile = css({
  position: "relative",
  // Konkord: a piece's layers stay inside its own tile; a
  // frame's layer has the preview's height in the pile and, coming later in
  // the page, was drawn over the preview while the list scrolled under it
  isolation: "isolate",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "10px",
  padding: "30px 10px 12px",
  borderRadius: "var(--borderRadius-lg)",
  border: "2px solid transparent",
  background:
    "linear-gradient(180deg, var(--md-sys-color-surface-container-high), var(--md-sys-color-surface-container))",
  color: "var(--md-sys-color-on-surface)",
  cursor: "pointer",
  transition:
    "border-color .15s ease-out, transform .15s ease-out, box-shadow .15s ease-out",
  "&:hover": {
    transform: "translateY(-2px)",
    borderColor: "var(--md-sys-color-outline)",
    boxShadow: "0 8px 18px rgba(0, 0, 0, 0.35)",
  },
  "&:disabled": { cursor: "progress", opacity: 0.7 },
});

/** in the preview */
const tileOn = css({
  borderColor: "var(--md-sys-color-primary) !important",
  background:
    "color-mix(in srgb, var(--md-sys-color-primary) 14%, var(--md-sys-color-surface-container)) !important",
});

/** mine to wear */
const tileMine = css({
  borderColor:
    "color-mix(in srgb, var(--md-sys-color-tertiary) 55%, transparent)",
});

const tileArt = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  height: "92px",
  width: "100%",
});

const tileNameArt = css({
  // (the name is what is sold here: big enough to see its style)
  fontSize: "28px",
  fontWeight: 800,
  overflow: "hidden",
  whiteSpace: "nowrap",
});

const tilePlate = css({
  display: "flex",
  alignItems: "center",
  width: "100%",
  height: "44px",
  padding: "0 12px",
  borderRadius: "var(--borderRadius-md)",
});

const tilePlateSmall = css({
  width: "104px",
  height: "30px",
  padding: "0 8px",
});

const tilePlateName = css({
  fontSize: "13px",
  fontWeight: 600,
  overflow: "hidden",
  whiteSpace: "nowrap",
  textOverflow: "ellipsis",
});

const tileText = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "1px",
  maxWidth: "100%",
  minHeight: "34px",
});

const tileTheme = css({
  fontSize: "11px",
  letterSpacing: "0.04em",
  textTransform: "uppercase",
  color: "var(--md-sys-color-on-surface-variant)",
});

/** the piece's own name, whole: up to two lines */
const tileName = css({
  fontSize: "13px",
  fontWeight: 600,
  lineHeight: 1.25,
  textAlign: "center",
  maxWidth: "100%",
  overflow: "hidden",
  overflowWrap: "anywhere",
  lineClamp: 2,
});

const tileMark = css({
  position: "absolute",
  top: "7px",
  left: "7px",
  display: "flex",
  alignItems: "center",
  gap: "2px",
  fontSize: "11px",
  fontWeight: 700,
  padding: "2px 8px",
  borderRadius: "999px",
});

const tileMarkMine = css({
  background: "var(--md-sys-color-tertiary-container)",
  color: "var(--md-sys-color-on-tertiary-container)",
});

const tileMarkWorn = css({
  background: "var(--md-sys-color-primary)",
  color: "var(--md-sys-color-on-primary)",
});

// (worn for free, not bought: provisional)
const tileMarkTrial = css({
  background: "var(--md-sys-color-secondary-container)",
  color: "var(--md-sys-color-on-secondary-container)",
});

// (the price of a piece one may already wear: there, quieter)
const tilePriceOnly = css({
  background: "var(--md-sys-color-surface-container-highest)",
  color: "var(--md-sys-color-on-surface-variant)",
});

const tileLock = css({
  position: "absolute",
  top: "7px",
  right: "7px",
  display: "flex",
  alignItems: "center",
  gap: "2px",
  fontSize: "11px",
  fontWeight: 700,
  padding: "2px 8px",
  borderRadius: "999px",
  background: "var(--md-sys-color-secondary-container)",
  color: "var(--md-sys-color-on-secondary-container)",
});

const packBar = css({
  display: "flex",
  flexWrap: "wrap",
  gap: "6px",
});

const chip = css({
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  padding: "5px 12px",
  borderRadius: "999px",
  border: "1px solid var(--md-sys-color-outline-variant)",
  background: "var(--md-sys-color-surface-container)",
  color: "var(--md-sys-color-on-surface)",
  fontSize: "13px",
  fontWeight: 600,
  cursor: "pointer",
  transition: "background .15s ease-out, transform .15s ease-out",
  "&:hover": { transform: "translateY(-1px)" },
  "&:disabled": { cursor: "default", opacity: 0.55, transform: "none" },
  // the pack picked (same rule, so it wins over the plain look)
  "&[aria-selected=true]": {
    background: "var(--md-sys-color-primary)",
    color: "var(--md-sys-color-on-primary)",
    borderColor: "var(--md-sys-color-primary)",
  },
});

// Konkord: the shop's buy buttons, under the preview
const buyBar = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "8px 12px",
  padding: "10px 14px",
  borderRadius: "var(--borderRadius-md)",
  background: "var(--md-sys-color-surface-container-high)",
});

/** a buy button and its "into the cart" */
const buyPair = css({
  display: "inline-flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: "6px",
});

const buyButton = css({
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  padding: "7px 14px",
  borderRadius: "999px",
  border: "none",
  background: "var(--md-sys-color-primary)",
  color: "var(--md-sys-color-on-primary)",
  fontSize: "13px",
  fontWeight: 700,
  cursor: "pointer",
  transition: "filter .15s ease-out, transform .15s ease-out",
  "&:hover": { transform: "translateY(-1px)", filter: "brightness(1.08)" },
  "&:disabled": {
    cursor: "default",
    opacity: 0.5,
    transform: "none",
    filter: "none",
  },
});

/** the catalog's price, when a VIP pays less */
const oldPrice = css({
  opacity: 0.7,
  fontWeight: 500,
});

const cartBar = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "8px 10px",
  padding: "10px 14px",
  borderRadius: "var(--borderRadius-md)",
  border: "1px solid var(--md-sys-color-primary)",
  background:
    "color-mix(in srgb, var(--md-sys-color-primary) 10%, var(--md-sys-color-surface-container-high))",
});

// Konkord: a pack or a category in the cart, opened
const cartDetails = css({
  display: "inline-flex",
  alignItems: "center",
  gap: "2px",
  padding: "2px 8px",
  border: "1px solid var(--md-sys-color-outline-variant)",
  borderRadius: "999px",
  background: "none",
  color: "inherit",
  font: "inherit",
  fontSize: "12px",
  cursor: "pointer",
  transition: "background .15s ease-out",
  "&:hover": { background: "var(--md-sys-color-surface-container-highest)" },
});

// (on a line of its own, under the cart's lines)
const cartOpen = css({
  isolation: "isolate",
  flexBasis: "100%",
  display: "flex",
  flexDirection: "column",
  gap: "8px",
  padding: "10px 12px",
  borderRadius: "var(--borderRadius-md)",
  background: "var(--md-sys-color-surface-container)",
});

const cartParts = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "flex-end",
  gap: "10px",
});

const cartPart = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "3px",
  minWidth: "64px",
  maxWidth: "110px",
  padding: "4px",
  border: "none",
  borderRadius: "var(--borderRadius-md)",
  background: "none",
  color: "inherit",
  font: "inherit",
  cursor: "pointer",
  transition: "transform .15s ease-out, background .15s ease-out",
  "&:hover": {
    transform: "translateY(-2px)",
    background: "var(--md-sys-color-surface-container-high)",
  },
});

const cartPartMine = css({ opacity: 0.55 });

const cartPartPrice = css({
  fontSize: "12px",
  fontWeight: 700,
  whiteSpace: "nowrap",
});

const cartLine = css({
  display: "inline-flex",
  alignItems: "center",
  gap: "8px",
  padding: "4px",
  borderRadius: "var(--borderRadius-md)",
  background: "var(--md-sys-color-surface-container-highest)",
  fontSize: "13px",
});

// (the pieces are drawn for a dark card: the picture's box is always dark)
const cartIcon = css({
  flex: "none",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: "44px",
  height: "44px",
  borderRadius: "var(--borderRadius-sm)",
  background: "#16161f",
  color: "#e8e8f0",
  overflow: "hidden",
  fontSize: "17px",
  fontWeight: 800,
});

const cartIconArt = css({
  width: "100%",
  height: "100%",
  objectFit: "contain",
});

// (a nameplate is a long strip: its right end, where its piece stands)
const cartIconPlate = css({
  width: "100%",
  height: "100%",
  objectFit: "cover",
  objectPosition: "right center",
});

// (each piece in its shape, the names on one line under them)
const offerArt = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "flex-end",
  gap: "8px",
});

const offerTile = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "4px",
  minWidth: "52px",
  maxWidth: "104px",
  padding: 0,
  border: "none",
  background: "none",
  color: "inherit",
  font: "inherit",
  cursor: "pointer",
  transition: "transform 0.15s ease-out",
  "&:hover": { transform: "translateY(-2px)" },
  // Konkord: room for "Tempestade", "Quarentena" on a phone
  "@media (max-width: 600px)": { minWidth: "60px" },
});

// (a piece of the kit's example: as wide as its shape, its kind under it)
const kitPiece = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "4px",
});

// (the four on one line of the card, their names on the same line)
const kitRow = css({
  display: "flex",
  alignSelf: "stretch",
  alignItems: "flex-end",
  gap: "6px",
});

// (the plate is the long one: it takes what the others leave)
const kitPlate = css({
  flex: "1 1 64px",
  minWidth: "64px",
  maxWidth: "104px",
  "& > :first-child": { width: "100%" },
});

const offerName = css({
  width: "100%",
  fontSize: "11px",
  textAlign: "center",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  color: "var(--md-sys-color-on-surface-variant)",
});

const cartRemove = css({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: "22px",
  height: "22px",
  borderRadius: "50%",
  border: "none",
  background: "transparent",
  color: "var(--md-sys-color-on-surface-variant)",
  cursor: "pointer",
  transition: "background .15s ease-out",
  "&:hover": { background: "var(--md-sys-color-surface-container)" },
  // (a finger: the line is 52px tall, the × had 22)
  "@media (hover: none)": { width: "44px", height: "44px" },
});

const bundleRow = css({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
  gap: "10px",
});

const bundleCard = css({
  // Konkord (the kit's example frame, a green rectangle, was
  // drawn over the preview while the page scrolled): its pieces' layers stay
  // inside the card, as a tile's do
  isolation: "isolate",
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: "6px",
  padding: "12px 14px",
  borderRadius: "var(--borderRadius-lg)",
  border: "1px solid var(--md-sys-color-outline-variant)",
  background:
    "linear-gradient(135deg, color-mix(in srgb, var(--md-sys-color-primary) 16%, var(--md-sys-color-surface-container-high)), var(--md-sys-color-surface-container-high))",
});

const packBanner = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "8px 12px",
  padding: "10px 14px",
  borderRadius: "var(--borderRadius-md)",
  background: "var(--md-sys-color-surface-container-high)",
  // (scrolled to by "Ver as peças do pack": clear of the preview on top)
  scrollMarginTop: "290px",
});

const packTitle = css({
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  fontSize: "16px",
  fontWeight: 700,
});

const packInfo = css({
  fontSize: "13px",
  color: "var(--md-sys-color-on-surface-variant)",
});

const packSpace = css({ flex: 1 });

// (a category's packs, on a line of their own in its banner)
const bundleChips = css({
  flexBasis: "100%",
  display: "flex",
  flexWrap: "wrap",
  gap: "6px",
});

// Konkord: a pack's
// whole name under its picture, in up to two lines
const offerTileName = css({
  "@media (max-width: 600px)": {
    fontSize: "10px",
    lineHeight: 1.2,
    whiteSpace: "normal",
    textOverflow: "clip",
    overflowWrap: "anywhere",
    lineClamp: 2,
  },
});

// Konkord: the piece tapped, at the bottom of the screen
const phoneBar = css({
  position: "fixed",
  left: 0,
  right: 0,
  bottom: 0,
  // (the settings window's height: a window opened later still covers it)
  zIndex: 998,
  display: "grid",
  gridTemplateColumns: "auto 1fr auto",
  alignItems: "center",
  gap: "6px 10px",
  padding: "10px 12px calc(10px + env(safe-area-inset-bottom))",
  borderTop: "1px solid var(--md-sys-color-primary)",
  background: "var(--md-sys-color-surface-container-high)",
  color: "var(--md-sys-color-on-surface)",
  boxShadow: "0 -6px 18px rgba(0, 0, 0, 0.35)",
});

/** the room the bar takes, so the last pieces can scroll out from under it */
const phoneSpace = css({ height: "130px", flex: "none" });

const phoneArt = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  minWidth: "52px",
  maxWidth: "120px",
  height: "56px",
  overflow: "hidden",
  "& > span": { fontSize: "20px" },
});

const phoneText = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  minWidth: 0,
  "& > :first-child": { textAlign: "start" },
});

const phoneActions = css({
  gridColumn: "1 / -1",
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "8px",
});
