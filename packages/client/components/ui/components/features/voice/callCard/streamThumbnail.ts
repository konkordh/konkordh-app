/**
 * Konkord: a stream preview comes from another user through our gateway; only
 * accept it as a picture (used as an <img src>, never as HTML)
 */
export function streamThumbnail(value: unknown): string | undefined {
  return typeof value === "string" &&
    /^data:image\/(jpeg|webp|png)[;,]/.test(value)
    ? value
    : undefined;
}
