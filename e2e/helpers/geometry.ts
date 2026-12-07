import type { Locator, Page } from '@playwright/test';

/** Sub-pixel tolerance (layout rounding) for rect comparisons, in CSS px. */
const EPS = 1;

/**
 * Fails if, inside the container (itself included) plus the PAGE (`document.scrollingElement`),
 * more than one element has scrollable content on the same axis (default: vertical). Nested
 * scrollers ("double scroll") are a layout bug a functional test cannot see. The page counts
 * because html/body have a computed `overflow` of `visible` even when the viewport scrolls.
 */
export async function expectSingleScroller(
  container: Locator,
  axis: 'x' | 'y' = 'y',
): Promise<void> {
  const scrollers = await container.evaluate(
    (root, { axis, eps }) => {
      const found: string[] = [];
      const page = document.scrollingElement;
      const candidates = new Set<Element>([root, ...Array.from(root.querySelectorAll('*'))]);
      if (page) candidates.add(page);
      for (const el of candidates) {
        const cs = getComputedStyle(el);
        const overflow = axis === 'y' ? cs.overflowY : cs.overflowX;
        // The page scrolls with overflow `visible` too; only hidden/clip stop the user scrolling it.
        // The viewport takes its overflow from <html>, or from <body> when <html> is `visible`, so
        // a scroll-locked body (Dialog open: Radix / react-remove-scroll) does not count as a scroller.
        const viewportOverflow =
          overflow === 'visible'
            ? axis === 'y'
              ? getComputedStyle(document.body).overflowY
              : getComputedStyle(document.body).overflowX
            : overflow;
        const scrolls =
          el === page
            ? viewportOverflow !== 'hidden' && viewportOverflow !== 'clip'
            : overflow === 'auto' || overflow === 'scroll';
        if (!scrolls) continue;
        const scrollable =
          axis === 'y'
            ? el.scrollHeight - el.clientHeight > eps
            : el.scrollWidth - el.clientWidth > eps;
        if (!scrollable) continue;
        const testId = el.getAttribute('data-testid');
        found.push(
          el === page ? 'page' : `${el.tagName.toLowerCase()}${testId ? `[data-testid=${testId}]` : ''}`,
        );
      }
      return found;
    },
    { axis, eps: EPS },
  );
  if (scrollers.length > 1) {
    throw new Error(
      `expectSingleScroller: ${scrollers.length} elements scroll on the ${axis} axis (${scrollers.join(', ')}), expected at most 1`,
    );
  }
}

/**
 * Fails if the container has horizontally scrollable content (scrollWidth > clientWidth) or if
 * any descendant sticks out of the container's own rect (left or right), with these deliberate
 * exceptions (patterns a real List Report uses on purpose):
 * - the part of a descendant clipped by an intermediate ancestor does not count when that
 *   ancestor really clips: `overflow-x` hidden/clip (ellipsis-truncated cell), or auto/scroll on
 *   an ancestor that does NOT also scroll vertically (an intentional horizontal scroll wrapper).
 *   A panel with overflow-y:auto has a computed overflow-x of `auto` too, but if it scrolls
 *   vertically a too-wide row inside it is a real, unwanted horizontal overflow. (Computed style
 *   cannot tell a vertical panel with no vertical overflow from a horizontal wrapper.)
 *   Clipping follows CSS containing blocks: an `absolute` box is clipped by its containing block
 *   and by the ancestors on ITS containing-block chain, followed step by step, NOT by static ones in between;
 * - a descendant lying entirely off the left edge of the PAGE (e.g. `left: -9999px` hidden text)
 *   does not count: it is off-screen on purpose and cannot cause a scrollbar (LTR). A box that is
 *   merely left of its container but still on screen does count.
 */
export async function expectNoHorizontalOverflow(container: Locator): Promise<void> {
  const problems = await container.evaluate((root, eps) => {
    const out: string[] = [];
    if (root.scrollWidth - root.clientWidth > eps) {
      out.push(`container scrollWidth ${root.scrollWidth} > clientWidth ${root.clientWidth}`);
    }
    const r = root.getBoundingClientRect();
    for (const el of Array.from(root.querySelectorAll('*'))) {
      if (el.getClientRects().length === 0) continue; // display: none
      const b = el.getBoundingClientRect();
      if (b.width === 0 && b.height === 0) continue;
      let left = b.left;
      let right = b.right;
      {
        // An ancestor clips a box only if it lies on the box's chain of containing blocks, so the
        // chain is followed one step at a time: the containing block found for the current box
        // becomes the current box, and the next search starts from there (not from `el`).
        //  - static/relative/sticky box: its containing block is the parent;
        //  - absolute box: the nearest ancestor that is positioned or has a transform/filter/
        //    perspective/contain/will-change/backdrop-filter, even if that ancestor is static;
        //  - fixed box: the nearest ancestor with transform/filter/perspective/contain/... else
        //    the viewport (end of the chain, nothing below the root clips it).
        const createsBlock = (s: CSSStyleDeclaration): boolean =>
          s.transform !== 'none' ||
          s.perspective !== 'none' ||
          s.filter !== 'none' ||
          (s.backdropFilter !== undefined && s.backdropFilter !== 'none') ||
          /paint|layout|strict|content/.test(s.contain) ||
          /transform|perspective|filter/.test(s.willChange);
        let currentPosition = getComputedStyle(el).position;
        for (let p = el.parentElement; p && p !== root; p = p.parentElement) {
          const pcs = getComputedStyle(p);
          const isContainingBlock =
            currentPosition === 'fixed'
              ? createsBlock(pcs)
              : currentPosition === 'absolute'
                ? pcs.position !== 'static' || createsBlock(pcs)
                : true;
          if (!isContainingBlock) continue;
          currentPosition = pcs.position;
          const clips =
            pcs.overflowX === 'hidden' ||
            pcs.overflowX === 'clip' ||
            ((pcs.overflowX === 'auto' || pcs.overflowX === 'scroll') &&
              p.scrollHeight - p.clientHeight <= eps);
          if (clips) {
            const pr = p.getBoundingClientRect();
            left = Math.max(left, pr.left + parseFloat(pcs.borderLeftWidth));
            right = Math.min(right, pr.right - parseFloat(pcs.borderRightWidth));
          }
        }
      }
      if (right <= left) continue; // fully clipped away
      if (right <= 0) continue; // entirely off the left edge of the page, on purpose
      if (right > r.right + eps || left < r.left - eps) {
        const testId = el.getAttribute('data-testid');
        out.push(
          `${el.tagName.toLowerCase()}${testId ? `[data-testid=${testId}]` : ''} spans ${left.toFixed(1)}..${right.toFixed(1)} but container spans ${r.left.toFixed(1)}..${r.right.toFixed(1)}`,
        );
      }
    }
    return out;
  }, EPS);
  if (problems.length > 0) {
    throw new Error(`expectNoHorizontalOverflow: ${problems.join('; ')}`);
  }
}

/**
 * Focuses the element as a keyboard user would and fails if (a) the focused state shows no
 * VISIBLE focus indicator that differs from the unfocused state (a permanent outline/shadow, or
 * one with a fully transparent colour such as Tailwind's `outline: 2px solid transparent`, is
 * not an indicator) or (b) the indicator is clipped by an ancestor whose overflow is not
 * `visible` (hidden/clip/auto/scroll). Transitions/animations on the element are disabled while
 * measuring, so a CSS transition cannot make the measured style depend on timing.
 *
 * It only checks that a ring exists and is not clipped: a ring 0px from a sticky column line, a neighbouring button or
 * a label passes. For the focus standard of design principle 6 (a line inside the control, no contact, no shift) use
 * `expectFocusRingInside` below, and `expectFocusContrastChange` (`e2e/helpers/focus-contrast.ts`) for the 3:1 pixels.
 */
export async function expectFocusRingVisible(target: Locator): Promise<void> {
  const page = target.page();
  // No transition may be in flight when the style is read (it would give interpolated values).
  await target.evaluate((el) => {
    const s = (el as HTMLElement).style;
    el.setAttribute('data-geo-prev-style', s.cssText);
    s.setProperty('transition', 'none', 'important');
    s.setProperty('animation', 'none', 'important');
  });
  // A keyboard event first, so that :focus-visible heuristics treat the focus as keyboard-driven.
  await page.keyboard.press('Shift');
  await target.focus();
  const result = await target.evaluate((el) => {
    if (!el.matches(':focus-visible')) return { error: 'element is not :focus-visible after focus()' };

    const COLOR = /(?:rgba?|hsla?|color)\([^)]*\)/;
    // Alpha of a computed colour; anything unparsable counts as opaque.
    const alphaOf = (color: string): number => {
      if (color === 'transparent') return 0;
      const m = color.match(COLOR);
      if (!m) return 1;
      const inner = m[0].slice(m[0].indexOf('(') + 1, -1);
      const alpha = inner.includes('/') ? inner.split('/')[1] : inner.split(',')[3];
      return alpha === undefined ? 1 : parseFloat(alpha) || 0;
    };
    const measure = () => {
      const cs = getComputedStyle(el);
      let ext = 0;
      let visible = false;
      if (
        cs.outlineStyle !== 'none' &&
        parseFloat(cs.outlineWidth) > 0 &&
        alphaOf(cs.outlineColor) > 0
      ) {
        visible = true;
        ext = Math.max(ext, parseFloat(cs.outlineWidth) + (parseFloat(cs.outlineOffset) || 0));
      }
      // Computed box-shadow: "rgb(..) 1px 2px 3px 4px [inset], ..." (commas inside parens ignored).
      const shadows = cs.boxShadow === 'none' ? [] : cs.boxShadow.split(/,(?![^(]*\))/);
      for (const sh of shadows) {
        if (/\binset\b/.test(sh)) continue;
        if (alphaOf(sh) <= 0) continue;
        const nums = (sh.replace(new RegExp(COLOR, 'g'), '').match(/-?[\d.]+px/g) ?? []).map(parseFloat);
        const [x = 0, y = 0, blur = 0, spread = 0] = nums;
        visible = true;
        ext = Math.max(ext, spread + blur + Math.max(Math.abs(x), Math.abs(y)));
      }
      const signature = [
        cs.outlineStyle,
        cs.outlineWidth,
        cs.outlineColor,
        cs.outlineOffset,
        cs.boxShadow,
      ].join('|');
      return { ext: Math.max(ext, 0), visible, signature };
    };

    const focused = measure();
    (el as HTMLElement).blur();
    const unfocused = measure();
    (el as HTMLElement).focus();

    if (!focused.visible) {
      return { error: 'element shows no focus indicator (no visible outline or box-shadow when focused)' };
    }
    if (focused.signature === unfocused.signature) {
      return {
        error:
          'element shows no focus indicator: its outline/box-shadow is the same with and without focus',
      };
    }
    const ext = focused.ext;

    const b = el.getBoundingClientRect();
    const ring = { l: b.left - ext, t: b.top - ext, r: b.right + ext, b: b.bottom + ext };
    for (let p = el.parentElement; p; p = p.parentElement) {
      const pcs = getComputedStyle(p);
      if (pcs.overflowX === 'visible' && pcs.overflowY === 'visible') continue;
      const pr = p.getBoundingClientRect();
      // Clip region = padding box (inside the border).
      const clip = {
        l: pr.left + parseFloat(pcs.borderLeftWidth),
        t: pr.top + parseFloat(pcs.borderTopWidth),
        r: pr.right - parseFloat(pcs.borderRightWidth),
        b: pr.bottom - parseFloat(pcs.borderBottomWidth),
      };
      const clipX = pcs.overflowX !== 'visible';
      const clipY = pcs.overflowY !== 'visible';
      const cut =
        (clipX && (ring.l < clip.l - 0.5 || ring.r > clip.r + 0.5)) ||
        (clipY && (ring.t < clip.t - 0.5 || ring.b > clip.b + 0.5));
      if (cut) {
        const testId = p.getAttribute('data-testid');
        return {
          error: `focus indicator (${ext}px) is clipped by ancestor ${p.tagName.toLowerCase()}${testId ? `[data-testid=${testId}]` : ''} (overflow ${pcs.overflowX}/${pcs.overflowY})`,
        };
      }
    }
    return { error: null };
  });
  await target.evaluate((el) => {
    (el as HTMLElement).style.cssText = el.getAttribute('data-geo-prev-style') ?? '';
    el.removeAttribute('data-geo-prev-style');
  });
  if (result.error) throw new Error(`expectFocusRingVisible: ${result.error}`);
}

// ------------------------------------------------------------------------------------------------------------------
// Focus indicator inside the box (#864, design principle 6). `expectFocusRingInside` measures the computed style of
// the indicator owner; `expectFocusContrastChange` (`focus-contrast.ts`) checks the pixels in the `visual` job.

/**
 * Sub-pixel tolerance of the focus-ring measurements, in CSS px: layout lands on fractional coordinates (rem sizes,
 * zoomed viewports). Declared once here and never widened per test.
 */
export const FOCUS_RING_TOLERANCE = 0.5;
/** Least gap, in CSS px, between the ring's outer edge and anything around it that is not the owner. */
export const FOCUS_RING_CLEARANCE = 1;
/** Largest `allowOutset`: a line that starts at most 2px outside the box, only for a choice control without a label. */
export const FOCUS_RING_MAX_OUTSET = 2;
/** Least gap around a ring drawn outside the box (`allowOutset`). */
export const FOCUS_RING_OUTSET_CLEARANCE = 2;
/**
 * Width of the focus line (design principle 6: "a 2px line"), in CSS px, read on its thinnest side and compared with
 * `FOCUS_RING_TOLERANCE` (a zoomed viewport snaps a 2px line to device pixels, e.g. 1.6px at 125%).
 */
export const FOCUS_RING_MIN_WIDTH = 2;

/** A box in viewport CSS px (`l`, `t`, `r`, `b`). */
export interface FocusBox {
  l: number;
  t: number;
  r: number;
  b: number;
}

/** What one part of the owner (the element, its `::before` or its `::after`) draws. */
export interface FocusRingPart {
  part: 'element' | '::before' | '::after';
  /** A pseudo-element is present when its `content` is not `none`/`normal` and it is displayed. */
  present: boolean;
  /** Outline, box-shadow (and, on a pseudo-element, presence and border): what can draw a ring. */
  ringSignature: string;
  /** Background and border colours: what a highlight changes. */
  paintSignature: string;
  outline: { width: number; offset: number } | null;
  /** Outward extent of the visible outer box-shadows, or null. */
  outerShadow: number | null;
  innerShadow: boolean;
  /** A visible border (it draws a ring only on a pseudo-element: on the element it is the contour). */
  border: boolean;
  /**
   * Width of the line the part draws, in px, on its thinnest side: the outline width; the least of the four sides of
   * a box-shadow ring (outer: spread plus the offset toward that side; inset: spread plus the offset away from it,
   * the thickest shadow of each side counting); the thinnest visible side of a pseudo-element's border. The widest of
   * these when the part draws more than one; 0 when it draws none.
   */
  line: number;
  /** What draws that line, for the messages ("a solid outline of 1px", "an inset box-shadow, 0px on the left"). */
  lineWhat: string;
  box: FocusBox | null;
  boxError: string | null;
}

/** One measurement of the owner, the target and their surroundings. */
export interface FocusSnapshot {
  focusVisible: boolean;
  ownerIsTarget: boolean;
  ownerName: string;
  ownerBox: FocusBox;
  /** The element, `::before`, `::after` of the owner. */
  owner: FocusRingPart[];
  /** The target element itself. */
  target: FocusRingPart;
  /** Target, its siblings, owner, its siblings (null when not in flow): they must not move on focus. */
  boxes: { what: string; box: FocusBox | null }[];
  /** What the ring must not touch: boxes and lines around it, and the clip edges of its ancestors. */
  obstacles: { what: string; box: FocusBox }[];
}

export interface FocusRingInsideOptions {
  /**
   * The element that draws the indicator: the table cell, the label of a choice control, a focus slot, a non-scrolling
   * wrapper whose `::after` draws a region ring. Default: the target. Never discovered ("any ancestor"): explicit.
   */
  owner?: Locator;
  /**
   * Only for a choice control without a label: the line may start up to this many px outside the box (its
   * `outline-offset`, at most `FOCUS_RING_MAX_OUTSET`: `allowOutset: 2` admits `FOCUS_RING_OUTSET`, a 2px line 2px
   * out), and the ring then keeps `FOCUS_RING_OUTSET_CLEARANCE` px from everything around it.
   */
  allowOutset?: number;
}

const expand = (b: FocusBox, by: number): FocusBox => ({ l: b.l - by, t: b.t - by, r: b.r + by, b: b.b + by });

/** Signed gap between two boxes: positive when apart, 0 when they touch, negative when they overlap. */
export function boxGap(a: FocusBox, b: FocusBox): number {
  return Math.max(b.l - a.r, a.l - b.r, b.t - a.b, a.t - b.b);
}

/** Where `b` lies around the ring `a`, for the messages (physical sides, so RTL reads the same). */
function sideOf(a: FocusBox, b: FocusBox): string {
  if (b.l >= a.r) return 'on its right';
  if (b.r <= a.l) return 'on its left';
  if (b.t >= a.b) return 'below it';
  if (b.b <= a.t) return 'above it';
  return 'overlapping it';
}

/** Does this part draw a ring (an outline, a box-shadow, or the border of a pseudo-element)? */
function drawsRing(p: FocusRingPart): boolean {
  return p.present && (p.outline !== null || p.outerShadow !== null || p.innerShadow || (p.part !== 'element' && p.border));
}

/** Outer edge of the ring a part draws, from its border box (an inner shadow or a border ends on the box). */
function ringBoxOf(p: FocusRingPart, box: FocusBox): FocusBox {
  let ext = -Infinity;
  if (p.outline) ext = Math.max(ext, p.outline.width + p.outline.offset);
  if (p.outerShadow !== null) ext = Math.max(ext, p.outerShadow);
  if (p.innerShadow || (p.part !== 'element' && p.border)) ext = Math.max(ext, 0);
  return expand(box, ext);
}

/**
 * Pure verdict of `expectFocusRingInside` on the unfocused and focused snapshots: the error message, or null.
 * (a) a visible indicator on the owner that differs from the unfocused state, the target drawing none of its own when
 * the owner is another element, its line `FOCUS_RING_MIN_WIDTH` px wide on every side; (b) the ring inside the owner's border box, or its line starting at most
 * `allowOutset` px out;
 * (c) at least 1px (2px with `allowOutset`) between the ring's outer edge and every box, line and clip edge around it;
 * (d) the target, the owner and their siblings do not move.
 */
export function analyseFocusRing(
  unfocused: FocusSnapshot,
  focused: FocusSnapshot,
  { allowOutset }: Pick<FocusRingInsideOptions, 'allowOutset'> = {},
): string | null {
  const T = FOCUS_RING_TOLERANCE;
  if (!focused.focusVisible) return 'the target is not :focus-visible after a keyboard focus';
  const name = focused.ownerName;

  // (a) The indicator, on the owner only.
  if (!focused.ownerIsTarget && drawsRing(focused.target) && focused.target.ringSignature !== unfocused.target.ringSignature) {
    return `the target draws its own focus indicator as well as the owner ${name}: with an explicit owner the target's ring must be suppressed`;
  }
  const parts = focused.owner.filter((p, i) => drawsRing(p) && p.ringSignature !== unfocused.owner[i]!.ringSignature);
  if (parts.length === 0) {
    if (focused.owner.some((p, i) => p.paintSignature !== unfocused.owner[i]!.paintSignature)) {
      return `the owner ${name} draws no focus indicator: only its background or border colour changes on focus, which is not a ring (no outline or box-shadow on the element, its ::before or ::after)`;
    }
    if (focused.owner.some(drawsRing)) {
      return `the owner ${name} draws no focus indicator: its outline/box-shadow is the same with and without focus`;
    }
    return `the owner ${name} draws no focus indicator (no visible outline or box-shadow on the element, its ::before or ::after); pass the element that draws the ring as \`owner\``;
  }
  // A 2px line (principle 6), on every side: the widest line among the parts that draw the ring, on its thinnest side.
  const widest = parts.reduce((a, p) => (p.line > a.line ? p : a));
  if (widest.line < FOCUS_RING_MIN_WIDTH - T) {
    const where = widest.part === 'element' ? `the owner ${name}` : `the ${widest.part} of the owner ${name}`;
    return `the focus line of ${where} is ${widest.line.toFixed(1)}px wide (${widest.lineWhat}); design principle 6 asks for a ${FOCUS_RING_MIN_WIDTH}px line on every side`;
  }

  // (b) Inside the owner's border box (with allowOutset: the line may start up to allowOutset px outside it).
  const o = focused.ownerBox;
  const rings: FocusBox[] = [];
  for (const p of parts) {
    if (!p.box) return `cannot measure the ring drawn by the ${p.part} of the owner ${name}: ${p.boxError ?? 'no box'}`;
    const r = ringBoxOf(p, p.box);
    rings.push(r);
    const outside = Math.max(o.l - r.l, o.t - r.t, r.r - o.r, r.b - o.b);
    const line = p.outline?.width ?? 0;
    if (allowOutset === undefined && outside > T) {
      return `the ring lies ${outside.toFixed(1)}px outside the border box of the owner ${name} (outline-offset + outline-width must be <= 0; allowOutset is only for a choice control without a label)`;
    }
    if (allowOutset !== undefined && outside > allowOutset + line + T) {
      return `the ring lies ${outside.toFixed(1)}px outside the border box of the owner ${name}, more than allowOutset ${allowOutset}px plus its ${line}px line`;
    }
  }
  const ring: FocusBox = {
    l: Math.min(...rings.map((r) => r.l)),
    t: Math.min(...rings.map((r) => r.t)),
    r: Math.max(...rings.map((r) => r.r)),
    b: Math.max(...rings.map((r) => r.b)),
  };

  // (c) No contact.
  const clearance = allowOutset === undefined ? FOCUS_RING_CLEARANCE : FOCUS_RING_OUTSET_CLEARANCE;
  let worst: { gap: number; what: string; side: string } | null = null;
  for (const ob of focused.obstacles) {
    const gap = boxGap(ring, ob.box);
    if (gap < clearance - T && (worst === null || gap < worst.gap)) worst = { gap, what: ob.what, side: sideOf(ring, ob.box) };
  }
  if (worst) {
    const distance = worst.gap < 0 ? `overlaps ${worst.what} by ${(-worst.gap).toFixed(1)}px` : `${worst.gap.toFixed(1)}px from ${worst.what}`;
    return `ring ${distance} (${worst.side}); it needs at least ${clearance}px`;
  }

  // (d) Nothing moves.
  if (unfocused.boxes.length !== focused.boxes.length) {
    return `focusing changed the number of elements around the target (${unfocused.boxes.length} -> ${focused.boxes.length})`;
  }
  for (let i = 0; i < focused.boxes.length; i++) {
    const a = unfocused.boxes[i]!.box;
    const b = focused.boxes[i]!.box;
    if (!a || !b) continue;
    const moved = Math.max(Math.abs(a.l - b.l), Math.abs(a.t - b.t), Math.abs(a.r - b.r), Math.abs(a.b - b.b));
    if (moved > T) {
      const fmt = (x: FocusBox) => [x.l, x.t, x.r, x.b].map((v) => v.toFixed(1)).join(', ');
      return `focusing moved ${focused.boxes[i]!.what} by ${moved.toFixed(1)}px (${fmt(a)} -> ${fmt(b)})`;
    }
  }
  return null;
}

/**
 * How the focus helpers name an element in their messages: its tag, `data-testid`, `role`, `aria-label` and the start
 * of its text. Self-contained (it runs in the browser through `evaluate`); `snapshotFocusInPage` names elements the
 * same way.
 */
export function describeElement(el: Element): string {
  const attr = (a: string): string => (el.getAttribute(a) ? ` ${a}="${el.getAttribute(a)}"` : '');
  const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ');
  return `<${el.tagName.toLowerCase()}${attr('data-testid')}${attr('role')}${attr('aria-label')}>${text ? ` "${text.length > 24 ? `${text.slice(0, 24)}…` : text}"` : ''}`;
}

/**
 * Measures the owner (the element the locator resolves to), the target and their surroundings. Self-contained: it
 * runs in the browser through `evaluate`.
 */
function snapshotFocusInPage(owner: Element, arg: { target: unknown; obstacles: boolean }): FocusSnapshot {
  const target = arg.target as Element;
  const collect = arg.obstacles;
  // Only what lies within this distance of the owner's box is collected as a possible contact.
  const NEAR = 16;
  const COLOR = /(?:rgba?|hsla?|color)\([^)]*\)/;
  const alphaOf = (color: string): number => {
    if (color === 'transparent') return 0;
    const m = color.match(COLOR);
    if (!m) return 1;
    const inner = m[0].slice(m[0].indexOf('(') + 1, -1);
    const alpha = inner.includes('/') ? inner.split('/')[1] : inner.split(',')[3];
    return alpha === undefined ? 1 : parseFloat(alpha) || 0;
  };
  const px = (v: string): number => parseFloat(v) || 0;
  const boxOf = (r: DOMRect): FocusBox => ({ l: r.left, t: r.top, r: r.right, b: r.bottom });
  const nameOf = (el: Element): string => {
    const attr = (a: string): string => (el.getAttribute(a) ? ` ${a}="${el.getAttribute(a)}"` : '');
    const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ');
    return `<${el.tagName.toLowerCase()}${attr('data-testid')}${attr('role')}${attr('aria-label')}>${text ? ` "${text.length > 24 ? `${text.slice(0, 24)}…` : text}"` : ''}`;
  };
  const SIDES = ['top', 'right', 'bottom', 'left'] as const;
  type Side = (typeof SIDES)[number];
  const sideStyle = (cs: CSSStyleDeclaration, side: Side, what: 'style' | 'width' | 'color'): string =>
    cs.getPropertyValue(`border-${side}-${what}`);
  const sideVisible = (cs: CSSStyleDeclaration, side: Side): boolean =>
    !['none', 'hidden'].includes(sideStyle(cs, side, 'style')) && px(sideStyle(cs, side, 'width')) > 0 && alphaOf(sideStyle(cs, side, 'color')) > 0;
  const createsBlock = (s: CSSStyleDeclaration): boolean =>
    s.transform !== 'none' ||
    s.perspective !== 'none' ||
    s.filter !== 'none' ||
    (s.backdropFilter !== undefined && s.backdropFilter !== 'none') ||
    /paint|layout|strict|content/.test(s.contain) ||
    /transform|perspective|filter/.test(s.willChange);
  const isContainingBlock = (position: string, s: CSSStyleDeclaration): boolean =>
    position === 'fixed' ? createsBlock(s) : position === 'absolute' ? s.position !== 'static' || createsBlock(s) : true;
  type Shadow = { x: number; y: number; blur: number; spread: number; inset: boolean };
  // Computed box-shadow: "rgb(..) 1px 2px 3px 4px [inset], ..." (commas inside parens ignored); invisible ones dropped.
  const shadowsOf = (cs: CSSStyleDeclaration): Shadow[] =>
    (cs.boxShadow === 'none' ? [] : cs.boxShadow.split(/,(?![^(]*\))/))
      .filter((sh) => alphaOf(sh) > 0)
      .map((sh) => {
        const [x = 0, y = 0, blur = 0, spread = 0] = (sh.replace(new RegExp(COLOR.source, 'g'), '').match(/-?[\d.]+px/g) ?? []).map(parseFloat);
        return { x, y, blur, spread, inset: /\binset\b/.test(sh) };
      });
  /** How far an outer shadow reaches past the box on a side (its offset toward that side plus its spread). */
  const reachOf = (s: Shadow, side: Side): number =>
    s.spread + (side === 'top' ? -s.y : side === 'right' ? s.x : side === 'bottom' ? s.y : -s.x);

  const part = (el: Element, pseudo: '::before' | '::after' | null): FocusRingPart => {
    const cs = getComputedStyle(el, pseudo);
    const present = pseudo === null || (cs.content !== 'none' && cs.content !== 'normal' && cs.display !== 'none');
    const outline =
      cs.outlineStyle !== 'none' && px(cs.outlineWidth) > 0 && alphaOf(cs.outlineColor) > 0
        ? { width: px(cs.outlineWidth), offset: px(cs.outlineOffset) }
        : null;
    let outerShadow: number | null = null;
    let innerShadow = false;
    const shadows = shadowsOf(cs);
    for (const s of shadows) {
      if (s.inset) {
        if (Math.abs(s.x) + Math.abs(s.y) + s.blur + s.spread > 0) innerShadow = true;
        continue;
      }
      const ext = s.spread + s.blur + Math.max(Math.abs(s.x), Math.abs(s.y));
      if (ext > 0) outerShadow = Math.max(outerShadow ?? -Infinity, ext);
    }
    // The width of the line, on its thinnest side (a blur is not counted: it fades, it is not a line).
    const lines: { width: number; what: string }[] = [];
    const thinnest = (widths: number[], what: string) => {
      const width = Math.max(0, Math.min(...widths));
      lines.push({ width, what: `${what}, ${width}px on the ${SIDES[widths.indexOf(Math.min(...widths))]}` });
    };
    if (outline) lines.push({ width: outline.width, what: `a ${cs.outlineStyle} outline of ${outline.width}px` });
    const outer = shadows.filter((s) => !s.inset);
    const inner = shadows.filter((s) => s.inset);
    if (outer.length > 0) thinnest(SIDES.map((side) => Math.max(...outer.map((s) => reachOf(s, side)))), 'a box-shadow ring');
    // An inset shadow is drawn on the side its offset points away from: `inset 0 2px 0` is a 2px line at the top.
    if (inner.length > 0) thinnest(SIDES.map((side) => Math.max(...inner.map((s) => 2 * s.spread - reachOf(s, side)))), 'an inset box-shadow');
    if (pseudo !== null && SIDES.some((s) => sideVisible(cs, s))) {
      thinnest(SIDES.map((s) => (sideVisible(cs, s) ? px(sideStyle(cs, s, 'width')) : 0)), 'its border');
    }
    const widest = lines.length > 0 ? lines.reduce((a, l) => (l.width > a.width ? l : a)) : { width: 0, what: 'no line' };
    const borders = SIDES.map((s) => `${sideStyle(cs, s, 'style')} ${sideStyle(cs, s, 'width')} ${sideStyle(cs, s, 'color')}`);
    const ringSignature = [String(present), cs.outlineStyle, cs.outlineWidth, cs.outlineColor, cs.outlineOffset, cs.boxShadow, ...(pseudo ? borders : [])].join('|');
    const paintSignature = [cs.backgroundColor, cs.backgroundImage, ...borders].join('|');
    let box: FocusBox | null = null;
    let boxError: string | null = null;
    if (pseudo === null) {
      box = boxOf(el.getBoundingClientRect());
    } else if (present) {
      // A pseudo-element has no box API: it is measured from its resolved insets and size, which needs the owner to
      // be its containing block (absolutely positioned on a positioned owner, as a region ring on a wrapper is).
      const ocs = getComputedStyle(el);
      const left = parseFloat(cs.left);
      const top = parseFloat(cs.top);
      let w = parseFloat(cs.width);
      let h = parseFloat(cs.height);
      if (cs.position !== 'absolute') {
        boxError = `it has position: ${cs.position}; only an absolutely positioned pseudo-element can be measured`;
      } else if (ocs.position === 'static' && !createsBlock(ocs)) {
        boxError = 'it is absolutely positioned but the owner (position: static) is not its containing block';
      } else if (cs.transform !== 'none') {
        boxError = `it is transformed (${cs.transform})`;
      } else if ([left, top, w, h].some(Number.isNaN)) {
        boxError = `its box does not resolve (left ${cs.left}, top ${cs.top}, width ${cs.width}, height ${cs.height})`;
      } else {
        if (cs.boxSizing !== 'border-box') {
          w += px(cs.paddingLeft) + px(cs.paddingRight) + px(cs.borderLeftWidth) + px(cs.borderRightWidth);
          h += px(cs.paddingTop) + px(cs.paddingBottom) + px(cs.borderTopWidth) + px(cs.borderBottomWidth);
        }
        const r = el.getBoundingClientRect();
        const x0 = r.left + px(ocs.borderLeftWidth) - el.scrollLeft + left;
        const y0 = r.top + px(ocs.borderTopWidth) - el.scrollTop + top;
        box = { l: x0, t: y0, r: x0 + w, b: y0 + h };
      }
    }
    const border = SIDES.some((s) => sideVisible(cs, s));
    return {
      part: pseudo ?? 'element',
      present,
      ringSignature,
      paintSignature,
      outline,
      outerShadow,
      innerShadow,
      border,
      line: widest.width,
      lineWhat: widest.what,
      box,
      boxError,
    };
  };

  // Elements in flow around the target and the owner: their boxes must not move on focus.
  const watched: Element[] = [];
  const watch = (el: Element | null | undefined) => {
    if (el && !watched.includes(el)) watched.push(el);
  };
  watch(target);
  for (const sib of Array.from(target.parentElement?.children ?? [])) watch(sib);
  watch(owner);
  for (const sib of Array.from(owner.parentElement?.children ?? [])) watch(sib);
  const boxes = watched.map((el) => {
    const position = getComputedStyle(el).position;
    const inFlow = el.getClientRects().length > 0 && position !== 'absolute' && position !== 'fixed';
    return { what: nameOf(el), box: inFlow ? boxOf(el.getBoundingClientRect()) : null };
  });

  const obstacles: { what: string; box: FocusBox }[] = [];
  if (collect) {
    const o = owner.getBoundingClientRect();
    const near = (b: FocusBox): boolean => b.l < o.right + NEAR && b.r > o.left - NEAR && b.t < o.bottom + NEAR && b.b > o.top - NEAR;
    const visible = (el: Element): boolean =>
      typeof el.checkVisibility === 'function'
        ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
        : getComputedStyle(el).visibility === 'visible';
    // The part of a box that its clipping ancestors let through, following the chain of containing blocks (an
    // absolute box is clipped by its containing block and the ancestors on its chain, not by static ones in between).
    const clip = (from: Element | null, b: FocusBox, position: string): FocusBox | null => {
      let { l, t, r, b: bottom } = b;
      let current = position;
      for (let p = from; p && p !== document.documentElement; p = p.parentElement) {
        const pcs = getComputedStyle(p);
        if (!isContainingBlock(current, pcs)) continue;
        current = pcs.position;
        const pr = p.getBoundingClientRect();
        if (pcs.overflowX !== 'visible') {
          l = Math.max(l, pr.left + px(pcs.borderLeftWidth));
          r = Math.min(r, pr.right - px(pcs.borderRightWidth));
        }
        if (pcs.overflowY !== 'visible') {
          t = Math.max(t, pr.top + px(pcs.borderTopWidth));
          bottom = Math.min(bottom, pr.bottom - px(pcs.borderBottomWidth));
        }
      }
      return r > l && bottom > t ? { l, t, r, b: bottom } : null;
    };
    const lineBoxes = (cs: CSSStyleDeclaration, r: FocusBox): { side: Side; box: FocusBox }[] =>
      SIDES.filter((s) => sideVisible(cs, s)).map((s) => {
        const w = px(sideStyle(cs, s, 'width'));
        const box =
          s === 'top'
            ? { l: r.l, t: r.t, r: r.r, b: r.t + w }
            : s === 'bottom'
              ? { l: r.l, t: r.b - w, r: r.r, b: r.b }
              : s === 'left'
                ? { l: r.l, t: r.t, r: r.l + w, b: r.b }
                : { l: r.r - w, t: r.t, r: r.r, b: r.b };
        return { side: s, box };
      });
    const ownerBox = boxOf(o);
    const encloses = (a: FocusBox, b: FocusBox): boolean => a.l <= b.l && a.t <= b.t && a.r >= b.r && a.b >= b.b;
    // The parts of `a` outside `hole`: up to four strips (all of `a` when they do not overlap).
    const strips = (a: FocusBox, hole: FocusBox): FocusBox[] => {
      const h = { l: Math.max(a.l, hole.l), t: Math.max(a.t, hole.t), r: Math.min(a.r, hole.r), b: Math.min(a.b, hole.b) };
      if (h.r <= h.l || h.b <= h.t) return [a];
      const out: FocusBox[] = [];
      if (h.t > a.t) out.push({ l: a.l, t: a.t, r: a.r, b: h.t });
      if (h.b < a.b) out.push({ l: a.l, t: h.b, r: a.r, b: a.b });
      if (h.l > a.l) out.push({ l: a.l, t: h.t, r: h.l, b: h.b });
      if (h.r < a.r) out.push({ l: h.r, t: h.t, r: a.r, b: h.b });
      return out;
    };
    // The lines a box-shadow without blur draws (a contour `0 0 0 1px`, a column line `inset -1px 0 0`): outside the
    // border box, or inside the padding box when inset. A blurred shadow (an elevation) fades: it is not a line.
    const shadowLines = (cs: CSSStyleDeclaration, b: FocusBox, outer: boolean): FocusBox[] => {
      const p = { l: b.l + px(cs.borderLeftWidth), t: b.t + px(cs.borderTopWidth), r: b.r - px(cs.borderRightWidth), b: b.b - px(cs.borderBottomWidth) };
      const out: FocusBox[] = [];
      for (const s of shadowsOf(cs)) {
        if (s.blur > 0) continue;
        if (s.inset) {
          out.push(...strips(p, { l: p.l + s.x + s.spread, t: p.t + s.y + s.spread, r: p.r + s.x - s.spread, b: p.b + s.y - s.spread }));
        } else if (outer) {
          out.push(...strips({ l: b.l + s.x - s.spread, t: b.t + s.y - s.spread, r: b.r + s.x + s.spread, b: b.b + s.y + s.spread }, b));
        }
      }
      return out.filter((s) => s.r > s.l && s.b > s.t);
    };
    // The box of an absolutely positioned pseudo-element, from its resolved insets and size and the padding box of its
    // containing block (the element itself, or the nearest ancestor that is one); null when it is in flow.
    const pseudoBox = (el: Element, cs: CSSStyleDeclaration): FocusBox | null => {
      if (cs.position !== 'absolute' && cs.position !== 'fixed') return null;
      const left = parseFloat(cs.left);
      const top = parseFloat(cs.top);
      let w = parseFloat(cs.width);
      let h = parseFloat(cs.height);
      if ([left, top, w, h].some(Number.isNaN)) return null;
      if (cs.boxSizing !== 'border-box') {
        w += px(cs.paddingLeft) + px(cs.paddingRight) + px(cs.borderLeftWidth) + px(cs.borderRightWidth);
        h += px(cs.paddingTop) + px(cs.paddingBottom) + px(cs.borderTopWidth) + px(cs.borderBottomWidth);
      }
      let cb: Element | null = el;
      while (cb && cb !== document.documentElement && !isContainingBlock(cs.position, getComputedStyle(cb))) cb = cb.parentElement;
      let x0 = cs.position === 'fixed' ? 0 : -window.scrollX;
      let y0 = cs.position === 'fixed' ? 0 : -window.scrollY;
      if (cb && cb !== document.documentElement) {
        const cr = cb.getBoundingClientRect();
        const ccs = getComputedStyle(cb);
        x0 = cr.left + px(ccs.borderLeftWidth) - cb.scrollLeft;
        y0 = cr.top + px(ccs.borderTopWidth) - cb.scrollTop;
      }
      return { l: x0 + left, t: y0 + top, r: x0 + left + w, b: y0 + top + h };
    };
    // What the ::before and ::after of an element draw (a background, a border, a box-shadow line): a separator, the
    // column shadow of a sticky cell, the bar of a menu item. An absolutely positioned one is measured where it is; one
    // in flow is counted by the box of a neighbour and, inside an ancestor, cannot be measured and is left out. On an
    // ancestor, a background that covers the whole owner is a backdrop, not a line.
    const pseudoObstacles = (el: Element, ancestor: boolean, label: string): { what: string; box: FocusBox }[] => {
      const found: { what: string; box: FocusBox }[] = [];
      for (const which of ['::before', '::after'] as const) {
        const pcs = getComputedStyle(el, which);
        if (pcs.content === 'none' || pcs.content === 'normal' || pcs.display === 'none') continue;
        if (pcs.visibility !== 'visible' || parseFloat(pcs.opacity) === 0) continue;
        const fill = (alphaOf(pcs.backgroundColor) > 0 && pcs.backgroundColor !== backdrop) || pcs.backgroundImage !== 'none';
        const border = SIDES.some((s) => sideVisible(pcs, s));
        const shadow = shadowsOf(pcs).some((s) => s.blur === 0);
        if (!fill && !border && !shadow) continue;
        const what = `the ${which} of ${label}`;
        const b = pseudoBox(el, pcs);
        const shown = (x: FocusBox) => clip(el, x, b ? pcs.position : 'static');
        if (!b) {
          const s = ancestor ? null : shown(boxOf(el.getBoundingClientRect()));
          if (s) found.push({ what: `${what} (in flow: the box of the element)`, box: s });
          continue;
        }
        const pieces: { what: string; box: FocusBox }[] = [];
        if (fill) pieces.push({ what, box: b });
        for (const line of lineBoxes(pcs, b)) pieces.push({ what: `the ${line.side} border line of ${what}`, box: line.box });
        for (const line of shadowLines(pcs, b, true)) pieces.push({ what: `the box-shadow line of ${what}`, box: line });
        for (const piece of pieces) {
          const s = shown(piece.box);
          if (s && near(s) && !(ancestor && encloses(s, ownerBox))) found.push({ what: piece.what, box: s });
        }
      }
      return found;
    };

    // Ancestors: their border and inset box-shadow lines (a sticky cell's column line), the lines their pseudo-elements
    // draw, and the clip edges of those that clip the owner.
    const ancestors = new Set<Element>();
    let position = getComputedStyle(owner).position;
    let backdrop: string | null = null;
    for (let p = owner.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      ancestors.add(p);
      const pcs = getComputedStyle(p);
      const pr = p.getBoundingClientRect();
      if (backdrop === null && alphaOf(pcs.backgroundColor) > 0) backdrop = pcs.backgroundColor;
      const sticky = pcs.position === 'sticky' ? 'sticky ' : '';
      for (const line of lineBoxes(pcs, boxOf(pr))) {
        if (near(line.box)) obstacles.push({ what: `the ${line.side} border line of the ${sticky}ancestor ${nameOf(p)}`, box: line.box });
      }
      for (const line of shadowLines(pcs, boxOf(pr), false)) {
        if (near(line) && !encloses(line, ownerBox)) obstacles.push({ what: `the box-shadow line of the ${sticky}ancestor ${nameOf(p)}`, box: line });
      }
      if (!isContainingBlock(position, pcs)) continue;
      position = pcs.position;
      const c = {
        l: pr.left + px(pcs.borderLeftWidth),
        t: pr.top + px(pcs.borderTopWidth),
        r: pr.right - px(pcs.borderRightWidth),
        b: pr.bottom - px(pcs.borderBottomWidth),
      };
      const what = (side: Side) => `the ${side} clip edge of the ${sticky}ancestor ${nameOf(p)} (overflow ${pcs.overflowX}/${pcs.overflowY})`;
      if (pcs.overflowX !== 'visible') {
        obstacles.push({ what: what('left'), box: { l: c.l, t: c.t, r: c.l, b: c.b } });
        obstacles.push({ what: what('right'), box: { l: c.r, t: c.t, r: c.r, b: c.b } });
      }
      if (pcs.overflowY !== 'visible') {
        obstacles.push({ what: what('top'), box: { l: c.l, t: c.t, r: c.r, b: c.t } });
        obstacles.push({ what: what('bottom'), box: { l: c.l, t: c.b, r: c.r, b: c.b } });
      }
    }
    // (After the loop: a pseudo-element's background is compared with the backdrop around the owner.)
    for (const p of ancestors) {
      const sticky = getComputedStyle(p).position === 'sticky' ? 'sticky ' : '';
      obstacles.push(...pseudoObstacles(p, true, `the ${sticky}ancestor ${nameOf(p)}`));
    }

    // Every other visible element: a control, a label or replaced content by its whole box; anything else by what it
    // paints: its border lines, and its box when its background differs from the one around the owner. Then, for all of
    // them, the lines of their box-shadows and what their ::before and ::after draw.
    const CONTROL =
      'a[href], button, input, select, textarea, summary, label, [contenteditable]:not([contenteditable="false"]), [tabindex]:not([tabindex="-1"]), ' +
      '[role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="switch"], [role="tab"], [role="menuitem"], [role="menuitemcheckbox"], ' +
      '[role="menuitemradio"], [role="option"], [role="slider"], [role="spinbutton"], [role="textbox"], [role="combobox"]';
    const REPLACED = new Set(['img', 'svg', 'canvas', 'video', 'iframe', 'object', 'embed', 'progress', 'meter', 'hr']);
    for (const el of Array.from(document.body.querySelectorAll('*'))) {
      if (el === owner || owner.contains(el) || ancestors.has(el)) continue;
      if (el instanceof SVGElement && !(el instanceof SVGSVGElement)) continue; // the <svg> box covers its shapes
      const r = el.getBoundingClientRect();
      if (r.width <= 1 && r.height <= 1) continue; // empty, or visually hidden (1 x 1 px)
      if (!near(boxOf(r)) || !visible(el)) continue;
      const cs = getComputedStyle(el);
      const sticky = cs.position === 'sticky' ? 'sticky ' : '';
      const shown = (b: FocusBox) => clip(el.parentElement, b, cs.position);
      if (el.matches(CONTROL) || REPLACED.has(el.tagName.toLowerCase())) {
        const b = shown(boxOf(r));
        if (b) obstacles.push({ what: nameOf(el), box: b });
      } else {
        const painted = (alphaOf(cs.backgroundColor) > 0 && cs.backgroundColor !== backdrop) || cs.backgroundImage !== 'none';
        if (painted && r.width > 0 && r.height > 0) {
          const b = shown(boxOf(r));
          if (b) obstacles.push({ what: `the background of the ${sticky}${nameOf(el)}`, box: b });
        }
        for (const line of lineBoxes(cs, boxOf(r))) {
          const b = shown(line.box);
          if (b) obstacles.push({ what: `the ${line.side} border line of the ${sticky}${nameOf(el)}`, box: b });
        }
      }
      for (const line of shadowLines(cs, boxOf(r), true)) {
        const b = shown(line);
        if (b) obstacles.push({ what: `the box-shadow line of the ${sticky}${nameOf(el)}`, box: b });
      }
      obstacles.push(...pseudoObstacles(el, false, `the ${sticky}${nameOf(el)}`));
    }
    // Text outside the owner, line by line (the words of a label, the text of a cell next to the owner).
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      const text = (node.textContent ?? '').trim().replace(/\s+/g, ' ');
      if (!parent || !text || owner.contains(node)) continue;
      if (['STYLE', 'SCRIPT', 'NOSCRIPT', 'TEMPLATE'].includes(parent.tagName) || !visible(parent)) continue;
      range.selectNodeContents(node);
      for (const r of Array.from(range.getClientRects())) {
        if (r.width === 0 || r.height === 0 || !near(boxOf(r))) continue;
        const b = clip(parent, boxOf(r), 'static');
        if (b) obstacles.push({ what: `the text "${text.length > 24 ? `${text.slice(0, 24)}…` : text}"`, box: b });
      }
    }
  }

  return {
    focusVisible: target.matches(':focus-visible'),
    ownerIsTarget: owner === target,
    ownerName: nameOf(owner),
    ownerBox: boxOf(owner.getBoundingClientRect()),
    owner: [part(owner, null), part(owner, '::before'), part(owner, '::after')],
    target: part(target, null),
    boxes,
    obstacles,
  };
}

/**
 * Freezes transitions and animations on the whole page, pseudo-elements included (a ring that fades in is read at
 * its final value, never mid-transition). Returns the function that removes the freeze.
 */
export async function freezeMotion(page: Page): Promise<() => Promise<void>> {
  const style = await page.addStyleTag({
    content: '*, *::before, *::after { transition: none !important; animation: none !important; }',
  });
  return async () => {
    await style.evaluate((node) => (node as Element).remove());
    await style.dispose();
  };
}

/** Moves the focus off whatever has it, so that the next reading is the unfocused state. */
export async function unfocus(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
}

/**
 * Focuses `target` as a keyboard user: a key press first (so `:focus-visible` heuristics count the focus as keyboard
 * driven), then `focus({ preventScroll: true })`, so the boxes measured before and after are not moved by a scroll.
 * Fails when the target does not match `:focus-visible`.
 */
export async function focusAsKeyboardUser(target: Locator, helper: string): Promise<void> {
  await target.page().keyboard.press('Shift');
  await target.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
  if (!(await target.evaluate((el) => el.matches(':focus-visible')))) {
    throw new Error(`${helper}: the target is not :focus-visible after a keyboard focus`);
  }
}

/**
 * Focuses `target` as a keyboard user and checks the focus standard of design principle 6 on the indicator owner
 * (default: the target; or an explicit `owner`, never discovered):
 * (a) a visible indicator (an outline or a box-shadow on the owner, its `::before` or `::after`, or the border of one
 *     of its pseudo-elements) that differs from the unfocused state; a background or border-colour change alone
 *     fails, and with an explicit owner the target must not draw a ring of its own; its line is `FOCUS_RING_MIN_WIDTH`
 *     (2px) wide on every side (a 1px line, or a box-shadow drawn on two or three sides only, fails);
 * (b) the ring lies inside the owner's border box (`outline-offset + outline-width <= 0`), unless `allowOutset`
 *     (only a choice control without a label: the line starts at most 2px out, then with 2px clearance);
 * (c) no contact: the ring's outer edge keeps at least 1px from every visible thing around it that is not the owner or
 *     inside it: controls, labels and replaced content by their box, other elements by their border lines and by a
 *     background that differs from the one around the owner, text line by line, the border lines of the ancestors
 *     (a sticky column line) and the clip edges of the ancestors that clip the owner; the lines drawn by box-shadows
 *     without blur (a `0 0 0 1px` contour, an `inset 1px 0 0` column line; an elevation is not a line) around the
 *     neighbours and inside the ancestors; what the `::before`/`::after` of the neighbours and the ancestors draw (a
 *     background, a border, a box-shadow line), where it is when absolutely positioned, by the neighbour's box when in
 *     flow (in flow inside an ancestor it cannot be measured and is left out; an ancestor's layer that covers the
 *     whole owner is a backdrop);
 * (d) the target, the owner and their siblings in flow keep their boxes on focus (no shift).
 * Sizes are compared with `FOCUS_RING_TOLERANCE` (0.5px). Motion is frozen while measuring; positions are physical,
 * so in RTL the clearance is measured on the mirrored side. A pseudo-element ring is measured when it is absolutely
 * positioned on a positioned owner (a region ring on a non-scrolling wrapper). The target is left focused.
 */
export async function expectFocusRingInside(target: Locator, { owner, allowOutset }: FocusRingInsideOptions = {}): Promise<void> {
  if (allowOutset !== undefined && !(allowOutset > 0 && allowOutset <= FOCUS_RING_MAX_OUTSET)) {
    throw new Error(`expectFocusRingInside: allowOutset must be more than 0 and at most ${FOCUS_RING_MAX_OUTSET}px, got ${allowOutset}`);
  }
  const page = target.page();
  const ownerLocator = owner ?? target;
  const restore = await freezeMotion(page);
  const targetHandle = await target.elementHandle();
  try {
    await target.scrollIntoViewIfNeeded();
    await unfocus(page);
    const before = await ownerLocator.evaluate(snapshotFocusInPage, { target: targetHandle, obstacles: false });
    await focusAsKeyboardUser(target, 'expectFocusRingInside');
    const after = await ownerLocator.evaluate(snapshotFocusInPage, { target: targetHandle, obstacles: true });
    const error = analyseFocusRing(before, after, { allowOutset });
    if (error) throw new Error(`expectFocusRingInside: ${error}`);
  } finally {
    await targetHandle.dispose();
    await restore();
  }
}
