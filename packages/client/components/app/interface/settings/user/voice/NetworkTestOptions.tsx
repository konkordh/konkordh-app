import { Show, createSignal } from "solid-js";

import { konkordVoice } from "@revolt/rtc/konkordVoice";
import { type NetworkResult, testNetwork } from "@revolt/rtc/networkTest";
import { CategoryButton, Column, Text } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

export const VERDICTS: Record<
  NetworkResult["verdict"],
  { icon: string; text: string }
> = {
  great: {
    icon: "check_circle",
    text: "Ótima: sua rede conecta direto com quase todo mundo. Lives devem funcionar bem.",
  },
  good: {
    icon: "check",
    text: "Boa: deve conectar direto com a maioria das pessoas.",
  },
  limited: {
    icon: "warning",
    text: "Rede fechada (comum em internet de celular e em algumas operadoras): pode falhar com quem também estiver numa rede fechada; aí a live vem pelo servidor do Stoat, em qualidade menor. Prefira o Wi-Fi de casa; se a operadora oferecer IPv6, ligue no roteador.",
  },
  blocked: {
    icon: "block",
    text: "Sua rede bloqueia conexões diretas (comum em redes de empresa e escola): as lives tentam pelo servidor do Stoat, em qualidade menor.",
  },
};

/**
 * Konkord: test this network for direct (P2P) streams, the only way streams
 * go on our voice server
 */
export function NetworkTestOptions() {
  const [busy, setBusy] = createSignal(false);
  const [result, setResult] = createSignal<NetworkResult>();

  async function run() {
    if (busy()) return;
    setBusy(true);
    try {
      const tested = await testNetwork();
      setResult(tested);
      // counted (no address, only the verdict) to know how many can stream
      void konkordVoice.reportNetwork(tested.verdict);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Column>
      <Text class="title">Rede para lives</Text>
      <CategoryButton.Group>
        <CategoryButton
          icon={<Symbol>network_check</Symbol>}
          onClick={run}
          description={
            <Show
              when={result()}
              fallback={
                busy()
                  ? "Testando… (até 6 segundos)"
                  : "As lives vão direto de um PC para o outro (P2P). Confira se a sua rede deixa."
              }
            >
              {(tested) => (
                <>
                  {VERDICTS[tested().verdict].text}
                  {tested().ipv6 ? " Sua rede tem IPv6." : " Sem IPv6."}
                </>
              )}
            </Show>
          }
          action={
            <Show when={result()}>
              {(tested) => <Symbol>{VERDICTS[tested().verdict].icon}</Symbol>}
            </Show>
          }
        >
          {busy() ? "Testando a rede…" : "Testar minha rede"}
        </CategoryButton>
      </CategoryButton.Group>
    </Column>
  );
}
