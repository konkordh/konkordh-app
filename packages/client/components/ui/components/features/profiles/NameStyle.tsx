import { type JSX, For, Show } from "solid-js";

import {
  type NameStyleId,
  isNameStyle,
  NAME_STYLES,
} from "@revolt/rtc/cosmeticItems";

/**
 * Konkord: name styles (profile customization): the name
 * in an animated colour wherever it shows. Plain CSS, no picture: the rules
 * go into the page once, the first time a styled name shows. Each id in
 * NAME_STYLES has its rule here (cosmetics.test.ts checks).
 *
 * 37 of the 58 were the same
 * colour sliding sideways. Now each has an ENTRANCE of its own (kn-e...): it
 * plays once when the name shows, then the name rests in its look. Where the
 * name waits for the pointer (play false inside a row, the "slower PC"
 * option) the entrance plays while the pointer is on the row. A style's
 * entrance is always written var(--kn-e, <its keyframes>): the rules at the
 * end (CALM) switch it off by setting --kn-e to kn-0, keyframes that don't
 * exist (not `none`: in the animation shorthand that reads as a fill mode).
 *
 */
// (the colour flows in 36 steps a turn, ~12 a second: every step repaints
// the name; smooth flowing measured 27% of a core for a page of names, in
// steps 9%)
const BASE =
  // whole name, colour flowing: --kn-t its turn, --kn-in its entrance (of
  // --kn-d seconds, paced by --kn-f)
  ".kn-ns{background-size:300% 100%;-webkit-background-clip:text;background-clip:text;color:transparent!important;-webkit-text-fill-color:transparent;animation:kn-nsflow var(--kn-t,3s) steps(36) var(--kn-n,3),var(--kn-e,var(--kn-in,none)) var(--kn-d,.7s) var(--kn-f,ease-out) backwards}" +
  "@keyframes kn-nsflow{from{background-position:0 0}to{background-position:300% 0}}" +
  // letter by letter: a box (its letters move) that still ends in three dots
  // when the row is too narrow, with room round it for the letters' hop and
  // glow (the margins give the room back, so the row lays it out as before,
  // and with content-box the room is never taken from the letters)
  ".kn-nsl{display:inline-block;box-sizing:content-box;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:bottom;padding:3px 4px 2px;margin:-3px -4px -2px}" +
  // (pre: a space between two words keeps its width)
  ".kn-nsl>span{display:inline-block;white-space:pre}" +
  // a glow that breathes round a letter by letter name: on its box, as a
  // filter (--kn-g its colour). A shadow or a colour animated there is
  // handed down to every letter, each restyled at every tick: measured 3x
  // the cost for a list of names
  ".kn-nsl{--kn-g:#fff}@keyframes kn-nsglow{50%{filter:drop-shadow(0 0 4px var(--kn-g))}}" +
  // the name read whole by screen readers (the letters are hidden from them)
  ".kn-nsl>.kn-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;-webkit-user-select:none;user-select:none}" +
  // --- entrances of a whole name: it is uncovered (a mask that slides off) ---
  // from the left, from the right, from below, from above, slanted, from the
  // middle outwards (round), from the middle sideways
  "@keyframes kn-ewl{from{mask:linear-gradient(90deg,#000 46%,#0000 55%) 100% 0/220% 100%}to{mask:linear-gradient(90deg,#000 46%,#0000 55%) 0 0/220% 100%}}" +
  "@keyframes kn-ewr{from{mask:linear-gradient(270deg,#000 46%,#0000 55%) 0 0/220% 100%}to{mask:linear-gradient(270deg,#000 46%,#0000 55%) 100% 0/220% 100%}}" +
  "@keyframes kn-ewu{from{mask:linear-gradient(0deg,#000 46%,#0000 55%) 0 0/100% 220%}to{mask:linear-gradient(0deg,#000 46%,#0000 55%) 0 100%/100% 220%}}" +
  "@keyframes kn-ewd{from{mask:linear-gradient(180deg,#000 46%,#0000 55%) 0 100%/100% 220%}to{mask:linear-gradient(180deg,#000 46%,#0000 55%) 0 0/100% 220%}}" +
  "@keyframes kn-ewx{from{mask:linear-gradient(115deg,#000 44%,#0000 54%) 100% 0/260% 100%}to{mask:linear-gradient(115deg,#000 44%,#0000 54%) 0 0/260% 100%}}" +
  "@keyframes kn-ewc{from{mask:radial-gradient(closest-side,#000 55%,#0000) 50% 50%/0% 0% no-repeat}to{mask:radial-gradient(closest-side,#000 55%,#0000) 50% 50%/320% 640% no-repeat}}" +
  "@keyframes kn-ewo{from{mask:linear-gradient(90deg,#0000,#000 30% 70%,#0000) 50% 0/0% 100% no-repeat}to{mask:linear-gradient(90deg,#0000,#000 30% 70%,#0000) 50% 0/340% 100% no-repeat}}" +
  // a lamp that takes a moment to stay lit; a lightning strike; out of a mist
  "@keyframes kn-eon{0%{opacity:0}10%{opacity:1}16%{opacity:.1}28%{opacity:1}34%{opacity:.35}46%{opacity:1}}" +
  "@keyframes kn-estrike{0%{opacity:0}10%{opacity:1;color:#fff;text-shadow:0 0 5px #fff,0 0 5px #ffe45c}22%{opacity:.25}34%{opacity:1;color:#fff;text-shadow:0 0 5px #fff}50%{opacity:.6}}" +
  "@keyframes kn-emist{from{opacity:0;filter:blur(5px)}}" +
  // the colours spinning into place; out of a flash of light (the eight
  // above were at five styles each, the most one entrance may have)
  "@keyframes kn-ehue{from{opacity:0;filter:hue-rotate(-300deg) blur(3px)}to{filter:hue-rotate(0deg) blur(0)}}" +
  "@keyframes kn-eflash{from{opacity:0;filter:brightness(4) blur(4px)}to{filter:brightness(1) blur(0)}}" +
  // the ground a name comes out of: a line under its letters (inside the
  // box: rows cut what is under it), drawn, then gone once the name is up
  "@keyframes kn-eground{from{background:linear-gradient(#8a6a44,#8a6a44) 50% calc(100% - 2px)/0% 2px no-repeat}12%,62%{background:linear-gradient(#8a6a44,#8a6a44) 50% calc(100% - 2px)/100% 2px no-repeat}to{background:linear-gradient(#8a6a44,#8a6a44) 50% calc(100% - 2px)/0% 2px no-repeat}}" +
  // --- entrances letter by letter (each letter after the one before) ---
  // out of the ground, dropped, snowed, typed, out of nothing, floating up,
  // a puff, sliding in, on a wave, turning, blooming, a heart beat, a
  // glitch, catching fire, dripping, sprouting, a star lighting
  "@keyframes kn-erise{from{transform:translateY(125%) rotate(-14deg)}65%{transform:translateY(-9%) rotate(3deg)}}" +
  "@keyframes kn-edrop{from{transform:translateY(-135%);opacity:0}55%{transform:translateY(9%);opacity:1}78%{transform:translateY(-5%)}}" +
  "@keyframes kn-esnow{from{transform:translateY(-135%) rotate(-35deg);opacity:0}40%{opacity:1}}" +
  "@keyframes kn-etype{from{opacity:0}}" +
  "@keyframes kn-efade{from{opacity:0;filter:blur(4px)}}" +
  "@keyframes kn-efloat{from{opacity:0;transform:translateY(75%);filter:blur(3px)}}" +
  "@keyframes kn-epuff{from{opacity:0;transform:scale(1.8);filter:blur(4px)}}" +
  "@keyframes kn-eslidel{from{opacity:0;transform:translateX(-1.3em) skewX(22deg)}}" +
  "@keyframes kn-ewave{from{opacity:0;transform:translateY(95%)}50%{opacity:1;transform:translateY(-32%)}}" +
  "@keyframes kn-eflip{from{opacity:0;transform:rotateY(92deg) scale(1.3)}}" +
  "@keyframes kn-ebloom{from{opacity:0;transform:scale(0) rotate(-55deg)}70%{opacity:1;transform:scale(1.22) rotate(7deg)}}" +
  "@keyframes kn-ebeat{18%{transform:scale(1.24)}36%{transform:scale(1)}54%{transform:scale(1.14)}72%{transform:scale(1)}}" +
  "@keyframes kn-ejit{0%{opacity:0;transform:translateX(-7px) skewX(32deg)}20%{opacity:1;transform:translateX(5px) skewX(-22deg)}40%{transform:translateX(-3px) scaleY(1.35)}60%{transform:translateX(3px)}80%{transform:translateX(-1px) skewX(12deg)}}" +
  "@keyframes kn-ecatch{from{color:#3a1206;text-shadow:none}45%{color:#fff3a0;text-shadow:0 0 5px #ffb000,0 0 5px #ff5a00}}" +
  "@keyframes kn-edrip{from{opacity:0;transform:translateY(-115%) scaleY(1.9)}55%{opacity:1;transform:translateY(0) scaleY(1.3)}78%{transform:scaleY(.86)}}" +
  "@keyframes kn-esprout{from{transform:scaleY(0)}60%{transform:scaleY(1.32)}}" +
  "@keyframes kn-estar{from{opacity:0;transform:scale(.2)}50%{opacity:1;transform:scale(1.4);text-shadow:0 0 5px #fff,0 0 5px #b08bff}}";
// (with the slower PC option names keep their colour moving: it is light,
// stepped; the name is light. Only the entrance waits)
/**
 * last: wins over every style's own animation. The entrance waits for the
 * pointer where the name waits for it: play false inside a row
 * (data-cosmetic-host), and everywhere with the slower PC option
 */
const CALM =
  // nothing moves forever by itself: every loop is
  // written with its count, var(--kn-n, a few turns, about ten seconds);
  // under the pointer (the name, or its row) it goes on while it is there
  ":is(.kn-ns,.kn-nsx,.kn-nsl):hover,[data-cosmetic-host]:hover :is(.kn-ns,.kn-nsx,.kn-nsl){--kn-n:infinite}" +
  ".kn-paused{--kn-e:kn-0}" +
  "[data-cosmetic-host]:hover .kn-paused{--kn-e:initial}" +
  ":root[data-cosmetics-hover] :is(.kn-ns,.kn-nsx,.kn-nsl){--kn-e:kn-0}" +
  ":root[data-cosmetics-hover] [data-cosmetic-host]:hover :is(.kn-ns,.kn-nsx,.kn-nsl){--kn-e:initial}" +
  // (the preview is at the top, the styles
  // below; by the scroll up its few turns were over) the name being chosen
  // plays on, and comes in, also in the light mode
  "[data-name-preview] :is(.kn-ns,.kn-nsx,.kn-nsl){--kn-n:infinite}" +
  ":root[data-cosmetics-hover] [data-name-preview] :is(.kn-ns,.kn-nsx,.kn-nsl){--kn-e:initial}" +
  "@media (prefers-reduced-motion:reduce){.kn-ns,.kn-nsx,.kn-nsx:after,.kn-nsl,.kn-nsl:after,.kn-nsl span{animation:none!important}}";

/**
 * Glows stay within 5px: the name's box cuts what passes it (a wider glow
 * showed as a rectangle round the name).
 * per style: its rule(s); `own`: draws with its own colour, not a gradient.
 * Nothing moves or grows the whole name (rows cut what leaves them, and a
 * moved box can't end in "…"); only letter by letter styles move letters.
 * Glows that breathe do it in steps (a smooth one repaints 60 times a second)
 * and, on a letter by letter name, as a filter on its box (see kn-nsglow)
 */
export const NAME_STYLE_CSS: Record<NameStyleId, { css: string; own?: true }> =
  {
    // flames climb the name
    fogo: {
      css: ".kn-ns-fogo{background-image:linear-gradient(90deg,#ff2a00,#ffb000,#fff1a0,#ff6a00,#ff2a00);filter:drop-shadow(0 0 4px #ff5a0088);--kn-in:kn-ewu;--kn-d:.6s}",
    },
    // poured from above
    lava: {
      css: ".kn-ns-lava{background-image:linear-gradient(90deg,#ff2a00,#4a0d00,#ff8a00,#ffd84a,#ff2a00);--kn-t:1.2s;filter:drop-shadow(0 0 4px #ff3a0088);--kn-in:kn-ewd;--kn-d:.9s}",
    },
    // frost creeping across
    gelo: {
      css: ".kn-ns-gelo{background-image:linear-gradient(90deg,#9fdcff,#9fdcff 40%,#ffffff 50%,#9fdcff 60%,#9fdcff);filter:drop-shadow(0 0 3px #bfeaff88);--kn-in:kn-ewx;--kn-d:.9s}",
    },
    // a strike, then it flashes now and then
    raio: {
      own: true,
      css: ".kn-ns-raio{color:#8fd3ff;animation:kn-nsbolt 2.4s steps(1) var(--kn-n,4),var(--kn-e,kn-estrike) .7s linear backwards}@keyframes kn-nsbolt{0%,88%,92%,96%,100%{color:#8fd3ff;text-shadow:0 0 3px #2b5cff}90%,94%{color:#fff;text-shadow:0 0 5px #fff,0 0 5px #ffe45c}}",
    },
    // opens from its middle
    galaxia: {
      css: ".kn-ns-galaxia{background-image:linear-gradient(90deg,#7b2ff7,#2ec5ff,#ff7ad9,#7b2ff7);filter:drop-shadow(0 0 4px #8a5cff99);--kn-in:kn-ewc;--kn-d:.9s}",
    },
    // a slow curtain of light
    aurora: {
      css: ".kn-ns-aurora{background-image:linear-gradient(90deg,#2cff9a,#2fd8ff,#a46bff,#2cff9a);--kn-t:7s;filter:drop-shadow(0 0 4px #2fd8ff66);--kn-in:kn-ewl;--kn-d:1.4s;--kn-f:ease-in-out}",
    },
    // each letter a planet turning into place, from the sun's side outwards
    planeta: {
      css: ".kn-ns-planeta{color:#ffd27a}.kn-ns-planeta span{color:hsl(min(178,calc(24 + var(--i)*22)),80%,64%);animation:var(--kn-e,kn-eflip) .5s ease-out backwards;animation-delay:calc(var(--i)*.07s)}",
    },
    // a lamp that takes a moment to stay lit
    neon: {
      css: ".kn-ns-neon{background-image:linear-gradient(90deg,#ff2bd6,#ff2bd6);animation:kn-nsflick 3s steps(1) var(--kn-n,3),var(--kn-e,kn-eon) .9s steps(1) backwards;filter:drop-shadow(0 0 3px #ff2bd6) drop-shadow(0 0 8px #ff2bd6aa)}@keyframes kn-nsflick{0%,61%,66%,100%{opacity:1}62%,65%{opacity:.35}}",
    },
    // a sign lit letter by letter
    pulso: {
      own: true,
      css: ".kn-ns-pulso{color:#9ffbff;text-shadow:0 0 2px #00f0ff;--kn-g:#00f0ff;animation:kn-nsglow 1.6s steps(5) var(--kn-n,6)}.kn-ns-pulso span{animation:var(--kn-e,kn-eon) .5s steps(1) backwards;animation-delay:calc(var(--i)*.09s)}",
    },
    // the letters jump into place, out of order
    glitch: {
      own: true,
      css: ".kn-ns-glitch{color:#e8f7ff;animation:kn-nsglitch 2.6s steps(1) var(--kn-n,4)}.kn-ns-glitch span{animation:var(--kn-e,kn-ejit) .45s steps(1) backwards;animation-delay:calc((sin(var(--i)*2.7) + 1)*.12s)}@keyframes kn-nsglitch{0%,86%,100%{filter:none}88%{filter:drop-shadow(-2px 0 #ff2bd6) drop-shadow(2px 0 #00f0ff)}91%{filter:drop-shadow(3px 0 #ff2bd6) drop-shadow(-3px 0 #00f0ff)}94%{filter:drop-shadow(-1px 0 #ff2bd6) drop-shadow(1px 0 #00f0ff)}}",
    },
    // put together in blocks
    metal: {
      css: ".kn-ns-metal{background-image:linear-gradient(90deg,#8d9aab,#d8e2ec 44%,#2fd8ff 50%,#d8e2ec 56%,#8d9aab);--kn-t:2.4s;--kn-in:kn-ewl;--kn-d:.6s;--kn-f:steps(6)}",
    },
    // typed
    terminal: {
      own: true,
      css: ".kn-ns-terminal{color:#3dff8a;font-family:'Courier New',monospace;text-shadow:0 0 3px #3dff8a99}.kn-ns-terminal:after{content:'_';animation:kn-nscaret 1s steps(1) var(--kn-n,10)}.kn-ns-terminal span{animation:var(--kn-e,kn-etype) .05s steps(1) backwards;animation-delay:calc(var(--i)*.08s)}@keyframes kn-nscaret{50%{opacity:0}}",
    },
    pixel: {
      css: ".kn-ns-pixel{font-family:'Courier New',monospace;letter-spacing:.04em;background-image:linear-gradient(90deg,#ff4d6d,#ffd23f,#4dd6ff,#ff4d6d);animation:kn-nsflow 3s steps(12) var(--kn-n,3),var(--kn-e,kn-ewl) .5s steps(5) backwards}",
    },
    // dropped one by one, then they keep hopping
    pula: {
      own: true,
      css: ".kn-ns-pula{color:#ffd23f}.kn-ns-pula span{color:#ffd23f;animation:kn-nshop 1.2s ease-in-out var(--kn-n,8),var(--kn-e,kn-edrop) .55s ease-out backwards;animation-delay:calc(var(--i)*.08s)}@keyframes kn-nshop{0%,30%,100%{transform:translateY(0)}15%{transform:translateY(-3px);color:#fff3a0}}",
    },
    // sprouts from the ground, green to autumn
    floresta: {
      css: ".kn-ns-floresta{color:#7fd67a;text-shadow:0 0 3px #2f9e5a88}.kn-ns-floresta span{color:hsl(max(38,calc(140 - var(--i)*10)),60%,62%);transform-origin:50% 100%;animation:var(--kn-e,kn-esprout) .7s ease-out backwards;animation-delay:calc(var(--i)*.08s)}",
    },
    // a breeze uncovers it
    sakura: {
      css: ".kn-ns-sakura{background-image:linear-gradient(90deg,#ff9cc0,#ffe0ec,#c98bff,#ff9cc0);--kn-t:5s;--kn-in:kn-ewx;--kn-d:1.1s}",
    },
    // fills up like water
    mar: {
      css: ".kn-ns-mar{background-image:linear-gradient(90deg,#00c6ff,#0072ff,#5ee6e0,#00c6ff);--kn-t:4s;--kn-in:kn-ewu;--kn-d:1.3s;--kn-f:ease-in-out}",
    },
    // candy stripes, opening from the middle
    doce: {
      css: ".kn-ns-doce{background:linear-gradient(135deg,#ff5fae 25%,#fff 25% 50%,#ff5fae 50% 75%,#fff 75%) 0 0/16px 16px;-webkit-background-clip:text;background-clip:text;animation:kn-nscandy .8s steps(8) var(--kn-n,12),var(--kn-e,kn-ewc) .7s ease-out backwards;filter:drop-shadow(0 0 2px #ff5fae)}@keyframes kn-nscandy{to{background-position:16px 0}}",
    },
    // the whole name beats twice
    coracao: {
      own: true,
      css: ".kn-ns-coracao{color:#ff4f7f;text-shadow:0 0 3px #ff4f7f66;animation:kn-nsheart 1.1s steps(2) var(--kn-n,9)}.kn-ns-coracao span{animation:var(--kn-e,kn-ebeat) .9s ease-in-out backwards}@keyframes kn-nsheart{0%,30%,70%,100%{filter:none}14%{filter:drop-shadow(0 0 4px #ff7aa8) brightness(1.35)}42%{filter:drop-shadow(0 0 2px #ff4f7f) brightness(1.15)}}",
    },
    rosa: {
      css: ".kn-ns-rosa{background-image:linear-gradient(90deg,#ff5fa2,#ff5fa2 42%,#fff0f7 50%,#ff5fa2 58%,#ff5fa2);--kn-t:2s;filter:drop-shadow(0 0 3px #ff5fa288);--kn-in:kn-ewx}",
    },
    // old letters, a veil coming down
    gotico: {
      css: ".kn-ns-gotico{font-family:Georgia,'Times New Roman',serif;background-image:linear-gradient(90deg,#ff3d6e,#e8d8ff,#b06bff,#ff3d6e);--kn-t:6s;filter:drop-shadow(0 0 3px #000) drop-shadow(0 0 5px #9a3cff);--kn-in:kn-ewd;--kn-d:1.2s;--kn-f:ease-in-out}",
    },
    // out of the ground, letter by letter
    caveira: {
      own: true,
      css: ".kn-ns-caveira{color:#f2ead8;animation:kn-nsskull 3s steps(5) var(--kn-n,3),var(--kn-e,kn-eground) 1.5s ease-out backwards}.kn-ns-caveira span{animation:var(--kn-e,kn-erise) .75s cubic-bezier(.2,.9,.3,1.2) backwards;animation-delay:calc(var(--i)*.09s)}@keyframes kn-nsskull{0%,100%{filter:drop-shadow(0 0 3px #2fe0c8)}50%{filter:drop-shadow(0 0 4px #ff4fb0)}}",
    },
    // floats up out of nothing, never all there
    fantasma: {
      own: true,
      css: ".kn-ns-fantasma{color:#c9f6ff;text-shadow:0 0 4px #6fe3ff;animation:kn-nsghost 3.2s ease-in-out var(--kn-n,3)}.kn-ns-fantasma span{animation:var(--kn-e,kn-efloat) 1.1s ease-out backwards;animation-delay:calc((sin(var(--i)*2.7) + 1)*.25s)}@keyframes kn-nsghost{50%{opacity:.55}}",
    },
    ouro: {
      css: ".kn-ns-ouro{background-image:linear-gradient(90deg,#b8860b,#ffd76a 45%,#fffbe0 50%,#ffd76a 55%,#b8860b);filter:drop-shadow(0 0 3px #ffcc4488);--kn-in:kn-ewx;--kn-d:.8s}",
    },
    prata: {
      css: ".kn-ns-prata{background-image:linear-gradient(90deg,#aab4c8,#aab4c8 42%,#ffffff 50%,#aab4c8 58%,#aab4c8);--kn-t:2.2s;--kn-in:kn-ewr;--kn-d:.7s}",
    },
    arco: {
      css: ".kn-ns-arco{background-image:linear-gradient(90deg,#ff4d6d,#ffd23f,#3ee0a0,#4dd6ff,#a98bff,#ff4d6d);--kn-in:kn-ewl;--kn-d:1s}",
    },
    arcorapido: {
      css: ".kn-ns-arcorapido{background-image:linear-gradient(90deg,#ff4d6d,#ffd23f,#3ee0a0,#4dd6ff,#a98bff,#ff4d6d);--kn-t:.9s;--kn-in:kn-ewc;--kn-d:.5s}",
    },
    holo: {
      css: ".kn-ns-holo{background-image:linear-gradient(90deg,#ff9ff3,#feca57,#48dbfb,#1dd1a1,#ff9ff3);--kn-t:1.6s;filter:saturate(1.4) drop-shadow(0 0 3px #48dbfb88);--kn-in:kn-ewo;--kn-d:.6s;--kn-f:steps(6)}",
    },
    // a sunset that stands still (top to bottom); the sun comes up
    sol: {
      css: ".kn-ns-sol{background-image:linear-gradient(180deg,#ffe27a 18%,#ff9a4a 48%,#ff4f8a 72%,#9a5cff);background-size:100% 100%;animation:var(--kn-e,kn-ewu) 1.1s ease-out backwards}",
    },
    uva: {
      css: ".kn-ns-uva{background-image:linear-gradient(90deg,#a18cd1,#fbc2eb,#8e5cff,#a18cd1);--kn-in:kn-ewd;--kn-d:.8s}",
    },
    menta: {
      css: ".kn-ns-menta{background-image:linear-gradient(90deg,#3ee0a0,#c6ffdd,#2fd8ff,#3ee0a0);--kn-in:kn-ewo;--kn-d:.8s}",
    },
    onda: {
      own: true,
      css: ".kn-ns-onda{color:#ff9ac0}.kn-ns-onda span{color:hsl(calc(var(--i)*32),95%,68%);animation:kn-nswave 1.4s ease-in-out var(--kn-n,7),var(--kn-e,kn-eslidel) .5s ease-out backwards;animation-delay:calc(var(--i)*-.12s),calc(var(--i)*.05s)}@keyframes kn-nswave{0%,100%{transform:translateY(0)}50%{transform:translateY(-2px)}}",
    },
    // each letter catches fire from the one before
    brasa: {
      own: true,
      css: ".kn-ns-brasa{color:#ffb070;text-shadow:0 0 3px #ff4a00;--kn-g:#ff5a00;animation:kn-nsglow 1.8s steps(4) var(--kn-n,6)}.kn-ns-brasa span{animation:var(--kn-e,kn-ecatch) .7s ease-out backwards;animation-delay:calc(var(--i)*.08s)}",
    },
    // the letters snow down, out of order
    neve: {
      css: ".kn-ns-neve{color:#e8f6ff;text-shadow:0 0 1px #3d6fa8,0 0 3px #cfe9ff99}.kn-ns-neve span{color:hsl(calc(198 + var(--i)*5),100%,91%);animation:var(--kn-e,kn-esnow) 1s cubic-bezier(.2,.7,.3,1) backwards;animation-delay:calc((sin(var(--i)*2.7) + 1)*.3s)}",
    },
    // rain coming down in sheets
    tempestade: {
      css: ".kn-ns-tempestade{background-image:linear-gradient(90deg,#4a5bd6,#9aa8ff,#2b1f6e,#c9d2ff,#4a5bd6);--kn-t:1.8s;filter:drop-shadow(0 0 3px #6f7fff88);--kn-in:kn-ewd;--kn-d:.45s;--kn-f:steps(5)}",
    },
    // stars lighting one at a time, out of order
    estrelas: {
      own: true,
      css: ".kn-ns-estrelas{color:#e6dcff;text-shadow:0 0 2px #8a5cff;animation:kn-nsstar 2.2s steps(3) var(--kn-n,5)}.kn-ns-estrelas span{animation:var(--kn-e,kn-estar) .6s ease-out backwards;animation-delay:calc((sin(var(--i)*2.7) + 1)*.35s)}@keyframes kn-nsstar{0%,45%,100%{filter:none}20%{filter:drop-shadow(0 0 4px #fff)}70%{filter:drop-shadow(0 0 4px #6fd8ff)}}",
    },
    // a tape finding its picture, from the right
    vhs: {
      css: ".kn-ns-vhs{background-image:linear-gradient(90deg,#ff2bd6,#ffb454,#00f0ff,#ff2bd6);--kn-t:2.6s;filter:drop-shadow(1px 0 0 #ff2bd666) drop-shadow(-1px 0 0 #00f0ff66);--kn-in:kn-ewr;--kn-d:.6s;--kn-f:steps(6)}",
    },
    scanner: {
      own: true,
      css: ".kn-ns-scanner{color:#8696ab}.kn-ns-scanner span{color:#8696ab;animation:kn-nsscan 2.2s linear var(--kn-n,5),var(--kn-e,kn-etype) .05s steps(1) backwards;animation-delay:calc(var(--i)*.09s)}@keyframes kn-nsscan{0%,18%,100%{color:#8696ab;text-shadow:none}7%{color:#d8fbff;text-shadow:0 0 3px #2fd8ff}}",
    },
    // blocks falling into place
    arcade: {
      own: true,
      css: ".kn-ns-arcade{color:#ff4d6d;font-family:'Courier New',monospace;letter-spacing:.04em;animation:kn-nsarcade 1.6s steps(1) var(--kn-n,6)}.kn-ns-arcade span{animation:var(--kn-e,kn-edrop) .5s steps(5) backwards;animation-delay:calc(var(--i)*.1s)}@keyframes kn-nsarcade{0%{filter:none}25%{filter:hue-rotate(65deg) brightness(1.5)}50%{filter:hue-rotate(160deg) brightness(1.4)}75%{filter:hue-rotate(200deg) brightness(1.5)}}",
    },
    // comes in on a wave
    mare: {
      own: true,
      css: ".kn-ns-mare{color:#5ee6e0}.kn-ns-mare span{color:hsl(calc(188 + var(--i)*7),90%,64%);animation:kn-nsmare 1.8s ease-in-out var(--kn-n,6),var(--kn-e,kn-ewave) .7s ease-out backwards;animation-delay:calc(var(--i)*-.15s),calc(var(--i)*.07s)}@keyframes kn-nsmare{0%,100%{transform:translateY(0)}50%{transform:translateY(-2px)}}",
    },
    // opens from the middle sideways
    paixao: {
      css: ".kn-ns-paixao{background-image:linear-gradient(90deg,#ff1f5a,#ff8fb1,#c2005a,#ff1f5a);--kn-t:2.4s;filter:drop-shadow(0 0 3px #ff1f5a88);--kn-in:kn-ewo;--kn-d:.8s}",
    },
    // drips down, letter by letter, green to purple
    veneno: {
      css: ".kn-ns-veneno{color:#7dff3a;text-shadow:0 0 3px #7dff3a77}.kn-ns-veneno span{color:hsl(min(285,calc(100 + var(--i)*17)),100%,62%);transform-origin:50% 0;animation:var(--kn-e,kn-edrip) .7s ease-in backwards;animation-delay:calc(var(--i)*.08s)}",
    },
    // out of a mist
    luar: {
      own: true,
      css: ".kn-ns-luar{color:#f4f0ff;animation:kn-nsmoon 4s steps(8) var(--kn-n,2),var(--kn-e,kn-emist) 1.2s ease-out backwards}@keyframes kn-nsmoon{0%,100%{text-shadow:0 0 3px #b9a8ff}50%{text-shadow:0 0 5px #e8e0ff,0 0 5px #8a7cff}}",
    },
    // puffs of candy floss, pink to blue
    algodao: {
      css: ".kn-ns-algodao{color:#ffb3d9;text-shadow:0 0 1px #a8457c}.kn-ns-algodao span{color:hsl(max(195,calc(335 - var(--i)*20)),100%,85%);animation:var(--kn-e,kn-epuff) .7s ease-out backwards;animation-delay:calc(var(--i)*.07s)}",
    },
    // fireflies lighting, out of order
    vagalume: {
      own: true,
      css: ".kn-ns-vagalume{color:#c8f59a;text-shadow:0 0 2px #6fbf3a;--kn-g:#e4ff5a;animation:kn-nsglow 2.6s steps(6) var(--kn-n,4)}.kn-ns-vagalume span{animation:var(--kn-e,kn-efade) .8s ease-out backwards;animation-delay:calc((sin(var(--i)*2.7) + 1)*.4s)}",
    },
    // cut stones: hard faces of light, each cut its own way
    rubi: {
      css: ".kn-ns-rubi{background-image:linear-gradient(115deg,#c0103a 0 38%,#ff5a7a 38% 46%,#ffd0dc 46% 54%,#e02a55 54% 62%,#c0103a 62%);--kn-t:2.2s;filter:drop-shadow(0 0 3px #ff2a5a77);--kn-in:kn-ewc;--kn-d:.6s}",
    },
    esmeralda: {
      css: ".kn-ns-esmeralda{background-image:linear-gradient(65deg,#0f9e5e 0 40%,#5fe0a0 40% 47%,#d0ffe8 47% 53%,#5fe0a0 53% 60%,#0f9e5e 60%);--kn-t:2.2s;filter:drop-shadow(0 0 3px #2aff9a66);--kn-in:kn-ewo;--kn-d:.7s}",
    },
    safira: {
      css: ".kn-ns-safira{background-image:linear-gradient(90deg,#1b4fd6 0 30%,#d6e4ff 30% 34%,#1b4fd6 34% 62%,#9cc0ff 62% 70%,#1b4fd6 70%);--kn-t:2.2s;filter:drop-shadow(0 0 3px #3a7aff77);--kn-in:kn-ewr;--kn-d:.7s}",
    },
    // two per theme pack: gothic, sakura, the animals
    // the panes light one after the other
    vitral: {
      css: ".kn-ns-vitral{background-image:linear-gradient(90deg,#b0103a 0 18%,#6a24b0 18% 36%,#2346c0 36% 54%,#b0103a 54% 72%,#6a24b0 72% 90%,#b0103a 90%);--kn-t:7s;filter:drop-shadow(0 0 3px #9a3cff88);--kn-in:kn-ewl;--kn-d:.9s;--kn-f:steps(6)}",
    },
    // each letter opens like a flower, then sways
    petalas: {
      css: ".kn-ns-petalas{color:#ffb3d0}.kn-ns-petalas span{color:hsl(calc(332 + var(--i)*5),95%,80%);text-shadow:0 0 3px #ff8fb866;animation:kn-nspetal 2.6s ease-in-out var(--kn-n,4),var(--kn-e,kn-ebloom) .6s ease-out backwards;animation-delay:calc(var(--i)*-.22s),calc(var(--i)*.06s)}@keyframes kn-nspetal{0%,100%{transform:rotate(-4deg)}50%{transform:rotate(5deg) translateY(1px)}}",
    },
    pelucia: {
      css: ".kn-ns-pelucia{background-image:linear-gradient(90deg,#d89a5b,#fff0d8,#b5713a,#ffd6a8,#d89a5b);--kn-t:5s;filter:drop-shadow(0 0 2px #ffcf9a66);--kn-in:kn-ewo}",
    },
    ronrom: {
      own: true,
      css: ".kn-ns-ronrom{color:#ffe2b8;animation:kn-nspurr 1.6s steps(5) var(--kn-n,6),var(--kn-e,kn-emist) .8s ease-out backwards}@keyframes kn-nspurr{0%,100%{text-shadow:0 0 3px #ff9a5a}50%{text-shadow:0 0 5px #ffb36a,0 0 5px #ff7a3a88}}",
    },
    // the new themes: music, dragon, tropical
    // the bars of a sound meter going up, then they keep the beat
    ritmo: {
      css: ".kn-ns-ritmo{color:#b08bff}.kn-ns-ritmo span{color:hsl(calc(265 + var(--i)*14),95%,72%);transform-origin:50% 100%;animation:kn-nsbob .9s ease-in-out var(--kn-n,11),var(--kn-e,kn-esprout) .45s ease-out backwards;animation-delay:calc(var(--i)*-.11s),calc(var(--i)*.05s)}@keyframes kn-nsbob{0%,100%{transform:translateY(0)}25%{transform:translateY(-2px)}}",
    },
    // the lights of a dance floor coming on
    disco: {
      css: ".kn-ns-disco{background-image:linear-gradient(90deg,#ff4fa0,#7a5cff,#35e0ff,#ffe14f,#ff4fa0);--kn-t:1.6s;filter:drop-shadow(0 0 3px #a07aff88);--kn-in:kn-eon;--kn-d:.6s;--kn-f:steps(1)}",
    },
    // a breath of fire from the right
    dragao: {
      css: ".kn-ns-dragao{background-image:linear-gradient(90deg,#1f9e5e,#7dffb0,#1f9e5e,#ffd24a,#1f9e5e);--kn-t:4s;filter:drop-shadow(0 0 3px #3fe08a77);--kn-in:kn-ewr;--kn-d:.45s;--kn-f:ease-in}",
    },
    // scales: a grain of gold instead of a smooth shine
    escamas: {
      css: ".kn-ns-escamas{background:radial-gradient(circle at 50% 100%,#fff3b0 0 28%,#e8b030 30% 58%,#b07a14 62%) 0 0/7px 6px;-webkit-background-clip:text;background-clip:text;animation:kn-nsscale 1.4s steps(7) var(--kn-n,7),var(--kn-e,kn-ewx) .8s ease-out backwards;filter:drop-shadow(0 0 3px #ffd24a77)}@keyframes kn-nsscale{to{background-position:7px 6px}}",
    },
    tropical: {
      css: ".kn-ns-tropical{background-image:linear-gradient(90deg,#ff7a3d,#ffd23f,#22c98f,#ff5fa0,#ff7a3d);--kn-t:3.5s;filter:drop-shadow(0 0 2px #ffb03d77);--kn-in:kn-ewc;--kn-d:.7s}",
    },
    // each letter opens like a flower, pink to orange
    hibisco: {
      css: ".kn-ns-hibisco{color:#ff5f9a;text-shadow:0 0 3px #ff5fa066}.kn-ns-hibisco span{color:hsl(min(398,calc(332 + var(--i)*9)),100%,68%);animation:var(--kn-e,kn-ebloom) .6s cubic-bezier(.2,.9,.3,1.3) backwards;animation-delay:calc(var(--i)*.07s)}",
    },
    // the themes of Mushrooms, fox, astronaut, arcade
    // grows from below
    cogumelo: {
      css: ".kn-ns-cogumelo{background-image:linear-gradient(90deg,#e2413b,#ffe2b0,#e2413b,#ff9a7a,#e2413b);--kn-t:5s;filter:drop-shadow(0 0 2px #1f9a7a);--kn-in:kn-ewu;--kn-d:.6s}",
    },
    // each letter arrives in a puff of glowing spores
    esporos: {
      css: ".kn-ns-esporos{color:#7ff0d0;text-shadow:0 0 2px #1f9a7a;--kn-g:#4fe3c1;animation:kn-nsglow 2.4s steps(6) var(--kn-n,4)}.kn-ns-esporos span{animation:var(--kn-e,kn-epuff) .6s ease-out backwards;animation-delay:calc(var(--i)*.07s)}",
    },
    // runs past, from the right
    raposa: {
      css: ".kn-ns-raposa{background-image:linear-gradient(90deg,#ff8a3d,#fff3e0,#ff8a3d,#c2571a,#ff8a3d);--kn-t:4s;filter:drop-shadow(0 0 2px #ffb06688);--kn-in:kn-ewr;--kn-d:.4s;--kn-f:ease-in}",
    },
    // the letters fall like leaves, yellow to red
    outono: {
      css: ".kn-ns-outono{color:#ff9a3d}.kn-ns-outono span{color:hsl(max(6,calc(42 - var(--i)*4)),95%,60%);text-shadow:0 0 2px #8a3a0a88;animation:var(--kn-e,kn-esnow) .7s ease-out backwards;animation-delay:calc(var(--i)*.06s)}",
    },
    // lands, from above
    astronauta: {
      css: ".kn-ns-astronauta{background-image:linear-gradient(90deg,#dfe9ff,#7fb4ff,#dfe9ff,#ff8a3d,#dfe9ff);--kn-t:5s;filter:drop-shadow(0 0 2px #3d6bff);--kn-in:kn-ewd;--kn-d:.7s}",
    },
    // no gravity: the letters float up, out of order
    gravidade: {
      css: ".kn-ns-gravidade{color:#b8d2ff;text-shadow:0 0 1px #3d6bff,0 0 3px #3d6bff}.kn-ns-gravidade span{animation:var(--kn-e,kn-efloat) .9s ease-out backwards;animation-delay:calc((sin(var(--i)*2.1) + 1)*.3s)}",
    },
    // hard bands of colour marching, a screen that flickers on
    fliperama: {
      css: ".kn-ns-fliperama{background-image:linear-gradient(90deg,#8a4dff 0 25%,#ffd23f 25% 50%,#35e0ff 50% 75%,#ff4d9a 75%);--kn-t:2.4s;filter:drop-shadow(1px 1px 0 #2a1a5e);--kn-in:kn-eon;--kn-d:.6s;--kn-f:steps(1)}",
    },
    // a scoreboard: each letter flips into place
    placar: {
      css: ".kn-ns-placar{color:#ffd23f;text-shadow:1px 1px 0 #8a4dff}.kn-ns-placar span{animation:var(--kn-e,kn-eflip) .4s steps(4) backwards;animation-delay:calc(var(--i)*.08s)}",
    },
    // a Brazilian pack and one of the United States
    // the flag's colours, hoisted from below
    brasil: {
      css: ".kn-ns-brasil{background-image:linear-gradient(90deg,#22b455,#ffd500,#4d8dff,#ffd500,#22b455);--kn-t:4s;filter:drop-shadow(0 0 1px #0a5a28) drop-shadow(0 0 1px #0a5a28);--kn-in:kn-ewu;--kn-d:.7s}",
    },
    // the yellow shirt: letters drop and bounce like a ball, a green glow
    canarinho: {
      css: ".kn-ns-canarinho{color:#ffd500;text-shadow:0 0 1px #0a5a28,0 0 1px #0a5a28,0 0 2px #0a5a28;--kn-g:#22b455;animation:kn-nsglow 2.4s steps(6) var(--kn-n,4)}.kn-ns-canarinho span{animation:var(--kn-e,kn-edrop) .6s ease-out backwards;animation-delay:calc(var(--i)*.06s)}",
    },
    // stars and stripes: red, white, blue, each letter lit like a star
    // (the first child is the name for screen readers)
    eua: {
      css: ".kn-ns-eua{color:#ff4d5e;text-shadow:0 0 1px #14246e,0 0 1px #14246e,0 0 2px #14246e}.kn-ns-eua span{animation:var(--kn-e,kn-estar) .5s ease-out backwards;animation-delay:calc(var(--i)*.07s)}.kn-ns-eua span:nth-child(3n){color:#fff}.kn-ns-eua span:nth-child(3n+1){color:#6f9bff}",
    },
    // blue, a white and red sweep passing; the torch flickers on
    liberdade: {
      css: ".kn-ns-liberdade{background-image:linear-gradient(90deg,#5b8cff,#5b8cff 34%,#fff 46%,#ff4d5e 56%,#5b8cff 68%,#5b8cff);--kn-t:3.5s;filter:drop-shadow(0 0 1px #14246e) drop-shadow(0 0 1px #14246e);--kn-in:kn-eon;--kn-d:.6s;--kn-f:steps(1)}",
    },
    // psychedelic, peace, board games, quarantine, cow
    // a slanted rainbow running fast; the colours spin into place
    psicodelico: {
      css: ".kn-ns-psicodelico{background-image:linear-gradient(105deg,#ff3fa4,#ff9a1f,#ffe14f,#3ee08a,#35c8ff,#a45cff,#ff3fa4);--kn-t:2.5s;filter:drop-shadow(0 0 1px #3a0a5e) drop-shadow(0 0 1px #3a0a5e);--kn-in:kn-ehue;--kn-d:.9s}",
    },
    // each letter its own dye, the whole cloth changing colour; in on a wave
    tiedye: {
      css: ".kn-ns-tiedye{color:#ff5fb0;animation:kn-nstie 3.2s steps(16) var(--kn-n,3)}.kn-ns-tiedye span{color:hsl(calc(var(--i)*47 + 320),95%,62%);text-shadow:0 0 1px #2a0a4e,0 0 1px #2a0a4e;animation:var(--kn-e,kn-ewave) .7s ease-out backwards;animation-delay:calc(var(--i)*.06s)}@keyframes kn-nstie{to{filter:hue-rotate(360deg)}}",
    },
    // white and gold, a soft glow that breathes; the letters appear gently
    paz: {
      css: ".kn-ns-paz{color:#ffefb0;text-shadow:0 0 1px #5a3e06,0 0 1px #5a3e06,0 0 1px #5a3e06,0 0 2px #5a3e06;--kn-g:#ffe9a0;animation:kn-nsglow 3.2s steps(6) var(--kn-n,3)}.kn-ns-paz span{animation:var(--kn-e,kn-efade) .9s ease-out backwards;animation-delay:calc(var(--i)*.08s)}",
    },
    // gold, a beam of light passing; comes out of a flash
    luz: {
      css: ".kn-ns-luz{background-image:linear-gradient(90deg,#e8b030,#e8b030 38%,#fffbe0 50%,#e8b030 62%,#e8b030);--kn-t:3.3s;filter:drop-shadow(0 0 1px #6a4a08) drop-shadow(0 0 1px #6a4a08);--kn-in:kn-eflash;--kn-d:.8s}",
    },
    // white and black squares (each with the other's edge: read on both
    // themes), the pieces slid into place
    // (the first child is the name for screen readers)
    xadrez: {
      css: ".kn-ns-xadrez{color:#f4f4f8;text-shadow:0 0 1px #000,0 0 1px #000,0 0 2px #000}.kn-ns-xadrez span{animation:var(--kn-e,kn-eslidel) .5s ease-out backwards;animation-delay:calc(var(--i)*.07s)}.kn-ns-xadrez span:nth-child(2n+1){color:#18181e;text-shadow:0 0 1px #fff,0 0 1px #fff,0 0 1px #fff,0 0 2px #fff}",
    },
    // a deck: red and black letters on a white edge, each card turned over
    baralho: {
      css: ".kn-ns-baralho{color:#ff3b4e;text-shadow:0 0 1px #fff,0 0 1px #fff,0 0 1px #fff,0 0 2px #fff}.kn-ns-baralho span{animation:var(--kn-e,kn-eflip) .5s ease-out backwards;animation-delay:calc(var(--i)*.08s)}.kn-ns-baralho span:nth-child(2n+1){color:#18181e}",
    },
    // toxic green that pulses; the letters arrive on a heartbeat
    quarentena: {
      css: ".kn-ns-quarentena{color:#9dff3a;text-shadow:0 0 1px #0f4a08,0 0 1px #0f4a08,0 0 2px #0f4a08;--kn-g:#6cff2a;animation:kn-nsglow 1.6s steps(5) var(--kn-n,6)}.kn-ns-quarentena span{animation:var(--kn-e,kn-ebeat) .8s ease-out backwards;animation-delay:calc(var(--i)*.05s)}",
    },
    // clean blue gel, a white shine passing; out of a flash
    alcoolgel: {
      css: ".kn-ns-alcoolgel{background-image:linear-gradient(90deg,#7fd4ff,#7fd4ff 36%,#fff 50%,#7fd4ff 64%,#7fd4ff);--kn-t:2.8s;filter:drop-shadow(0 0 1px #0f5a94) drop-shadow(0 0 1px #0f5a94);--kn-in:kn-eflash;--kn-d:.6s}",
    },
    // a cow's hide: white letters, a black one and a pink one now and then,
    // a pink glow; each letter pops in
    vaquinha: {
      css: ".kn-ns-vaquinha{color:#fff;text-shadow:0 0 1px #000,0 0 1px #000,0 0 2px #000;--kn-g:#ff9ac0;animation:kn-nsglow 2.4s steps(6) var(--kn-n,4)}.kn-ns-vaquinha span{animation:var(--kn-e,kn-ebloom) .6s cubic-bezier(.2,.9,.3,1.3) backwards;animation-delay:calc(var(--i)*.07s)}.kn-ns-vaquinha span:nth-child(3n){color:#18181e;text-shadow:0 0 1px #fff,0 0 1px #fff,0 0 1px #fff,0 0 2px #fff}.kn-ns-vaquinha span:nth-child(3n+1){color:#ffb3d0}",
    },
    // cream white with a soft blue edge, poured letter by letter
    leite: {
      css: ".kn-ns-leite{color:#fffdf2;text-shadow:0 0 1px #1f55a8,0 0 1px #1f55a8,0 0 1px #1f55a8,0 0 2px #1f55a8}.kn-ns-leite span{animation:var(--kn-e,kn-edrip) .7s ease-out backwards;animation-delay:calc(var(--i)*.07s)}",
    },
    // Christmas,
    // festa junina, carnival, football, the capybara
    // lights on a tree: red, green and white letters lit one by one, a
    // golden glow (the first child is the name for screen readers)
    natal: {
      css: ".kn-ns-natal{color:#ff5a66;text-shadow:0 0 1px #06280f,0 0 1px #06280f,0 0 2px #06280f;--kn-g:#ffd76a;animation:kn-nsglow 2.4s steps(6) var(--kn-n,4)}.kn-ns-natal span{animation:var(--kn-e,kn-estar) .5s ease-out backwards;animation-delay:calc(var(--i)*.07s)}.kn-ns-natal span:nth-child(3n){color:#4fe38a}.kn-ns-natal span:nth-child(3n+1){color:#fff}",
    },
    // wrapping paper: gold, a red ribbon passing; out of a flash
    presente: {
      css: ".kn-ns-presente{background-image:linear-gradient(90deg,#ffd76a,#ffd76a 36%,#ff4d5e 50%,#ffd76a 64%,#ffd76a);--kn-t:3.2s;filter:drop-shadow(0 0 1px #5a1408) drop-shadow(0 0 1px #5a1408);--kn-in:kn-eflash;--kn-d:.7s}",
    },
    // the little flags on a string: each letter its colour, sprouting up
    junina: {
      css: ".kn-ns-junina{color:#ffd23f;text-shadow:0 0 1px #3a1a06,0 0 1px #3a1a06,0 0 2px #3a1a06}.kn-ns-junina span{transform-origin:50% 100%;animation:var(--kn-e,kn-esprout) .45s ease-out backwards;animation-delay:calc(var(--i)*.06s)}.kn-ns-junina span:nth-child(5n){color:#ff5a66}.kn-ns-junina span:nth-child(5n+1){color:#4d9dff}.kn-ns-junina span:nth-child(5n+2){color:#4fe38a}.kn-ns-junina span:nth-child(5n+3){color:#ff7ad9}",
    },
    // peanut candy: caramel and cream, a soft shine; puffs in like crumbs
    pacoca: {
      css: ".kn-ns-pacoca{background-image:linear-gradient(90deg,#d9a35a,#d9a35a 34%,#fff0c2 50%,#d9a35a 66%,#d9a35a);--kn-t:3.6s;filter:drop-shadow(0 0 1px #4a2a0a) drop-shadow(0 0 1px #4a2a0a);--kn-in:kn-epuff;--kn-d:.7s}",
    },
    // confetti: gold, purple, green and pink letters popping
    carnaval: {
      css: ".kn-ns-carnaval{color:#ffd23f;text-shadow:0 0 1px #2a0a4e,0 0 1px #2a0a4e,0 0 2px #2a0a4e}.kn-ns-carnaval span{animation:var(--kn-e,kn-ebloom) .6s cubic-bezier(.2,.9,.3,1.3) backwards;animation-delay:calc(var(--i)*.06s)}.kn-ns-carnaval span:nth-child(4n){color:#c77dff}.kn-ns-carnaval span:nth-child(4n+1){color:#4fe38a}.kn-ns-carnaval span:nth-child(4n+2){color:#ff5fb0}",
    },
    // the carnival's three colours running: purple, green, gold; floats up
    folia: {
      css: ".kn-ns-folia{background-image:linear-gradient(90deg,#a45cff,#3ee08a,#ffd23f,#a45cff);--kn-t:3s;filter:drop-shadow(0 0 1px #2a0a4e) drop-shadow(0 0 1px #2a0a4e);--kn-in:kn-efloat;--kn-d:.7s}",
    },
    // a mowed pitch: light and dark green, a white line passing; out of
    // the morning mist
    gramado: {
      css: ".kn-ns-gramado{background-image:linear-gradient(90deg,#3ee08a,#22b455 20%,#3ee08a 40%,#fff 50%,#3ee08a 60%,#22b455 80%,#3ee08a);--kn-t:3.4s;filter:drop-shadow(0 0 1px #06280f) drop-shadow(0 0 1px #06280f);--kn-in:kn-emist;--kn-d:.8s}",
    },
    // the crowd's wave: gold and white letters, up one after the other
    torcida: {
      css: ".kn-ns-torcida{color:#ffd23f;text-shadow:0 0 1px #14246e,0 0 1px #14246e,0 0 2px #14246e}.kn-ns-torcida span{animation:kn-nswave 1.4s ease-in-out var(--kn-n,7),var(--kn-e,kn-ewave) .7s ease-out backwards;animation-delay:calc(var(--i)*-.12s),calc(var(--i)*.06s)}.kn-ns-torcida span:nth-child(2n){color:#fff}",
    },
    // capybara brown, a letter now and then the orange on its head; the
    // letters float up, in no hurry
    capivara: {
      css: ".kn-ns-capivara{color:#d9a066;text-shadow:0 0 1px #3a2008,0 0 1px #3a2008,0 0 2px #3a2008}.kn-ns-capivara span{animation:var(--kn-e,kn-efloat) .8s ease-out backwards;animation-delay:calc(var(--i)*.08s)}.kn-ns-capivara span:nth-child(4n){color:#ff9a1f}",
    },
    // warm spring water, slow; comes out of the steam
    deboa: {
      css: ".kn-ns-deboa{background-image:linear-gradient(90deg,#5ed6c8,#bff3e6 45%,#fff6dc 50%,#bff3e6 55%,#5ed6c8);--kn-t:4.5s;filter:drop-shadow(0 0 1px #0a4a44) drop-shadow(0 0 1px #0a4a44);--kn-in:kn-emist;--kn-d:1s}",
    },
    // New Year's Eve (after Christmas, in the year's parties): fireworks,
    // white letters with a pale blue and a pink one going up like rockets,
    // a golden glow that breathes
    reveillon: {
      css: ".kn-ns-reveillon{color:#fff;text-shadow:0 0 1px #2a1a4e,0 0 1px #2a1a4e,0 0 2px #2a1a4e;--kn-g:#ffd76a;animation:kn-nsglow 2.2s steps(6) var(--kn-n,4)}.kn-ns-reveillon span{animation:var(--kn-e,kn-erise) .55s ease-out backwards;animation-delay:calc(var(--i)*.06s)}.kn-ns-reveillon span:nth-child(4n){color:#9fd0ff}.kn-ns-reveillon span:nth-child(4n+2){color:#ffb3d0}",
    },
    // champagne: pale gold, a white and rosé shine running; pops like the
    // cork
    champanhe: {
      css: ".kn-ns-champanhe{background-image:linear-gradient(90deg,#ffe3a0,#ffe3a0 30%,#fff 45%,#ffc2d0 55%,#ffe3a0 70%,#ffe3a0);--kn-t:3.6s;filter:drop-shadow(0 0 1px #4a2a06) drop-shadow(0 0 1px #4a2a06);--kn-in:kn-epuff;--kn-d:.6s}",
    },
  };

/**
 * letter by letter (each letter moves on its own, or has its own colour).
 * The others are drawn whole: cheaper in a long list of names
 */
const LETTERS: NameStyleId[] = [
  "pula",
  "onda",
  "scanner",
  "mare",
  "petalas",
  "ritmo",
  "planeta",
  "pulso",
  "glitch",
  "terminal",
  "floresta",
  "coracao",
  "caveira",
  "fantasma",
  "brasa",
  "neve",
  "estrelas",
  "arcade",
  "veneno",
  "algodao",
  "vagalume",
  "hibisco",
  "esporos",
  "outono",
  "gravidade",
  "placar",
  "canarinho",
  "eua",
  "tiedye",
  "paz",
  "xadrez",
  "baralho",
  "quarentena",
  "vaquinha",
  "leite",
  "natal",
  "junina",
  "carnaval",
  "torcida",
  "capivara",
  "reveillon",
];

/** how a style is drawn: letter by letter, whole in its own colour, or whole in a flowing colour */
export const nameStyleKind = (id: NameStyleId) =>
  LETTERS.includes(id) ? "kn-nsl" : NAME_STYLE_CSS[id].own ? "kn-nsx" : "kn-ns";

/** every rule, in the order the page takes them (CALM last) */
export const nameStyleSheet = () =>
  BASE + NAME_STYLES.map((id) => NAME_STYLE_CSS[id].css).join("") + CALM;

const segmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : undefined;

/** what reads as one letter (an emoji with joiners, a flag, an accent) */
function letters(text: string): string[] {
  if (segmenter)
    return Array.from(segmenter.segment(text), (part) => part.segment);
  return Array.from(text);
}

/**
 * Writing that can't be cut into letters: right to left (each letter in a
 * box of its own came out in the wrong order) or with letters that join.
 * Such a name is drawn as it was, without a letter by
 * letter style
 */
const JOINED =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Tamil}\p{Script=Thai}]/u;

let added = false;
function addRules() {
  if (added || typeof document === "undefined") return;
  added = true;
  const tag = document.createElement("style");
  tag.dataset.konkord = "name-styles";
  tag.textContent = nameStyleSheet();
  document.head.append(tag);
}

/**
 * Someone's name in their name style; without one (or one this app doesn't
 * know), `fallback` (the name as it was: role colour and all). `play`
 * false: inside a row (data-cosmetic-host) its entrance waits for the
 * pointer to be on the row
 */
export function StyledName(props: {
  style?: string;
  name?: string;
  fallback: JSX.Element;
  play?: boolean;
}) {
  const style = () => {
    if (!isNameStyle(props.style)) return undefined;
    addRules();
    return props.style;
  };
  const byLetter = () => LETTERS.includes(style()!);
  const drawn = () =>
    !!style() && !!props.name && !(byLetter() && JOINED.test(props.name));
  return (
    <Show when={drawn()} fallback={props.fallback}>
      <span
        class={`${nameStyleKind(style()!)} kn-ns-${style()}${props.play === false ? " kn-paused" : ""}`}
      >
        <Show when={byLetter()} fallback={props.name}>
          <span class="kn-sr">{props.name}</span>
          <For each={letters(props.name ?? "")}>
            {(letter, i) => (
              <span aria-hidden="true" style={{ "--i": i() }}>
                {letter}
              </span>
            )}
          </For>
        </Show>
      </span>
    </Show>
  );
}
