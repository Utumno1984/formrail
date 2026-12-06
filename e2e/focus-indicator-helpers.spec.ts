import { expect, test, type Page } from '@playwright/test';
import { analyseFocusPixels, radiusPx } from './helpers/focus-contrast';
import {
  analyseFocusRing,
  boxGap,
  expectFocusRingInside,
  FOCUS_RING_TOLERANCE,
  type FocusBox,
  type FocusRingPart,
  type FocusSnapshot,
} from './helpers/geometry';
import { gotoStory } from './helpers/story';

// Self-tests of the focus indicator helpers (#864): every fixture of `Internal/GeometryFixtures` passes or fails as
// declared, with the message that names the problem. The pixel check (`expectFocusContrastChange`) runs on the same
// fixtures in the `visual` job (e2e/visual/focus-contrast.spec.ts); its pure analysis is tested here.

const target = (page: Page) => page.getByTestId('target');
const story = (name: string) => `internal-geometryfixtures--${name}`;

test.describe('expectFocusRingInside: fixtures', () => {
  test('passes: a -2px ring with room around the control', async ({ page }) => {
    await gotoStory(page, story('focus-inside-healthy'));
    await expectFocusRingInside(target(page));
    await expect(target(page)).toBeFocused();
  });

  test('fails: a +2px ring lies outside the box', async ({ page }) => {
    await gotoStory(page, story('focus-inside-outset-touching'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(
      /the ring lies 4\.0px outside the border box of the owner <button data-testid="target"> "Focus me" \(outline-offset \+ outline-width must be <= 0/,
    );
  });

  test('fails: a +2px ring touching a neighbour, even with allowOutset', async ({ page }) => {
    await gotoStory(page, story('focus-inside-outset-touching'));
    await expect(expectFocusRingInside(target(page), { allowOutset: 2 })).rejects.toThrow(
      /ring 0\.0px from <button> "Neighbour" \(on its right\); it needs at least 2px/,
    );
  });

  test('fails: a -2px ring with a neighbour touching the box', async ({ page }) => {
    await gotoStory(page, story('focus-inside-touching-neighbour'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/ring 0\.0px from <button> "Neighbour" \(on its right\); it needs at least 1px/);
  });

  test('fails: a -2px ring touching the words of a plain label', async ({ page }) => {
    await gotoStory(page, story('focus-inside-touching-text'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/ring -?0\.\dpx from the text "Quantity" \(on its left\)|ring overlaps the text "Quantity"/);
  });

  test('fails in RTL: the neighbour on the left is measured on the mirrored side', async ({ page }) => {
    await gotoStory(page, story('focus-inside-touching-neighbour-rtl'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/ring 0\.0px from <button> "Neighbour" \(on its left\)/);
  });

  test('passes: an unlabelled choice control with allowOutset: 2 and 2px of room', async ({ page }) => {
    await gotoStory(page, story('focus-inside-choice-healthy'));
    await expectFocusRingInside(target(page), { allowOutset: 2 });
  });

  test('fails: the same control without allowOutset', async ({ page }) => {
    await gotoStory(page, story('focus-inside-choice-healthy'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/the ring lies 4\.0px outside the border box/);
  });

  test('fails: an outset ring 1px from a neighbour needs 2px', async ({ page }) => {
    await gotoStory(page, story('focus-inside-choice-tight'));
    await expect(expectFocusRingInside(target(page), { allowOutset: 2 })).rejects.toThrow(/ring 1\.0px from <button> "Neighbour" \(on its right\); it needs at least 2px/);
  });

  test('fails: allowOutset smaller than the ring', async ({ page }) => {
    await gotoStory(page, story('focus-inside-choice-healthy'));
    await expect(expectFocusRingInside(target(page), { allowOutset: 1 })).rejects.toThrow(/the ring lies 4\.0px outside .*, more than allowOutset 1px plus its 2px line/);
  });

  for (const allowOutset of [0, 3, -1]) {
    test(`refuses allowOutset ${allowOutset} (more than 0, at most 2)`, async ({ page }) => {
      await gotoStory(page, story('focus-inside-choice-healthy'));
      await expect(expectFocusRingInside(target(page), { allowOutset })).rejects.toThrow(
        new RegExp(`allowOutset must be more than 0 and at most 2px, got ${allowOutset}`),
      );
    });
  }

  test('passes: a cell ring with the inner control ring suppressed, with owner: cell', async ({ page }) => {
    await gotoStory(page, story('focus-inside-cell-owner'));
    await expectFocusRingInside(target(page), { owner: page.getByTestId('cell') });
  });

  test('fails: the same control without an owner (owner discovery is explicit)', async ({ page }) => {
    await gotoStory(page, story('focus-inside-cell-owner'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(
      /the owner <button data-testid="target"> "Sort" draws no focus indicator \(no visible outline or box-shadow .*pass the element that draws the ring as `owner`/,
    );
  });

  test('fails: a cell ring while the inner control keeps its own ring', async ({ page }) => {
    await gotoStory(page, story('focus-inside-cell-double-ring'));
    await expect(expectFocusRingInside(target(page), { owner: page.getByTestId('cell') })).rejects.toThrow(
      /the target draws its own focus indicator as well as the owner <td data-testid="cell"> "Sort"/,
    );
  });

  test('passes: a region ring drawn by the ::after of a non-scrolling wrapper', async ({ page }) => {
    await gotoStory(page, story('focus-inside-region-after'));
    await expectFocusRingInside(target(page), { owner: page.getByTestId('wrapper') });
  });

  test('fails: the region without its owner (the scroller has outline: none)', async ({ page }) => {
    await gotoStory(page, story('focus-inside-region-after'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/draws no focus indicator/);
  });

  test('measures the ::after ring where it is: on the wrapper\'s padding box', async ({ page }) => {
    await gotoStory(page, story('focus-inside-region-after'));
    // Moving the pseudo-element 3px out of the wrapper must be reported as outside the box: the box is really read.
    // (`!important`: the fixture's own style element comes later in the document.)
    await page.addStyleTag({ content: '.fi-region:has(> .fi-scroller:focus-visible)::after { inset: -3px 0 0 0 !important; }' });
    await expect(expectFocusRingInside(target(page), { owner: page.getByTestId('wrapper') })).rejects.toThrow(
      /the ring lies 2\.0px outside the border box of the owner <div data-testid="wrapper">/,
    );
  });

  test('fails: a ::after rule without content draws nothing', async ({ page }) => {
    await gotoStory(page, story('focus-inside-region-after-without-content'));
    await expect(expectFocusRingInside(target(page), { owner: page.getByTestId('wrapper') })).rejects.toThrow(
      /the owner <div data-testid="wrapper"> .* draws no focus indicator/,
    );
  });

  test('fails: a ::after ring that cannot be measured is named, never guessed', async ({ page }) => {
    await gotoStory(page, story('focus-inside-region-after'));
    await page.addStyleTag({ content: '.fi-region { position: static !important; }' });
    await expect(expectFocusRingInside(target(page), { owner: page.getByTestId('wrapper') })).rejects.toThrow(
      /cannot measure the ring drawn by the ::after of the owner .*: it is absolutely positioned but the owner \(position: static\) is not its containing block/,
    );
  });

  test('fails: a ring 0px from a sticky column line', async ({ page }) => {
    await gotoStory(page, story('focus-inside-sticky-line'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(
      /ring 0\.0px from the left border line of the sticky ancestor <td> "Del" \(on its left\); it needs at least 1px/,
    );
  });

  test('fails: a background-only highlight is not a ring', async ({ page }) => {
    await gotoStory(page, story('focus-inside-background-only'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(
      /the owner <div data-testid="target" role="menuitem"> "Duplicate" draws no focus indicator: only its background or border colour changes on focus/,
    );
  });

  test('fails: a permanent shadow is not an indicator', async ({ page }) => {
    await gotoStory(page, story('focus-ring-permanent-shadow'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/its outline\/box-shadow is the same with and without focus/);
  });

  test('passes: an owner with overflow: hidden does not clip its own -2px ring', async ({ page }) => {
    await gotoStory(page, story('focus-inside-owner-overflow-hidden'));
    await expectFocusRingInside(target(page));
  });

  test('fails: a ring 0px from the clip edge of an ancestor', async ({ page }) => {
    await gotoStory(page, story('focus-inside-clip-edge'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/ring 0\.0px from the (left|top|right|bottom) clip edge of the ancestor <div> "Focus me" \(overflow hidden\/hidden\)/);
  });

  test('fails: focusing moves a neighbour', async ({ page }) => {
    await gotoStory(page, story('focus-inside-shift'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/focusing moved <button data-testid="target"> "Focus me" by 16\.0px/);
  });

  test('passes: a ring that fades in is read at its final value (motion frozen), and the freeze is removed after', async ({ page }) => {
    await gotoStory(page, story('focus-inside-transition'));
    const styles = () => page.evaluate(() => document.querySelectorAll('style').length);
    const before = await styles();
    await expectFocusRingInside(target(page));
    expect(await styles()).toBe(before);
  });

  test('fails: a target that cannot take the keyboard focus', async ({ page }) => {
    await gotoStory(page, story('focus-inside-cell-owner'));
    await expect(expectFocusRingInside(page.getByTestId('cell'))).rejects.toThrow(/expectFocusRingInside: the target is not :focus-visible after a keyboard focus/);
  });

  test('focuses as a keyboard user even right after a mouse click', async ({ page }) => {
    await gotoStory(page, story('focus-inside-healthy'));
    await page.getByRole('button', { name: 'Before' }).click();
    await expectFocusRingInside(target(page));
  });

  test('reads the unfocused state with the focus elsewhere, even if the target had it', async ({ page }) => {
    await gotoStory(page, story('focus-inside-healthy'));
    await target(page).focus();
    await expectFocusRingInside(target(page));
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Pure verdicts: the boundaries, without a browser.

const box = (l: number, t: number, r: number, b: number): FocusBox => ({ l, t, r, b });
const part = (over: Partial<FocusRingPart> = {}): FocusRingPart => ({
  part: 'element',
  present: true,
  ringSignature: 'none',
  paintSignature: 'white',
  outline: null,
  outerShadow: null,
  innerShadow: false,
  border: false,
  box: box(100, 100, 200, 140),
  boxError: null,
  ...over,
});
const pseudo = (which: '::before' | '::after', over: Partial<FocusRingPart> = {}) =>
  part({ part: which, present: false, ringSignature: `${which} none`, box: null, ...over });
const snapshot = (over: Partial<FocusSnapshot> = {}): FocusSnapshot => ({
  focusVisible: true,
  ownerIsTarget: true,
  ownerName: '<button>',
  ownerBox: box(100, 100, 200, 140),
  owner: [part(), pseudo('::before'), pseudo('::after')],
  target: part(),
  boxes: [],
  obstacles: [],
  ...over,
});
const ring = (offset: number, width = 2) => part({ ringSignature: `ring ${offset}`, outline: { width, offset } });
const focusedWith = (owner0: FocusRingPart, over: Partial<FocusSnapshot> = {}) =>
  snapshot({ owner: [owner0, pseudo('::before'), pseudo('::after')], ...over });

test.describe('analyseFocusRing (pure)', () => {
  test('boxGap: apart, touching, overlapping', () => {
    expect(boxGap(box(0, 0, 10, 10), box(12, 0, 20, 10))).toBe(2);
    expect(boxGap(box(0, 0, 10, 10), box(10, 0, 20, 10))).toBe(0);
    expect(boxGap(box(0, 0, 10, 10), box(8, 0, 20, 10))).toBe(-2);
    expect(boxGap(box(12, 0, 20, 10), box(0, 0, 10, 10))).toBe(2);
    expect(boxGap(box(0, 12, 10, 20), box(0, 0, 10, 10))).toBe(2);
    expect(boxGap(box(0, 0, 10, 10), box(0, 13, 10, 20))).toBe(3);
  });

  test('a ring that reaches exactly the box edge passes; 0.5px out still passes, 0.6px fails', () => {
    expect(analyseFocusRing(snapshot(), focusedWith(ring(-2)))).toBeNull();
    expect(analyseFocusRing(snapshot(), focusedWith(ring(-1.5)))).toBeNull();
    expect(analyseFocusRing(snapshot(), focusedWith(ring(-1.4)))).toMatch(/lies 0\.6px outside/);
  });

  test('each side of the box counts for "outside"', () => {
    const base = snapshot();
    for (const [name, b] of [
      ['left', box(99, 100, 200, 140)],
      ['top', box(100, 99, 200, 140)],
      ['right', box(100, 100, 201, 140)],
      ['bottom', box(100, 100, 200, 141)],
    ] as const) {
      const shadow = part({ ringSignature: 'inset', innerShadow: true, box: b });
      expect(analyseFocusRing(base, focusedWith(shadow)), name).toMatch(/lies 1\.0px outside/);
    }
  });

  test('allowOutset: the line may start up to allowOutset px out (plus the tolerance)', () => {
    expect(analyseFocusRing(snapshot(), focusedWith(ring(2)), { allowOutset: 2 })).toBeNull();
    expect(analyseFocusRing(snapshot(), focusedWith(ring(2.5)), { allowOutset: 2 })).toBeNull();
    expect(analyseFocusRing(snapshot(), focusedWith(ring(2.6)), { allowOutset: 2 })).toMatch(
      /the ring lies 4\.6px outside the border box of the owner <button>, more than allowOutset 2px plus its 2px line/,
    );
    // A shadow has no line width to add: its outer edge counts.
    expect(analyseFocusRing(snapshot(), focusedWith(part({ ringSignature: 's', outerShadow: 2.6 })), { allowOutset: 2 })).toMatch(/lies 2\.6px outside .*plus its 0px line/);
  });

  test('an outer box-shadow counts outward, an inset one does not', () => {
    expect(analyseFocusRing(snapshot(), focusedWith(part({ ringSignature: 's', outerShadow: 3 })))).toMatch(/lies 3\.0px outside/);
    expect(analyseFocusRing(snapshot(), focusedWith(part({ ringSignature: 's', innerShadow: true })))).toBeNull();
  });

  test('the border of a pseudo-element is a ring; the border of the element is its contour', () => {
    const after = pseudo('::after', { present: true, ringSignature: 'after on', border: true, box: box(101, 101, 199, 139) });
    expect(analyseFocusRing(snapshot(), snapshot({ owner: [part(), pseudo('::before'), after] }))).toBeNull();
    const absent = pseudo('::after', { present: false, ringSignature: 'after off', border: true, box: null });
    expect(analyseFocusRing(snapshot(), snapshot({ owner: [part(), pseudo('::before'), absent] }))).toMatch(/draws no focus indicator/);
    expect(analyseFocusRing(snapshot(), focusedWith(part({ ringSignature: 'b', border: true })))).toMatch(/draws no focus indicator/);
  });

  test('a ::before ring is read as well as an ::after one', () => {
    const before = pseudo('::before', { present: true, ringSignature: 'before on', outline: { width: 2, offset: 0 }, box: box(100, 100, 200, 140) });
    expect(analyseFocusRing(snapshot(), snapshot({ owner: [part(), before, pseudo('::after')] }))).toMatch(/lies 2\.0px outside/);
  });

  test('clearance: 1px passes, 0.5px passes (tolerance), 0.4px fails; with allowOutset 2px is needed', () => {
    const at = (gap: number) => snapshot({ ...focusedWith(ring(-2)), obstacles: [{ what: 'X', box: box(200 + gap, 100, 260, 140) }] });
    expect(analyseFocusRing(snapshot(), at(1))).toBeNull();
    expect(analyseFocusRing(snapshot(), at(0.5))).toBeNull();
    expect(analyseFocusRing(snapshot(), at(0.4))).toMatch(/ring 0\.4px from X \(on its right\); it needs at least 1px/);
    expect(analyseFocusRing(snapshot(), at(1.5), { allowOutset: 2 })).toBeNull();
    expect(analyseFocusRing(snapshot(), at(1.4), { allowOutset: 2 })).toMatch(/ring 1\.4px from X .*at least 2px/);
  });

  test('the closest contact is the one reported, and an overlap is named as such', () => {
    const focused = snapshot({
      ...focusedWith(ring(-2)),
      obstacles: [
        { what: 'far', box: box(200.2, 100, 260, 140) },
        { what: 'deep', box: box(150, 139, 160, 170) },
        { what: 'flush', box: box(100, 140, 200, 160) },
      ],
    });
    expect(analyseFocusRing(snapshot(), focused)).toMatch(/ring overlaps deep by 1\.0px \(overlapping it\)/);
    const above = snapshot({ ...focusedWith(ring(-2)), obstacles: [{ what: 'A', box: box(100, 80, 200, 100) }] });
    expect(analyseFocusRing(snapshot(), above)).toMatch(/\(above it\)/);
    const below = snapshot({ ...focusedWith(ring(-2)), obstacles: [{ what: 'B', box: box(100, 140, 200, 160) }] });
    expect(analyseFocusRing(snapshot(), below)).toMatch(/\(below it\)/);
  });

  test('a deeper ring (-4px) keeps its 2px from a neighbour touching the box', () => {
    const focused = snapshot({ ...focusedWith(ring(-4)), obstacles: [{ what: 'X', box: box(200, 100, 260, 140) }] });
    expect(analyseFocusRing(snapshot(), focused)).toBeNull();
  });

  test('the union of the parts is the ring: an ::after ring 3px out of a -2px outline fails', () => {
    const after = pseudo('::after', { present: true, ringSignature: 'on', outline: { width: 2, offset: -2 }, box: box(97, 100, 200, 140) });
    expect(analyseFocusRing(snapshot(), snapshot({ owner: [ring(-2), pseudo('::before'), after] }))).toMatch(/lies 3\.0px outside/);
  });

  test('shift: 0.5px is tolerated, 0.6px is a move; every edge counts; elements out of flow are ignored', () => {
    const before = snapshot({ boxes: [{ what: 'N', box: box(0, 0, 10, 10) }] });
    const after = (b: FocusBox | null) => snapshot({ ...focusedWith(ring(-2)), boxes: [{ what: 'N', box: b }] });
    expect(analyseFocusRing(before, after(box(0.5, 0, 10.5, 10)))).toBeNull();
    expect(analyseFocusRing(before, after(box(0.6, 0, 10, 10)))).toMatch(/focusing moved N by 0\.6px/);
    expect(analyseFocusRing(before, after(box(0, 0.6, 10, 10)))).toMatch(/moved N/);
    expect(analyseFocusRing(before, after(box(0, 0, 10.6, 10)))).toMatch(/moved N/);
    expect(analyseFocusRing(before, after(box(0, 0, 10, 10.6)))).toMatch(/moved N/);
    expect(analyseFocusRing(before, after(null))).toBeNull();
    expect(analyseFocusRing(before, snapshot({ ...focusedWith(ring(-2)), boxes: [] }))).toMatch(/changed the number of elements around the target \(1 -> 0\)/);
  });

  test('the target ring counts only with an explicit owner, and only when it changes on focus', () => {
    const cell = (targetSig: string) =>
      snapshot({ ...focusedWith(ring(-2)), ownerIsTarget: false, target: part({ ringSignature: targetSig, outline: { width: 2, offset: -2 } }) });
    const unfocusedCell = snapshot({ ownerIsTarget: false, target: part({ ringSignature: 'permanent' }) });
    expect(analyseFocusRing(unfocusedCell, cell('focus ring'))).toMatch(/the target draws its own focus indicator/);
    expect(analyseFocusRing(unfocusedCell, cell('permanent'))).toBeNull();
  });

  test('a target that is not :focus-visible fails first', () => {
    expect(analyseFocusRing(snapshot(), focusedWith(ring(-2), { focusVisible: false }))).toMatch(/not :focus-visible/);
  });

  test('the tolerance is half a pixel', () => {
    expect(FOCUS_RING_TOLERANCE).toBe(0.5);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Pure verdicts of the pixel check (the screenshots themselves are taken in the visual job).

const WHITE = [255, 255, 255, 255];
const FOCUS = [10, 110, 209, 255]; // --color-rop-focus, 5.0:1 on white
const SUBTLE = [245, 246, 247, 255]; // surface-subtle, 1.08:1 on white

/** A W x H image filled with `fill`, with `paint(x, y)` overriding some pixels. */
function image(w: number, h: number, fill: number[], paint: (x: number, y: number) => number[] | null = () => null): Uint8Array {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) data.set(paint(x, y) ?? fill, (y * w + x) * 4);
  }
  return data;
}
const W = 40;
const H = 20;
const OWNER = { left: 0, top: 0, right: W, bottom: H };
const NO_RADII = [0, 0, 0, 0] as const;
const frame = (x: number, y: number, inset = 0, width = 1) =>
  (x >= inset && x < W - inset && y >= inset && y < H - inset && (x < inset + width || x >= W - inset - width || y < inset + width || y >= H - inset - width));
const analyse = (focused: Uint8Array, over: Partial<Parameters<typeof analyseFocusPixels>[0]> = {}) =>
  analyseFocusPixels({ width: W, height: H, unfocused: image(W, H, WHITE), focused, owner: OWNER, radii: NO_RADII, ...over });

test.describe('analyseFocusPixels (pure)', () => {
  test('a 1px ring of the focus token on white passes, exactly at the perimeter', () => {
    const r = analyse(image(W, H, WHITE, (x, y) => (frame(x, y) ? FOCUS : null)));
    expect(r.error).toBeNull();
    expect(r.required).toBe(2 * (W + H) - 4);
    expect(r.contrasting).toBe(r.required);
  });

  test('nothing changes', () => {
    expect(analyse(image(W, H, WHITE)).error).toMatch(/nothing changes in the owner area/);
  });

  test('a background-only highlight (1.08:1) fails: no pixel reaches 3:1', () => {
    expect(analyse(image(W, H, SUBTLE)).error).toMatch(/no pixel changes with a contrast of at least 3:1 \(800 pixels change, the strongest by 1\.08:1\)/);
  });

  test('3.03:1 counts, 2.99:1 does not', () => {
    // #949494 on white is 3.03:1, #959595 is 2.99:1.
    const ok = analyse(image(W, H, WHITE, (x, y) => (frame(x, y) ? [0x94, 0x94, 0x94, 255] : null)));
    expect(ok.error).toBeNull();
    const faint = analyse(image(W, H, WHITE, (x, y) => (frame(x, y) ? [0x95, 0x95, 0x95, 255] : null)));
    expect(faint.error).toMatch(/no pixel changes with a contrast of at least 3:1/);
  });

  test('a ring with a background highlight inside it fails: the highlight is not the edge of the line', () => {
    const r = analyse(image(W, H, WHITE, (x, y) => (frame(x, y) ? FOCUS : SUBTLE)));
    expect(r.error).toMatch(/\d+ changed pixels have a contrast below 3:1 and are not the anti-aliased edge of the line \(the weakest, 1\.08:1, at \(\d+, \d+\)\)/);
  });

  test('anti-aliased pixels up to 2px from the line (on every side, also diagonally) are accepted', () => {
    // A 1px ring at inset 2, with faint pixels 1 and 2px outside each side, inside it, and diagonal to a corner.
    const faint = [200, 210, 230, 255];
    const spots = ['0,5', '1,5', `${W - 1},5`, `${W - 2},5`, '5,0', '5,1', `5,${H - 1}`, `5,${H - 2}`, '0,0', '4,10', '20,4', `${W - 5},10`, `20,${H - 5}`];
    const r = analyse(image(W, H, WHITE, (x, y) => (frame(x, y, 2) ? FOCUS : spots.includes(`${x},${y}`) ? faint : null)));
    expect(r.error).toBeNull();
  });

  test('a faint pixel three pixels away from the line is a stray change', () => {
    const r = analyse(image(W, H, WHITE, (x, y) => (frame(x, y) ? FOCUS : x === 3 && y === 10 ? [200, 210, 230, 255] : null)));
    expect(r.error).toMatch(/1 changed pixels have a contrast below 3:1 .* at \(3, 10\)/);
    const below = analyse(image(W, H, WHITE, (x, y) => (frame(x, y) ? FOCUS : x === 10 && y === 3 ? [200, 210, 230, 255] : null)));
    expect(below.error).toMatch(/at \(10, 3\)/);
  });

  test('an underline does not go around the owner', () => {
    const r = analyse(image(W, H, WHITE, (_x, y) => (y >= H - 2 ? FOCUS : null)));
    expect(r.error).toMatch(/do not go around the owner: they stop short of its edge \(top 18\.0px; at most 4px\)/);
  });

  test('each side of the owner is checked', () => {
    const cases: [string, (x: number, y: number) => boolean][] = [
      ['left', (x) => x >= 10],
      ['top', (_x, y) => y >= 10],
      ['right', (x) => x < W - 10],
      ['bottom', (_x, y) => y < H - 10],
    ];
    for (const [side, keep] of cases) {
      const r = analyse(image(W, H, WHITE, (x, y) => (keep(x, y) ? FOCUS : null)));
      expect(r.error, side).toMatch(new RegExp(`stop short of its edge \\(${side} 10\\.0px`));
    }
  });

  test('a ring 5px inside the box still goes around (4px + one pixel of grid); 6px does not', () => {
    expect(analyse(image(W, H, WHITE, (x, y) => (frame(x, y, 5) ? FOCUS : null))).error).toBeNull();
    expect(analyse(image(W, H, WHITE, (x, y) => (frame(x, y, 6) ? FOCUS : null))).error).toMatch(/stop short of its edge \(left 6\.0px, top 6\.0px, right 6\.0px, bottom 6\.0px/);
  });

  test('a dotted ring (half a 1px line) is below the perimeter', () => {
    const r = analyse(image(W, H, WHITE, (x, y) => (frame(x, y) && (x + y) % 2 === 0 ? FOCUS : null)));
    expect(r.error).toMatch(/only \d+ pixels change with a contrast of at least 3:1, fewer than the ring's perimeter x 1px \(116, corner arcs excluded\)/);
  });

  test('one missing pixel of a 1px ring fails; the rounded corners are excluded from the perimeter', () => {
    const missing = analyse(image(W, H, WHITE, (x, y) => (frame(x, y) && !(x === 20 && y === 0) ? FOCUS : null)));
    expect(missing.error).toMatch(/fewer than the ring's perimeter x 1px \(116/);
    // Remove the 3 pixels of each corner of a 1px frame: with 2px radii the requirement is 116 - 16 = 100.
    const corner = (x: number, y: number) => (x < 2 || x >= W - 2) && (y < 2 || y >= H - 2);
    const rounded = image(W, H, WHITE, (x, y) => (frame(x, y) && !corner(x, y) ? FOCUS : null));
    const r = analyse(rounded, { radii: [2, 2, 2, 2] });
    expect(r.error).toBeNull();
    expect(r.required).toBe(100);
    // Exactly at the requirement passes; one pixel short fails.
    expect(analyse(rounded, { radii: [2, 2, 2, 0] })).toMatchObject({ error: null, required: 104, contrasting: 104 });
    expect(analyse(rounded, { radii: [2, 2, 1, 0] }).error).toMatch(/only 104 pixels .*\(106, corner arcs excluded\)/);
  });

  test('radii are clamped to half the contrasting box', () => {
    const r = analyse(image(W, H, WHITE, (x, y) => (frame(x, y) ? FOCUS : null)), { radii: [999, 0, 0, 0] });
    expect(r.required).toBe(2 * (W + H) - 4 - 2 * (H / 2));
  });

  test('a dark-on-dark change is measured both ways (a lighter focused pixel counts too)', () => {
    const navy = [10, 20, 60, 255];
    const unfocused = image(W, H, navy);
    const r = analyseFocusPixels({ width: W, height: H, unfocused, focused: image(W, H, navy, (x, y) => (frame(x, y) ? WHITE : null)), owner: OWNER, radii: NO_RADII });
    expect(r.error).toBeNull();
  });

  test('refuses captures of the wrong size', () => {
    expect(() => analyseFocusPixels({ width: W, height: H, unfocused: new Uint8Array(4), focused: new Uint8Array(4), owner: OWNER, radii: NO_RADII })).toThrow(/expected 3200 bytes/);
  });

  test('radiusPx: px, the first of two values, %, clamped', () => {
    expect(radiusPx('8px', 100, 36)).toBe(8);
    expect(radiusPx('8px 4px', 100, 36)).toBe(8);
    expect(radiusPx('50%', 100, 36)).toBe(18);
    expect(radiusPx('25%', 100, 36)).toBe(9);
    expect(radiusPx('9999px', 100, 36)).toBe(18);
    expect(radiusPx('0px', 100, 36)).toBe(0);
    expect(radiusPx('', 100, 36)).toBe(0);
  });
});
