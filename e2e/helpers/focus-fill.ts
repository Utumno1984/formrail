import type { Locator } from '@playwright/test';
import { contrastRatio } from './colour';
import { decodePng, FOCUS_CONTRAST_MIN } from './focus-contrast';
import {
  analyseFocusLayout,
  describeElement,
  FOCUS_RING_MIN_WIDTH,
  FOCUS_RING_TOLERANCE,
  focusAsKeyboardUser,
  type FocusBox,
  freezeMotion,
  inspectFocusInPage,
  unfocus,
} from './geometry';

// The filled focus indicator of links (#1033, design principle 6): on focus the link gets a background in the focus
// colour, a light text and a transparent outline. `expectFocusRingInside` rejects it by contract (a background change
// is not a ring), so links have their own assertion.

/** Minimum contrast of the focused text on the focused background (WCAG 1.4.3). */
export const FOCUS_FILL_TEXT_MIN = 4.5;
/** Largest difference per colour channel between a pixel and the focused background it is compared with. */
export const FOCUS_FILL_PIXEL_TOLERANCE = 3;
/** Least share of the pixels of a line box that show the focused background: the rest is room for rounded corners. */
export const FOCUS_FILL_MIN_SHARE = 0.9;
/** Applied while the fill is photographed: only backgrounds are left in the focused link, no text, underline or icon. */
const HIDE_CONTENT = `:focus, :focus * { color: transparent !important; -webkit-text-fill-color: transparent !important;
  text-decoration-color: transparent !important; text-shadow: none !important; }
  :focus svg, :focus img { visibility: hidden !important; }`;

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
  const holders = new Set<Element>();
  const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent?.trim()) holders.add(n.parentElement!);
  if (holders.size === 0) holders.add(target);
  const texts = [...holders].map((el) => {
    const layers = behind(el);
    return { tag: `<${el.tagName.toLowerCase()}>`, colour: paint([...layers, getComputedStyle(el).color]), background: paint(layers) };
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
  };
}

const rgb = (c: number[]): string => `rgb(${c.slice(0, 3).join(', ')})`;

/** The first line box that does not show the focused background, on a screenshot: its message, or null. */
async function unfilledLineBox(target: Locator, { rects, background }: FillReading): Promise<string | null> {
  const x0 = Math.max(0, Math.floor(Math.min(...rects.map((r) => r.l))));
  const y0 = Math.max(0, Math.floor(Math.min(...rects.map((r) => r.t))));
  const clip = {
    x: x0,
    y: y0,
    width: Math.ceil(Math.max(...rects.map((r) => r.r))) - x0,
    height: Math.ceil(Math.max(...rects.map((r) => r.b))) - y0,
  };
  const png = await target.page().screenshot({ clip, animations: 'disabled', caret: 'hide', scale: 'css', style: HIDE_CONTENT });
  const image = await decodePng(target, png);
  const isFill = (x: number, y: number): boolean => {
    const o = ((y - y0) * image.width + (x - x0)) * 4;
    return background.slice(0, 3).every((v, i) => Math.abs(image.data[o + i]! - v) <= FOCUS_FILL_PIXEL_TOLERANCE);
  };
  for (const [i, r] of rects.entries()) {
    let pixels = 0;
    let filled = 0;
    for (let y = Math.ceil(r.t); y < Math.floor(r.b); y++) {
      for (let x = Math.ceil(r.l); x < Math.floor(r.r); x++) {
        pixels += 1;
        if (isFill(x, y)) filled += 1;
      }
    }
    // A sliver narrower than a pixel (the space a line breaks at) has none to look at.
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
 *   colour cannot be read;
 * - every text of the target, the one of a nested element included, reaches 4.5:1 on what is behind it when focused;
 * - every line box of the target (two for a wrapped link) shows the focused background, on a screenshot without its
 *   text: a link whose fill skips a line, is covered or is clipped fails. `box-decoration-break: clone` only changes
 *   the ends of the lines (rounded and padded, or cut straight), so a wrapped link passes with it, without it, and
 *   where it is missing;
 * - nothing on the page appears, disappears or moves in the flow: `analyseFocusLayout`, part (d) of
 *   `expectFocusRingInside`.
 * Motion is frozen while measuring. The target is left focused.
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
    fail(`${name} has no box (display: contents, or not rendered): there is nothing to fill`);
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
    if (out) {
      fail(`${name} lies outside the viewport (a line box at ${[out.l, out.t, out.r, out.b].map((v) => v.toFixed(1)).join(', ')}, the viewport ${width} x ${height}): bring it into view first`);
    }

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
      if (fill < FOCUS_CONTRAST_MIN) {
        fail(`the background of ${name} is ${rgb(after.background)} on focus and ${rgb(before.background)} without: ${fill.toFixed(2)}:1, below ${FOCUS_CONTRAST_MIN}:1`);
      }
      for (const text of after.texts) {
        const ratio = contrastRatio(text.colour, text.background);
        if (ratio < FOCUS_FILL_TEXT_MIN) {
          fail(`the text in the ${text.tag} of ${name} is ${rgb(text.colour)} on ${rgb(text.background)} on focus: ${ratio.toFixed(2)}:1, below ${FOCUS_FILL_TEXT_MIN}:1`);
        }
      }
      const unfilled = await unfilledLineBox(target, after);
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
