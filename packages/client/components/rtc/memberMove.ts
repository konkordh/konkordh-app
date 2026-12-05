import { createSignal } from "solid-js";

import { type Channel, type Client, VoiceParticipant } from "@stoat/lib";

import { konkordVoice } from "./konkordVoice";

/**
 * Konkord: dragging a person in a call (channel list) onto another voice
 * channel of the group moves them there, like Discord (it
 * dragged the whole channel instead). Who may: someone with Move Members (as
 * on Stoat); anyone may drag themselves.
 *
 * - on Stoat's voice server Stoat moves them (it tells their app, which joins
 *   the new call with the entry Stoat sends)
 * - on ours the voice gateway checks the same permission and tells their app
 *   through an attribute it sets on them in their call (MOVE_ATTRIBUTE)
 *
 * The drag follows the mouse itself (not the browser's drag and drop): the
 * channel list's own dragging cancels the browser's for anything inside a
 * channel, and it was refusing the drop besides
 */

/**
 * The attribute the voice gateway sets on someone moved to another call
 * (only the server writes someone else's attributes)
 */
export const MOVE_ATTRIBUTE = "konkord.move";
/** Marks a channel a person can be dropped on (its channel id) */
export const DROP_ATTRIBUTE = "data-voice-drop";
/** Sent to that element on drop, with the MemberDrag */
export const DROP_EVENT = "konkord-member-drop";
/** How far the mouse moves before a press becomes a drag (px) */
const DRAG_THRESHOLD_PX = 5;

export type MemberDrag = {
  user: string;
  /** the call they are in */
  from: string;
  /** which voice server that call is on */
  server: "konkord" | "stoat";
};

const [dragging, setDragging] = createSignal<MemberDrag>();
/** The person being dragged right now, if any */
export const memberDragging = dragging;
const [over, setOver] = createSignal<string>();
/** The channel under the dragged person, if any */
export const memberDragOver = over;

/**
 * A left button press on a person: once the mouse moves a few pixels it is
 * a drag, with their name following the mouse; let go on a voice channel and
 * that channel gets DROP_EVENT. Escape cancels.
 * @param label the name shown while dragging
 */
export function pressMember(
  press: MouseEvent,
  drag: MemberDrag,
  label: string,
) {
  const start = { x: press.clientX, y: press.clientY };
  let ghost: HTMLDivElement | undefined;

  const targetAt = (x: number, y: number) =>
    document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>(`[${DROP_ATTRIBUTE}]`) ?? undefined;

  const move = (event: MouseEvent) => {
    if (!ghost) {
      if (
        Math.hypot(event.clientX - start.x, event.clientY - start.y) <
        DRAG_THRESHOLD_PX
      )
        return;
      ghost = document.createElement("div");
      ghost.textContent = label;
      ghost.setAttribute("data-member-ghost", "");
      Object.assign(ghost.style, {
        position: "fixed",
        zIndex: "10000",
        pointerEvents: "none",
        padding: "4px 10px",
        borderRadius: "999px",
        font: "500 13px/1.4 system-ui, sans-serif",
        background: "var(--md-sys-color-primary)",
        color: "var(--md-sys-color-on-primary)",
        boxShadow: "0 4px 14px rgba(0, 0, 0, 0.35)",
        whiteSpace: "nowrap",
      });
      document.body.append(ghost);
      document.body.style.cursor = "grabbing";
      document.body.style.userSelect = "none";
      window.getSelection()?.removeAllRanges();
      setDragging(drag);
    }
    event.preventDefault();
    ghost.style.left = `${event.clientX + 12}px`;
    ghost.style.top = `${event.clientY + 8}px`;
    setOver(
      targetAt(event.clientX, event.clientY)?.getAttribute(DROP_ATTRIBUTE) ??
        undefined,
    );
  };

  const finish = (event?: MouseEvent) => {
    window.removeEventListener("mousemove", move, true);
    window.removeEventListener("mouseup", up, true);
    window.removeEventListener("keydown", key, true);
    window.removeEventListener("blur", cancel);
    if (!ghost) return;
    ghost.remove();
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    const target = event && targetAt(event.clientX, event.clientY);
    if (target)
      target.dispatchEvent(new CustomEvent(DROP_EVENT, { detail: drag }));
    setOver(undefined);
    setDragging(undefined);
    // the click that ends a drag (right after this mouseup, if any) isn't
    // a click on whatever is under it
    window.addEventListener("click", swallow, true);
    setTimeout(() => window.removeEventListener("click", swallow, true), 0);
  };
  const swallow = (click: MouseEvent) => {
    click.stopPropagation();
    click.preventDefault();
  };
  const up = (event: MouseEvent) => finish(event);
  const cancel = () => finish();
  const key = (event: KeyboardEvent) => {
    // (before the drag starts Escape still closes what it closes)
    if (event.key !== "Escape" || !ghost) return;
    event.stopPropagation();
    cancel();
  };

  window.addEventListener("mousemove", move, true);
  window.addEventListener("mouseup", up, true);
  window.addEventListener("keydown", key, true);
  window.addEventListener("blur", cancel);
}

/**
 * Whether the person being dragged can be dropped on this channel: another
 * voice channel of the same group
 */
export function canDropMember(
  drag: MemberDrag | undefined,
  to: Channel,
  from: Channel | undefined,
) {
  return (
    !!drag &&
    to.isVoice &&
    to.id !== drag.from &&
    !!from &&
    from.serverId === to.serverId
  );
}

/**
 * Who may drag this person out of their call
 * @param me our own user id
 * @param here the call this device is in (we drag ourselves there; our
 * other device on Stoat's voice server would need Move Members)
 */
export function mayMove(
  userId: string,
  me: string | undefined,
  from: Channel,
  here: string | undefined,
) {
  return (
    (userId === me && here === from.id) || !!from.havePermission("MoveMembers")
  );
}

/**
 * Move the dragged person to the channel
 * @param here the call this device is in
 * @param joinMyself joins that call ourselves (dragging ourselves while in
 * that call on this device; in a call on another device, that one moves)
 */
export async function moveMember(
  client: Client,
  drag: MemberDrag,
  to: Channel,
  here: string | undefined,
  joinMyself: (channel: Channel) => void,
): Promise<"ok" | "denied" | "error"> {
  if (drag.user === client.user?.id && here === drag.from) {
    if (!to.havePermission("Connect")) return "denied";
    joinMyself(to);
    return "ok";
  }
  if (drag.server === "konkord")
    return konkordVoice.moveMember(drag.user, to.id);
  try {
    await client.api.patch(
      `/servers/${to.serverId as ""}/members/${drag.user as ""}`,
      { voice_channel: to.id },
    );
    return "ok";
  } catch (err) {
    const type = (err as { type?: string } | undefined)?.type;
    return type === "MissingPermission" || type === "NotFound"
      ? "denied"
      : "error";
  }
}

/** The channel the server's move attribute sends us to, if it is one */
export function readMove(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const channel = JSON.parse(value)?.channel;
    return typeof channel === "string" &&
      /^[0-9A-HJKMNP-TV-Z]{26}$/.test(channel)
      ? channel
      : undefined;
  } catch {
    return undefined;
  }
}

/** The call (room) a voice entry token is for */
export function roomOfToken(token: string): string | undefined {
  try {
    const part = token.split(".")[1];
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    const room = JSON.parse(json)?.video?.room;
    return typeof room === "string" ? room : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Stoat says someone moved between calls (its library leaves the lists as
 * they were until the next reload)
 */
export function applyVoiceMove(
  client: Client,
  event: { user: string; from: string; to: string; state: unknown },
) {
  client.channels.get(event.from)?.voiceParticipants.delete(event.user);
  const to = client.channels.get(event.to);
  if (to && event.state)
    to.voiceParticipants.set(
      event.user,
      new VoiceParticipant(
        client,
        event.state as ConstructorParameters<typeof VoiceParticipant>[1],
      ),
    );
}
