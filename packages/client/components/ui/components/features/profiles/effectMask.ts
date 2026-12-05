/**
 * Konkord: a
 * profile effect plays everywhere on the card except around each line of
 * text (name, username, about me, roles, groups...), where it fades to 15 %
 * with soft edges. Done with a mask: an SVG the size of the effect, white
 * (shown) with a blurred dark box around every line.
 */

type Box = { left: number; top: number; width: number; height: number };

/** room left around a line of text, px */
const PAD = 6;
/** how much of the effect is left over the text */
const LEFT_OVER = 0.15;

/**
 * The mask as a CSS url(), for the effect's box and the lines of text in it
 * (all in the page's coordinates); undefined when there is no text over it
 */
export function textMaskUrl(box: Box, lines: Box[]) {
  if (!(box.width > 0 && box.height > 0)) return undefined;
  const holes = lines
    .filter(
      (r) =>
        r.width > 0 &&
        r.height > 0 &&
        r.left < box.left + box.width &&
        r.left + r.width > box.left &&
        r.top < box.top + box.height &&
        r.top + r.height > box.top,
    )
    .map(
      (r) =>
        `<rect x="${round(r.left - box.left - PAD)}" y="${round(r.top - box.top - PAD / 2)}" width="${round(r.width + PAD * 2)}" height="${round(r.height + PAD)}" rx="8"/>`,
    );
  if (!holes.length) return undefined;
  // A mask image goes by its transparency (not its light and dark), so the
  // holes are cut out of the white with a mask inside the SVG itself. The
  // blur's room is the whole picture: the default (10 % around the holes)
  // cut a single line's soft edge hard
  const w = round(box.width);
  const h = round(box.height);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">` +
    `<filter id="b" filterUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}"><feGaussianBlur stdDeviation="5"/></filter>` +
    `<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}"><rect width="100%" height="100%" fill="white"/>` +
    `<g fill="black" fill-opacity="${1 - LEFT_OVER}" filter="url(#b)">${holes.join("")}</g></mask>` +
    `<rect width="100%" height="100%" fill="white" mask="url(#m)"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

const round = (n: number) => Math.round(n * 10) / 10;

/** the boxes of every line of text under `root`, leaving `skip` out */
export function textLines(root: Element, skip?: Element) {
  const out: Box[] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (walk.nextNode()) {
    const node = walk.currentNode;
    if (!node.textContent?.trim() || (skip && skip.contains(node))) continue;
    range.selectNodeContents(node);
    for (const r of range.getClientRects()) out.push(r);
  }
  return out;
}
