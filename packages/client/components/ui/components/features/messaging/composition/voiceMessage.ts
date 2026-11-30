// Konkord (voice message): the pure part of the voice
// message recorder (which container, how long, what the file is called).

/** A voice message stops by itself after 5 minutes (what was said is kept) */
export const VOICE_MAX_MS = 5 * 60 * 1000;

/** Our voice messages' file names start with this (see isVoiceMessage) */
export const VOICE_PREFIX = "mensagem-de-voz-";

/**
 * Containers in order of preference. Stoat's file server
 * marks audio/mp4 as "Audio" (every client shows the audio player) but an
 * audio-only webm as a plain "File"; ogg is what Firefox records.
 */
const VOICE_TYPES = ["audio/ogg;codecs=opus", "audio/mp4", "audio/webm"];

/**
 * The first container this browser can record
 * @param isSupported MediaRecorder.isTypeSupported
 */
export function pickVoiceMime(isSupported: (type: string) => boolean) {
  return VOICE_TYPES.find(isSupported);
}

/**
 * File name of a recording, from its type and when it was made
 * @param mime What the recorder made (e.g. "audio/mp4;codecs=opus")
 * @param at When
 */
export function voiceFileName(mime: string, at: Date) {
  const ext = mime.startsWith("audio/ogg")
    ? "ogg"
    : mime.startsWith("audio/mp4")
      ? "m4a"
      : "webm";
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`;
  return `${VOICE_PREFIX}${stamp}.${ext}`;
}

/**
 * Elapsed time as m:ss, never past the limit
 * @param ms Milliseconds
 */
export function formatElapsed(ms: number) {
  const seconds = Math.floor(Math.min(Math.max(ms, 0), VOICE_MAX_MS) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * A file one of our recorders made (a webm the server called a "File" still
 * gets the audio player in our client)
 * @param filename Attachment's file name
 */
export function isVoiceMessage(filename?: string) {
  return !!filename?.startsWith(VOICE_PREFIX);
}
