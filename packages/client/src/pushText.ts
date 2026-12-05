/**
 * Konkord ("Tiko sent you a user request" came in English):
 * the texts Stoat's push service writes in English
 * (crates/daemons/pushd/src/consumers/outbound/vapid.rs, and
 * crates/core/models/src/v0/messages.rs for a message without text), said
 * in Portuguese. The Android app does the same (PushMessage.java).
 */

/** Stoat's notices without an author ({ body } only) */
const NOTICE_ENDS: [string, string][] = [
  [" sent you a friend request", " te enviou um pedido de amizade"],
  [" accepted your friend request", " aceitou seu pedido de amizade"],
  [" is calling you", " está te ligando"],
];
const GROUP_CALL = " is calling your group, ";

/** what a message without text is called */
const EMPTY: Record<string, string> = {
  "Sent an image": "📷 Enviou uma imagem",
  "Sent a video": "🎬 Enviou um vídeo",
  "Empty Embed": "🔗 Enviou um link",
};

/**
 * The notification's text. `author` set: someone's message (only Stoat's
 * words for an empty one change); unset: one of Stoat's notices, where a
 * name may hold anything and only the fixed end is read.
 */
export function pushBody(body: string, author?: string, image?: string) {
  if (author) {
    if (body === "Empty Message")
      return image ? "📎 Enviou um anexo" : "Nova mensagem";
    return EMPTY[body] ?? body;
  }
  for (const [end, ours] of NOTICE_ENDS)
    if (body.endsWith(end) && body.length > end.length)
      return body.slice(0, -end.length) + ours;
  const group = body.lastIndexOf(GROUP_CALL);
  if (group > 0)
    return `${body.slice(0, group)} está ligando para o grupo ${body.slice(group + GROUP_CALL.length)}`;
  return body;
}
