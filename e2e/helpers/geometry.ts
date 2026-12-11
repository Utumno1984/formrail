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
/**
 * Largest `allowOutset`, only for a choice control without a label or a Switch (with a label too): 2px, or 5px for the box
 * around a checkbox in a table cell. The caller names the one it means.
 */
export const FOCUS_RING_MAX_OUTSET = 5;
/** Least gap around a ring drawn outside the box (`allowOutset`). */
export const FOCUS_RING_OUTSET_CLEARANCE = 2;
/**
 * Width of the focus line (design principle 6: "a 2px line"), in CSS px, read on its thinnest side and compared with
 * `FOCUS_RING_TOLERANCE` (a zoomed viewport snaps a 2px line to device pixels, e.g. 1.6px at 125%).
 */
export const FOCUS_RING_MIN_WIDTH = 2;
/** Distance, in CSS px, between two points where the ring is checked for something drawn over it or a clip. */
export const FOCUS_RING_SAMPLE_STEP = 4;

/** A box in viewport CSS px (`l`, `t`, `r`, `b`). */
export interface FocusBox {
  l: number;
  t: number;
  r: number;
  b: number;
}

/** A physical side of a box (RTL reads the same). */
export type FocusSide = 'top' | 'right' | 'bottom' | 'left';
const FOCUS_SIDES: readonly FocusSide[] = ['top', 'right', 'bottom', 'left'];

/**
 * A line a part draws on one side of its border box: an outline, a box-shadow without blur (outer or inset), or the
 * border of a pseudo-element. `from` and `to` are distances from the part's border-box edge, in px, positive outward
 * (`outline: 2px solid; outline-offset: -2px` is `from: -2, to: 0` on every side).
 */
export interface FocusRingBand {
  side: FocusSide;
  from: number;
  to: number;
  /** The computed colour: a band hides the change only where the unfocused state already has the same colour. */
  colour: string;
  kind: 'outline' | 'inset' | 'outer' | 'border';
  /** `solid`, `double`, `dotted`... (a box-shadow is `solid`). */
  style: string;
  /** For the messages: "a solid outline of 1px", "an inset box-shadow", "a box-shadow ring", "its border". */
  what: string;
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
  /** The lines it draws (visible colours only; a blurred box-shadow is not a line). */
  bands: FocusRingBand[];
  /** Its visible blurred box-shadows (an elevation, a glow), as computed: not lines. */
  glows: string[];
  /** Its largest corner radius, in px. */
  radius: number;
  box: FocusBox | null;
  boxError: string | null;
}

/** One element of the page, in one snapshot: its box when rendered, and whether it takes room in the flow. */
export interface FocusLayoutEntry {
  /** Stable across the two snapshots of one call. */
  id: number;
  /** The id of its parent element, -1 for none. */
  parent: number;
  what: string;
  /** Null when it is not rendered (`display: none`, detached, not yet in the DOM). */
  box: FocusBox | null;
  /** Rendered and not absolutely or fixed positioned: it takes room, so it can move what is around it. */
  flow: boolean;
  /**
   * How far its ancestors (the page included) are scrolled, summed: a scroll moves its box by as much, so positions
   * are compared net of it. Absent: 0, 0.
   */
  scroll?: { x: number; y: number };
  /**
   * How far its scrollport is scrolled: on each axis, its nearest ancestor that is a scroll container on that axis
   * (overflow other than `visible` and `clip`), else the page. The root is always the page; the body is the page too,
   * unless it scrolls itself (the root's overflow is not `visible`, so the body's is not given to the viewport): then
   * its own scroll counts. A sticky element sticks there only. Absent: the same as `scroll`.
   */
  scrollport?: { x: number; y: number };
  /**
   * Per axis, the id in `layout` of that scrollport; null for the page and for a body that scrolls itself (neither
   * moves when something scrolls). Absent: null on both axes.
   */
  scrollportId?: { x: number | null; y: number | null };
  /**
   * `position: sticky` (on focus): a scroll of its scrollport moves it by less than that scroll, so a translation
   * between 0 and that scroll, net of the scroll of all its ancestors and relative to its scrollport, is not a shift.
   */
  sticky?: boolean;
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
  /** Ids of the target and the owner in `layout`. */
  targetId: number;
  ownerId: number;
  /** Every element of the page: what appears, disappears or moves on focus. */
  layout: FocusLayoutEntry[];
  /** What the ring must not touch: boxes and lines around it, and the clip edges of its ancestors. */
  obstacles: { what: string; box: FocusBox }[];
  /** Why the ring cannot be measured in CSS px (a scaled or rotated owner or ancestor, a mask), or null. */
  unmeasurable: string | null;
}

export interface FocusRingInsideOptions {
  /**
   * The element that draws the indicator: the table cell, the label of a choice control, a focus slot, a non-scrolling
   * wrapper whose `::after` draws a region ring. Default: the target. Never discovered ("any ancestor"): explicit.
   */
  owner?: Locator;
  /**
   * Only for a choice control without a label or a Switch: the line may start up to this many px outside the box (its
   * `outline-offset`, at most `FOCUS_RING_MAX_OUTSET`: `allowOutset: 2` admits `FOCUS_RING_OUTSET`, a 2px line 2px
   * out), and the ring then keeps `FOCUS_RING_OUTSET_CLEARANCE` px from everything around it.
   */
  allowOutset?: number;
}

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

/** A band placed against the owner: `inner` and `outer` are distances from the owner's border-box edge, positive outward. */
export interface FocusRingPiece {
  part: FocusRingPart['part'];
  side: FocusSide;
  inner: number;
  outer: number;
  colour: string;
  kind: FocusRingBand['kind'];
  style: string;
  what: string;
  radius: number;
}

/** Outward distance of a part's box edge from the owner's box edge on a side. */
const edgeDelta = (owner: FocusBox, box: FocusBox, side: FocusSide): number =>
  side === 'left' ? owner.l - box.l : side === 'top' ? owner.t - box.t : side === 'right' ? box.r - owner.r : box.b - owner.b;

/** The bands of the present parts, placed against the owner box (a part without a box is placed on the owner's). */
function piecesOf(parts: FocusRingPart[], owner: FocusBox): FocusRingPiece[] {
  const out: FocusRingPiece[] = [];
  for (const p of parts) {
    if (!p.present) continue;
    for (const band of p.bands) {
      const d = p.box ? edgeDelta(owner, p.box, band.side) : 0;
      out.push({ part: p.part, side: band.side, inner: band.from + d, outer: band.to + d, colour: band.colour, kind: band.kind, style: band.style, what: band.what, radius: p.radius });
    }
  }
  return out;
}

/** What of `pieces` is not already drawn, in the same colour on the same side, by `cover`. */
function subtractPieces(pieces: FocusRingPiece[], cover: FocusRingPiece[]): FocusRingPiece[] {
  let out = pieces;
  for (const c of cover) {
    out = out.flatMap((p) => {
      if (p.side !== c.side || p.colour !== c.colour || c.outer <= p.inner || c.inner >= p.outer) return [p];
      const rest: FocusRingPiece[] = [];
      if (c.inner > p.inner) rest.push({ ...p, outer: c.inner });
      if (c.outer < p.outer) rest.push({ ...p, inner: c.outer });
      return rest;
    });
  }
  return out.filter((p) => p.outer - p.inner > 1e-6);
}

/** The contiguous runs of a set of pieces (touching pieces join), outermost last. */
function runsOf(pieces: FocusRingPiece[]): { inner: number; outer: number; piece: FocusRingPiece }[] {
  const sorted = [...pieces].sort((a, b) => a.inner - b.inner);
  const runs: { inner: number; outer: number; piece: FocusRingPiece }[] = [];
  for (const p of sorted) {
    const last = runs[runs.length - 1];
    if (last && p.inner <= last.outer) {
      if (p.outer > last.outer) last.outer = p.outer;
      if (p.outer - p.inner > last.piece.outer - last.piece.inner) last.piece = p;
    } else {
      runs.push({ inner: p.inner, outer: p.outer, piece: p });
    }
  }
  return runs;
}

/**
 * The ring: what the owner draws on focus that it does not draw, in the same colour and place, without focus. A line
 * already there (a selection drawn by an inset box-shadow, an elevation, a permanent outline) is not the ring.
 */
export function focusRingPieces(unfocused: FocusSnapshot, focused: FocusSnapshot): FocusRingPiece[] {
  return subtractPieces(piecesOf(focused.owner, focused.ownerBox), piecesOf(unfocused.owner, unfocused.ownerBox));
}

/** The width of the line on each side: the longest run of one colour; the widest colour counts. */
function sideWidths(ring: FocusRingPiece[]): { side: FocusSide; width: number; piece: FocusRingPiece | null }[] {
  return FOCUS_SIDES.map((side) => {
    let best: { width: number; piece: FocusRingPiece | null } = { width: 0, piece: null };
    const on = ring.filter((p) => p.side === side);
    for (const colour of new Set(on.map((p) => p.colour))) {
      for (const run of runsOf(on.filter((p) => p.colour === colour))) {
        if (run.outer - run.inner > best.width) best = { width: run.outer - run.inner, piece: run.piece };
      }
    }
    return { side, ...best };
  });
}

const fmtPx = (v: number): string => `${+v.toFixed(2)}`;

/**
 * Pure verdict of `expectFocusRingInside` on the unfocused and focused snapshots: the error message, or null.
 * (a) a visible indicator on the owner that differs from the unfocused state (only what the focus adds counts: a line
 * already there is not the ring), the target drawing none of its own when the owner is another element, its line a
 * continuous `FOCUS_RING_MIN_WIDTH` px on every side; (b) the ring inside the owner's border box, or its line starting
 * at most `allowOutset` px out;
 * (c) at least 1px (2px with `allowOutset`) between the ring's outer edge and every box, line and clip edge around it;
 * (d) nothing appears, disappears, leaves or enters the flow, or moves (in flow) anywhere on the page.
 */
export function analyseFocusRing(
  unfocused: FocusSnapshot,
  focused: FocusSnapshot,
  { allowOutset }: Pick<FocusRingInsideOptions, 'allowOutset'> = {},
): string | null {
  const T = FOCUS_RING_TOLERANCE;
  if (!focused.focusVisible) return 'the target is not :focus-visible after a keyboard focus';
  const name = focused.ownerName;
  const o = focused.ownerBox;
  // An owner that is not rendered as a box (`display: contents`, `display: none`) cannot draw a ring.
  if (focused.layout.some((e) => e.id === focused.ownerId && e.box === null)) {
    return `the owner ${name} has no box (display: contents, or not rendered): it cannot draw a ring; pass the element that draws it as \`owner\``;
  }

  // (a) The indicator, on the owner only.
  if (!focused.ownerIsTarget) {
    const own = subtractPieces(piecesOf([focused.target], focused.target.box ?? o), piecesOf([unfocused.target], unfocused.target.box ?? o));
    if (own.length > 0) {
      return `the target draws its own focus indicator as well as the owner ${name}: with an explicit owner the target's ring must be suppressed`;
    }
  }
  const ring = focusRingPieces(unfocused, focused);
  if (ring.length === 0) {
    if (focused.owner.some((p, i) => p.paintSignature !== unfocused.owner[i]!.paintSignature)) {
      return `the owner ${name} draws no focus indicator: only its background or border colour changes on focus, which is not a ring (no outline or box-shadow on the element, its ::before or ::after)`;
    }
    const glowsBefore = (i: number) => (unfocused.owner[i]!.present ? unfocused.owner[i]!.glows : []);
    if (focused.owner.some((p, i) => p.present && p.glows.some((g) => !glowsBefore(i).includes(g)))) {
      return `the owner ${name} draws no focus line: only a blurred box-shadow (a glow) appears on focus, and a blur is not a line`;
    }
    if (focused.owner.some((p) => p.present && (p.bands.length > 0 || p.glows.length > 0))) {
      return focused.owner.every((p, i) => p.ringSignature === unfocused.owner[i]!.ringSignature)
        ? `the owner ${name} draws no focus indicator: its outline/box-shadow is the same with and without focus`
        : `the owner ${name} draws no focus indicator: the lines it draws on focus are already there without focus, in the same colour and place`;
    }
    return `the owner ${name} draws no focus indicator (no visible outline or box-shadow on the element, its ::before or ::after); pass the element that draws the ring as \`owner\``;
  }
  const where = (p: FocusRingPiece) => (p.part === 'element' ? `the owner ${name}` : `the ${p.part} of the owner ${name}`);
  for (const which of new Set(ring.map((p) => p.part))) {
    const part = focused.owner.find((p) => p.part === which)!;
    if (!part.box) return `cannot measure the ring drawn by the ${which} of the owner ${name}: ${part.boxError ?? 'no box'}`;
  }
  if (focused.unmeasurable) return `cannot measure the ring of the owner ${name}: ${focused.unmeasurable}`;
  const broken = ring.find((p) => p.style !== 'solid' && p.style !== 'double');
  if (broken) {
    return `the focus line of ${where(broken)} is not a solid line (${broken.what}); design principle 6 asks for a solid ${FOCUS_RING_MIN_WIDTH}px line`;
  }
  // A 2px line (principle 6), on every side: the longest run of one colour on each side, the thinnest side counting.
  const widths = sideWidths(ring);
  const thinnest = widths.reduce((a, w) => (w.width < a.width ? w : a));
  if (thinnest.width < FOCUS_RING_MIN_WIDTH - T) {
    const piece = thinnest.piece ?? ring[0]!;
    const uniform = piece.kind === 'outline' && Math.abs(piece.outer - piece.inner - thinnest.width) < 1e-6;
    const what = uniform ? piece.what : `${piece.what}, ${fmtPx(thinnest.width)}px on the ${thinnest.side}`;
    return `the focus line of ${where(piece)} is ${thinnest.width.toFixed(1)}px wide (${what}); design principle 6 asks for a ${FOCUS_RING_MIN_WIDTH}px line on every side`;
  }

  // (b) Inside the owner's border box (with allowOutset: the line may start up to allowOutset px outside it).
  const outerOf = (side: FocusSide) => Math.max(...ring.filter((p) => p.side === side).map((p) => p.outer));
  const outside = Math.max(...FOCUS_SIDES.map(outerOf));
  if (allowOutset === undefined && outside > T) {
    return `the ring lies ${outside.toFixed(1)}px outside the border box of the owner ${name} (outline-offset + outline-width must be <= 0; allowOutset is only for a choice control without a label or a Switch)`;
  }
  if (allowOutset !== undefined) {
    for (const side of FOCUS_SIDES) {
      const runs = runsOf(ring.filter((p) => p.side === side));
      const last = runs[runs.length - 1]!;
      if (last.inner > allowOutset + T) {
        return `the ring lies ${last.outer.toFixed(1)}px outside the border box of the owner ${name}, more than allowOutset ${allowOutset}px plus its ${fmtPx(last.outer - last.inner)}px line`;
      }
    }
  }
  const ringBox: FocusBox = { l: o.l - outerOf('left'), t: o.t - outerOf('top'), r: o.r + outerOf('right'), b: o.b + outerOf('bottom') };
  // The inner edge of the line: the innermost line drawn on each side.
  const innerOf = (side: FocusSide) => Math.min(...ring.filter((p) => p.side === side).map((p) => p.inner));
  const innerBox: FocusBox = { l: o.l - innerOf('left'), t: o.t - innerOf('top'), r: o.r + innerOf('right'), b: o.b + innerOf('bottom') };

  // (c) No contact. What lies within the ring's outer edge on every side (an icon, a suffix, a stepper, a description
  // drawn over the owner) is measured from the inner edge of the line, not from the whole rectangle: positive when it
  // keeps clear of the line, negative by how far it reaches into it.
  const clearance = allowOutset === undefined ? FOCUS_RING_CLEARANCE : FOCUS_RING_OUTSET_CLEARANCE;
  let worst: { gap: number; what: string; side: string } | null = null;
  for (const ob of focused.obstacles) {
    const b = ob.box;
    const within = b.l > ringBox.l && b.t > ringBox.t && b.r < ringBox.r && b.b < ringBox.b;
    let gap: number;
    let side: string;
    if (within) {
      const fromInner: [FocusSide, number][] = [
        ['top', b.t - innerBox.t],
        ['right', innerBox.r - b.r],
        ['bottom', innerBox.b - b.b],
        ['left', b.l - innerBox.l],
      ];
      const [nearest, d] = fromInner.reduce((a, e) => (e[1] < a[1] ? e : a));
      gap = d;
      side = `inside it, by its ${nearest} side`;
    } else {
      gap = boxGap(ringBox, b);
      side = sideOf(ringBox, b);
    }
    if (gap < clearance - T && (worst === null || gap < worst.gap)) worst = { gap, what: ob.what, side };
  }
  if (worst) {
    const distance = worst.gap < 0 ? `overlaps ${worst.what} by ${(-worst.gap).toFixed(1)}px` : `${worst.gap.toFixed(1)}px from ${worst.what}`;
    return `ring ${distance} (${worst.side}); it needs at least ${clearance}px`;
  }

  // (d) Nothing appears, disappears, changes flow or moves.
  return analyseFocusLayout(unfocused, focused);
}

/**
 * Pure verdict of the layout part (d): what focusing changes in the flow of the whole page. An element that appears
 * or disappears in the flow (its topmost changed ancestor counts, so a hint appearing is named once), one that leaves
 * or enters the flow, and one in flow that moves or resizes by more than the tolerance (unless it was translated
 * together with its parent, by the same amount: the parent is the one reported) fail. What is absolutely or fixed positioned takes no room: it may
 * appear, disappear or move (a tooltip). The target and the owner are named first, then the innermost element moved.
 */
export function analyseFocusLayout(unfocused: FocusSnapshot, focused: FocusSnapshot): string | null {
  const T = FOCUS_RING_TOLERANCE;
  const before = new Map(unfocused.layout.map((e) => [e.id, e]));
  const after = new Map(focused.layout.map((e) => [e.id, e]));
  const shown = (e: FocusLayoutEntry | undefined): e is FocusLayoutEntry & { box: FocusBox } => !!e && e.box !== null;
  const ids = [...new Set([...unfocused.layout.map((e) => e.id), ...focused.layout.map((e) => e.id)])].sort((a, b) => a - b);

  for (const id of ids) {
    const a = before.get(id);
    const b = after.get(id);
    if (shown(b) && !shown(a) && b.flow && !(shown(after.get(b.parent)) && !shown(before.get(b.parent)))) {
      return `focusing made ${b.what} appear in the flow (it was not rendered without focus): what appears on focus must not take room (design principle 1)`;
    }
    if (shown(a) && !shown(b) && a.flow && !(shown(before.get(a.parent)) && !shown(after.get(a.parent)))) {
      return `focusing made ${a.what} disappear from the flow (it was rendered without focus): what disappears on focus must not give room back (design principle 1)`;
    }
  }
  for (const id of ids) {
    const a = before.get(id);
    const b = after.get(id);
    if (shown(a) && shown(b) && a.flow !== b.flow) {
      return `focusing ${a.flow ? 'took' : 'put'} ${b.what} ${a.flow ? 'out of' : 'into'} the flow (absolutely or fixed positioned ${a.flow ? 'on' : 'without'} focus)`;
    }
  }
  // How far the box moved, net of the scroll of its ancestors and of the page (a scroll the focus causes, as a Field
  // that brings itself into view does, is not a layout shift).
  const zero = { x: 0, y: 0 };
  const delta = (a: FocusLayoutEntry & { box: FocusBox }, b: FocusLayoutEntry & { box: FocusBox }) => {
    const x = (b.scroll ?? zero).x - (a.scroll ?? zero).x;
    const y = (b.scroll ?? zero).y - (a.scroll ?? zero).y;
    return [b.box.l - a.box.l + x, b.box.t - a.box.t + y, b.box.r - a.box.r + x, b.box.b - a.box.b + y];
  };
  // Between 0 and how far its scrollport scrolled on that axis (either way), with the tolerance.
  const withinScroll = (v: number, by: number) => v >= Math.min(0, by) - T && v <= Math.max(0, by) + T;
  const moved: number[] = [];
  for (const id of ids) {
    const a = before.get(id);
    const b = after.get(id);
    if (!shown(a) || !shown(b) || !a.flow || !b.flow) continue;
    const d = delta(a, b);
    if (Math.max(...d.map(Math.abs)) <= T) continue;
    const pa = before.get(b.parent);
    const pb = after.get(b.parent);
    // Moved together with its parent: the same translation (a resize is its own, even when the parent grows as much).
    const translated = Math.abs(d[0]! - d[2]!) <= T && Math.abs(d[1]! - d[3]!) <= T;
    // A sticky element stays put while its scrollport scrolls: net of the scroll of all its ancestors, and relative to
    // its scrollport (which moves too when an ancestor between the page and it, a fixed panel or a stuck scroller, does
    // not follow the page's scroll), it moves by between 0 (it scrolled with the scrollport) and the scroll of the
    // scrollport (it stayed stuck), on each axis. More than that, the other way, or with no scroll of its scrollport
    // (only an ancestor above it, or an unrelated container, scrolled) is a shift.
    const portX = (b.scrollport ?? b.scroll ?? zero).x - (a.scrollport ?? a.scroll ?? zero).x;
    const portY = (b.scrollport ?? b.scroll ?? zero).y - (a.scrollport ?? a.scroll ?? zero).y;
    // How the scrollport itself moved, net of the scroll of its own ancestors, on the edges of each axis (the page, or
    // a scrollport not measured in both snapshots, does not move).
    const portMove = (axis: 'x' | 'y'): number[] => {
      const id = b.scrollportId?.[axis] ?? null;
      const portA = id === null ? undefined : before.get(id);
      const portB = id === null ? undefined : after.get(id);
      return shown(portA) && shown(portB) ? delta(portA, portB) : [0, 0, 0, 0];
    };
    const px = portMove('x');
    const py = portMove('y');
    if (translated && b.sticky && d.every((v, i) => (i % 2 === 0 ? withinScroll(v - px[i]!, portX) : withinScroll(v - py[i]!, portY)))) continue;
    if (translated && shown(pa) && shown(pb)) {
      const pd = delta(pa, pb);
      if (d.every((v, i) => Math.abs(v - pd[i]!) <= T)) continue;
    }
    moved.push(id);
  }
  if (moved.length === 0) return null;
  const ancestorsOf = (id: number): Set<number> => {
    const out = new Set<number>();
    for (let p = after.get(id)?.parent ?? -1; p >= 0 && !out.has(p); p = after.get(p)?.parent ?? -1) out.add(p);
    return out;
  };
  const movedAncestors = new Set(moved.flatMap((id) => [...ancestorsOf(id)]));
  const pick =
    moved.find((id) => id === focused.targetId) ??
    moved.find((id) => id === focused.ownerId) ??
    moved.find((id) => !movedAncestors.has(id)) ??
    moved[0]!;
  const ea = before.get(pick) as FocusLayoutEntry & { box: FocusBox };
  const eb = after.get(pick) as FocusLayoutEntry & { box: FocusBox };
  const fmt = (x: FocusBox) => [x.l, x.t, x.r, x.b].map((v) => v.toFixed(1)).join(', ');
  const by = Math.max(...delta(ea, eb).map(Math.abs));
  const sx = (eb.scroll ?? zero).x - (ea.scroll ?? zero).x;
  const sy = (eb.scroll ?? zero).y - (ea.scroll ?? zero).y;
  const net = sx !== 0 || sy !== 0 ? `; its ancestors scrolled by ${fmtPx(sx)}, ${fmtPx(sy)}px as well, which is not counted` : '';
  return `focusing moved ${eb.what} by ${by.toFixed(1)}px (${fmt(ea.box)} -> ${fmt(eb.box)}${net})`;
}

/** A point on the ring's line where nothing may be drawn over it and no clip may cut it. */
export interface FocusRingSample {
  x: number;
  y: number;
  side: FocusSide;
  /**
   * How the ring is painted there: `background` (a box-shadow of the element: anything drawn above the owner covers
   * it, even an element in flow) or `layer` (an outline, or a pseudo-element: only what is painted as a layer above it,
   * a positioned element, one with opacity or a transform, covers it).
   */
  paint: 'background' | 'layer';
  /** Inside the owner's border box (the owner is hit there) or outside it (an allowed outset ring). */
  inside: boolean;
}

/**
 * Where to look for something drawn over the ring or a clip that cuts it: along the straight part of each side (the
 * corner radius and 2px left out at both ends), every `FOCUS_RING_SAMPLE_STEP` px, at the middle of the widest piece
 * of line on that side. Pure; empty when there is no ring.
 */
export function focusRingSamples(unfocused: FocusSnapshot, focused: FocusSnapshot): FocusRingSample[] {
  const ring = focusRingPieces(unfocused, focused);
  const o = focused.ownerBox;
  const samples: FocusRingSample[] = [];
  for (const side of FOCUS_SIDES) {
    const on = ring.filter((p) => p.side === side);
    if (on.length === 0) continue;
    const piece = on.reduce((a, p) => (p.outer - p.inner > a.outer - a.inner ? p : a));
    const depth = (piece.inner + piece.outer) / 2;
    const skip = Math.max(piece.radius, focused.owner[0]!.radius) + 2;
    const horizontal = side === 'top' || side === 'bottom';
    const [from, to] = horizontal ? [o.l + skip, o.r - skip] : [o.t + skip, o.b - skip];
    const along: number[] = [];
    if (to <= from) along.push(horizontal ? (o.l + o.r) / 2 : (o.t + o.b) / 2);
    else {
      for (let v = from; v < to; v += FOCUS_RING_SAMPLE_STEP) along.push(v);
      along.push(to);
    }
    const across = side === 'left' ? o.l - depth : side === 'right' ? o.r + depth : side === 'top' ? o.t - depth : o.b + depth;
    const paint = piece.part === 'element' && piece.kind !== 'outline' ? 'background' : 'layer';
    for (const v of along) samples.push({ x: horizontal ? v : across, y: horizontal ? across : v, side, paint, inside: depth < 0 });
  }
  return samples;
}

/**
 * Measures the owner (the element the locator resolves to), the target and their surroundings, or (with `samples`)
 * looks at the points of the ring for something drawn over it or a clip. Self-contained: it runs in the browser
 * through `evaluate`.
 */
export function inspectFocusInPage(
  owner: Element,
  arg: { target: unknown; registry: unknown; obstacles: boolean; samples: FocusRingSample[] | null },
): { snapshot: FocusSnapshot | null; coverage: string | null } {
  const target = arg.target as Element;
  const registry = arg.registry as { elements: Element[]; ids: Map<Element, number> };
  const collect = arg.obstacles;
  // Only what lies within this distance of the owner's box is collected as a possible contact.
  const NEAR = 16;
  const COLOR = /(?:rgba?|hsla?|hwb|oklch|oklab|lch|lab|color)\([^)]*\)/;
  // Alpha of a computed colour (`transparent`, `rgba(.., 0)`, `oklch(.. / 0)`); anything unparsable counts as opaque.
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
  // The start of an element's text, read node by node (never the whole `textContent` of a large ancestor).
  const startOfText = (el: Element): string => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let text = '';
    // Text nodes apart (the label of one element, the asterisk of the next) are separated by a space.
    for (let n = walker.nextNode(); n && text.trim().replace(/\s+/g, ' ').length <= 25; n = walker.nextNode()) text += ` ${n.textContent ?? ''}`;
    return text.trim().replace(/\s+/g, ' ');
  };
  const nameOf = (el: Element): string => {
    const attr = (a: string): string => (el.getAttribute(a) ? ` ${a}="${el.getAttribute(a)}"` : '');
    const text = startOfText(el);
    // A form control with neither a test id nor an aria-label: its name, else its label, else where it is.
    let which = '';
    if (/^(input|select|textarea)$/i.test(el.tagName) && !el.getAttribute('data-testid') && !el.getAttribute('aria-label')) {
      const label = (el as HTMLInputElement).labels?.[0];
      const labelText = label ? startOfText(label) : '';
      const r = el.getBoundingClientRect();
      which = el.getAttribute('name') ? attr('name') : labelText ? ` labelled "${labelText}"` : ` at (${Math.round(r.left)}, ${Math.round(r.top)})`;
    }
    return `<${el.tagName.toLowerCase()}${attr('data-testid')}${attr('role')}${attr('aria-label')}${which}>${text ? ` "${text.length > 24 ? `${text.slice(0, 24)}…` : text}"` : ''}`;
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
  /** `contain: paint` (also `strict` and `content`) clips the descendants to the padding box, like `overflow: hidden`. */
  const containsPaint = (s: CSSStyleDeclaration): boolean => /paint|strict|content/.test(s.contain);
  /** The rectangle of a `clip-path: inset(...)` on the border box, or null (no clip-path, or another shape). */
  const clipPathRect = (el: Element, s: CSSStyleDeclaration): FocusBox | null => {
    const m = /^inset\(([^)]*)\)/.exec(s.clipPath);
    if (!m) return null;
    const values = m[1]!.split(/\s+round\s+/)[0]!.trim().split(/\s+/);
    const [top = '0', right = top, bottom = top, left = right] = values;
    const r = el.getBoundingClientRect();
    const len = (v: string, base: number) => (v.endsWith('%') ? (parseFloat(v) / 100) * base : px(v));
    return { l: r.left + len(left, r.width), t: r.top + len(top, r.height), r: r.right - len(right, r.width), b: r.bottom - len(bottom, r.height) };
  };
  type Shadow = { x: number; y: number; blur: number; spread: number; inset: boolean; colour: string; text: string };
  // Computed box-shadow: "rgb(..) 1px 2px 3px 4px [inset], ..." (commas inside parens ignored); invisible ones dropped.
  const shadowsOf = (cs: CSSStyleDeclaration): Shadow[] =>
    (cs.boxShadow === 'none' ? [] : cs.boxShadow.split(/,(?![^(]*\))/))
      .filter((sh) => alphaOf(sh) > 0)
      .map((sh) => {
        const [x = 0, y = 0, blur = 0, spread = 0] = (sh.replace(new RegExp(COLOR.source, 'g'), '').match(/-?[\d.]+px/g) ?? []).map(parseFloat);
        return { x, y, blur, spread, inset: /\binset\b/.test(sh), colour: sh.match(COLOR)?.[0] ?? sh.trim().split(/\s+/)[0] ?? '', text: sh.trim() };
      });
  /** How far a shadow's offset moves it toward a side. */
  const toward = (s: Shadow, side: Side): number => (side === 'top' ? -s.y : side === 'right' ? s.x : side === 'bottom' ? s.y : -s.x);
  const radiusOf = (cs: CSSStyleDeclaration, w: number, h: number): number =>
    Math.max(
      ...[cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].map((v) => {
        const first = (v ?? '0').trim().split(/\s+/)[0] ?? '0';
        const n = parseFloat(first) || 0;
        return Math.min(first.endsWith('%') ? (n / 100) * Math.min(w, h) : n, w / 2, h / 2);
      }),
    );

  const part = (el: Element, pseudo: '::before' | '::after' | null): FocusRingPart => {
    const cs = getComputedStyle(el, pseudo);
    const present = pseudo === null || (cs.content !== 'none' && cs.content !== 'normal' && cs.display !== 'none');
    const bands: FocusRingBand[] = [];
    const glows: string[] = [];
    if (cs.outlineStyle !== 'none' && px(cs.outlineWidth) > 0 && alphaOf(cs.outlineColor) > 0) {
      const w = px(cs.outlineWidth);
      const offset = px(cs.outlineOffset);
      for (const side of SIDES) {
        bands.push({ side, from: offset, to: offset + w, colour: cs.outlineColor, kind: 'outline', style: cs.outlineStyle, what: `a ${cs.outlineStyle} outline of ${w}px` });
      }
    }
    for (const s of shadowsOf(cs)) {
      // A blurred shadow fades: an elevation or a glow, never a line.
      if (s.blur > 0) {
        glows.push(s.text);
        continue;
      }
      for (const side of SIDES) {
        if (s.inset) {
          // Drawn inside the padding box, on the side its offset points away from: `inset 0 2px 0` is 2px at the top.
          const line = s.spread - toward(s, side);
          const border = px(sideStyle(cs, side, 'width'));
          if (line > 0) bands.push({ side, from: -border - line, to: -border, colour: s.colour, kind: 'inset', style: 'solid', what: 'an inset box-shadow' });
        } else {
          const reach = s.spread + toward(s, side);
          if (reach > 0) bands.push({ side, from: 0, to: reach, colour: s.colour, kind: 'outer', style: 'solid', what: 'a box-shadow ring' });
        }
      }
    }
    if (pseudo !== null) {
      for (const side of SIDES) {
        if (!sideVisible(cs, side)) continue;
        const w = px(sideStyle(cs, side, 'width'));
        bands.push({ side, from: -w, to: 0, colour: sideStyle(cs, side, 'color'), kind: 'border', style: sideStyle(cs, side, 'style'), what: 'its border' });
      }
    }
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
    const radius = box ? radiusOf(cs, box.r - box.l, box.b - box.t) : 0;
    return { part: pseudo ?? 'element', present, ringSignature, paintSignature, bands, glows, radius, box, boxError };
  };

  // The ring's lines are painted over or cut: see `focusRingSamples`.
  const coverage = (samples: FocusRingSample[]): string | null => {
    const o = owner.getBoundingClientRect();
    const at = (s: FocusRingSample) => `(${Math.round(s.x - o.left)}, ${Math.round(s.y - o.top)}) from the owner's top-left corner, on its ${s.side} side`;
    const REPLACED = new Set(['img', 'svg', 'canvas', 'video', 'iframe', 'object', 'embed', 'input', 'select', 'textarea', 'progress', 'meter']);
    const inside = (b: FocusBox, x: number, y: number) => x >= b.l && x <= b.r && y >= b.t && y <= b.b;
    // What it paints at this point: `box` (its background, a border, an inset box-shadow, replaced content), `layer`
    // (what an absolutely positioned ::before/::after of it draws there: painted as a layer), or null (a transparent
    // element covers nothing). An ancestor of the owner paints its own box below it: only its pseudo-elements count, and
    // one that encloses the whole owner is a backdrop (a tint), as for the contacts.
    const paintAt = (el: Element, x: number, y: number): 'box' | 'layer' | null => {
      if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null;
      const ancestor = el.contains(owner);
      for (const which of ['::before', '::after'] as const) {
        const pcs = getComputedStyle(el, which);
        if (pcs.content === 'none' || pcs.content === 'normal' || pcs.display === 'none' || pcs.visibility !== 'visible' || parseFloat(pcs.opacity) === 0) continue;
        const fill = alphaOf(pcs.backgroundColor) > 0 || pcs.backgroundImage !== 'none' || SIDES.some((s) => sideVisible(pcs, s));
        const b = fill ? pseudoBox(el, pcs) : null;
        const ob = boxOf(o);
        if (b && inside(b, x, y) && !(ancestor && b.l <= ob.l && b.t <= ob.t && b.r >= ob.r && b.b >= ob.b)) return 'layer';
      }
      if (ancestor) return null;
      if (el instanceof SVGElement || REPLACED.has(el.tagName.toLowerCase())) return 'box';
      const cs = getComputedStyle(el);
      if (alphaOf(cs.backgroundColor) > 0 || cs.backgroundImage !== 'none' || (cs.backdropFilter !== undefined && cs.backdropFilter !== 'none')) return 'box';
      const r = boxOf(el.getBoundingClientRect());
      const w = (s: Side) => (sideVisible(cs, s) ? px(sideStyle(cs, s, 'width')) : 0);
      if (x < r.l + w('left') || x > r.r - w('right') || y < r.t + w('top') || y > r.b - w('bottom')) return 'box';
      const pad = { l: r.l + px(cs.borderLeftWidth), t: r.t + px(cs.borderTopWidth), r: r.r - px(cs.borderRightWidth), b: r.b - px(cs.borderBottomWidth) };
      for (const s of shadowsOf(cs)) {
        if (!s.inset) continue;
        const hole = { l: pad.l + s.x + s.spread + s.blur, t: pad.t + s.y + s.spread + s.blur, r: pad.r + s.x - s.spread - s.blur, b: pad.b + s.y - s.spread - s.blur };
        if (!inside(hole, x, y)) return 'box';
      }
      return null;
    };
    // The elements from `from` up to the nearest ancestor it shares with `other` (`from` included, that ancestor not).
    const chain = (from: Element, other: Element = owner): CSSStyleDeclaration[] => {
      const out: CSSStyleDeclaration[] = [];
      for (let e: Element | null = from; e && !e.contains(other); e = e.parentElement) out.push(getComputedStyle(e));
      return out;
    };
    // Painted as a layer (checked in Chromium): positioned, or with opacity, a transform, a filter, a blend, an isolation,
    // a clip-path, a mask or paint containment, on that chain. Only a layer is painted over an outline or a
    // pseudo-element ring; an element in flow is painted below them.
    const isLayer = (s: CSSStyleDeclaration): boolean =>
      s.position !== 'static' ||
      parseFloat(s.opacity) < 1 ||
      s.transform !== 'none' ||
      s.scale !== 'none' ||
      s.rotate !== 'none' ||
      s.translate !== 'none' ||
      s.perspective !== 'none' ||
      s.filter !== 'none' ||
      (s.backdropFilter !== undefined && s.backdropFilter !== 'none') ||
      s.mixBlendMode !== 'normal' ||
      s.isolation === 'isolate' ||
      s.clipPath !== 'none' ||
      (s.maskImage !== undefined && s.maskImage !== 'none') ||
      containsPaint(s) ||
      /transform|opacity|filter|perspective/.test(s.willChange);
    const layered = (el: Element): boolean => chain(el).some(isLayer);
    // A descendant of the owner whose outermost layer has a negative z-index is painted below the ring (checked in
    // Chromium, Firefox and WebKit): whatever is inside that layer, at whatever level, stays in it.
    const below = (el: Element): boolean => owner.contains(el) && !!chain(el).filter(isLayer).at(-1)?.zIndex.startsWith('-');
    // Outside the owner's box the owner is not hit, so the hit order says nothing about the ring: a layer is painted over
    // an outline there unless a z-index on its chain is negative, or the owner's side is a layer too and comes later in
    // the document (checked in Chromium).
    const paintedAfter = (el: Element): boolean =>
      !chain(el).some((s) => s.zIndex.startsWith('-')) &&
      (!chain(owner, el).some(isLayer) || (owner.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
    // What clips the owner at this point: a clip-path on it or an ancestor; else an ancestor's overflow or containment.
    const clipper = (x: number, y: number): string => {
      for (let e: Element | null = owner; e && e !== document.documentElement; e = e.parentElement) {
        const s = getComputedStyle(e);
        const rect = clipPathRect(e, s);
        if (s.clipPath !== 'none' && !(rect && inside(rect, x, y))) return `the clip-path ${s.clipPath} of ${e === owner ? 'the owner' : `the ancestor ${nameOf(e)}`}`;
      }
      return 'an ancestor (overflow, contain or clip-path)';
    };
    // Hit testing skips `pointer-events: none`; a cover is a cover whatever its pointer events.
    const style = document.createElement('style');
    style.textContent = '*, *::before, *::after { pointer-events: auto !important; }';
    document.head.append(style);
    try {
      // A point outside the viewport cannot be hit-tested; a ring with no point inside it cannot be looked at at all.
      const shown = samples.filter((s) => s.x >= 0 && s.y >= 0 && s.x < window.innerWidth && s.y < window.innerHeight);
      if (samples.length > 0 && shown.length === 0) {
        return `the owner lies outside the viewport (its box ${[o.left, o.top, o.right, o.bottom].map((v) => v.toFixed(1)).join(', ')}, the viewport ${window.innerWidth} x ${window.innerHeight}): its ring cannot be looked at; bring it into view first`;
      }
      for (const s of shown) {
        const stack = document.elementsFromPoint(s.x, s.y);
        const stop = s.inside ? stack.indexOf(owner) : stack.findIndex((e) => e.contains(owner));
        if (s.inside && stop < 0) return `the ring is cut at ${at(s)}: the owner is not drawn there (clipped by ${clipper(s.x, s.y)})`;
        for (const e of stack.slice(0, stop < 0 ? stack.length : stop)) {
          const paint = paintAt(e, s.x, s.y);
          if (paint === null) continue;
          const layer = paint === 'layer' || layered(e);
          if (s.paint === 'layer' && (!layer || below(e))) continue;
          if (!s.inside && !(layer && paintedAfter(e))) continue;
          return `the ring is covered at ${at(s)} by ${e === target || owner.contains(e) ? 'the owner\'s descendant ' : ''}${nameOf(e)}`;
        }
      }
      return null;
    } finally {
      style.remove();
    }
  };

  // The box of an absolutely positioned pseudo-element, from its resolved insets and size and the padding box of its
  // containing block (the element itself, or the nearest ancestor that is one); null when it is in flow.
  function pseudoBox(el: Element, cs: CSSStyleDeclaration): FocusBox | null {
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
  }

  if (arg.samples) return { snapshot: null, coverage: coverage(arg.samples) };

  // Every element of the page, with an id kept across the two snapshots of one call (the registry lives in the page).
  for (const el of Array.from(document.body.querySelectorAll('*'))) {
    if (!registry.ids.has(el)) {
      registry.ids.set(el, registry.elements.length);
      registry.elements.push(el);
    }
  }
  // The scroll of the ancestors of an element (the root's is the page's): what a scroll moves its box by.
  const scrolls = new Map<Element, { x: number; y: number }>();
  const scrollOf = (el: Element): { x: number; y: number } => {
    const known = scrolls.get(el);
    if (known) return known;
    const p = el.parentElement;
    const up = p ? scrollOf(p) : { x: 0, y: 0 };
    const own = p ? { x: up.x + p.scrollLeft, y: up.y + p.scrollTop } : up;
    scrolls.set(el, own);
    return own;
  };
  // Its scrollport, per axis: the nearest ancestor that scrolls on that axis (its scroll and its id), else the page (its
  // scroll, id null). The root is the page; so is the body, whose overflow goes to the viewport, unless the root's
  // overflow is not `visible`: then the body scrolls itself (its own scroll, id null: it is not in the layout and does
  // not move when something scrolls).
  type Port = { x: number; y: number; idX: number | null; idY: number | null };
  const ports = new Map<Element, Port>();
  const rootCs = getComputedStyle(document.documentElement);
  const bodyScrolls = rootCs.overflowX !== 'visible' || rootCs.overflowY !== 'visible';
  const portOf = (el: Element): Port => {
    const known = ports.get(el);
    if (known) return known;
    const p = el.parentElement;
    let port: Port = { x: window.scrollX, y: window.scrollY, idX: null, idY: null };
    if (p && p !== document.documentElement && (p !== document.body || bodyScrolls)) {
      const pcs = getComputedStyle(p);
      const scrollsOn = (overflow: string) => overflow !== 'visible' && overflow !== 'clip';
      const up = portOf(p);
      const id = p === document.body ? null : (registry.ids.get(p) ?? null);
      const onX = scrollsOn(pcs.overflowX);
      const onY = scrollsOn(pcs.overflowY);
      port = { x: onX ? p.scrollLeft : up.x, y: onY ? p.scrollTop : up.y, idX: onX ? id : up.idX, idY: onY ? id : up.idY };
    }
    ports.set(el, port);
    return port;
  };
  const layout: FocusLayoutEntry[] = registry.elements.map((el, id) => {
    const rendered = el.isConnected && el.getClientRects().length > 0;
    const position = rendered ? getComputedStyle(el).position : '';
    const parent = el.parentElement ? (registry.ids.get(el.parentElement) ?? -1) : -1;
    return {
      id,
      parent,
      what: rendered || !el.isConnected ? nameOf(el) : `<${el.tagName.toLowerCase()}>`,
      box: rendered ? boxOf(el.getBoundingClientRect()) : null,
      flow: rendered && position !== 'absolute' && position !== 'fixed',
      scroll: rendered ? scrollOf(el) : { x: 0, y: 0 },
      scrollport: rendered ? { x: portOf(el).x, y: portOf(el).y } : { x: 0, y: 0 },
      scrollportId: rendered ? { x: portOf(el).idX, y: portOf(el).idY } : { x: null, y: null },
      sticky: position === 'sticky',
    };
  });

  // A scaled or rotated owner or ancestor draws its CSS px at another size; a mask hides what cannot be read.
  let unmeasurable: string | null = null;
  for (let e: Element | null = owner; e && !unmeasurable; e = e.parentElement) {
    const s = getComputedStyle(e);
    const who = e === owner ? 'the owner' : `its ancestor ${nameOf(e)}`;
    const matrix = /^matrix(3d)?\(([^)]*)\)$/.exec(s.transform);
    const m = matrix ? matrix[2]!.split(',').map(Number) : [];
    const translation = !matrix || (matrix[1] ? m.every((v, i) => [12, 13, 14].includes(i) || v === ([0, 5, 10, 15].includes(i) ? 1 : 0)) : m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1);
    const mask = s.maskImage ?? s.getPropertyValue('-webkit-mask-image');
    if (!translation || s.scale !== 'none' || s.rotate !== 'none') {
      unmeasurable = `${who} is scaled or rotated (transform ${s.transform}, scale ${s.scale}, rotate ${s.rotate}): its CSS px are not drawn at their size`;
    } else if (mask && mask !== 'none') {
      unmeasurable = `${who} has a mask (mask-image ${mask}): what it hides of the ring cannot be measured`;
    }
  }

  const obstacles: { what: string; box: FocusBox }[] = [];
  if (collect) {
    const o = owner.getBoundingClientRect();
    const near = (b: FocusBox): boolean => b.l < o.right + NEAR && b.r > o.left - NEAR && b.t < o.bottom + NEAR && b.b > o.top - NEAR;
    const visible = (el: Element): boolean =>
      typeof el.checkVisibility === 'function'
        ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
        : getComputedStyle(el).visibility === 'visible';
    // The part of a box that its clipping ancestors let through: an overflow that is not visible or `contain: paint`,
    // following the chain of containing blocks (an absolute box is clipped by its containing block and the ancestors
    // on its chain, not by static ones in between), and a `clip-path: inset()` on any ancestor.
    const clip = (from: Element | null, b: FocusBox, position: string): FocusBox | null => {
      let { l, t, r, b: bottom } = b;
      let current = position;
      for (let p = from; p && p !== document.documentElement; p = p.parentElement) {
        const pcs = getComputedStyle(p);
        const cp = clipPathRect(p, pcs);
        if (cp) {
          l = Math.max(l, cp.l);
          t = Math.max(t, cp.t);
          r = Math.min(r, cp.r);
          bottom = Math.min(bottom, cp.b);
        }
        if (!isContainingBlock(current, pcs)) continue;
        current = pcs.position;
        const pr = p.getBoundingClientRect();
        const paint = containsPaint(pcs);
        if (paint || pcs.overflowX !== 'visible') {
          l = Math.max(l, pr.left + px(pcs.borderLeftWidth));
          r = Math.min(r, pr.right - px(pcs.borderRightWidth));
        }
        if (paint || pcs.overflowY !== 'visible') {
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
    const shadowLines = (cs: CSSStyleDeclaration, b: FocusBox): FocusBox[] => {
      const p = { l: b.l + px(cs.borderLeftWidth), t: b.t + px(cs.borderTopWidth), r: b.r - px(cs.borderRightWidth), b: b.b - px(cs.borderBottomWidth) };
      const out: FocusBox[] = [];
      for (const s of shadowsOf(cs)) {
        if (s.blur > 0) continue;
        if (s.inset) {
          out.push(...strips(p, { l: p.l + s.x + s.spread, t: p.t + s.y + s.spread, r: p.r + s.x - s.spread, b: p.b + s.y - s.spread }));
        } else {
          out.push(...strips({ l: b.l + s.x - s.spread, t: b.t + s.y - s.spread, r: b.r + s.x + s.spread, b: b.b + s.y + s.spread }, b));
        }
      }
      return out.filter((s) => s.r > s.l && s.b > s.t);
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
        for (const line of shadowLines(pcs, b)) pieces.push({ what: `the box-shadow line of ${what}`, box: line });
        for (const piece of pieces) {
          const s = shown(piece.box);
          if (s && near(s) && !(ancestor && encloses(s, ownerBox))) found.push({ what: piece.what, box: s });
        }
      }
      return found;
    };

    // Ancestors: their border lines, the lines of their hard box-shadows (a sticky cell's inset column line, a group's
    // contour), the lines their pseudo-elements draw, and the clip edges of those that clip the owner (overflow, `contain: paint`, `clip-path: inset()`).
    const ancestors = new Set<Element>();
    let position = getComputedStyle(owner).position;
    let backdrop: string | null = null;
    const edges = (what: (side: Side) => string, c: FocusBox, x: boolean, y: boolean) => {
      if (x) {
        obstacles.push({ what: what('left'), box: { l: c.l, t: c.t, r: c.l, b: c.b } });
        obstacles.push({ what: what('right'), box: { l: c.r, t: c.t, r: c.r, b: c.b } });
      }
      if (y) {
        obstacles.push({ what: what('top'), box: { l: c.l, t: c.t, r: c.r, b: c.t } });
        obstacles.push({ what: what('bottom'), box: { l: c.l, t: c.b, r: c.r, b: c.b } });
      }
    };
    for (let p = owner.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      ancestors.add(p);
      const pcs = getComputedStyle(p);
      const pr = p.getBoundingClientRect();
      if (backdrop === null && alphaOf(pcs.backgroundColor) > 0) backdrop = pcs.backgroundColor;
      const sticky = pcs.position === 'sticky' ? 'sticky ' : '';
      for (const line of lineBoxes(pcs, boxOf(pr))) {
        if (near(line.box)) obstacles.push({ what: `the ${line.side} border line of the ${sticky}ancestor ${nameOf(p)}`, box: line.box });
      }
      for (const line of shadowLines(pcs, boxOf(pr))) {
        if (near(line) && !encloses(line, ownerBox)) obstacles.push({ what: `the box-shadow line of the ${sticky}ancestor ${nameOf(p)}`, box: line });
      }
      const cp = clipPathRect(p, pcs);
      if (cp) edges((side) => `the ${side} clip edge of the ${sticky}ancestor ${nameOf(p)} (clip-path ${pcs.clipPath})`, cp, true, true);
      if (!isContainingBlock(position, pcs)) continue;
      position = pcs.position;
      const c = {
        l: pr.left + px(pcs.borderLeftWidth),
        t: pr.top + px(pcs.borderTopWidth),
        r: pr.right - px(pcs.borderRightWidth),
        b: pr.bottom - px(pcs.borderBottomWidth),
      };
      if (containsPaint(pcs)) {
        edges((side) => `the ${side} clip edge of the ${sticky}ancestor ${nameOf(p)} (contain ${pcs.contain})`, c, true, true);
      } else {
        const what = (side: Side) => `the ${side} clip edge of the ${sticky}ancestor ${nameOf(p)} (overflow ${pcs.overflowX}/${pcs.overflowY})`;
        edges(what, c, pcs.overflowX !== 'visible', pcs.overflowY !== 'visible');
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
      for (const line of shadowLines(cs, boxOf(r))) {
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
    snapshot: {
      focusVisible: target.matches(':focus-visible'),
      ownerIsTarget: owner === target,
      ownerName: nameOf(owner),
      ownerBox: boxOf(owner.getBoundingClientRect()),
      owner: [part(owner, null), part(owner, '::before'), part(owner, '::after')],
      target: part(target, null),
      targetId: registry.ids.get(target) ?? -1,
      ownerId: registry.ids.get(owner) ?? -1,
      layout,
      obstacles,
      unmeasurable,
    },
    coverage: null,
  };
}

/**
 * How the focus helpers name an element in their messages: its tag, `data-testid`, `role`, `aria-label` and the start
 * of its text (its text nodes separated by spaces); a form control with neither a `data-testid` nor an `aria-label`
 * also by its `name`, else its label, else its position in the viewport. Self-contained (it runs in the browser through `evaluate`); `inspectFocusInPage` names elements the
 * same way.
 */
export function describeElement(el: Element): string {
  const attr = (a: string): string => (el.getAttribute(a) ? ` ${a}="${el.getAttribute(a)}"` : '');
  const textOf = (root: Element): string => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let out = '';
    for (let n = walker.nextNode(); n; n = walker.nextNode()) out += ` ${n.textContent ?? ''}`;
    return out.trim().replace(/\s+/g, ' ');
  };
  const text = textOf(el);
  let which = '';
  if (/^(input|select|textarea)$/i.test(el.tagName) && !el.getAttribute('data-testid') && !el.getAttribute('aria-label')) {
    const label = (el as HTMLInputElement).labels?.[0];
    const labelText = label ? textOf(label) : '';
    const r = el.getBoundingClientRect();
    which = el.getAttribute('name') ? attr('name') : labelText ? ` labelled "${labelText}"` : ` at (${Math.round(r.left)}, ${Math.round(r.top)})`;
  }
  return `<${el.tagName.toLowerCase()}${attr('data-testid')}${attr('role')}${attr('aria-label')}${which}>${text ? ` "${text.length > 24 ? `${text.slice(0, 24)}…` : text}"` : ''}`;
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
 * (a) a visible indicator (an outline or a box-shadow without blur on the owner, its `::before` or `::after`, or the
 *     border of one of its pseudo-elements) that the focus adds: only what is not already drawn without focus, in the
 *     same colour and place, is the ring (a selection drawn by an inset box-shadow, an elevation, a permanent outline
 *     are not). A background or border-colour change alone fails, a blurred box-shadow is a glow and not a line, and
 *     with an explicit owner the target must not draw a ring of its own. The line is continuous (`solid` or `double`,
 *     never `dotted`/`dashed`) and `FOCUS_RING_MIN_WIDTH` (2px) wide on every side (a 1px line, or a box-shadow drawn on
 *     two or three sides only, fails). An owner or ancestor that is scaled, rotated or masked cannot be measured: fails;
 * (b) the ring lies inside the owner's border box (`outline-offset + outline-width <= 0`), unless `allowOutset`
 *     (only a choice control without a label or a Switch: the line starts at most 2px out, then with 2px clearance);
 * (c) no contact: the ring's outer edge keeps at least 1px from every visible thing around it that is not the owner or
 *     inside it: controls, labels and replaced content by their box, other elements by their border lines and by a
 *     background that differs from the one around the owner, text line by line, the border lines of the ancestors
 *     (a sticky column line) and the clip edges of the ancestors that clip the owner (overflow, `contain: paint`,
 *     `clip-path: inset()`); the lines drawn by box-shadows without blur (a `0 0 0 1px` contour, an `inset 1px 0 0`
 *     column line; an elevation is not a line) around the neighbours, and around and inside the ancestors (a group's
 *     contour that the owner fills); what the `::before`/`::after` of the neighbours and the ancestors draw (a background, a border, a box-shadow line), where it
 *     is when absolutely positioned, by the neighbour's box when in flow (in flow inside an ancestor it cannot be measured
 *     and is left out; an ancestor's layer that covers the whole owner is a backdrop);
 * (d) nothing on the page appears, disappears, leaves or enters the flow, or moves in it on focus (a hint shown on
 *     focus, a parent that grows); what is absolutely or fixed positioned takes no room and may change;
 * (e) nothing is drawn over the ring and nothing cuts it: along each side, points of the line are hit-tested
 *     (`document.elementsFromPoint`, pointer events forced on): the owner must be there (else a clip-path, an overflow
 *     or `contain: paint` cuts it), and nothing above it may paint there (a sibling, a sticky column, an overlay, a
 *     positioned child). An outline or a pseudo-element ring is only covered by what is painted as a layer (positioned,
 *     with opacity, a transform, a filter, a blend, an isolation, a clip-path, a mask or paint containment); a box-shadow
 *     ring by anything that paints over the owner's background. A layer of the owner on a negative z-index is below an
 *     outline, with all it holds. Outside the box (`allowOutset`) the owner is not hit:
 *     a layer covers the ring there unless a z-index on its side is negative, or the owner's side is a layer that comes
 *     later in the document. A layer of an ancestor that encloses the whole owner is a backdrop (a tint), not a cover;
 *     an in-flow pseudo-element is not measured;
 * Sizes are compared with `FOCUS_RING_TOLERANCE` (0.5px). Motion is frozen while measuring; positions are physical,
 * so in RTL the clearance is measured on the mirrored side. A pseudo-element ring is measured when it is absolutely
 * positioned on a positioned owner (a region ring on a non-scrolling wrapper). Something that lies within the ring's
 * outer edge (an icon, a suffix, a stepper, a description drawn over the owner) is measured from the inner edge of the
 * line, and an overlap is reported by how far it reaches into the line. Positions are compared net of the scroll of
 * the page and of the scroll containers (a Field that scrolls itself into view on focus moves nothing). An owner
 * without a box (`display: contents`) and an owner wholly outside the viewport fail with their own message. The
 * target is left focused.
 *
 * Known limits (false greens, tracked in #1027; a pass does not rule them out):
 * - the outline of a neighbour or of an ancestor is not an obstacle (only borders, box-shadow lines, backgrounds,
 *   pseudo-elements and text are);
 * - with an explicit `owner`, a ring drawn by the target's own `::before`/`::after` is not seen (only the target
 *   element's outline and box-shadow are compared);
 * - text that moves on focus without any element box changing (a text node reflowing inside an unchanged box) is not
 *   a layout shift for the helper;
 * - a sticky element that jumps on focus in the same direction as the scroll of its scrollport (its nearest scrolling
 *   ancestor, or the page), by less than that scroll, passes: it cannot be told from one that stuck part of the way.
 *   The window is relative to the scrollport: net of the scroll of all its ancestors, the sticky element may move by
 *   how far the scrollport itself moved plus between 0 and the scroll of the scrollport (a scroller in a fixed panel, or
 *   in a stuck sticky scroller, does not follow the page's scroll, so that scroll exempts nothing);
 * - the scrollport is found by climbing `parentElement`, not the chain of containing blocks: an absolutely positioned
 *   ancestor that escapes a scroller (its containing block is outside it) is still taken to scroll with it;
 * - what is inside the owner (its text, an icon) is never an obstacle: an icon in a button without padding, covered
 *   by a line drawn 2px inside the edge, passes.
 */
export async function expectFocusRingInside(target: Locator, { owner, allowOutset }: FocusRingInsideOptions = {}): Promise<void> {
  if (allowOutset !== undefined && !(allowOutset > 0 && allowOutset <= FOCUS_RING_MAX_OUTSET)) {
    throw new Error(`expectFocusRingInside: allowOutset must be more than 0 and at most ${FOCUS_RING_MAX_OUTSET}px, got ${allowOutset}`);
  }
  const page = target.page();
  const ownerLocator = owner ?? target;
  const restore = await freezeMotion(page);
  const targetHandle = await target.elementHandle();
  const registry = await page.evaluateHandle(() => ({ elements: [] as Element[], ids: new Map<Element, number>() }));
  try {
    await target.scrollIntoViewIfNeeded();
    await unfocus(page);
    const before = await ownerLocator.evaluate(inspectFocusInPage, { target: targetHandle, registry, obstacles: false, samples: null });
    await focusAsKeyboardUser(target, 'expectFocusRingInside');
    const after = await ownerLocator.evaluate(inspectFocusInPage, { target: targetHandle, registry, obstacles: true, samples: null });
    const error = analyseFocusRing(before.snapshot!, after.snapshot!, { allowOutset });
    if (error) throw new Error(`expectFocusRingInside: ${error}`);
    const samples = focusRingSamples(before.snapshot!, after.snapshot!);
    const { coverage } = await ownerLocator.evaluate(inspectFocusInPage, { target: targetHandle, registry, obstacles: false, samples });
    if (coverage) throw new Error(`expectFocusRingInside: ${coverage}`);
  } finally {
    await registry.dispose();
    await targetHandle.dispose();
    await restore();
  }
}
