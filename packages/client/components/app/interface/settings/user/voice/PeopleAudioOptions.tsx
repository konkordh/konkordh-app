import { For, Show } from "solid-js";

import { useClient } from "@revolt/client";
import { useState } from "@revolt/state";
import type { PersonAudio } from "@revolt/state/stores/peopleAudio";
import { Avatar, CategoryButton, Column, Text } from "@revolt/ui";

/** what was changed for this person, in a few words */
export function describePerson(person: PersonAudio): string {
  const parts: string[] = [];
  if (person.m) parts.push("voz silenciada");
  else if (person.v !== undefined)
    parts.push(`voz em ${Math.round(person.v * 100)}%`);
  if (person.e) parts.push("efeitos sonoros silenciados");
  if (person.sm) parts.push("som da live silenciado");
  else if (person.sv !== undefined)
    parts.push(`som da live em ${Math.round(person.sv * 100)}%`);
  if (person.h) parts.push("câmera e tela ocultas");
  const text = parts.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Konkord: everyone whose volume, mute or video
 * was changed, in one place, each back to normal with a click. The choices
 * follow the account: the same on every device
 */
export function PeopleAudioOptions() {
  const state = useState();
  const client = useClient();
  const people = () => state.voice.peopleWithChoices;
  const user = (id: string) => client()?.users.get(id);

  return (
    <Column>
      <Text class="title">Pessoas com som mudado por você</Text>
      <Show
        when={people().length}
        fallback={
          <Text size="small">
            Ninguém. Quando você silenciar alguém ou mudar o volume de alguém
            (botão direito na pessoa, na chamada), aparece aqui, em todos os seus
            aparelhos.
          </Text>
        }
      >
        <CategoryButton.Group>
          <For each={people()}>
            {([id, person]) => (
              <CategoryButton
                icon={
                  <Avatar
                    size={24}
                    src={user(id)?.animatedAvatarURL}
                    fallback={user(id)?.displayName ?? "?"}
                  />
                }
                onClick={() => state.voice.resetPerson(id)}
                description={`${describePerson(person)}. Clique para voltar ao normal.`}
              >
                {user(id)?.displayName ?? "Alguém fora dos seus grupos"}
              </CategoryButton>
            )}
          </For>
        </CategoryButton.Group>
      </Show>
    </Column>
  );
}
