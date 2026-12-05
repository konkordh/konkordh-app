import { Show } from "solid-js";

import { useState } from "@revolt/state";
import { CategoryButton, Checkbox, Column, Text } from "@revolt/ui";

/**
 * Konkord: ask before showing someone's camera for the first time. The choice
 * and the list of accepted cameras follow the account
 */
export function CameraAskOptions() {
  const state = useState();
  const ask = () => state.settings.getValue("konkord:camera_ask") !== false;
  const accepted = () =>
    Object.keys(state.settings.getValue("konkord:cameras_seen") ?? {}).length;

  return (
    <Column>
      <Text class="title">Câmeras</Text>
      <CategoryButton.Group>
        <CategoryButton
          icon="blank"
          action={<Checkbox checked={ask()} />}
          onClick={() => state.settings.setValue("konkord:camera_ask", !ask())}
          description="Na chamada, a câmera de quem você ainda não aceitou aparece só como “Câmera ligada”, com o botão Ver câmera. Depois de aceita, ela abre sozinha nas próximas calls."
        >
          Perguntar antes de mostrar a câmera de alguém novo
        </CategoryButton>
        <Show when={accepted() > 0}>
          <CategoryButton
            icon="blank"
            onClick={() => state.settings.setValue("konkord:cameras_seen", {})}
            description={`${accepted()} ${accepted() === 1 ? "pessoa aceita" : "pessoas aceitas"}. Voltar a perguntar para todas.`}
          >
            Esquecer as câmeras aceitas
          </CategoryButton>
        </Show>
      </CategoryButton.Group>
    </Column>
  );
}
