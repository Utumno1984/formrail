import type { Locator } from '@playwright/test';
import { contrastRatio } from './colour';
import { decodePng, FOCUS_CONTRAST_MIN } from './focus-contrast';
import { analyseFocusLayout, describeElement, FOCUS_RING_MIN_WIDTH, FOCUS_RING_TOLERANCE, focusAsKeyboardUser, type FocusBox, freezeMotion, inspectFocusInPage, unfocus } from './geometry';

// The filled focus of links (#1033): `expectFocusRingInside` rejects it by contract (a background is not a ring).

/** Minimum contrast of the focused text on the focused background (WCAG 1.4.3). */
export const FOCUS_FILL_TEXT_MIN = 4.5;
/** Largest difference per colour channel between a pixel and the focused background it is compared with. */
export const FOCUS_FILL_PIXEL_TOLERANCE = 3;
/** Least share of the pixels of a line box that show the focused background: the rest is room for rounded corners. */
export const FOCUS_FILL_MIN_SHARE = 0.9;
/** Within how many px of the bottom of its box the line under a text is looked for. */
export const FOCUS_FILL_LINE_REACH = 4;
/** How much of a word may lie outside the line boxes, in px: wider than the 1px box of a text for screen readers only. */
export const FOCUS_FILL_TEXT_TOLERANCE = 1.5;
/** Applied while the fill is photographed: only backgrounds are left in the link, focused or not, no text, underline or icon. */
const PHOTO = 'data-focus-fill-photo';
const HIDE_CONTENT = `[${PHOTO}], [${PHOTO}] * { color: transparent !important; -webkit-text-fill-color: transparent !important;
  text-decoration-color: transparent !important; text-shadow: none !important; }
  [${PHOTO}] svg, [${PHOTO}] img { visibility: hidden !important; }`;

interface FillReading {
  forcedColors: boolean;
  viewport: { width: number; height: number };
  /** The client rects of the target: one per line box of a wrapped link. */
  rects: FocusBox[];
  outline: { style: string; width: number; colour: number[] };
  /** What `Highlight` computes to as an outline colour here. */
  highlight: number[];
  /** The colour behind the text: the target's background over those of its ancestors, down to an opaque one. */
  background: number[];
  /** An element, among those, whose background image hides the colour. */
  image: string | null;
  /** Every element of the target that holds text (the target itself when none does), with the colours it is read in. */
  texts: { tag: string; colour: number[]; background: number[] }[];
  /** The boxes of every word of the target, one per line it is on, without the part an ancestor clips. */
  words: { word: string; box: FocusBox }[];
}

/** Self-contained: it runs in the browser through `evaluate`. */
function readFillInPage(target: Element): FillReading {
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  // The colours painted one over the other, resolved by the browser whatever their serialization.
  const paint = (colours: string[]): number[] => {
    ctx.clearRect(0, 0, 1, 1);
    for (const colour of colours) {
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, 1, 1);
    }
    return Array.from(ctx.getImageData(0, 0, 1, 1).data);
  };
  let image: string | null = null;
  const behind = (from: Element): string[] => {
    const layers: string[] = [];
    for (let e: Element | null = from; e; e = e.parentElement) {
      const { backgroundColor, backgroundImage } = getComputedStyle(e);
      if (backgroundImage !== 'none') image ??= `<${e.tagName.toLowerCase()}> (background-image ${backgroundImage})`;
      layers.unshift(backgroundColor);
      if (paint([backgroundColor])[3] === 255) return layers;
    }
    return ['white', ...layers];
  };
  const background = paint(behind(target));
  // What shows where `ink` is drawn inside the nested elements `chain`, over `base`: their backgrounds and opacities.
  const drawn = (base: number[], [el, ...inner]: Element[], ink: string): number[] => {
    const over = (colour: string): number[] => paint([`rgb(${base.slice(0, 3).join(' ')})`, colour]);
    if (!el) return over(ink);
    const { backgroundColor, backgroundImage, opacity } = getComputedStyle(el);
    if (backgroundImage !== 'none') image ??= `<${el.tagName.toLowerCase()}> (background-image ${backgroundImage})`;
    const full = drawn(over(backgroundColor), inner, ink);
    return base.map((v, i) => Math.round(v + (full[i]! - v) * Number(opacity)));
  };
  // The part of the page where the content of `el` can show: what clips it, up to the body.
  const clipOf = (el: Element): FocusBox => {
    const clip = { l: -Infinity, t: -Infinity, r: Infinity, b: Infinity };
    let skips = 'static'; // an absolute or fixed element skips the ancestors below its containing block
    for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      const contains = cs.transform !== 'none' || (skips !== 'fixed' && cs.position !== 'static');
      if (skips !== 'static' && !contains) continue;
      skips = cs.position === 'absolute' || cs.position === 'fixed' ? cs.position : 'static';
      if (cs.display === 'inline') continue; // overflow does not apply
      const box = e.getBoundingClientRect();
      if (cs.overflowX !== 'visible') {
        clip.l = Math.max(clip.l, box.left + parseFloat(cs.borderLeftWidth));
        clip.r = Math.min(clip.r, box.right - parseFloat(cs.borderRightWidth));
      }
      if (cs.overflowY !== 'visible') {
        clip.t = Math.max(clip.t, box.top + parseFloat(cs.borderTopWidth));
        clip.b = Math.min(clip.b, box.bottom - parseFloat(cs.borderBottomWidth));
      }
    }
    return clip;
  };
  const words: FillReading['words'] = [];
  const holders = new Set<Element>();
  const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const holder = n.parentElement!;
    if (!n.textContent?.trim()) continue;
    holders.add(holder);
    if (getComputedStyle(holder).visibility !== 'visible') continue;
    const clip = clipOf(holder);
    // Word by word: the spaces a line breaks at, or hangs past its end, show nothing.
    for (const { 0: word, index } of n.textContent.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(n, index);
      range.setEnd(n, index + word.length);
      for (const r of range.getClientRects()) {
        const box = { l: Math.max(r.left, clip.l), t: Math.max(r.top, clip.t), r: Math.min(r.right, clip.r), b: Math.min(r.bottom, clip.b) };
        if (box.r > box.l && box.b > box.t) words.push({ word, box });
      }
    }
  }
  const icon = holders.size === 0; // it takes the colour of the target, whatever the fill of its text
  if (icon) holders.add(target);
  const texts = [...holders].map((el) => {
    const chain: Element[] = [];
    for (let e = el; e !== target; e = e.parentElement!) chain.unshift(e);
    const { color, webkitTextFillColor } = getComputedStyle(el);
    return {
      tag: `<${el.tagName.toLowerCase()}>`,
      colour: drawn(background, chain, icon ? color : webkitTextFillColor),
      background: drawn(background, chain, 'transparent'),
    };
  });
  const cs = getComputedStyle(target);
  const outline = { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) || 0, colour: paint([cs.outlineColor]) };
  const probe = document.createElement('span');
  probe.style.cssText = 'outline: 2px solid; outline-color: Highlight';
  document.body.append(probe);
  const highlight = paint([getComputedStyle(probe).outlineColor]);
  probe.remove();
  return {
    forcedColors: matchMedia('(forced-colors: active)').matches,
    viewport: { width: innerWidth, height: innerHeight },
    rects: Array.from(target.getClientRects())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom })),
    outline,
    highlight,
    background,
    image,
    texts,
    words,
  };
}

const rgb = (c: number[]): string => `rgb(${c.slice(0, 3).join(', ')})`;

/** The word that lies the most outside the line boxes of the target: its message, or null. */
function wordOutside({ rects, words }: FillReading): string | null {
  let worst = { word: '', px: 0 };
  for (const { word, box } of words) {
    // Only the middle half of its height: a text is as tall as its font says, taller than the box of a tight line.
    const [top, bottom] = [box.t + (box.b - box.t) / 4, box.b - (box.b - box.t) / 4];
    const behind = rects.filter((r) => r.t <= top && r.b >= bottom);
    const outside = behind.reduce<[number, number][]>(
      (pieces, r) => pieces.flatMap(([from, to]): [number, number][] => [[from, Math.min(to, r.l)], [Math.max(from, r.r), to]]),
      [[box.l, box.r]],
    );
    for (const [from, to] of outside) if (to - from > worst.px) worst = { word, px: to - from };
  }
  if (worst.px <= FOCUS_FILL_TEXT_TOLERANCE) return null;
  return `${worst.px.toFixed(1)}px of the text "${worst.word}" lie outside the line boxes on focus, where the fill is not behind it`;
}

interface Photo {
  /** The colour of a pixel of the viewport. */
  at: (x: number, y: number) => number[];
}

/** The line boxes of the target on a screenshot without its text. */
async function photograph(target: Locator, rects: FocusBox[]): Promise<Photo> {
  const x0 = Math.max(0, Math.floor(Math.min(...rects.map((r) => r.l))));
  const y0 = Math.max(0, Math.floor(Math.min(...rects.map((r) => r.t))));
  const width = Math.ceil(Math.max(...rects.map((r) => r.r))) - x0;
  const height = Math.ceil(Math.max(...rects.map((r) => r.b))) - y0;
  const clip = { x: x0, y: y0, width, height };
  await target.evaluate((el, name) => el.setAttribute(name, ''), PHOTO);
  try {
    const png = await target.page().screenshot({ clip, animations: 'disabled', caret: 'hide', scale: 'css', style: HIDE_CONTENT });
    const image = await decodePng(target, png);
    return { at: (x, y) => Array.from(image.data.slice(((y - y0) * image.width + (x - x0)) * 4, ((y - y0) * image.width + (x - x0)) * 4 + 3)) };
  } finally {
    await target.evaluate((el, name) => el.removeAttribute(name), PHOTO);
  }
}

/** The whole pixels of a line box, row by row (a sliver narrower than a pixel, the space a line breaks at, has none). */
const columnsOf = (r: FocusBox): number[] => Array.from({ length: Math.max(0, Math.floor(r.r) - Math.ceil(r.l)) }, (_, i) => Math.ceil(r.l) + i);

/**
 * The rows of a line box where the focus draws a line under the text: at least `FOCUS_RING_MIN_WIDTH` one under the other,
 * near the bottom of the box, where `FOCUS_FILL_MIN_SHARE` of the pixels differ at 3:1 from what is there without the focus.
 */
function lineUnder(r: FocusBox, focused: Photo, unfocused: Photo): number[] {
  const columns = columnsOf(r);
  const bottom = Math.round(r.b); // where a browser paints the edge of a box that ends between two pixels
  let run: number[] = [];
  for (let y = Math.max(Math.ceil(r.t), bottom - FOCUS_FILL_LINE_REACH); y < bottom; y++) {
    const strong = columns.filter((x) => contrastRatio(focused.at(x, y), unfocused.at(x, y)) >= FOCUS_CONTRAST_MIN);
    if (strong.length / columns.length >= FOCUS_FILL_MIN_SHARE) run.push(y);
    else if (run.length >= FOCUS_RING_MIN_WIDTH) break;
    else run = [];
  }
  return run.length >= FOCUS_RING_MIN_WIDTH ? run : [];
}

/** The first line box that does not show the focused background, outside the rows of the line under it: its message, or null. */
function unfilledLineBox({ rects, background }: FillReading, focused: Photo, lines: number[][]): string | null {
  const isFill = (x: number, y: number): boolean => {
    const colour = focused.at(x, y);
    return background.slice(0, 3).every((v, i) => Math.abs(colour[i]! - v) <= FOCUS_FILL_PIXEL_TOLERANCE);
  };
  for (const [i, r] of rects.entries()) {
    let [pixels, filled] = [0, 0];
    for (let y = Math.ceil(r.t); y < Math.floor(r.b); y++) {
      for (const x of columnsOf(r)) {
        pixels += 1;
        if (lines[i]!.includes(y) || isFill(x, y)) filled += 1;
      }
    }
    if (pixels > 0 && filled / pixels < FOCUS_FILL_MIN_SHARE) {
      return `line box ${i + 1} of ${rects.length} is not filled: ${Math.round((filled / pixels) * 100)}% of it shows the focused background ${rgb(background)}, at least ${FOCUS_FILL_MIN_SHARE * 100}% is needed (something is drawn over it, it is clipped, or the fill skips it)`;
    }
  }
  return null;
}

/**
 * Focuses `target` as a keyboard user and checks the filled focus indicator of a link (design principles 6 and 1):
 * - it has a box, and every line box of it lies inside the viewport;
 * - an outline at least `FOCUS_RING_MIN_WIDTH` (2px) wide that is not there without focus: normally transparent, it is
 *   what forced colours draws, where backgrounds are removed. With forced colours active (`forcedColors: 'active'`) its
 *   colour has to be the system `Highlight`, and the fill is not looked at;
 * - the focused background reaches 3:1 against the unfocused one (WCAG 1.4.11). Both are the effective colour behind
 *   the text: the target's background over its ancestors' down to an opaque one. A background image there fails: its
 *   colour cannot be read. A fainter fill needs a line at least 2px thick under every line box (the last
 *   `FOCUS_FILL_LINE_REACH` px of it), drawn by the focus and at 3:1 against what is there without it;
 * - every text of the target, the one of a nested element included, reaches 4.5:1 when focused on the background of the
 *   element that holds it (its `opacity` and `-webkit-text-fill-color` count);
 * - every word of it that shows lies inside the line boxes, where that background is: a text that overflows its link
 *   can have the colour of what is behind it there. The part an ancestor clips (a truncated text) does not show;
 * - every line box of the target (two for a wrapped link) shows the focused background, on a screenshot without its
 *   text (the line under it counts as filled): a link whose fill skips a line, is covered or is clipped fails. `box-decoration-break: clone` only changes
 *   the ends of the lines (rounded and padded, or cut straight), so a wrapped link passes with it, without it, and
 *   where it is missing;
 * - nothing on the page appears, disappears or moves in the flow: `analyseFocusLayout`, part (d) of
 *   `expectFocusRingInside`.
 * Motion is frozen while measuring. The target is left focused.
 *
 * The test of a link needs the tag `@engines`: with emulated forced colours Chromium paints every outline in `Highlight`
 * by itself, so a link without the rule passes there, and fails in Firefox and WebKit.
 *
 * Not seen: a positioned sibling drawn behind the link (the colour without focus is the one of its ancestors); a text
 * or an icon that overflows the link as generated content or as an image. Under CSS `zoom` the outline measures
 * narrower than declared (2px reads 1.6px at 1.25): measure without it.
 *
 * Out of the contract, for the consumer's own test: what a mouse click shows (a `:focus` style passes here too; links
 * use `:focus-visible`), the exact tokens and the corner radius. A link hidden until it is focused (a skip link with
 * `opacity: 0`) must not carry the fill without focus: opacity is not read, so nothing would change. The pixel check
 * `expectFocusContrastChange` is made for rings: it accepts a filled link on one line and rejects a wrapped one, so
 * the fill family uses only this helper.
 */
export async function expectFocusFillVisible(target: Locator): Promise<void> {
  const page = target.page();
  const name = await target.evaluate(describeElement);
  const fail = (message: string): never => {
    throw new Error(`expectFocusFillVisible: ${message}`);
  };
  if ((await target.evaluate(readFillInPage)).rects.length === 0) {
    fail(`${name} has no box (display: contents, not rendered, or without a size): there is nothing to fill`);
  }
  const restore = await freezeMotion(page);
  const handle = await target.elementHandle();
  const registry = await page.evaluateHandle(() => ({ elements: [] as Element[], ids: new Map<Element, number>() }));
  const layout = async () => (await target.evaluate(inspectFocusInPage, { target: handle, registry, obstacles: false, samples: null })).snapshot!;
  try {
    await target.scrollIntoViewIfNeeded();
    await unfocus(page);
    const layoutBefore = await layout();
    const before = await target.evaluate(readFillInPage);
    await focusAsKeyboardUser(target, 'expectFocusFillVisible');
    const layoutAfter = await layout();
    const after = await target.evaluate(readFillInPage);

    const { width, height } = after.viewport;
    const T = FOCUS_RING_TOLERANCE;
    const out = after.rects.find((r) => r.l < -T || r.t < -T || r.r > width + T || r.b > height + T);
    if (out) fail(`${name} lies outside the viewport (a line box at ${[out.l, out.t, out.r, out.b].map((v) => v.toFixed(1)).join(', ')}, the viewport ${width} x ${height}): bring it into view first`);

    const { style, width: line, colour } = after.outline;
    const why = `forced colours removes the fill, so ${name} needs a ${FOCUS_RING_MIN_WIDTH}px transparent outline, added by the focus`;
    if (style === 'none') fail(`no outline on focus: ${why}`);
    if (!(line >= FOCUS_RING_MIN_WIDTH)) fail(`the outline on focus is ${line}px wide: ${why}`);
    if (JSON.stringify(before.outline) === JSON.stringify(after.outline)) fail(`the outline is the same with and without focus: ${why}`);

    if (after.forcedColors) {
      if (colour.join() !== after.highlight.join()) {
        fail(`with forced colours the outline of ${name} on focus is ${rgb(colour)}, not the system colour Highlight ${rgb(after.highlight)}`);
      }
    } else {
      const image = before.image ?? after.image;
      if (image) fail(`the background of ${name} cannot be read: an image hides the colour of ${image}`);
      const fill = contrastRatio(before.background, after.background);
      const photo = await photograph(target, after.rects);
      let lines: number[][] = after.rects.map(() => []);
      if (fill < FOCUS_CONTRAST_MIN) {
        await unfocus(page);
        const unfocused = await photograph(target, after.rects);
        await focusAsKeyboardUser(target, 'expectFocusFillVisible');
        lines = after.rects.map((r) => lineUnder(r, photo, unfocused));
        const without = after.rects.findIndex((r, i) => columnsOf(r).length > 0 && lines[i]!.length === 0);
        if (without >= 0) {
          fail(`the background of ${name} is ${rgb(after.background)} on focus and ${rgb(before.background)} without: ${fill.toFixed(2)}:1, below ${FOCUS_CONTRAST_MIN}:1, and no line of ${FOCUS_RING_MIN_WIDTH}px under line box ${without + 1} of ${after.rects.length} does`);
        }
      }
      for (const text of after.texts) {
        const ratio = contrastRatio(text.colour, text.background);
        if (ratio < FOCUS_FILL_TEXT_MIN) {
          fail(`the text in the ${text.tag} of ${name} is ${rgb(text.colour)} on ${rgb(text.background)} on focus: ${ratio.toFixed(2)}:1, below ${FOCUS_FILL_TEXT_MIN}:1`);
        }
      }
      const outside = wordOutside(after);
      if (outside) fail(`${outside}, in ${name}`);
      const unfilled = unfilledLineBox(after, photo, lines);
      if (unfilled) fail(`${unfilled}, in ${name}`);
    }

    const moved = analyseFocusLayout(layoutBefore, layoutAfter);
    if (moved) fail(moved);
  } finally {
    await registry.dispose();
    await handle?.dispose();
    await restore();
  }
}
