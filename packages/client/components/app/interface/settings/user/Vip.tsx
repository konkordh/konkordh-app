import {
  For,
  Show,
  createEffect,
  createSignal,
  on,
  onCleanup,
  onMount,
} from "solid-js";

import { css } from "styled-system/css";

import { Trans, useLingui } from "@lingui/solid/macro";

import { type VipOrder, type VipPlan, konkordVoice } from "@revolt/rtc";
import { CategoryButton, Column, Text } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { KONKORDH_GROUP, useOpenKonkordhChannel } from "./konkordhGroup";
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

const day = (ms: number) => new Date(ms).toLocaleDateString();

/** an Apoiador order (for good) or an old VIP one (its days) */
const FOR_GOOD_DAYS = 36_500;
/** an end this far ahead is the Apoiador's (as payments.mjs) */
const FOR_GOOD_MS = 50 * 365 * 24 * 60 * 60_000;
const orderName = (order: VipOrder) =>
  order.days >= FOR_GOOD_DAYS ? "Apoiador" : `VIP ${order.days} dias`;

/**
 * Konkord (no VIP any more, everything free and without
 * limits): Apoiador, paid once, the amount the person chooses from the
 * lowest our server says (US$ 2 in reais, fx.mjs) up; a star after the name
 * and the shop's discount, for good. Buying goes through our server and
 * Mercado Pago's own page (payments.mjs): this page never sees a card
 */
export function Vip() {
  const { t } = useLingui();
  const openChannel = useOpenKonkordhChannel();
  const [plan, setPlan] = createSignal<VipPlan>();
  const [planAsked, setPlanAsked] = createSignal(false);
  const [amount, setAmount] = createSignal("");
  const [orders, setOrders] = createSignal<VipOrder[]>([]);
  const [until, setUntil] = createSignal(0);
  const [discount, setDiscount] = createSignal(0);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string>();
  const [confirmRefund, setConfirmRefund] = createSignal<string>();
  const [showRefunds, setShowRefunds] = createSignal(false);
  /** a refund now would be this account's second (it stops buying after) */
  const lastRefund = () => orders().some((order) => order.refundLast);
  /** Mercado Pago's page of the order just made, should it not have opened */
  const [payLink, setPayLink] = createSignal<string>();
  let alive = true;
  onCleanup(() => {
    alive = false;
  });

  /** an Apoiador (for good: an old VIP's days end sooner) */
  const supporter = () => until() - Date.now() > FOR_GOOD_MS;

  async function loadHistory() {
    try {
      const history = await konkordVoice.vipHistory();
      if (!alive) return;
      setOrders(history.orders ?? []);
      setUntil(Number(history.until) || 0);
    } catch {
      // buying off: no history to show
    }
  }

  async function loadPlan() {
    const found = (await konkordVoice.vipPlans()).find((one) => one.open);
    if (!alive) return;
    setPlan(found);
    setPlanAsked(true);
    if (found) setAmount((found.cents / 100).toFixed(2).replace(".", ","));
  }

  onMount(() => {
    void loadPlan();
    // (the purchases show even with nothing sold to this account: a pack
    // bought, a refund still to ask for)
    void loadHistory();
    konkordVoice
      .cosmeticsCatalog()
      .then((catalog) => alive && setDiscount(catalog.discount))
      .catch(() => {});
  });

  const statusText = (status: string) =>
    ({
      paid: t`Paid`,
      pending: t`Waiting for the payment`,
      expired: t`Expired`,
      refunded: t`Refunded`,
      charged_back: t`Disputed`,
      failed: t`Declined`,
      mismatch: t`Under review`,
      refused: t`Given back`,
    })[status] ?? status;

  // an order watched (vipOrderWatch.ts) was settled: the list again
  createEffect(
    on(
      settledCount,
      () => {
        void loadHistory();
        if (!alive) return;
        const ended = takeEnded("vip");
        if (!waitingOrder("vip")) setPayLink();
        if (ended.some((end) => end.status === "unknown"))
          setError(
            "Não deu para confirmar o pagamento agora. Veja a lista de compras em alguns minutos.",
          );
      },
      { defer: true },
    ),
  );

  /** what was typed, in centavos (NaN: not a number) */
  const cents = () => {
    const typed = amount()
      .trim()
      .replace(/^R\$\s*/, "")
      .replace(",", ".");
    return /^\d{1,4}(\.\d{1,2})?$/.test(typed)
      ? Math.round(Number(typed) * 100)
      : NaN;
  };
  const amountOk = () => {
    const p = plan();
    return !!p && cents() >= p.cents && cents() <= (p.max ?? 50_000);
  };

  async function buy() {
    const p = plan();
    if (busy() || !p || !amountOk()) return;
    setError();
    setPayLink();
    setBusy(true);
    // (a tab opened right away, on the click: one opened after waiting for
    // our server is blocked as a pop-up. The desktop app opens the browser)
    const tab = payTab();
    try {
      const { order, url } = await konkordVoice.vipOrder(p.id, cents());
      const opened = openPayPage(tab, url);
      watchOrder(
        order,
        {
          status: (id) => konkordVoice.vipOrderStatus(id),
          bringToFront: bringAppToFront,
        },
        { kind: "vip", what: "Apoiador" },
      );
      if (!alive) return;
      setPayLink(url);
      if (!opened && !inDesktopApp())
        setError(
          "O navegador não deixou abrir a página do Mercado Pago. Use o link abaixo para pagar.",
        );
    } catch (err) {
      tab?.close();
      const status = (err as { status?: number }).status;
      const message = (err as Error).message;
      if (status === 409 && /lowest/.test(message)) {
        // (the lowest follows the dollar: it went up while the page was open)
        await loadPlan();
        setError(
          `O valor mínimo acompanha o dólar e mudou: agora é ${money(plan()?.cents ?? 0)}.`,
        );
      } else if (status === 409 && /open/.test(message)) {
        setError(
          "Você já tem um pagamento de Apoiador aberto: pague na página do Mercado Pago, ou espere 30 minutos para ele vencer e escolha outro valor.",
        );
      } else if (status === 409 && /supporter/.test(message)) {
        setError("Você já é Apoiador. Obrigado!");
        void loadHistory();
      } else
        setError(
          stoppedForRefunds(err)
            ? STOPPED_FOR_REFUNDS
            : status === 429
              ? t`Too many open orders: wait a bit or pay one of them.`
              : status === 403
                ? t`Buying is not available for this account. Talk to us in the Konkordh group.`
                : t`Couldn't start the payment. Try again in a moment.`,
        );
    } finally {
      setBusy(false);
    }
  }

  async function refund(order: VipOrder) {
    if (confirmRefund() !== order.order) {
      setConfirmRefund(order.order);
      return;
    }
    setConfirmRefund();
    setError();
    setBusy(true);
    try {
      await konkordVoice.vipRefund(order.order);
    } catch (err) {
      setError(
        /support/.test((err as Error).message)
          ? "Este reembolso não sai pelo botão. Peça no #ajuda do grupo Konkordh."
          : t`Couldn't ask for the refund. Try again in a moment.`,
      );
    } finally {
      setBusy(false);
      await loadHistory();
    }
  }

  return (
    <Column gap="lg">
      <CategoryButton.Group>
        <CategoryButton
          icon={
            <Symbol
              size={22}
              fill={supporter()}
              color={supporter() ? "#f5c542" : "var(--md-sys-color-on-surface)"}
            >
              star
            </Symbol>
          }
          description={
            supporter()
              ? "Obrigado por ajudar o Konkordh!"
              : "Usar o Konkordh é grátis, com chamadas e lives até 1440p e 60 FPS. Quem quiser pode ajudar a manter o projeto com um valor único. Não dá direito a nada a mais: é só para ajudar."
          }
        >
          {supporter() ? "Você é Apoiador" : "Apoie o Konkordh"}
        </CategoryButton>
      </CategoryButton.Group>

      {/* Konkord: the thanks only show
          to whoever already supports */}
      <Show when={supporter()}>
        <Text class="title" size="small">
          De presente, como agradecimento
        </Text>
        <CategoryButton.Group>
          <CategoryButton
            icon={
              <Symbol size={22} fill color="#f5c542">
                star
              </Symbol>
            }
            description="Uma estrela dourada depois do seu nome, que todos no Konkordh veem no chat e no perfil."
          >
            Estrela de Apoiador
          </CategoryButton>
          <Show when={discount()}>
            <CategoryButton
              icon={<Symbol size={22}>sell</Symbol>}
              description="Em tudo da loja de personalizações, já nos preços."
            >
              {`${discount()} % de desconto na loja`}
            </CategoryButton>
          </Show>
        </CategoryButton.Group>
      </Show>

      <Show when={planAsked() && !plan() && !supporter()}>
        <Text size="small">
          A compra do Apoiador não está aberta para esta conta agora.
        </Text>
      </Show>
      <Show when={plan() && !supporter()}>
        <Text class="title" size="small">
          Com quanto você quer apoiar?
        </Text>
        <label class={supportBox}>
          <span>R$</span>
          <input
            data-support-amount
            inputmode="decimal"
            value={amount()}
            onInput={(event) => setAmount(event.currentTarget.value)}
            onKeyDown={(event) => event.key === "Enter" && void buy()}
            aria-label="Valor em reais"
          />
        </label>
        <Text size="small">
          {`A partir de ${money(plan()!.cents)} (US$ 2, acompanha o dólar).`}
          <Show when={amount() && !amountOk()}>
            {" "}
            <span style={{ color: "var(--md-sys-color-error)" }}>
              {Number.isNaN(cents())
                ? "Digite um valor, por exemplo 20 ou 25,50."
                : cents() < plan()!.cents
                  ? `O mínimo é ${money(plan()!.cents)}.`
                  : `O máximo é ${money(plan()!.max ?? 50_000)}.`}
            </span>
          </Show>
        </Text>
        <CategoryButton.Group>
          <CategoryButton
            icon={<Symbol size={22}>shopping_cart</Symbol>}
            disabled={busy() || !amountOk()}
            onClick={() => void buy()}
            action="chevron"
            data-support-buy
            description="Pix ou cartão, na página do Mercado Pago"
          >
            {amountOk() ? `Apoiar com ${money(cents())}` : "Apoiar"}
          </CategoryButton>
        </CategoryButton.Group>
        <Show when={waitingOrder("vip")}>
          <Text>
            Esperando o pagamento na página do Mercado Pago.
            <Show when={payLink()}>
              {" "}
              <a class={link} href={payLink()} target="_blank" rel="noreferrer">
                A página não abriu? Clique aqui para pagar.
              </a>
            </Show>
          </Text>
        </Show>
        <Text size="small">
          Você paga na página do Mercado Pago: o Konkordh nunca vê os dados do
          seu cartão ou banco. Mudou de ideia? Peça o reembolso em até 7 dias,
          em Suas compras. Depois de 2 reembolsos, a conta não compra mais.{" "}
          <a
            class={link}
            href="https://konkordh.com/termos-vip.html"
            target="_blank"
            rel="noreferrer"
          >
            Termos do Apoiador e da loja
          </a>
        </Text>
      </Show>

      <Show when={error()}>
        <Text>{error()}</Text>
      </Show>
      <Show when={orders().length}>
        <Text class="title" size="small">
          <Trans>Your purchases</Trans>
        </Text>
        {/* Konkord: the purchases only say what they are;
              the refund sits behind "Problem with a purchase?", still one
              click away (the 7 days are a right that must be easy to use) */}
        <CategoryButton.Group>
          <For each={orders()}>
            {(order) => (
              <CategoryButton
                icon={<Symbol size={22}>receipt_long</Symbol>}
                ignoreClick
                description={
                  <>
                    {day(order.created)} · {statusText(order.status)}
                    <Show when={order.status === "pending"}>
                      {" · "}
                      <Trans>
                        if it isn't paid within 30 minutes it lapses and leaves
                        this list (a boleto: 3 days)
                      </Trans>
                    </Show>
                  </>
                }
              >
                {order.goods
                  ? (order.title ?? "Personalização")
                  : orderName(order)}{" "}
                · {money(order.cents)}
              </CategoryButton>
            )}
          </For>
        </CategoryButton.Group>
        <Show
          when={orders().some(
            (order) => order.refundable || order.refundBySupport,
          )}
        >
          <Show
            when={showRefunds()}
            fallback={
              <Text size="small">
                <a
                  class={link}
                  href="#"
                  onClick={(event) => {
                    event.preventDefault();
                    setShowRefunds(true);
                  }}
                >
                  <Trans>Problem with a purchase?</Trans>
                </a>
              </Text>
            }
          >
            {/* Konkord: the
                buttons, and what a second refund does to the account */}
            <Text size="small">
              <span
                data-refund-note={lastRefund() ? "last" : "rule"}
                style={
                  lastRefund()
                    ? {
                        color: "var(--md-sys-color-error)",
                        "font-weight": 600,
                      }
                    : undefined
                }
              >
                {lastRefund()
                  ? "Atenção: esta conta já teve 1 reembolso. Com mais um, ela não poderá mais comprar."
                  : "Depois de 2 reembolsos, a conta não compra mais."}
              </span>
            </Text>
            <CategoryButton.Group>
              <For
                each={orders().filter(
                  (order) => order.refundable || order.refundBySupport,
                )}
              >
                {(order) => (
                  <CategoryButton
                    icon={<Symbol size={22}>undo</Symbol>}
                    disabled={busy()}
                    onClick={() =>
                      order.refundBySupport
                        ? openChannel(KONKORDH_GROUP.help)
                        : void refund(order)
                    }
                    description={
                      <Show
                        when={order.refundable}
                        fallback={<Trans>click to ask for it in #ajuda</Trans>}
                      >
                        <Show
                          when={confirmRefund() === order.order}
                          fallback={<Trans>click to ask for a refund</Trans>}
                        >
                          {order.refundLast
                            ? "clique de novo para confirmar: o dinheiro volta e esta conta não poderá mais comprar"
                            : order.goods
                              ? "clique de novo para confirmar: o dinheiro volta e a compra deixa de ser sua"
                              : "clique de novo para confirmar: o dinheiro volta e a estrela sai"}
                        </Show>
                      </Show>
                    }
                  >
                    Reembolsar{" "}
                    {order.goods
                      ? (order.title ?? "Personalização")
                      : orderName(order)}{" "}
                    · {money(order.cents)} ({day(order.created)})
                  </CategoryButton>
                )}
              </For>
            </CategoryButton.Group>
          </Show>
        </Show>
      </Show>
    </Column>
  );
}

/** Konkord: a link that looks like one */
const link = css({
  color: "var(--md-sys-color-primary)",
  _hover: { textDecoration: "underline" },
});

/** Konkord: the amount, big and plain */
const supportBox = css({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  maxWidth: "240px",
  padding: "10px 14px",
  borderRadius: "12px",
  background: "var(--md-sys-color-surface-container-high)",
  color: "var(--md-sys-color-on-surface)",
  fontSize: "20px",
  fontWeight: 600,
  "&:focus-within": { outline: "2px solid var(--md-sys-color-primary)" },
  "& input": {
    flex: 1,
    minWidth: 0,
    background: "transparent",
    border: "none",
    outline: "none",
    color: "inherit",
    font: "inherit",
  },
});
