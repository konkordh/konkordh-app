import { createSignal } from "solid-js";

/**
 * Konkord: the member list is open over the conversation (on a phone it
 * takes the screen). TextChannel keeps it in step with its side panel;
 * setMembersOpen(false) closes it (the Android back button does)
 */
export const [membersOpen, setMembersOpen] = createSignal(false);

/**
 * Konkord: the pins or the search results open over the conversation (on a
 * phone they take the screen, like the member list); setPanelOpen(false)
 * closes them (the Android back button does)
 */
export const [panelOpen, setPanelOpen] = createSignal(false);
