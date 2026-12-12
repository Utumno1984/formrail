import type { Locator } from '@playwright/test';
import { contrastRatio } from './colour';
import { describeElement, focusAsKeyboardUser, freezeMotion, unfocus } from './geometry';

// Pixel check of a keyboard focus indicator (#864, design principle 6): WCAG 1.4.11 asks the indicator to differ from
// the unfocused state with a contrast of at least 3:1. The check compares two screenshots of the indicator owner's
// area, unfocused and focused: the pixels that change are the indicator, and they are measured, not the CSS that
// draws them (a ring covered by a sticky neighbour, painted over or clipped shows up here even when its computed
// style is right).
//
// It runs only in the `visual` CI job (pinned Docker image, deterministic rendering): specs that call it live in
// `e2e/visual/`. The geometry of the ring (inside the box, no contact, no shift) is `expectFocusRingInside`.

/** Minimum contrast between the focused and the unfocused colour of every pixel of the indicator (WCAG 1.4.11). */
export const FOCUS_CONTRAST_MIN = 3;

/**
 * Area photographed around the owner's border box, in CSS px: the ring the standard allows outside the box (offset +2px,
 * 2px line). A change further out is not part of the indicator. A wider ring (a checkbox in a table cell) names its `pad`.
 */
export const FOCUS_CONTRAST_PAD = 4;

/**
 * Steps of 255 a channel of a pixel may move by itself when the browser paints an area again (measured: one step of blue,
 * on two pixels of the corner of a box, after a neighbour had the focus): nobody sees it, it is no change.
 */
export const REPAINT_NOISE = 1;

/**
 * How far inside the owner's border box the contrasting pixels may start, in CSS px: the deepest ring of the standard
 * (offset -4px, 2px line) has its outer edge 2px inside the box, a thickened 1px border 1px inside; 4px covers both
 * with room. Plus one pixel for the pixel grid (a box edge at a fractional coordinate).
 */
export const MAX_RING_INSET = 4;

/**
 * How far, in pixels, a changed pixel below 3:1 may lie from a pixel at 3:1 or more and still count as the
 * anti-aliased edge of the line: 2, because along a rounded corner a 2px line is partly covered across its whole width
 * (measured on the fixtures: arc pixels at 1.03:1 two pixels from the nearest full one).
 */
export const ANTI_ALIAS_REACH = 2;

/** A box in image pixels: `right` and `bottom` are exclusive. */
export interface PixelBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface FocusPixelInput {
  width: number;
  height: number;
  /** RGBA bytes, row by row, `width * height * 4` long. */
  unfocused: ArrayLike<number>;
  focused: ArrayLike<number>;
  /** The owner's border box in image pixels (may be fractional). */
  owner: PixelBox;
  /** Corner radii of the owner in px (top-left, top-right, bottom-right, bottom-left). */
  radii: readonly [number, number, number, number];
  /** How the messages name the owner (`<button data-testid="save"> "Save"`); coordinates are always relative to it. */
  ownerName?: string;
}

export interface FocusPixelResult {
  /** Pixels whose colour changes on focus. */
  changed: number;
  /** Changed pixels whose focused/unfocused pair reaches 3:1. */
  contrasting: number;
  /** Least number of contrasting pixels: a 1px line along the ring, corner arcs excluded. */
  required: number;
  /** Highest ratio among the changed pixels (1 when nothing changes). */
  strongest: number;
  error: string | null;
}

/**
 * Pure analysis of the two captures. Fails, in this order, when:
 * - no pixel changes, or none changes with a contrast of at least 3:1 (a background-only highlight, a faint ring);
 * - the contrasting pixels do not go around the owner (their bounding box leaves more than `MAX_RING_INSET` px of
 *   the owner's box uncovered on a side: an underline, an icon that changes colour);
 * - fewer pixels than the ring's perimeter x 1px reach 3:1. The perimeter is that of the contrasting area's bounding
 *   box, as a 1px frame, minus twice each corner radius of the owner: the arcs are anti-aliased and do not count;
 * - a side of the ring is open: along the straight part of each side of that bounding box (its corners, i.e. the
 *   owner's radius plus `ANTI_ALIAS_REACH`, left out), every row (left, right) or column (top, bottom) needs a pixel at
 *   3:1 within `MAX_RING_INSET + 1` px of that edge. A 2px line on two or three sides, or a ring whose sides are
 *   painted over, has enough pixels for the perimeter but leaves a side open. (A 1px line is the geometry helper's
 *   to catch: here a 1px border that thickens to 2px also changes a single 1px line.);
 * - a changed pixel below 3:1 is not the anti-aliased edge of the line, i.e. no pixel at 3:1 or more lies within
 *   `ANTI_ALIAS_REACH` pixels of it (in both directions): every pixel that changes is the indicator, and each pair must
 *   reach 3:1 (a background highlight under the ring fails here).
 * Coordinates in the messages are in px from the top-left corner of the owner's border box; `ownerName` names it.
 */
export function analyseFocusPixels(input: FocusPixelInput): FocusPixelResult {
  const { width, height, unfocused, focused, owner, radii, ownerName } = input;
  /** A pixel, in px from the owner's top-left corner. */
  const at = (x: number, y: number) => `(${Math.round(x - owner.left)}, ${Math.round(y - owner.top)})`;
  const n = width * height;
  if (unfocused.length !== n * 4 || focused.length !== n * 4) {
    throw new Error(`analyseFocusPixels: expected ${n * 4} bytes per capture, got ${unfocused.length} and ${focused.length}`);
  }
  // 0: unchanged, 1: changed below 3:1, 2: changed at 3:1 or more.
  const kind = new Uint8Array(n);
  const ratio = new Float64Array(n);
  let changed = 0;
  let contrasting = 0;
  let strongest = 1;
  let strongestAt = -1;
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    if ([0, 1, 2].every((c) => Math.abs(unfocused[o + c]! - focused[o + c]!) <= REPAINT_NOISE)) continue;
    changed += 1;
    const r = contrastRatio([unfocused[o]!, unfocused[o + 1]!, unfocused[o + 2]!], [focused[o]!, focused[o + 1]!, focused[o + 2]!]);
    ratio[i] = r;
    if (r > strongest) {
      strongest = r;
      strongestAt = i;
    }
    if (r < FOCUS_CONTRAST_MIN) {
      kind[i] = 1;
      continue;
    }
    kind[i] = 2;
    contrasting += 1;
    const x = i % width;
    const y = (i - x) / width;
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  const named = ownerName ? ` (owner ${ownerName})` : '';
  const result = (error: string | null, required = 0): FocusPixelResult => ({
    changed,
    contrasting,
    required,
    strongest,
    error: error === null ? null : `${error}${named}`,
  });
  const pixelAt = (i: number) => at(i % width, Math.floor(i / width));
  const span = `the pixels at ${FOCUS_CONTRAST_MIN}:1 span ${at(left, top)} to ${at(right, bottom)}`;
  if (changed === 0) return result('nothing changes in the owner area when it gets the focus');
  if (contrasting === 0) {
    return result(
      `no pixel changes with a contrast of at least ${FOCUS_CONTRAST_MIN}:1 (${changed} pixels change, the strongest by ${strongest.toFixed(2)}:1)${strongestAt >= 0 ? `, at ${pixelAt(strongestAt)} from the owner's top-left corner` : ''}`,
    );
  }

  // The contrasting pixels go around the owner: on each side they reach within MAX_RING_INSET px of its edge.
  const reach = MAX_RING_INSET + 1;
  const gaps: string[] = [];
  if (left > owner.left + reach) gaps.push(`left ${(left - owner.left).toFixed(1)}px`);
  if (top > owner.top + reach) gaps.push(`top ${(top - owner.top).toFixed(1)}px`);
  if (right + 1 < owner.right - reach) gaps.push(`right ${(owner.right - right - 1).toFixed(1)}px`);
  if (bottom + 1 < owner.bottom - reach) gaps.push(`bottom ${(owner.bottom - bottom - 1).toFixed(1)}px`);
  if (gaps.length > 0) {
    return result(
      `the pixels that change at ${FOCUS_CONTRAST_MIN}:1 do not go around the owner: they stop short of its edge (${gaps.join(', ')}; at most ${MAX_RING_INSET}px); ${span}, from the owner's top-left corner`,
    );
  }

  const boxWidth = right - left + 1;
  const boxHeight = bottom - top + 1;
  const corners = radii.reduce((sum, r) => sum + Math.min(Math.max(r, 0), boxWidth / 2, boxHeight / 2), 0);
  const required = Math.max(0, Math.floor(2 * (boxWidth + boxHeight) - 4 - 2 * corners));
  if (contrasting < required) {
    return result(
      `only ${contrasting} pixels change with a contrast of at least ${FOCUS_CONTRAST_MIN}:1, fewer than the ring's perimeter x 1px (${required}, corner arcs excluded); ${span}, from the owner's top-left corner`,
      required,
    );
  }

  // Every side carries the line along its straight part: a row (left, right) or a column (top, bottom) of the
  // contrasting area's bounding box with no 3:1 pixel within `reach` px of that edge is open. The corners (the owner's
  // radius, clamped as above, plus ANTI_ALIAS_REACH) are left out.
  const clampRadius = (r: number) => Math.min(Math.max(r, 0), boxWidth / 2, boxHeight / 2);
  const [rtl, rtr, rbr, rbl] = radii.map(clampRadius) as [number, number, number, number];
  const hit = (x0: number, x1: number, y0: number, y1: number): boolean => {
    for (let y = Math.max(y0, 0); y <= Math.min(y1, height - 1); y++) {
      for (let x = Math.max(x0, 0); x <= Math.min(x1, width - 1); x++) if (kind[y * width + x] === 2) return true;
    }
    return false;
  };
  const sides: [string, number, number, (k: number) => boolean, (k: number) => string][] = [
    // [side, first, last, covered(k), where(k)] with k the row (left, right) or the column (top, bottom).
    ['left', Math.ceil(top + rtl + ANTI_ALIAS_REACH), Math.floor(bottom + 1 - rbl - ANTI_ALIAS_REACH) - 1, (y) => hit(left, left + reach, y, y), (y) => at(left, y)],
    ['right', Math.ceil(top + rtr + ANTI_ALIAS_REACH), Math.floor(bottom + 1 - rbr - ANTI_ALIAS_REACH) - 1, (y) => hit(right - reach, right, y, y), (y) => at(right, y)],
    ['top', Math.ceil(left + rtl + ANTI_ALIAS_REACH), Math.floor(right + 1 - rtr - ANTI_ALIAS_REACH) - 1, (x) => hit(x, x, top, top + reach), (x) => at(x, top)],
    ['bottom', Math.ceil(left + rbl + ANTI_ALIAS_REACH), Math.floor(right + 1 - rbr - ANTI_ALIAS_REACH) - 1, (x) => hit(x, x, bottom - reach, bottom), (x) => at(x, bottom)],
  ];
  const open: string[] = [];
  for (const [side, first, last, covered, where] of sides) {
    let missing = 0;
    let firstGap = -1;
    for (let k = first; k <= last; k++) {
      if (covered(k)) continue;
      missing += 1;
      if (firstGap < 0) firstGap = k;
    }
    if (missing > 0) open.push(`${side}: ${missing} of ${last - first + 1}px with none, the first at ${where(firstGap)}`);
  }
  if (open.length > 0) {
    return result(
      `the pixels that change at ${FOCUS_CONTRAST_MIN}:1 leave a side of the ring open, with no 3:1 pixel within ${reach}px of its edge (${open.join('; ')}): the line must run along every side; ${span}, from the owner's top-left corner`,
      required,
    );
  }

  // Every changed pixel below 3:1 must be the anti-aliased edge of the line: a contrasting pixel lies close by.
  let stray = 0;
  let weakest = Infinity;
  let weakestAt = '';
  for (let i = 0; i < n; i++) {
    if (kind[i] !== 1) continue;
    const x = i % width;
    const y = (i - x) / width;
    let edge = false;
    for (let dy = -ANTI_ALIAS_REACH; dy <= ANTI_ALIAS_REACH && !edge; dy++) {
      for (let dx = -ANTI_ALIAS_REACH; dx <= ANTI_ALIAS_REACH && !edge; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        if (kind[ny * width + nx] === 2) edge = true;
      }
    }
    if (edge) continue;
    stray += 1;
    if (ratio[i]! < weakest) {
      weakest = ratio[i]!;
      weakestAt = at(x, y);
    }
  }
  if (stray > 0) {
    return result(
      `${stray} changed pixels have a contrast below ${FOCUS_CONTRAST_MIN}:1 and are not the anti-aliased edge of the line (the weakest, ${weakest.toFixed(2)}:1, at ${weakestAt}): every pixel that changes on focus is the indicator; coordinates from the owner's top-left corner`,
      required,
    );
  }

  return result(null, required);
}

/** Parses a computed corner radius ("8px", "8px 4px", "50%") into px, clamped to half the smaller side of the box. */
export function radiusPx(value: string, width: number, height: number): number {
  const first = value.trim().split(/\s+/)[0] ?? '0';
  const n = parseFloat(first);
  if (Number.isNaN(n)) return 0;
  const px = first.endsWith('%') ? (n / 100) * Math.min(width, height) : n;
  return Math.min(Math.max(px, 0), width / 2, height / 2);
}

/**
 * The focus lines of a control that is disabled but stays focusable (#876): by the scoped rule of design principle 6 the
 * line is the colour of its content, `--color-rop-disabled-content`, below 3:1 by design (WCAG 1.4.11 exempts an inactive
 * control). Listed by name, so the 3:1 check is never lowered for any other line; the name is passed as `inactive`.
 */
export const INACTIVE_FOCUS_LINES = ['Button, aria-disabled with a reason'] as const;

export interface FocusContrastOptions {
  /** The element that draws the indicator (default: the target). Never discovered: pass it explicitly. */
  owner?: Locator;
  /** How far outside the owner's box its ring reaches, in CSS px (default `FOCUS_CONTRAST_PAD`). */
  pad?: number;
  /**
   * An exempt line of `INACTIVE_FOCUS_LINES`, by name: no 3:1 check, the line must still change at least half the
   * perimeter of the owner's box in pixels (a line, not a speck). Its colour is checked by the caller.
   */
  inactive?: (typeof INACTIVE_FOCUS_LINES)[number];
}

export interface InactiveLineInput {
  width: number;
  height: number;
  unfocused: ArrayLike<number>;
  focused: ArrayLike<number>;
  /** The owner's border box in image pixels (may be fractional). */
  owner: PixelBox;
  ownerName?: string;
}

/**
 * Pure check of an exempt line (no 3:1 threshold): enough pixels change (at least half the perimeter of the owner's
 * box, `width + height`) AND the line runs along every side: within `MAX_RING_INSET + 1` px of each edge of the owner,
 * on the straight part of the side (the corners, `MAX_RING_INSET + ANTI_ALIAS_REACH` px at each end, left out), every row
 * (left, right) or column (top, bottom) has a changed pixel. A count alone passes a line on one side only.
 */
export function analyseInactiveLine({ width, height, unfocused, focused, owner }: InactiveLineInput): { changed: number; error: string | null } {
  const n = width * height;
  if (unfocused.length !== n * 4 || focused.length !== n * 4) {
    throw new Error(`analyseInactiveLine: expected ${n * 4} bytes per capture, got ${unfocused.length} and ${focused.length}`);
  }
  const moved = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const o = (y * width + x) * 4;
    return focused[o] !== unfocused[o] || focused[o + 1] !== unfocused[o + 1] || focused[o + 2] !== unfocused[o + 2];
  };
  let changed = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (moved(x, y)) changed += 1;
  const w = owner.right - owner.left;
  const h = owner.bottom - owner.top;
  const least = Math.round(w + h);
  if (changed < least) {
    return { changed, error: `${changed} pixels change on focus, fewer than half the perimeter of the box (${least}): no visible line` };
  }
  const reach = MAX_RING_INSET + 1;
  const skip = MAX_RING_INSET + ANTI_ALIAS_REACH;
  const any = (x0: number, x1: number, y0: number, y1: number): boolean => {
    for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) if (moved(x, y)) return true;
    return false;
  };
  const open: string[] = [];
  const side = (name: string, from: number, to: number, covered: (k: number) => boolean) => {
    let missing = 0;
    for (let k = Math.ceil(from); k <= Math.floor(to); k++) if (!covered(k)) missing += 1;
    if (missing > 0) open.push(`${name}: ${missing} px of the side with no changed pixel`);
  };
  side('left', owner.top + skip, owner.bottom - skip - 1, (y) => any(owner.left - reach, owner.left + reach, y, y));
  side('right', owner.top + skip, owner.bottom - skip - 1, (y) => any(owner.right - reach - 1, owner.right + reach, y, y));
  side('top', owner.left + skip, owner.right - skip - 1, (x) => any(x, x, owner.top - reach, owner.top + reach));
  side('bottom', owner.left + skip, owner.right - skip - 1, (x) => any(x, x, owner.bottom - reach - 1, owner.bottom + reach));
  if (open.length > 0) return { changed, error: `the line leaves a side open (${open.join('; ')}): it must run along every side` };
  return { changed, error: null };
}

/**
 * Focuses `target` as a keyboard user and checks, on two screenshots of the indicator owner's area (unfocused, then
 * focused), that the change is a real indicator for WCAG 1.4.11: see `analyseFocusPixels` for the rules. Motion is
 * frozen while capturing, the caret is hidden. The target is left focused.
 */
export async function expectFocusContrastChange(target: Locator, { owner, pad = FOCUS_CONTRAST_PAD, inactive }: FocusContrastOptions = {}): Promise<void> {
  if (inactive !== undefined && !INACTIVE_FOCUS_LINES.includes(inactive)) {
    throw new Error(`expectFocusContrastChange: "${String(inactive)}" is not an exempt line of INACTIVE_FOCUS_LINES`);
  }
  const page = target.page();
  const ownerLocator = owner ?? target;
  const restore = await freezeMotion(page);
  try {
    await target.scrollIntoViewIfNeeded();
    await unfocus(page);
    const box = await ownerLocator.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        radii: [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius],
        viewport: { width: window.innerWidth, height: window.innerHeight },
      };
    });
    const x = Math.max(0, Math.floor(box.left - pad));
    const y = Math.max(0, Math.floor(box.top - pad));
    const clip = {
      x,
      y,
      width: Math.min(box.viewport.width, Math.ceil(box.right + pad)) - x,
      height: Math.min(box.viewport.height, Math.ceil(box.bottom + pad)) - y,
    };
    const shot = () => page.screenshot({ clip, animations: 'disabled', caret: 'hide', scale: 'css' });
    const unfocusedPng = await shot();
    await focusAsKeyboardUser(target, 'expectFocusContrastChange');
    const focusedPng = await shot();
    const [unfocused, focused] = await Promise.all([decodePng(target, unfocusedPng), decodePng(target, focusedPng)]);
    if (unfocused.width !== focused.width || unfocused.height !== focused.height) {
      throw new Error(`expectFocusContrastChange: the two captures differ in size (${unfocused.width}x${unfocused.height}, ${focused.width}x${focused.height})`);
    }
    const ownerName = await ownerLocator.evaluate(describeElement);
    const w = box.right - box.left;
    const h = box.bottom - box.top;
    if (inactive) {
      const found = analyseInactiveLine({
        width: focused.width,
        height: focused.height,
        unfocused: unfocused.data,
        focused: focused.data,
        owner: { left: box.left - x, top: box.top - y, right: box.right - x, bottom: box.bottom - y },
        ownerName,
      });
      if (found.error) throw new Error(`expectFocusContrastChange: ${inactive} (${ownerName}): ${found.error}`);
      return;
    }
    const result = analyseFocusPixels({
      width: focused.width,
      height: focused.height,
      unfocused: unfocused.data,
      focused: focused.data,
      owner: { left: box.left - x, top: box.top - y, right: box.right - x, bottom: box.bottom - y },
      radii: box.radii.map((r) => radiusPx(r, w, h)) as [number, number, number, number],
      ownerName,
    });
    if (result.error) throw new Error(`expectFocusContrastChange: ${result.error}`);
  } finally {
    await restore();
  }
}

/** Decodes a PNG into RGBA bytes in the page (a canvas, no colour conversion): no image dependency in the tests. */
export async function decodePng(target: Locator, png: Buffer): Promise<{ width: number; height: number; data: Uint8Array }> {
  const decoded = await target.page().evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    });
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { colorSpace: 'srgb' })!;
    ctx.drawImage(bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let binary = '';
    for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
    return { width: bitmap.width, height: bitmap.height, base64: btoa(binary) };
  }, png.toString('base64'));
  return { width: decoded.width, height: decoded.height, data: new Uint8Array(Buffer.from(decoded.base64, 'base64')) };
}
