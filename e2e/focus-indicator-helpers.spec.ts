import { expect, test, type Page } from '@playwright/test';
import { analyseFocusPixels, radiusPx } from './helpers/focus-contrast';
import {
  analyseFocusRing,
  boxGap,
  expectFocusRingInside,
  FOCUS_RING_MIN_WIDTH,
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

test.describe('expectFocusRingInside: the width of the line', () => {
  test('fails: a 1px line at -2px over a 1px grey border is not the 2px line', async ({ page }) => {
    await gotoStory(page, story('focus-inside-thin-ring'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(
      /^expectFocusRingInside: the focus line of the owner <button data-testid="target"> "Focus me" is 1\.0px wide \(a solid outline of 1px\); design principle 6 asks for a 2px line on every side$/,
    );
  });

  test('fails: a 2px line at the top and the bottom only is 0px on the sides', async ({ page }) => {
    await gotoStory(page, story('focus-contrast-two-sides'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/the focus line of the owner .* is 0\.0px wide \(an inset box-shadow, 0px on the right\)/);
  });

  test('fails: a 2px line on three sides is 0px at the bottom', async ({ page }) => {
    await gotoStory(page, story('focus-contrast-three-sides'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/is 0\.0px wide \(an inset box-shadow, 0px on the bottom\)/);
  });

  test('passes: the same three sides plus the bottom (four inset box-shadows)', async ({ page }) => {
    await gotoStory(page, story('focus-contrast-three-sides'));
    await page.addStyleTag({
      content: `.fi-three-sides:focus-visible { box-shadow: inset 0 2px 0 var(--color-rop-focus), inset 2px 0 0 var(--color-rop-focus),
        inset -2px 0 0 var(--color-rop-focus), inset 0 -2px 0 var(--color-rop-focus) !important; }`,
    });
    await expectFocusRingInside(target(page));
  });

  test('fails: a 1px box-shadow ring is read on its thinnest side; 2px passes the width and is then outside', async ({ page }) => {
    await gotoStory(page, story('focus-inside-thin-ring'));
    await page.addStyleTag({ content: '.fi-thin:focus-visible { outline: none !important; box-shadow: 1px 0 0 2px var(--color-rop-focus); }' });
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/is 1\.0px wide \(a box-shadow ring, 1px on the left\)/);
    await page.addStyleTag({ content: '.fi-thin:focus-visible { box-shadow: 0 0 0 2px var(--color-rop-focus) !important; }' });
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/the ring lies 2\.0px outside the border box/);
  });

  test('passes: a 1px outline together with a 2px inset box-shadow ring on the same element (the widest line counts)', async ({ page }) => {
    await gotoStory(page, story('focus-inside-thin-ring'));
    await page.addStyleTag({ content: '.fi-thin:focus-visible { box-shadow: inset 0 0 0 2px var(--color-rop-focus); }' });
    await expectFocusRingInside(target(page));
  });

  test('fails: a ::after region ring drawn by a 1px border', async ({ page }) => {
    await gotoStory(page, story('focus-inside-region-after'));
    await page.addStyleTag({
      content: '.fi-region:has(> .fi-scroller:focus-visible)::after { outline: none !important; border: 1px solid var(--color-rop-focus); box-sizing: border-box; }',
    });
    await expect(expectFocusRingInside(target(page), { owner: page.getByTestId('wrapper') })).rejects.toThrow(
      /the focus line of the ::after of the owner <div data-testid="wrapper"> .* is 1\.0px wide \(its border, 1px on the top\)/,
    );
  });

  test('passes: the same ::after ring drawn by a 2px border', async ({ page }) => {
    await gotoStory(page, story('focus-inside-region-after'));
    await page.addStyleTag({
      content: '.fi-region:has(> .fi-scroller:focus-visible)::after { outline: none !important; border: 2px solid var(--color-rop-focus); box-sizing: border-box; }',
    });
    await expectFocusRingInside(target(page), { owner: page.getByTestId('wrapper') });
  });
});

test.describe('expectFocusRingInside: lines drawn by box-shadows and pseudo-elements', () => {
  test('fails: a neighbour whose contour is a 1px box-shadow, with no gap', async ({ page }) => {
    await gotoStory(page, story('focus-inside-shadow-contour-neighbour'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/ring overlaps the box-shadow line of the <div> by 1\.0px \(overlapping it\); it needs at least 1px/);
  });

  test('fails: a button 1px away whose contour is a 1px box-shadow', async ({ page }) => {
    await gotoStory(page, story('focus-inside-shadow-contour-button'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/ring 0\.0px from the box-shadow line of the <button> "Neighbour" \(on its right\); it needs at least 1px/);
  });

  test('fails: a separator drawn by the ::before of the next element', async ({ page }) => {
    await gotoStory(page, story('focus-inside-separator-before'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(
      /ring 0\.0px from the ::before of the <span data-testid="separator"> \(on its right\); it needs at least 1px/,
    );
  });

  test('fails: the separator in flow is counted by the box of its element', async ({ page }) => {
    await gotoStory(page, story('focus-inside-separator-before'));
    await page.addStyleTag({ content: '.fi-separator::before { position: static !important; display: block; height: 36px; }' });
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/ring 0\.0px from the ::before of the <span data-testid="separator"> \(in flow: the box of the element\)/);
  });

  test('passes: the separator 1px away', async ({ page }) => {
    await gotoStory(page, story('focus-inside-separator-before'));
    await page.addStyleTag({ content: '.fi-separator::before { left: 1px !important; }' });
    await expectFocusRingInside(target(page));
  });

  test('passes: a separator ::before that draws nothing, or is hidden', async ({ page }) => {
    await gotoStory(page, story('focus-inside-separator-before'));
    const rule = await page.addStyleTag({ content: '.fi-separator::before { background: transparent !important; }' });
    await expectFocusRingInside(target(page));
    // In flow and drawing nothing: the element's box is not counted on its behalf.
    const inFlow = await page.addStyleTag({ content: '.fi-separator::before { position: static !important; display: block; }' });
    await expectFocusRingInside(target(page));
    await inFlow.evaluate((node) => (node as Element).remove());
    await rule.evaluate((node) => (node as Element).remove());
    for (const hide of ['content: none', 'display: none', 'visibility: hidden', 'opacity: 0']) {
      const style = await page.addStyleTag({ content: `.fi-separator::before { ${hide} !important; }` });
      await expectFocusRingInside(target(page));
      await style.evaluate((node) => (node as Element).remove());
    }
    // A border or a hard box-shadow on the same pseudo-element is a line again.
    await page.addStyleTag({ content: '.fi-separator::before { background: transparent !important; border-left: 1px solid #7b8fa5; }' });
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/ring 0\.0px from the left border line of the ::before of the <span data-testid="separator">/);
  });

  test('fails: a separator ::before drawn by a hard box-shadow', async ({ page }) => {
    await gotoStory(page, story('focus-inside-separator-before'));
    // A transparent 1px box at 1px from the ring, whose shadow is drawn 1px to its left: on the ring's edge.
    await page.addStyleTag({ content: '.fi-separator::before { background: transparent !important; left: 1px !important; box-shadow: -1px 0 0 #7b8fa5; }' });
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/ring 0\.0px from the box-shadow line of the ::before of the <span data-testid="separator">/);
  });

  test('fails: a ::before positioned against an ancestor of its element is measured there', async ({ page }) => {
    await gotoStory(page, story('focus-inside-separator-before'));
    // The span is static: its ::before (left: auto, at its static position) has the row as containing block.
    await page.addStyleTag({ content: '.fi-separator { position: static !important; } .fi-row { position: relative; } .fi-separator::before { left: auto !important; }' });
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/ring 0\.0px from the ::before of the <span data-testid="separator"> \(on its right\)/);
  });

  test('passes: a separator ::before cut away by the overflow of its own element', async ({ page }) => {
    await gotoStory(page, story('focus-inside-separator-before'));
    await page.addStyleTag({ content: '.fi-separator { overflow: hidden; } .fi-separator::before { left: -1px !important; }' });
    await expectFocusRingInside(target(page));
  });

  test('fails: a neighbour filled by an inset box-shadow', async ({ page }) => {
    await gotoStory(page, story('focus-inside-shadow-contour-neighbour'));
    await page.addStyleTag({ content: '.fi-contour { box-shadow: inset 0 0 0 30px #7b8fa5 !important; }' });
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/ring 0\.0px from the box-shadow line of the <div> \(on its right\)/);
  });

  test('fails: a sticky column line drawn by the ::before of the ancestor cell', async ({ page }) => {
    await gotoStory(page, story('focus-inside-sticky-line-before'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(
      /ring 0\.0px from the ::before of the sticky ancestor <td> "Del" \(on its left\); it needs at least 1px/,
    );
  });

  test('fails: a sticky column line drawn by an inset box-shadow of the ancestor cell', async ({ page }) => {
    await gotoStory(page, story('focus-inside-sticky-line-shadow'));
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(
      /ring 0\.0px from the box-shadow line of the sticky ancestor <td> "Del" \(on its left\); it needs at least 1px/,
    );
  });

  test('passes: the same ancestor lines 1px further from the button', async ({ page }) => {
    for (const name of ['focus-inside-sticky-line-before', 'focus-inside-sticky-line-shadow']) {
      await gotoStory(page, story(name));
      await page.addStyleTag({ content: '.fi-sticky-scroller td.fi-sticky-before, .fi-sticky-scroller td.fi-sticky-shadow { padding-left: 2px !important; }' });
      await expectFocusRingInside(target(page));
    }
  });

  test('passes: a backdrop layer, an in-flow ancestor line, an elevation and a same-colour strip are not contacts', async ({ page }) => {
    await gotoStory(page, story('focus-inside-quiet-surroundings'));
    await expectFocusRingInside(target(page));
    // An elevation cast toward the ring, and an ancestor tinted by an inset box-shadow over its whole area: still quiet.
    await page.addStyleTag({
      content: '.fi-elevated { box-shadow: -4px 0 8px rgb(0 0 0 / 0.25) !important; } .fi-quiet { box-shadow: inset 0 0 0 999px rgb(10 110 209 / 0.04); }',
    });
    await expectFocusRingInside(target(page));
  });

  test('fails: the same elevation as a hard shadow, and the same strip in a colour', async ({ page }) => {
    await gotoStory(page, story('focus-inside-quiet-surroundings'));
    const hard = await page.addStyleTag({ content: '.fi-elevated { box-shadow: -4px 0 0 #7b8fa5 !important; }' });
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/ring 0\.0px from the box-shadow line of the <div> \(on its right\)/);
    await hard.evaluate((node) => (node as Element).remove());
    const strip = await page.addStyleTag({ content: '.fi-same-strip::before { background: #7b8fa5 !important; }' });
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/ring 0\.0px from the ::before of the <span> \(on its left\)/);
    await strip.evaluate((node) => (node as Element).remove());
    // A content-box strip: no width, its 2px are padding. The box counts its padding.
    await page.addStyleTag({ content: '.fi-same-strip::before { width: 0 !important; padding-right: 2px; background: #7b8fa5 !important; }' });
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/ring 0\.0px from the ::before of the <span> \(on its left\)/);
  });

  test('fails: an ancestor layer that covers only part of the row is a line', async ({ page }) => {
    await gotoStory(page, story('focus-inside-quiet-surroundings'));
    await page.addStyleTag({ content: '.fi-quiet::before { inset: 0 auto 0 0 !important; width: 56px; background: #7b8fa5 !important; }' });
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/ring 0\.0px from the ::before of the ancestor <div data-testid="quiet"> "Focus me" \(on its left\)/);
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
  line: 2,
  lineWhat: 'a solid outline of 2px',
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
const ring = (offset: number, width = 2) =>
  part({ ringSignature: `ring ${offset}`, outline: { width, offset }, line: width, lineWhat: `a solid outline of ${width}px` });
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

  test('the line is 2px: 1px fails, 1.5px passes (tolerance), 1.4px fails, and the message names what draws it', () => {
    expect(FOCUS_RING_MIN_WIDTH).toBe(2);
    expect(analyseFocusRing(snapshot(), focusedWith(ring(-2, 2)))).toBeNull();
    expect(analyseFocusRing(snapshot(), focusedWith(ring(-2, 1.5)))).toBeNull();
    expect(analyseFocusRing(snapshot(), focusedWith(ring(-2, 1.4)))).toMatch(
      /^the focus line of the owner <button> is 1\.4px wide \(a solid outline of 1\.4px\); design principle 6 asks for a 2px line on every side$/,
    );
    expect(analyseFocusRing(snapshot(), focusedWith(ring(-2, 1)))).toMatch(/is 1\.0px wide/);
    // The width is checked before the position: a 1px ring that is also outside the box is reported as thin.
    expect(analyseFocusRing(snapshot(), focusedWith(ring(0, 1)))).toMatch(/is 1\.0px wide/);
  });

  test('the widest part that draws the ring counts; a pseudo-element is named', () => {
    const after = (line: number) =>
      pseudo('::after', { present: true, ringSignature: `after ${line}`, outline: { width: line, offset: -2 }, line, lineWhat: `a solid outline of ${line}px`, box: box(100, 100, 200, 140) });
    // A 1px outline on the element and a 2px ring on the ::after: the 2px line is there.
    expect(analyseFocusRing(snapshot(), snapshot({ owner: [ring(-2, 1), pseudo('::before'), after(2)] }))).toBeNull();
    expect(analyseFocusRing(snapshot(), snapshot({ owner: [ring(-2, 2), pseudo('::before'), after(1)] }))).toBeNull();
    expect(analyseFocusRing(snapshot(), snapshot({ owner: [part(), pseudo('::before'), after(1)] }))).toMatch(
      /the focus line of the ::after of the owner <button> is 1\.0px wide \(a solid outline of 1px\)/,
    );
    // A part that does not change on focus is not the ring, whatever its line.
    expect(analyseFocusRing(snapshot({ owner: [ring(-2, 2), pseudo('::before'), pseudo('::after')] }), snapshot({ owner: [ring(-2, 2), pseudo('::before'), after(1)] }))).toMatch(
      /the ::after of the owner <button> is 1\.0px wide/,
    );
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

  test('a 2px line on two sides has the pixels of the perimeter but leaves the left and the right open', () => {
    const r = analyse(image(W, H, WHITE, (_x, y) => (y < 2 || y >= H - 2 ? FOCUS : null)));
    expect(r.contrasting).toBeGreaterThanOrEqual(r.required);
    expect(r.error).toMatch(
      /^the pixels that change at 3:1 leave a side of the ring open, with no 3:1 pixel within 5px of its edge \(left: 16 of 16px with none, the first at \(0, 2\); right: 16 of 16px with none, the first at \(39, 2\)\): the line must run along every side; the pixels at 3:1 span \(0, 0\) to \(39, 19\), from the owner's top-left corner$/,
    );
  });

  test('pixels below 3:1 along a side do not close it', () => {
    const faint = [200, 210, 230, 255];
    const r = analyse(image(W, H, WHITE, (x, y) => (y < 2 || y >= H - 2 ? FOCUS : x < 2 || x >= W - 2 ? faint : null)));
    expect(r.error).toMatch(/\(left: 16 of 16px with none, the first at \(0, 2\); right: 16 of 16px with none, the first at \(39, 2\)\)/);
  });

  test('a radius larger than the ring is clamped: a pill still needs its straight top and bottom', () => {
    const pill = [999, 999, 999, 999] as const;
    expect(analyse(image(W, H, WHITE, (x, y) => (frame(x, y, 0, 2) ? FOCUS : null)), { radii: pill }).error).toBeNull();
    expect(analyse(image(W, H, WHITE, (x, y) => (y < 2 || x < 2 || x >= W - 2 ? FOCUS : null)), { radii: pill }).error).toMatch(
      /\(bottom: 16 of 16px with none, the first at \(12, 19\)\)/,
    );
  });

  test('a 2px line on three sides leaves the bottom open', () => {
    const r = analyse(image(W, H, WHITE, (x, y) => (y < 2 || x < 2 || x >= W - 2 ? FOCUS : null)));
    expect(r.contrasting).toBeGreaterThanOrEqual(r.required);
    expect(r.error).toMatch(/leave a side of the ring open, .*\(bottom: 36 of 36px with none, the first at \(2, 19\)\)/);
    // The same on the other three combinations: each side is checked.
    expect(analyse(image(W, H, WHITE, (x, y) => (y >= H - 2 || x < 2 || x >= W - 2 ? FOCUS : null))).error).toMatch(/\(top: 36 of 36px with none, the first at \(2, 0\)\)/);
    expect(analyse(image(W, H, WHITE, (x, y) => (y < 2 || y >= H - 2 || x >= W - 2 ? FOCUS : null))).error).toMatch(/\(left: 16 of 16px with none, the first at \(0, 2\)\)/);
    expect(analyse(image(W, H, WHITE, (x, y) => (y < 2 || y >= H - 2 || x < 2 ? FOCUS : null))).error).toMatch(/\(right: 16 of 16px with none, the first at \(39, 2\)\)/);
  });

  test('a 2px ring whose left and right sides are painted over leaves them open', () => {
    const r = analyse(image(W, H, WHITE, (x, y) => (frame(x, y, 0, 2) && x >= 5 && x < W - 5 ? FOCUS : null)));
    expect(r.contrasting).toBeGreaterThanOrEqual(r.required);
    expect(r.error).toMatch(/\(left: 16 of 16px with none, the first at \(5, 2\); right: 16 of 16px with none, the first at \(34, 2\)\)/);
  });

  test('one open column in the middle of a side fails; the 2px ring passes', () => {
    expect(analyse(image(W, H, WHITE, (x, y) => (frame(x, y, 0, 2) ? FOCUS : null))).error).toBeNull();
    const gap = analyse(image(W, H, WHITE, (x, y) => (frame(x, y, 0, 2) && x !== 20 ? FOCUS : null)));
    expect(gap.error).toMatch(/\(top: 1 of 36px with none, the first at \(20, 0\); bottom: 1 of 36px with none, the first at \(20, 19\)\)/);
  });

  test('the corners are left out: the radius plus ANTI_ALIAS_REACH, from both ends of each side', () => {
    const without = (cut: (x: number, y: number) => boolean, radii: readonly [number, number, number, number] = NO_RADII) =>
      analyse(image(W, H, WHITE, (x, y) => (frame(x, y, 0, 2) && !cut(x, y) ? FOCUS : null)), { radii }).error;
    // Square corners: the first two and the last two rows of the left side are the corner.
    expect(without((x, y) => x < 2 && y < 2)).toBeNull();
    expect(without((x, y) => x < 2 && y < 3)).toMatch(/\(left: 1 of 16px with none, the first at \(0, 2\)\)/);
    expect(without((x, y) => x < 2 && y >= H - 2)).toBeNull();
    expect(without((x, y) => x < 2 && y >= H - 3)).toMatch(/\(left: 1 of 16px with none, the first at \(0, 17\)\)/);
    expect(without((x, y) => y < 2 && x >= W - 2)).toBeNull();
    expect(without((x, y) => y < 2 && x >= W - 3)).toMatch(/\(top: 1 of 36px with none, the first at \(37, 0\)\)/);
    // A radius of 4px at the top-left moves the start of the left side to row 6 and of the top side to column 6.
    expect(without((x, y) => x < 2 && y < 6, [4, 0, 0, 0])).toBeNull();
    expect(without((x, y) => x < 2 && y < 7, [4, 0, 0, 0])).toMatch(/\(left: 1 of 12px with none, the first at \(0, 6\)\)/);
    expect(without((x, y) => y < 2 && x < 6, [4, 0, 0, 0])).toBeNull();
    expect(without((x, y) => y < 2 && x < 7, [4, 0, 0, 0])).toMatch(/\(top: 1 of 32px with none, the first at \(6, 0\)\)/);
    // Each corner's own radius: top-right, bottom-right, bottom-left.
    expect(without((x, y) => x >= W - 2 && y < 6, [0, 4, 0, 0])).toBeNull();
    expect(without((x, y) => x >= W - 2 && y >= H - 6, [0, 0, 4, 0])).toBeNull();
    expect(without((x, y) => y >= H - 2 && x < 6, [0, 0, 0, 4])).toBeNull();
    expect(without((x, y) => x >= W - 2 && y < 6, [4, 0, 0, 0])).toMatch(/right: /);
    expect(without((x, y) => x >= W - 2 && y >= H - 6, [0, 0, 0, 4])).toMatch(/right: /);
    expect(without((x, y) => y >= H - 2 && x < 6, [4, 0, 0, 0])).toMatch(/bottom: /);
  });

  test('a side counts when its line lies within 5px of the edge of the contrasting area', () => {
    const sides = (inset: number) =>
      analyse(image(W, H, WHITE, (x, y) => (y < 2 || y >= H - 2 || x === inset || x === inset + 1 || x === W - 1 - inset || x === W - 2 - inset ? FOCUS : null))).error;
    // A 2px line whose outer column is 4px in: its inner column is 5px in.
    expect(sides(4)).toBeNull();
    expect(sides(5)).toBeNull();
    expect(sides(6)).toMatch(/\(left: 16 of 16px with none, the first at \(0, 2\); right: 16 of 16px with none, the first at \(39, 2\)\)/);
  });

  test('coordinates are relative to the owner, and the owner is named', () => {
    const w = 48;
    const h = 28;
    const owner = { left: 4, top: 4, right: 44, bottom: 24 };
    const inOwner = (x: number, y: number) => x >= 4 && x < 44 && y >= 4 && y < 24;
    const edge = (x: number, y: number) => inOwner(x, y) && (x === 4 || x === 43 || y === 4 || y === 23);
    const run = (paint: (x: number, y: number) => number[] | null) =>
      analyseFocusPixels({ width: w, height: h, unfocused: image(w, h, WHITE), focused: image(w, h, WHITE, paint), owner, radii: NO_RADII, ownerName: '<button data-testid="save"> "Save"' }).error;
    expect(run((x, y) => (edge(x, y) ? FOCUS : x === 10 && y === 12 ? [200, 210, 230, 255] : null))).toMatch(
      /1 changed pixels have a contrast below 3:1 .* at \(6, 8\)\): every pixel that changes on focus is the indicator; coordinates from the owner's top-left corner \(owner <button data-testid="save"> "Save"\)$/,
    );
    expect(run(() => SUBTLE)).toMatch(/the strongest by 1\.08:1\), at \(-4, -4\) from the owner's top-left corner \(owner <button data-testid="save"> "Save"\)$/);
    expect(run((x, y) => (edge(x, y) && !(x === 20 && y === 4) ? FOCUS : null))).toMatch(/the pixels at 3:1 span \(0, 0\) to \(39, 19\), from the owner's top-left corner \(owner /);
    expect(run((x, y) => (x === 10 && y === 22 ? FOCUS : null))).toMatch(/stop short of its edge .*; the pixels at 3:1 span \(6, 18\) to \(6, 18\)/);
    expect(run((x, y) => (edge(x, y) ? FOCUS : null))).toBeNull();
    // A strongest pixel that is not the first one changed is the one named.
    const strong = analyse(image(W, H, WHITE, (x, y) => (x === 7 && y === 3 ? [230, 230, 230, 255] : x === 9 && y === 5 ? [200, 200, 200, 255] : null)));
    expect(strong.error).toMatch(/the strongest by 1\.6\d:1\), at \(9, 5\) from/);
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
