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
import { checkDirect, vipFit } from "@revolt/rtc/internetCheck";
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

/**
 * Konkord: what VIP is and whether you have it. During the launch everyone
 * is VIP (the voice server's KONKORD_VIP_USERS="*"); the perks themselves are
 * enforced by the voice server, this page only shows them. Buying goes
 * through our server and Mercado Pago's own page (payments.mjs): this page
 * never sees a card or a price it made up
 */
export function Vip() {
  const { t } = useLingui();
  const openChannel = useOpenKonkordhChannel();
  const [plans, setPlans] = createSignal<VipPlan[]>([]);
  const [orders, setOrders] = createSignal<VipOrder[]>([]);
  const [until, setUntil] = createSignal(0);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string>();
  const [confirmRefund, setConfirmRefund] = createSignal<string>();
  const [showRefunds, setShowRefunds] = createSignal(false);
  /** a refund now would be this account's second (it stops buying after) */
  const lastRefund = () => orders().some((order) => order.refundLast);
  /** Mercado Pago's page of the order just made, should it not have opened */
  const [payLink, setPayLink] = createSignal<string>();
  // Konkord: no relay server: VIP is bought only after this
  // internet passed the check (internetCheck.ts vipFit)
  const [checkStep, setCheckStep] = createSignal<string>();
  const [fit, setFit] = createSignal<ReturnType<typeof vipFit>>();

  async function checkFirst() {
    if (checkStep()) return;
    setFit();
    try {
      setFit(vipFit(await checkDirect(setCheckStep)));
    } catch {
      setFit({ ok: false, why: "Não deu para testar agora. Tente de novo." });
    } finally {
      setCheckStep();
    }
  }
  let alive = true;
  onCleanup(() => {
    alive = false;
  });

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

  onMount(async () => {
    const list = await konkordVoice.vipPlans();
    if (!alive) return;
    setPlans(list);
    // Konkord: the purchases show even with no plan sold to
    // this account (a pack or a piece bought, a refund still to ask for)
    void loadHistory();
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

  // an order watched (vipOrderWatch.ts) was settled: the list and the date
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

  // (someone already VIP renews without the check: it worked for them)
  const mayBuy = () => until() > Date.now() || !!fit()?.ok;

  async function buy(plan: VipPlan) {
    if (busy() || !mayBuy()) return;
    setError();
    setPayLink();
    setBusy(true);
    // (a tab opened right away, on the click: one opened after waiting for
    // our server is blocked as a pop-up. The desktop app opens the browser)
    const tab = payTab();
    try {
      const { order, url } = await konkordVoice.vipOrder(plan.id);
      const opened = openPayPage(tab, url);
      watchOrder(
        order,
        {
          status: (id) => konkordVoice.vipOrderStatus(id),
          bringToFront: bringAppToFront,
        },
        { kind: "vip", what: `VIP ${plan.days} dias` },
      );
      if (!alive) return;
      // Konkord: a browser that blocked the page left the
      // buyer waiting for a page that never opened
      setPayLink(url);
      if (!opened && !inDesktopApp())
        setError(
          "O navegador não deixou abrir a página do Mercado Pago. Use o link abaixo para pagar.",
        );
    } catch (err) {
      tab?.close();
      const status = (err as { status?: number }).status;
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
              color={
                konkordVoice.vip()
                  ? "#f5c542"
                  : "var(--md-sys-color-on-surface)"
              }
            >
              workspace_premium
            </Symbol>
          }
          description={
            <Show
              when={until() > Date.now()}
              fallback={
                <Show
                  when={konkordVoice.vip()}
                  fallback={
                    <Trans>
                      You stream up to 1080p at 30 FPS. VIP is below.
                    </Trans>
                  }
                >
                  <Trans>Free for everyone while Konkordh is launching.</Trans>
                </Show>
              }
            >
              <Trans>Your VIP lasts until {day(until())}.</Trans>
            </Show>
          }
        >
          <Show when={konkordVoice.vip()} fallback={<Trans>Free plan</Trans>}>
            <Trans>You are VIP</Trans>
          </Show>
        </CategoryButton>
      </CategoryButton.Group>

      <Text class="title" size="small">
        <Trans>What VIP gives you</Trans>
      </Text>
      <CategoryButton.Group>
        <CategoryButton
          icon={<Symbol size={22}>high_quality</Symbol>}
          description={
            <Trans>Share your screen in 2K instead of up to 1080p.</Trans>
          }
        >
          <Trans>Stream in 1440p</Trans>
        </CategoryButton>
        <CategoryButton
          icon={<Symbol size={22}>speed</Symbol>}
          description={
            <Trans>
              Smooth games and videos: 60 frames a second instead of 30.
            </Trans>
          }
        >
          <Trans>Stream at 60 FPS</Trans>
        </CategoryButton>
        <CategoryButton
          icon={<Symbol size={22}>group</Symbol>}
          description={
            <Trans>
              Only whoever streams needs VIP: friends watch for free.
            </Trans>
          }
        >
          <Trans>Friends don't need it</Trans>
        </CategoryButton>
      </CategoryButton.Group>

      <Show when={plans().length}>
        <Text class="title" size="small">
          <Trans>Get VIP</Trans>
        </Text>
        <CategoryButton.Group>
          <div
            class={!fit() && !checkStep() && !mayBuy() ? blinking : undefined}
          >
            <CategoryButton
              icon={
                <Show
                  when={!checkStep()}
                  fallback={<span class={spinning} aria-hidden="true" />}
                >
                  <Symbol size={22}>
                    {fit()
                      ? fit()!.ok
                        ? "check_circle"
                        : "block"
                      : "network_check"}
                  </Symbol>
                </Show>
              }
              disabled={!!checkStep()}
              onClick={() => void checkFirst()}
              action="chevron"
              data-vip-check
              description={
                fit()?.why ??
                "A live do VIP vai direto do seu computador para os amigos: a compra abre quando a sua internet faz essa ligação direta. Leva uns segundos."
              }
            >
              {checkStep() ??
                (fit()
                  ? "Testar de novo"
                  : "Antes de comprar: teste sua internet")}
            </CategoryButton>
          </div>
          <For each={plans()}>
            {(plan) => (
              <CategoryButton
                icon={<Symbol size={22}>shopping_cart</Symbol>}
                disabled={busy() || !mayBuy()}
                onClick={() => void buy(plan)}
                action="chevron"
                description={
                  <Show
                    when={plan.days > 31}
                    fallback={<Trans>Pix or card</Trans>}
                  >
                    <Show
                      when={plan.boleto}
                      fallback={
                        <Trans>
                          Pix or card ·{" "}
                          {money(Math.round((plan.cents * 30) / plan.days))} a
                          month
                        </Trans>
                      }
                    >
                      <Trans>
                        Pix, card or boleto ·{" "}
                        {money(Math.round((plan.cents * 30) / plan.days))} a
                        month
                      </Trans>
                    </Show>
                  </Show>
                }
              >
                <Trans>
                  {plan.days} days · {money(plan.cents)}
                </Trans>
              </CategoryButton>
            )}
          </For>
        </CategoryButton.Group>
        <Show when={waitingOrder("vip")}>
          <Text>
            <Show
              when={plans().some((plan) => plan.boleto)}
              fallback={
                <Trans>
                  Waiting for the payment on Mercado Pago's page. Your VIP
                  starts as soon as it is approved.
                </Trans>
              }
            >
              <Trans>
                Waiting for the payment on Mercado Pago's page. Your VIP starts
                as soon as it is approved (Pix: right away; boleto: up to 3
                days).
              </Trans>
            </Show>
            <Show when={payLink()}>
              {" "}
              <a href={payLink()} target="_blank" rel="noreferrer">
                A página não abriu? Clique aqui para pagar.
              </a>
            </Show>
          </Text>
        </Show>
        <Show when={error()}>
          <Text>{error()}</Text>
        </Show>
        <Text size="small">
          <Trans>
            You pay on Mercado Pago's page: Konkordh never sees your card or
            bank details. Buying again adds the days to the ones you have.
            Changed your mind before sharing your screen with it? Ask for a
            refund within 7 days, with the button under Your purchases.
            Refunds are for up to 2 purchases per account: after the second,
            the account can't buy any more, as repeated refunds go against
            the terms.
          </Trans>{" "}
          <a
            href="https://konkordh.com/termos-vip.html"
            target="_blank"
            rel="noreferrer"
          >
            <Trans>VIP terms and privacy</Trans>
          </a>
        </Text>
      </Show>

      <Show when={error() && !plans().length}>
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
                {/* Konkord: a pack or a piece of the
                      customizations is told by its name */}
                <Show
                  when={order.goods}
                  fallback={
                    <Trans>
                      {order.days} days · {money(order.cents)}
                    </Trans>
                  }
                >
                  {order.title ?? "Personalização"} · {money(order.cents)}
                </Show>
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
                          <Show
                            when={!order.refundLast}
                            fallback="clique de novo para confirmar: o dinheiro volta e esta conta não poderá mais comprar"
                          >
                            <Show
                              when={order.goods}
                              fallback={
                                <Trans>
                                  click again to confirm: the money goes back
                                  and the days go away
                                </Trans>
                              }
                            >
                              clique de novo para confirmar: o dinheiro volta e
                              a compra deixa de ser sua
                            </Show>
                          </Show>
                        </Show>
                      </Show>
                    }
                  >
                    <Show
                      when={order.goods}
                      fallback={
                        <Trans>
                          Refund {order.days} days · {money(order.cents)} (
                          {day(order.created)})
                        </Trans>
                      }
                    >
                      Reembolsar {order.title ?? "Personalização"} ·{" "}
                      {money(order.cents)} ({day(order.created)})
                    </Show>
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

/** Konkord: the check before buying, blinking until it is run */
const blinking = css({
  display: "contents",
  "& > *": {
    animation: "konkord-attention 1.6s ease-in-out infinite",
  },
  "@media (prefers-reduced-motion: reduce)": {
    "& > *": { animation: "none" },
  },
});

/** Konkord: a ring turning while the check runs */
const spinning = css({
  display: "block",
  width: "20px",
  height: "20px",
  borderRadius: "50%",
  border: "2.5px solid currentColor",
  borderTopColor: "transparent",
  animation: "konkord-spin 0.9s linear infinite",
});
