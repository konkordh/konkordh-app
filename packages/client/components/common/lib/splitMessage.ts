/**
 * Konkord: Stoat's server
 * takes at most `message_length` characters a message (2000, for everyone,
 * not ours to change). A longer text goes as several messages, in order, cut
 * where a reader expects a break: a blank line, else a line, else a space.
 * A code block cut in two is closed and opened again, so both halves still
 * show as code.
 */

/** More parts than this is a mistake (a whole file pasted): not sent */
export const MAX_MESSAGE_PARTS = 5;

const FENCE = "```";
/** Room kept for closing and reopening a code block */
const FENCE_ROOM = FENCE.length * 2 + 2;

/** Where to cut `text` to keep at most `max` characters before the cut */
function cutAt(text: string, max: number) {
  const window = text.slice(0, max + 1);
  // (no cut in the first third: a tiny part is worse than a cut word)
  const least = Math.floor(max / 3);
  for (const mark of ["\n\n", "\n", " "]) {
    const at = window.lastIndexOf(mark, max);
    if (at >= least) return at;
  }
  // (not between the two halves of an emoji: the server refuses half of one)
  const code = text.charCodeAt(max - 1);
  return code >= 0xd800 && code <= 0xdbff ? max - 1 : max;
}

const fences = (text: string) => text.split(FENCE).length - 1;

/**
 * The parts to send: one (the text itself) when it fits
 * @param text Message
 * @param max Characters a message can have
 */
export function splitMessage(text: string, max: number): string[] {
  if (text.length <= max || max <= FENCE_ROOM * 2) return [text];
  const parts: string[] = [];
  let rest = text;
  let reopen = "";
  while (rest.length) {
    const room = max - reopen.length;
    if (rest.length <= room) {
      parts.push(reopen + rest);
      break;
    }
    const at = cutAt(rest, room - FENCE_ROOM);
    const piece = rest.slice(0, at).trimEnd();
    let part = reopen + piece;
    // (only the break itself goes: a code line keeps its indentation)
    rest = rest.slice(at).replace(/^(\n\n|\n| )/, "");
    // inside a code block: close it here and open it again in the next part
    if (fences(part) % 2 === 1) {
      part += "\n" + FENCE;
      reopen = FENCE + "\n";
    } else reopen = "";
    if (piece.trim()) parts.push(part);
  }
  return parts;
}

/** How many messages this text becomes */
export function messageParts(text: string, max: number) {
  return splitMessage(text, max).length;
}
