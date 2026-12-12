import { expect, type Locator, test, type Page } from '@playwright/test';
import { analyseFocusPixels, analyseInactiveLine, expectFocusContrastChange, INACTIVE_FOCUS_LINES, radiusPx } from './helpers/focus-contrast';
import { expectFocusFillVisible } from './helpers/focus-fill';
import {
  analyseFocusLayout,
  analyseFocusRing,
  boxGap,
  expectFocusRingInside,
  FOCUS_RING_MIN_WIDTH,
  FOCUS_RING_TOLERANCE,
  focusRingSamples,
  type FocusBox,
  type FocusLayoutEntry,
  type FocusRingBand,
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

  for (const allowOutset of [0, 6, -1]) {
    test(`refuses allowOutset ${allowOutset} (more than 0, at most 5)`, async ({ page }) => {
      await gotoStory(page, story('focus-inside-choice-healthy'));
      await expect(expectFocusRingInside(target(page), { allowOutset })).rejects.toThrow(
        new RegExp(`allowOutset must be more than 0 and at most 5px, got ${allowOutset}`),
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

test.describe('expectFocusRingInside: a sticky page header and a scroll on focus', () => {
  // The healthy fixture between tall spacers, under a sticky page header (`top: 0`), so the page scrolls; on focus the
  // page scrolls by 40px (`scroll`) and/or the header jumps 8px down (`jump`).
  const mountSticky = async (page: Page, { scroll, jump }: { scroll: boolean; jump: boolean }) => {
    await gotoStory(page, story('focus-inside-healthy'));
    await page.evaluate(
      ({ scroll, jump }) => {
        const row = document.querySelector('[data-testid="root"]')!;
        row.insertAdjacentHTML(
          'beforebegin',
          '<div id="q-sticky" style="position: sticky; top: 0; height: 32px; background: #eef2f6; font: 14px/32px sans-serif">Sticky page header</div><div style="height: 1200px"></div>',
        );
        row.insertAdjacentHTML('afterend', '<div style="height: 1200px"></div>');
        document.querySelector('[data-testid="target"]')!.addEventListener('focus', () => {
          if (scroll) window.scrollBy(0, 40);
          if (jump) (document.querySelector('#q-sticky') as HTMLElement).style.top = '8px';
        });
      },
      { scroll, jump },
    );
  };

  test('fails: the header jumps 8px while the page scrolls by 40px; the scroll does not hide the jump', async ({ page }) => {
    await mountSticky(page, { scroll: true, jump: true });
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(
      /focusing moved <div> "Sticky page header" by 48\.0px \(.*; its ancestors scrolled by 0, 40px as well, which is not counted\)/,
    );
  });

  test('fails: the same jump without a scroll', async ({ page }) => {
    await mountSticky(page, { scroll: false, jump: true });
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/focusing moved <div> "Sticky page header" by 8\.0px/);
  });

  test('passes: the page scrolls by 40px and the header stays stuck', async ({ page }) => {
    await mountSticky(page, { scroll: true, jump: false });
    await expectFocusRingInside(target(page));
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  });
});

test.describe('expectFocusRingInside: a sticky header inside an inner scroller', () => {
  // A 120px scroller with a sticky header (`top: 0`) in it, below a tall spacer: the page starts scrolled by 1000px and
  // the scroller by 80px, so the header is stuck. On focus the page scrolls by `pageY`, the scroller by `innerY` and the
  // header's `top` becomes `top`.
  const mountInner = async (page: Page, onFocus: { pageY: number; innerY: number; top?: string }) => {
    await gotoStory(page, story('focus-inside-healthy'));
    await page.evaluate(({ pageY, innerY, top }) => {
      const row = document.querySelector('[data-testid="root"]')!;
      row.insertAdjacentHTML(
        'beforebegin',
        '<div style="height: 1200px"></div><div id="q-inner" style="height: 120px; overflow: auto"><div id="q-sticky" style="position: sticky; top: 0; height: 32px; background: #eef2f6; font: 14px/32px sans-serif">Sticky table header</div><div style="height: 600px"></div></div>',
      );
      row.insertAdjacentHTML('afterend', '<div style="height: 1200px"></div>');
      const inner = document.querySelector('#q-inner') as HTMLElement;
      inner.scrollTop = 80;
      window.scrollTo(0, 1000);
      document.querySelector('[data-testid="target"]')!.addEventListener('focus', () => {
        window.scrollBy(0, pageY);
        inner.scrollTop += innerY;
        if (top) (document.querySelector('#q-sticky') as HTMLElement).style.top = top;
      });
    }, onFocus);
  };
  const scrolls = (page: Page) => page.evaluate(() => [window.scrollY, document.querySelector('#q-inner')!.scrollTop]);

  for (const [innerY, expected] of [
    [-40, [1040, 40]],
    [-20, [1040, 60]],
    [40, [1040, 120]],
  ] as const) {
    test(`passes: the page scrolls down by 40px and the scroller by ${innerY}px; the header stays stuck in the scroller`, async ({ page }) => {
      await mountInner(page, { pageY: 40, innerY });
      await expectFocusRingInside(target(page));
      expect(await scrolls(page)).toEqual(expected);
    });
  }

  test('fails: the header jumps 8px inside the scroller while the page scrolls up and the scroller down', async ({ page }) => {
    await mountInner(page, { pageY: -40, innerY: 40, top: '8px' });
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/^expectFocusRingInside: focusing moved <div> "Sticky table header" by 48\.0px \([^;]*\)$/);
    expect(await scrolls(page)).toEqual([960, 120]);
  });

  test('fails: the header jumps by less than the page scroll while its scroller does not scroll', async ({ page }) => {
    await mountInner(page, { pageY: 40, innerY: 0, top: '32px' });
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(
      /focusing moved <div> "Sticky table header" by 32\.0px \(.*; its ancestors scrolled by 0, 40px as well, which is not counted\)/,
    );
  });
});

test.describe('expectFocusRingInside: the scrollport of a sticky element', () => {
  // A sticky page header (`top: 0`) in a tall wrapper styled by `wrapper`, with `body` styled by `body`; on focus the
  // page scrolls by 40px. The header sticks to the page: the wrapper and the body are not its scrollport.
  const mountPage = async (page: Page, { wrapper, body }: { wrapper: string; body: string }) => {
    await gotoStory(page, story('focus-inside-healthy'));
    await page.evaluate(
      ({ wrapper, body }) => {
        document.body.style.cssText += body;
        const row = document.querySelector('[data-testid="root"]')!;
        const box = document.createElement('div');
        box.style.cssText = wrapper;
        box.innerHTML = '<div style="position: sticky; top: 0; height: 32px; background: #eef2f6; font: 14px/32px sans-serif">Sticky page header</div><div style="height: 1200px"></div>';
        row.before(box);
        row.insertAdjacentHTML('afterend', '<div style="height: 1200px"></div>');
        window.scrollTo(0, 1000);
        document.querySelector('[data-testid="target"]')!.addEventListener('focus', () => window.scrollBy(0, 40));
      },
      { wrapper, body },
    );
  };

  test('passes: a wrapper with overflow: clip is not a scroll container', async ({ page }) => {
    await mountPage(page, { wrapper: 'overflow: clip', body: '' });
    await expectFocusRingInside(target(page));
    expect(await page.evaluate(() => window.scrollY)).toBe(1040);
  });

  test('passes: a body with overflow-x: hidden (given to the page) is the page', async ({ page }) => {
    await mountPage(page, { wrapper: '', body: 'overflow-x: hidden' });
    await expectFocusRingInside(target(page));
    expect(await page.evaluate(() => [window.scrollY, getComputedStyle(document.body).overflowY])).toEqual([1040, 'auto']);
  });

  test('passes: a sticky page column stays stuck while the page scrolls sideways', async ({ page }) => {
    await gotoStory(page, story('focus-inside-healthy'));
    await page.evaluate(() => {
      const row = document.querySelector('[data-testid="root"]')!;
      row.insertAdjacentHTML(
        'beforebegin',
        '<div style="display: flex; width: 3000px"><div style="position: sticky; left: 0; flex: none; width: 60px; height: 32px; background: #eef2f6; font: 14px/32px sans-serif">Sticky column</div></div>',
      );
      // Far enough from the left edge to stay in view after the scroll.
      (row as HTMLElement).style.marginLeft = '200px';
      document.querySelector('[data-testid="target"]')!.addEventListener('focus', () => window.scrollBy(40, 0));
    });
    await expectFocusRingInside(target(page));
    expect(await page.evaluate(() => window.scrollX)).toBe(40);
  });

  test('passes: a sticky first column stays stuck while its table scrolls sideways', async ({ page }) => {
    await gotoStory(page, story('focus-inside-healthy'));
    await page.evaluate(() => {
      const row = document.querySelector('[data-testid="root"]')!;
      row.insertAdjacentHTML(
        'beforebegin',
        '<div id="q-table" style="width: 200px; overflow: auto; display: flex"><div style="position: sticky; left: 0; flex: none; width: 60px; height: 32px; background: #eef2f6; font: 14px/32px sans-serif">Sticky column</div><div style="flex: none; width: 600px; height: 32px"></div></div>',
      );
      document.querySelector('[data-testid="target"]')!.addEventListener('focus', () => {
        document.querySelector('#q-table')!.scrollLeft += 40;
      });
    });
    await expectFocusRingInside(target(page));
    expect(await page.evaluate(() => document.querySelector('#q-table')!.scrollLeft)).toBe(40);
  });
});

test.describe('expectFocusRingInside: a sticky header whose scrollport does not follow the page', () => {
  // A 120px scroller with a sticky header (`top: 0`), stuck (the scroller starts scrolled by 80px), placed where the
  // page's scroll does not move it: in a fixed panel, or itself sticky and stuck to the page. The page starts scrolled
  // by 1000px. On focus the page scrolls by `pageY`, the scroller by `innerY` and the header's `top` becomes `top`.
  const scroller =
    '<div id="q-inner" style="height: 120px; overflow: auto; background: #fafafa"><div id="q-sticky" style="position: sticky; top: 0; height: 32px; background: #eef2f6; font: 14px/32px sans-serif">Sticky panel header</div><div style="height: 600px"></div></div>';
  const mountPanel = async (page: Page, where: 'fixed' | 'sticky', onFocus: { pageY: number; innerY: number; top?: string }) => {
    await gotoStory(page, story('focus-inside-healthy'));
    await page.evaluate(
      ({ where, scroller, pageY, innerY, top }) => {
        const row = document.querySelector('[data-testid="root"]')!;
        if (where === 'fixed') {
          row.insertAdjacentHTML('beforebegin', '<div style="height: 1200px"></div>');
          document.body.insertAdjacentHTML('beforeend', `<div style="position: fixed; top: 0; right: 0; width: 300px">${scroller}</div>`);
        } else {
          // Stuck to the top of the page above the row (the row stays below it, in view).
          row.insertAdjacentHTML('beforebegin', `<div style="height: 900px"></div><div style="position: sticky; top: 0; z-index: 1; width: 300px">${scroller}</div><div style="height: 400px"></div>`);
        }
        row.insertAdjacentHTML('afterend', '<div style="height: 1200px"></div>');
        const inner = document.querySelector('#q-inner') as HTMLElement;
        inner.scrollTop = 80;
        window.scrollTo(0, 1000);
        document.querySelector('[data-testid="target"]')!.addEventListener('focus', () => {
          window.scrollBy(0, pageY);
          inner.scrollTop += innerY;
          if (top) (document.querySelector('#q-sticky') as HTMLElement).style.top = top;
        });
      },
      { where, scroller, ...onFocus },
    );
  };
  const state = (page: Page) =>
    page.evaluate(() => [window.scrollY, document.querySelector('#q-inner')!.scrollTop, Math.round(document.querySelector('#q-sticky')!.getBoundingClientRect().top)]);

  for (const where of ['fixed', 'sticky'] as const) {
    const panel = where === 'fixed' ? 'a fixed panel' : 'a stuck sticky scroller';
    test(`passes: in ${panel}, the page scrolls down by 40px and the scroller up by 40px; the header stays stuck`, async ({ page }) => {
      await mountPanel(page, where, { pageY: 40, innerY: -40 });
      const before = await state(page);
      await expectFocusRingInside(target(page));
      expect(await state(page)).toEqual([1040, 40, before[2]]);
    });

    test(`passes: in ${panel}, only the page scrolls by 40px; the header does not move`, async ({ page }) => {
      await mountPanel(page, where, { pageY: 40, innerY: 0 });
      const before = await state(page);
      await expectFocusRingInside(target(page));
      expect(await state(page)).toEqual([1040, 80, before[2]]);
    });

    for (const [top, by] of [
      ['-20px', 20],
      ['-38px', 38],
    ] as const) {
      test(`fails: in ${panel}, the header jumps up ${by}px while the page scrolls down by 40px and the scroller up by 40px`, async ({ page }) => {
        await mountPanel(page, where, { pageY: 40, innerY: -40, top });
        const before = await state(page);
        await expect(expectFocusRingInside(target(page))).rejects.toThrow(
          new RegExp(`^expectFocusRingInside: focusing moved <div> "Sticky panel header" by ${by}\\.0px \\([^;]*\\)$`),
        );
        expect(await state(page)).toEqual([1040, 40, before[2]! - by]);
      });
    }

    test(`fails: in ${panel}, the header jumps up 20px while only the page scrolls by 40px`, async ({ page }) => {
      await mountPanel(page, where, { pageY: 40, innerY: 0, top: '-20px' });
      await expect(expectFocusRingInside(target(page))).rejects.toThrow(
        /^expectFocusRingInside: focusing moved <div> "Sticky panel header" by 20\.0px \(.*; its ancestors scrolled by 0, 40px as well, which is not counted\)$/,
      );
    });
  }
});

test.describe('expectFocusRingInside: a sticky table header that is not a direct child of its scroller', () => {
  // A 120px scroller with a table whose header cells are sticky (`top: 0`, in `table > thead > tr`), stuck (the scroller
  // starts scrolled by 80px), below a tall spacer: the page starts scrolled by 1000px. On focus the page scrolls down by
  // 40px, the scroller up by 40px and the header cell's `top` becomes `top`.
  const mountTable = async (page: Page, top?: string) => {
    await gotoStory(page, story('focus-inside-healthy'));
    await page.evaluate((top) => {
      const row = document.querySelector('[data-testid="root"]')!;
      row.insertAdjacentHTML(
        'beforebegin',
        '<div style="height: 1200px"></div><div id="q-inner" style="height: 120px; overflow: auto"><table style="border-collapse: collapse; width: 300px"><thead><tr><th id="q-th" style="position: sticky; top: 0; height: 32px; background: #eef2f6; font: 14px/32px sans-serif">Sticky cell</th></tr></thead><tbody><tr><td style="height: 600px">Body</td></tr></tbody></table></div>',
      );
      row.insertAdjacentHTML('afterend', '<div style="height: 1200px"></div>');
      const inner = document.querySelector('#q-inner') as HTMLElement;
      inner.scrollTop = 80;
      window.scrollTo(0, 1000);
      document.querySelector('[data-testid="target"]')!.addEventListener('focus', () => {
        window.scrollBy(0, 40);
        inner.scrollTop -= 40;
        if (top) (document.querySelector('#q-th') as HTMLElement).style.top = top;
      });
    }, top);
  };
  const state = (page: Page) => page.evaluate(() => [window.scrollY, document.querySelector('#q-inner')!.scrollTop]);

  test('passes: the page scrolls down by 40px and the scroller up by 40px; the header cell stays stuck in the scroller', async ({ page }) => {
    await mountTable(page);
    await expectFocusRingInside(target(page));
    expect(await state(page)).toEqual([1040, 40]);
  });

  test('fails: the header cell jumps up 20px in the scroller on top of the same scrolls', async ({ page }) => {
    await mountTable(page, '-20px');
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(/^expectFocusRingInside: focusing moved <th> "Sticky cell" by 60\.0px \([^;]*\)$/);
    expect(await state(page)).toEqual([1040, 40]);
  });
});

test.describe('expectFocusRingInside: a sticky header in a body that scrolls itself', () => {
  // The root keeps its own overflow (`root`: not `visible`, so the body's is not given to the viewport), the body
  // scrolls (`overflow: auto`, as tall as the viewport): the page (`window.scrollY`) stays 0. A sticky header (`top: 0`)
  // in the body, stuck (the body starts scrolled by 1000px); on focus the body scrolls by 40px and the header's `top`
  // becomes `top`.
  const mountBody = async (page: Page, top?: string, root = 'overflow: hidden') => {
    await gotoStory(page, story('focus-inside-healthy'));
    await page.evaluate(({ top, root }) => {
      document.documentElement.style.cssText += `${root}; height: 100%`;
      document.body.style.cssText += 'overflow: auto; height: 100%; margin: 0; box-sizing: border-box';
      const row = document.querySelector('[data-testid="root"]')!;
      row.insertAdjacentHTML(
        'beforebegin',
        '<div style="height: 900px"></div><div id="q-sticky" style="position: sticky; top: 0; height: 32px; background: #eef2f6; font: 14px/32px sans-serif">Sticky body header</div><div style="height: 300px"></div>',
      );
      row.insertAdjacentHTML('afterend', '<div style="height: 1200px"></div>');
      document.body.scrollTop = 1000;
      document.querySelector('[data-testid="target"]')!.addEventListener('focus', () => {
        document.body.scrollTop += 40;
        if (top) (document.querySelector('#q-sticky') as HTMLElement).style.top = top;
      });
    }, { top, root });
  };
  const state = (page: Page) => page.evaluate(() => [window.scrollY, document.body.scrollTop]);

  test('passes: the body scrolls by 40px and the header stays stuck', async ({ page }) => {
    await mountBody(page);
    await expectFocusRingInside(target(page));
    expect(await state(page)).toEqual([0, 1040]);
  });

  test('passes: the same with a root that clips sideways only (`overflow-x: clip`, `overflow-y: visible`)', async ({ page }) => {
    await mountBody(page, undefined, 'overflow-x: clip');
    expect(await page.evaluate(() => [getComputedStyle(document.documentElement).overflowX, getComputedStyle(document.documentElement).overflowY])).toEqual(['clip', 'visible']);
    await expectFocusRingInside(target(page));
    expect(await state(page)).toEqual([0, 1040]);
  });

  test('fails: the header jumps 8px down while the body scrolls by 40px', async ({ page }) => {
    await mountBody(page, '8px');
    await expect(expectFocusRingInside(target(page))).rejects.toThrow(
      /^expectFocusRingInside: focusing moved <div> "Sticky body header" by 48\.0px \(.*; its ancestors scrolled by 0, 40px as well, which is not counted\)$/,
    );
    expect(await state(page)).toEqual([0, 1040]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Pure verdicts: the boundaries, without a browser.

const box = (l: number, t: number, r: number, b: number): FocusBox => ({ l, t, r, b });
const SIDES = ['top', 'right', 'bottom', 'left'] as const;
const BLUE = 'rgb(10, 110, 209)';
const outlineBands = (width: number, offset: number, colour = BLUE, style = 'solid'): FocusRingBand[] =>
  SIDES.map((side) => ({ side, from: offset, to: offset + width, colour, kind: 'outline', style, what: `a ${style} outline of ${width}px` }));
const insetBands = (width: number, colour = BLUE, from = -width): FocusRingBand[] =>
  SIDES.map((side) => ({ side, from, to: from + width, colour, kind: 'inset', style: 'solid', what: 'an inset box-shadow' }));
const outerBands = (reach: number, colour = BLUE): FocusRingBand[] =>
  SIDES.map((side) => ({ side, from: 0, to: reach, colour, kind: 'outer', style: 'solid', what: 'a box-shadow ring' }));
const borderBands = (width: number, colour = BLUE): FocusRingBand[] =>
  SIDES.map((side) => ({ side, from: -width, to: 0, colour, kind: 'border', style: 'solid', what: 'its border' }));
const part = (over: Partial<FocusRingPart> = {}): FocusRingPart => ({
  part: 'element',
  present: true,
  ringSignature: 'none',
  paintSignature: 'white',
  bands: [],
  glows: [],
  radius: 0,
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
  targetId: -1,
  ownerId: -1,
  layout: [],
  obstacles: [],
  unmeasurable: null,
  ...over,
});
const ring = (offset: number, width = 2, colour = BLUE) => part({ ringSignature: `ring ${offset} ${width} ${colour}`, bands: outlineBands(width, offset, colour) });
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
      const shadow = part({ ringSignature: 'inset', bands: insetBands(2), box: b });
      expect(analyseFocusRing(base, focusedWith(shadow)), name).toMatch(/lies 1\.0px outside/);
    }
  });

  test('allowOutset: the line may start up to allowOutset px out (plus the tolerance)', () => {
    expect(analyseFocusRing(snapshot(), focusedWith(ring(2)), { allowOutset: 2 })).toBeNull();
    expect(analyseFocusRing(snapshot(), focusedWith(ring(2.5)), { allowOutset: 2 })).toBeNull();
    expect(analyseFocusRing(snapshot(), focusedWith(ring(2.6)), { allowOutset: 2 })).toMatch(
      /the ring lies 4\.6px outside the border box of the owner <button>, more than allowOutset 2px plus its 2px line/,
    );
    // A box-shadow is a line from the box edge outward: it starts at 0, so 2.6px of it is inside allowOutset 2.
    expect(analyseFocusRing(snapshot(), focusedWith(part({ ringSignature: 's', bands: outerBands(2.6) })), { allowOutset: 2 })).toBeNull();
    // The outermost run of line counts: a 1px shadow on the box and a 2px outline that starts 2.6px out fail.
    const split = part({ ringSignature: 's', bands: [...outerBands(1), ...outlineBands(2, 2.6)] });
    expect(analyseFocusRing(snapshot(), focusedWith(split), { allowOutset: 2 })).toMatch(/lies 4\.6px outside .*plus its 2px line/);
    // Every side is checked: the outermost run of each side.
    for (const side of SIDES) {
      const bands = [...outlineBands(2, 0).filter((b) => b.side !== side), ...outlineBands(2, 2.6).filter((b) => b.side === side)];
      expect(analyseFocusRing(snapshot(), focusedWith(part({ ringSignature: side, bands })), { allowOutset: 2 }), side).toMatch(/lies 4\.6px outside/);
    }
  });

  test('an outer box-shadow counts outward, an inset one does not', () => {
    expect(analyseFocusRing(snapshot(), focusedWith(part({ ringSignature: 's', bands: outerBands(3) })))).toMatch(/lies 3\.0px outside/);
    expect(analyseFocusRing(snapshot(), focusedWith(part({ ringSignature: 's', bands: insetBands(2) })))).toBeNull();
  });

  test('the outer edge of every side counts for "outside"', () => {
    for (const side of SIDES) {
      const bands = [...outlineBands(2, -2).filter((b) => b.side !== side), ...outlineBands(2, -1).filter((b) => b.side === side)];
      expect(analyseFocusRing(snapshot(), focusedWith(part({ ringSignature: side, bands }))), side).toMatch(/lies 1\.0px outside/);
    }
  });

  test('the border of a pseudo-element is a ring; a pseudo-element that is not present draws nothing', () => {
    const after = pseudo('::after', { present: true, ringSignature: 'after on', bands: borderBands(2), box: box(101, 101, 199, 139) });
    expect(analyseFocusRing(snapshot(), snapshot({ owner: [part(), pseudo('::before'), after] }))).toBeNull();
    const absent = pseudo('::after', { present: false, ringSignature: 'after off', bands: borderBands(2), box: null });
    expect(analyseFocusRing(snapshot(), snapshot({ owner: [part(), pseudo('::before'), absent] }))).toMatch(/draws no focus indicator/);
    expect(analyseFocusRing(snapshot(), focusedWith(part({ ringSignature: 'b' })))).toMatch(/draws no focus indicator/);
  });

  test('a ::before ring is read as well as an ::after one', () => {
    const before = pseudo('::before', { present: true, ringSignature: 'before on', bands: outlineBands(2, 0), box: box(100, 100, 200, 140) });
    expect(analyseFocusRing(snapshot(), snapshot({ owner: [part(), before, pseudo('::after')] }))).toMatch(/lies 2\.0px outside/);
  });

  test('a ring drawn by a part whose box cannot be measured is named, never guessed', () => {
    const after = pseudo('::after', { present: true, ringSignature: 'on', bands: outlineBands(2, -2), box: null, boxError: 'it has position: static' });
    expect(analyseFocusRing(snapshot(), snapshot({ owner: [part(), pseudo('::before'), after] }))).toMatch(
      /^cannot measure the ring drawn by the ::after of the owner <button>: it has position: static$/,
    );
    const noReason = pseudo('::after', { present: true, ringSignature: 'on', bands: outlineBands(2, -2), box: null });
    expect(analyseFocusRing(snapshot(), snapshot({ owner: [part(), pseudo('::before'), noReason] }))).toMatch(/: no box$/);
  });

  test('a scaled, rotated or masked owner cannot be measured', () => {
    expect(analyseFocusRing(snapshot(), focusedWith(ring(-2), { unmeasurable: 'the owner is scaled' }))).toBe('cannot measure the ring of the owner <button>: the owner is scaled');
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

  test('the ring box is measured side by side: a -4px ring with a 1px neighbour on each side passes, one side at -1px fails', () => {
    for (const side of SIDES) {
      const ob = side === 'left' ? box(90, 100, 100, 140) : side === 'right' ? box(200, 100, 210, 140) : side === 'top' ? box(100, 90, 200, 100) : box(100, 140, 200, 150);
      expect(analyseFocusRing(snapshot(), snapshot({ ...focusedWith(ring(-4)), obstacles: [{ what: 'X', box: ob }] })), side).toBeNull();
      const bands = [...outlineBands(2, -4).filter((b) => b.side !== side), ...outlineBands(2, -2.4).filter((b) => b.side === side)];
      expect(analyseFocusRing(snapshot(), snapshot({ ...focusedWith(part({ ringSignature: side, bands })), obstacles: [{ what: 'X', box: ob }] })), side).toMatch(
        /ring 0\.4px from X/,
      );
    }
  });

  test('what lies within the ring is measured from the inner edge of the line: touching it fails, 12px inside passes', () => {
    // Owner 100..200 x 100..140, a -2px ring: the inner edge of the line is 102..198 x 102..138.
    const at = (ob: FocusBox, over: Partial<FocusSnapshot> = {}) => analyseFocusRing(snapshot(), snapshot({ ...focusedWith(ring(-2)), obstacles: [{ what: 'Icon', box: ob }], ...over }));
    expect(at(box(182, 112, 198, 128))).toBe('ring 0.0px from Icon (inside it, by its right side); it needs at least 1px');
    expect(at(box(170, 112, 186, 128))).toBeNull();
    // 1px from the line passes, 0.5px passes (tolerance), 0.4px fails.
    expect(at(box(181, 112, 197, 128))).toBeNull();
    expect(at(box(181.5, 112, 197.5, 128))).toBeNull();
    expect(at(box(181.6, 112, 197.6, 128))).toMatch(/^ring 0\.4px from Icon \(inside it, by its right side\)/);
    // Each side of the line, from inside.
    expect(at(box(110, 102, 120, 120))).toMatch(/ring 0\.0px from Icon \(inside it, by its top side\)/);
    expect(at(box(110, 120, 120, 138))).toMatch(/ring 0\.0px from Icon \(inside it, by its bottom side\)/);
    expect(at(box(102, 112, 120, 128))).toMatch(/ring 0\.0px from Icon \(inside it, by its left side\)/);
    for (const ob of [box(103, 103, 197, 137)]) expect(at(ob)).toBeNull();
    // A stepper 1px inside the owner's 1px border reaches 1px into the line: its real depth, not the rectangle's.
    expect(at(box(170, 101, 199, 139))).toBe('ring overlaps Icon by 1.0px (inside it, by its top side); it needs at least 1px');
    // With allowOutset (a line from 0 to 2px out) the inner edge is the owner's box, and 2px are needed.
    const outset = (ob: FocusBox) => analyseFocusRing(snapshot(), snapshot({ ...focusedWith(ring(0)), obstacles: [{ what: 'Icon', box: ob }] }), { allowOutset: 2 });
    expect(outset(box(180, 110, 198, 130))).toBeNull();
    expect(outset(box(180, 110, 198.6, 130))).toMatch(/^ring 1\.4px from Icon \(inside it, by its right side\); it needs at least 2px/);
  });

  test('what reaches the outer edge of the ring is measured on the whole rectangle, on each side', () => {
    const at = (ob: FocusBox) => analyseFocusRing(snapshot(), snapshot({ ...focusedWith(ring(-2)), obstacles: [{ what: 'X', box: ob }] }));
    expect(at(box(100, 110, 120, 130))).toBe('ring overlaps X by 20.0px (overlapping it); it needs at least 1px');
    expect(at(box(110, 100, 130, 120))).toBe('ring overlaps X by 20.0px (overlapping it); it needs at least 1px');
    expect(at(box(180, 110, 200, 130))).toBe('ring overlaps X by 20.0px (overlapping it); it needs at least 1px');
    expect(at(box(110, 120, 130, 140))).toBe('ring overlaps X by 20.0px (overlapping it); it needs at least 1px');
  });

  test('the inner edge is the innermost line of a side: a box between two lines is in the line', () => {
    // A 2px outline at -2px and a 2px inset box-shadow from -4px to -2px: the line is 4px deep.
    const deep = part({ ringSignature: 'deep', bands: [...outlineBands(2, -2), ...insetBands(2, BLUE, -4)] });
    const at = (ob: FocusBox) => analyseFocusRing(snapshot(), snapshot({ ...focusedWith(deep), obstacles: [{ what: 'X', box: ob }] }));
    expect(at(box(180, 110, 195, 130))).toBeNull();
    expect(at(box(180, 110, 197, 130))).toBe('ring overlaps X by 1.0px (inside it, by its right side); it needs at least 1px');
    // Each side reads its own inner edge: a -4px line on the left only, -2px elsewhere.
    const left = part({ ringSignature: 'left', bands: [...outlineBands(2, -2).filter((b) => b.side !== 'left'), ...outlineBands(2, -4).filter((b) => b.side === 'left')] });
    const onLeft = (ob: FocusBox) => analyseFocusRing(snapshot(), snapshot({ ...focusedWith(left), obstacles: [{ what: 'X', box: ob }] }));
    expect(onLeft(box(105, 110, 120, 130))).toBeNull();
    expect(onLeft(box(104, 110, 120, 130))).toMatch(/^ring 0\.0px from X \(inside it, by its left side\)/);
    expect(onLeft(box(180, 110, 197, 130))).toBeNull();
  });

  test('an owner without a box (display: contents) is named as such, before anything else', () => {
    const contents = snapshot({ ...focusedWith(ring(-2)), ownerIsTarget: false, ownerId: 3, ownerName: '<span data-testid="owner">', layout: [entry(3, null)] });
    expect(analyseFocusRing(snapshot(), contents)).toBe(
      'the owner <span data-testid="owner"> has no box (display: contents, or not rendered): it cannot draw a ring; pass the element that draws it as `owner`',
    );
    // Rendered: the usual verdict.
    const rendered = [entry(3, box(100, 100, 200, 140))];
    expect(analyseFocusRing(snapshot({ layout: rendered, ownerId: 3 }), { ...contents, layout: rendered })).toBeNull();
    // Another element without a box is not the owner.
    expect(analyseFocusRing(snapshot(), { ...contents, layout: [entry(4, null)] })).toBeNull();
  });

  test('the union of the parts is the ring: an ::after ring 3px out of a -2px outline fails', () => {
    const after = pseudo('::after', { present: true, ringSignature: 'on', bands: outlineBands(2, -2), box: box(97, 100, 200, 140) });
    expect(analyseFocusRing(snapshot(), snapshot({ owner: [ring(-2), pseudo('::before'), after] }))).toMatch(/lies 3\.0px outside/);
  });

  test('the target ring counts only with an explicit owner, and only when it changes on focus', () => {
    const cell = (targetBands: FocusRingBand[]) => snapshot({ ...focusedWith(ring(-2)), ownerIsTarget: false, target: part({ bands: targetBands }) });
    const unfocusedCell = (targetBands: FocusRingBand[]) => snapshot({ ownerIsTarget: false, target: part({ bands: targetBands }) });
    expect(analyseFocusRing(unfocusedCell([]), cell(outlineBands(2, -2)))).toMatch(/the target draws its own focus indicator/);
    expect(analyseFocusRing(unfocusedCell(outlineBands(2, -2)), cell(outlineBands(2, -2)))).toBeNull();
    // The owner is the target: its ring is the ring, not a second one.
    expect(analyseFocusRing(snapshot({ target: part() }), snapshot({ ...focusedWith(ring(-2)), target: part({ bands: outlineBands(2, -2) }) }))).toBeNull();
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

  test('the thinnest side counts and is named; a side with no line is 0px', () => {
    for (const side of SIDES) {
      const bands = [...insetBands(2).filter((b) => b.side !== side), ...insetBands(1).filter((b) => b.side === side)];
      expect(analyseFocusRing(snapshot(), focusedWith(part({ ringSignature: side, bands }))), side).toMatch(
        new RegExp(`is 1\\.0px wide \\(an inset box-shadow, 1px on the ${side}\\)`),
      );
      const open = insetBands(2).filter((b) => b.side !== side);
      expect(analyseFocusRing(snapshot(), focusedWith(part({ ringSignature: side, bands: open }))), side).toMatch(
        new RegExp(`is 0\\.0px wide \\(an inset box-shadow, 0px on the ${side}\\)`),
      );
    }
  });

  test('the widest part that draws the ring counts; a pseudo-element is named', () => {
    const after = (line: number, colour = BLUE) =>
      pseudo('::after', { present: true, ringSignature: `after ${line} ${colour}`, bands: outlineBands(line, -2, colour), box: box(100, 100, 200, 140) });
    // A 1px outline on the element and a 2px ring on the ::after: the 2px line is there.
    expect(analyseFocusRing(snapshot(), snapshot({ owner: [ring(-2, 1), pseudo('::before'), after(2)] }))).toBeNull();
    expect(analyseFocusRing(snapshot(), snapshot({ owner: [ring(-2, 2), pseudo('::before'), after(1)] }))).toBeNull();
    expect(analyseFocusRing(snapshot(), snapshot({ owner: [part(), pseudo('::before'), after(1)] }))).toMatch(
      /the focus line of the ::after of the owner <button> is 1\.0px wide \(a solid outline of 1px\)/,
    );
    // A part that does not change on focus is not the ring, whatever its line.
    expect(
      analyseFocusRing(snapshot({ owner: [ring(-2, 2), pseudo('::before'), pseudo('::after')] }), snapshot({ owner: [ring(-2, 2), pseudo('::before'), after(1, 'red')] })),
    ).toMatch(/the ::after of the owner <button> is 1\.0px wide/);
  });

  test('two separate lines on the same side: the widest one counts, in either order and in either colour', () => {
    // A 2px outline at -2px and a 1px inset line 4px deeper: two runs, the 1px one first from the inside.
    const twoRuns = (deepColour: string) =>
      part({ ringSignature: `two ${deepColour}`, bands: [...outlineBands(2, -2), ...insetBands(1, deepColour, -6)] });
    expect(analyseFocusRing(snapshot(), focusedWith(twoRuns(BLUE)))).toBeNull();
    expect(analyseFocusRing(snapshot(), focusedWith(twoRuns('rgb(200, 0, 0)')))).toBeNull();
    // Both lines 1px: no run reaches 2px.
    const thin = part({ ringSignature: 'thin', bands: [...outlineBands(1, -1), ...insetBands(1, BLUE, -6)] });
    expect(analyseFocusRing(snapshot(), focusedWith(thin))).toMatch(/is 1\.0px wide/);
  });

  test('with an explicit owner, a target that adds a single line (an underline on one side) draws its own indicator', () => {
    const underline: FocusRingBand[] = [{ side: 'bottom', from: -2, to: 0, colour: BLUE, kind: 'inset', style: 'solid', what: 'an inset box-shadow' }];
    const focused = snapshot({ ...focusedWith(ring(-2)), ownerIsTarget: false, target: part({ bands: underline }) });
    const unfocused = snapshot({ ownerIsTarget: false, target: part() });
    expect(analyseFocusRing(unfocused, focused)).toMatch(/the target draws its own focus indicator as well as the owner/);
  });
});

test.describe('analyseFocusRing (pure): only what the focus adds is the ring', () => {
  test('a permanent 2px inset selection plus a 1px outline on focus is a 1px ring', () => {
    const selected = part({ ringSignature: 'selected', bands: insetBands(2) });
    const focused = part({ ringSignature: 'selected focus', bands: [...insetBands(2), ...outlineBands(1, -4)] });
    expect(analyseFocusRing(focusedWith(selected), focusedWith(focused))).toMatch(/^the focus line of the owner <button> is 1\.0px wide \(a solid outline of 1px\)/);
    // The same 2px inset ring added on focus, with the 1px outline: the 2px line is there.
    expect(analyseFocusRing(snapshot(), focusedWith(focused))).toBeNull();
  });

  test('a permanent elevation is not the ring: an owner with an outer shadow and a -2px ring on focus passes', () => {
    const elevated = part({ ringSignature: 'e', bands: outerBands(4, 'rgba(0, 0, 0, 0.2)') });
    const focused = part({ ringSignature: 'e f', bands: [...outerBands(4, 'rgba(0, 0, 0, 0.2)'), ...outlineBands(2, -2)] });
    expect(analyseFocusRing(focusedWith(elevated), focusedWith(focused))).toBeNull();
  });

  test('a line that thickens in the same colour counts by what it adds; in another colour, all of it', () => {
    const thick = (w: number, colour = BLUE) => part({ ringSignature: `${w} ${colour}`, bands: insetBands(w, colour) });
    expect(analyseFocusRing(focusedWith(thick(2)), focusedWith(thick(3)))).toMatch(/is 1\.0px wide \(an inset box-shadow, 1px on the top\)/);
    expect(analyseFocusRing(focusedWith(thick(2, 'rgb(128, 128, 128)')), focusedWith(thick(2)))).toBeNull();
    // Only the same side is subtracted: a permanent line at the top does not hide the bottom.
    const top = part({ ringSignature: 'top', bands: insetBands(2).filter((b) => b.side === 'top') });
    expect(analyseFocusRing(focusedWith(top), focusedWith(thick(2)))).toMatch(/is 0\.0px wide \(an inset box-shadow, 0px on the top\)/);
  });

  test('a line already there in the middle of the new one splits it: 1px on each side of it is not 2px', () => {
    const middle = part({ ringSignature: 'm', bands: insetBands(1, BLUE, -2) });
    expect(analyseFocusRing(focusedWith(middle), focusedWith(part({ ringSignature: 'f', bands: [...insetBands(1, BLUE, -2), ...insetBands(3)] })))).toMatch(
      /is 1\.0px wide/,
    );
    // Covering the inner end or the outer end of a 4px line leaves 3px.
    const four = focusedWith(part({ ringSignature: 'f', bands: insetBands(4) }));
    expect(analyseFocusRing(focusedWith(part({ ringSignature: 'i', bands: insetBands(1, BLUE, -4) })), four)).toBeNull();
    expect(analyseFocusRing(focusedWith(part({ ringSignature: 'o', bands: insetBands(1, BLUE, -1) })), four)).toBeNull();
    // Covering 3px of it at either end leaves 1px.
    expect(analyseFocusRing(focusedWith(part({ ringSignature: 'i', bands: insetBands(3, BLUE, -4) })), four)).toMatch(/is 1\.0px wide/);
    expect(analyseFocusRing(focusedWith(part({ ringSignature: 'o', bands: insetBands(3, BLUE, -3) })), four)).toMatch(/is 1\.0px wide/);
  });

  test('the same line in the same colour elsewhere hides nothing; one exactly in place hides it all', () => {
    expect(analyseFocusRing(focusedWith(ring(-6, 2)), focusedWith(ring(-2, 2)))).toBeNull();
    expect(analyseFocusRing(focusedWith(ring(-2, 2)), focusedWith(part({ ringSignature: 'changed', bands: outlineBands(2, -2) })))).toMatch(
      /draws no focus indicator: the lines it draws on focus are already there without focus, in the same colour and place/,
    );
  });

  test('a line already there apart from the new one (deeper, or further out) hides none of it', () => {
    expect(analyseFocusRing(focusedWith(ring(-6, 2)), focusedWith(ring(-1, 1)))).toMatch(/is 1\.0px wide/);
    expect(analyseFocusRing(focusedWith(part({ ringSignature: 'out', bands: outlineBands(2, 1) })), focusedWith(ring(-1, 1)))).toMatch(/is 1\.0px wide/);
  });

  test('a line is one colour: two 1px lines of two colours side by side are not a 2px line; two of the same colour are', () => {
    const two = (c1: string, c2: string) => part({ ringSignature: `${c1} ${c2}`, bands: [...insetBands(1, c1, -1), ...insetBands(1, c2, -2)] });
    expect(analyseFocusRing(snapshot(), focusedWith(two(BLUE, 'rgb(255, 255, 255)')))).toMatch(/is 1\.0px wide/);
    expect(analyseFocusRing(snapshot(), focusedWith(two(BLUE, BLUE)))).toBeNull();
    // Of several shadows of one colour the one that reaches furthest counts.
    expect(analyseFocusRing(snapshot(), focusedWith(part({ ringSignature: 's', bands: [...insetBands(2), ...insetBands(1)] })))).toBeNull();
    expect(analyseFocusRing(snapshot(), focusedWith(part({ ringSignature: 's', bands: [...insetBands(1), ...insetBands(2)] })))).toBeNull();
  });

  test('a dotted, dashed or auto line is not a solid line; double is', () => {
    for (const style of ['dotted', 'dashed', 'auto', 'groove']) {
      expect(analyseFocusRing(snapshot(), focusedWith(part({ ringSignature: style, bands: outlineBands(2, -2, BLUE, style) }))), style).toBe(
        `the focus line of the owner <button> is not a solid line (a ${style} outline of 2px); design principle 6 asks for a solid 2px line`,
      );
    }
    expect(analyseFocusRing(snapshot(), focusedWith(part({ ringSignature: 'double', bands: outlineBands(2, -2, BLUE, 'double') })))).toBeNull();
  });

  test('a glow is not a line; the same outline or glow with and without focus is not an indicator', () => {
    const glow = 'rgb(10, 110, 209) 0px 0px 4px 0px';
    expect(analyseFocusRing(snapshot(), focusedWith(part({ ringSignature: 'g', glows: [glow] })))).toBe(
      'the owner <button> draws no focus line: only a blurred box-shadow (a glow) appears on focus, and a blur is not a line',
    );
    const permanent = part({ ringSignature: 'p', glows: [glow] });
    expect(analyseFocusRing(focusedWith(permanent), focusedWith(permanent))).toMatch(/its outline\/box-shadow is the same with and without focus/);
    // A glow on a pseudo-element that is not present is nothing.
    const absent = pseudo('::after', { present: false, glows: [glow] });
    expect(analyseFocusRing(snapshot(), snapshot({ owner: [part(), pseudo('::before'), absent] }))).toMatch(/draws no focus indicator \(no visible outline/);
    // The glow was there, on a part that was not present: it appears with it.
    const shown = pseudo('::after', { present: true, ringSignature: 'on', glows: [glow], box: box(100, 100, 200, 140) });
    expect(analyseFocusRing(snapshot({ owner: [part(), pseudo('::before'), absent] }), snapshot({ owner: [part(), pseudo('::before'), shown] }))).toMatch(
      /only a blurred box-shadow \(a glow\) appears on focus/,
    );
  });
});

const entry = (id: number, b: FocusBox | null, over: Partial<FocusLayoutEntry> = {}): FocusLayoutEntry => ({ id, parent: -1, what: `E${id}`, box: b, flow: b !== null, ...over });

test.describe('analyseFocusLayout (pure): what appears, disappears or moves on focus', () => {
  const withLayout = (layout: FocusLayoutEntry[], over: Partial<FocusSnapshot> = {}) => snapshot({ layout, ...over });

  test('shift: 0.5px is tolerated, 0.6px is a move; every edge counts', () => {
    const before = withLayout([entry(0, box(0, 0, 10, 10), { what: 'N' })]);
    const after = (b: FocusBox) => snapshot({ ...focusedWith(ring(-2)), layout: [entry(0, b, { what: 'N' })] });
    expect(analyseFocusRing(before, after(box(0.5, 0, 10.5, 10)))).toBeNull();
    expect(analyseFocusRing(before, after(box(0.6, 0, 10, 10)))).toMatch(/focusing moved N by 0\.6px \(0\.0, 0\.0, 10\.0, 10\.0 -> 0\.6, 0\.0, 10\.0, 10\.0\)/);
    expect(analyseFocusRing(before, after(box(0, 0.6, 10, 10)))).toMatch(/moved N/);
    expect(analyseFocusRing(before, after(box(0, 0, 10.6, 10)))).toMatch(/moved N/);
    expect(analyseFocusRing(before, after(box(0, 0, 10, 10.6)))).toMatch(/moved N/);
    expect(analyseFocusRing(before, after(box(-0.6, 0, 10, 10)))).toMatch(/moved N by 0\.6px/);
  });

  test('what appears in the flow fails, named once (its topmost element); out of flow it may appear', () => {
    const parent = entry(0, box(0, 0, 100, 100));
    expect(analyseFocusLayout(withLayout([parent]), withLayout([parent, entry(1, box(0, 50, 100, 90), { parent: 0, what: '<p> "Hint"' })]))).toBe(
      'focusing made <p> "Hint" appear in the flow (it was not rendered without focus): what appears on focus must not take room (design principle 1)',
    );
    // Rendered but not shown before (display: none): the same.
    expect(analyseFocusLayout(withLayout([parent, entry(1, null, { parent: 0 })]), withLayout([parent, entry(1, box(0, 50, 100, 90), { parent: 0 })]))).toMatch(/made E1 appear/);
    // A hint inside a box that appears: the box is named.
    const shownBox = entry(1, box(0, 50, 100, 90), { parent: 0 });
    expect(analyseFocusLayout(withLayout([parent]), withLayout([parent, entry(2, box(0, 50, 50, 60), { parent: 1 }), shownBox]))).toMatch(/made E1 appear/);
    // Absolutely or fixed positioned: no room taken.
    expect(analyseFocusLayout(withLayout([parent]), withLayout([parent, entry(1, box(0, 50, 100, 90), { parent: 0, flow: false })]))).toBeNull();
    // Inside an absolutely positioned box that appears (a tooltip and its text): nothing to report.
    expect(
      analyseFocusLayout(withLayout([parent]), withLayout([parent, entry(1, box(0, 50, 100, 90), { parent: 0, flow: false }), entry(2, box(0, 50, 50, 60), { parent: 1 })])),
    ).toBeNull();
  });

  test('what disappears from the flow fails, named once; out of flow it may disappear', () => {
    const parent = entry(0, box(0, 0, 100, 100));
    const hint = entry(1, box(0, 50, 100, 90), { parent: 0, what: '<p> "Hint"' });
    expect(analyseFocusLayout(withLayout([parent, hint]), withLayout([parent, entry(1, null, { parent: 0 })]))).toBe(
      'focusing made <p> "Hint" disappear from the flow (it was rendered without focus): what disappears on focus must not give room back (design principle 1)',
    );
    // Removed from the DOM: missing from the second snapshot.
    expect(analyseFocusLayout(withLayout([parent, hint]), withLayout([parent]))).toMatch(/made <p> "Hint" disappear/);
    // Its child goes with it: the hint is named, not the child.
    const child = entry(2, box(0, 50, 50, 60), { parent: 1 });
    expect(analyseFocusLayout(withLayout([parent, hint, child]), withLayout([parent]))).toMatch(/made <p> "Hint" disappear/);
    expect(analyseFocusLayout(withLayout([parent, { ...hint, flow: false }]), withLayout([parent]))).toBeNull();
    // An absolutely positioned box that closes with its text in flow inside it (a tooltip): nothing to report.
    expect(analyseFocusLayout(withLayout([parent, { ...hint, flow: false }, child]), withLayout([parent]))).toBeNull();
  });

  test('leaving or entering the flow fails', () => {
    const a = entry(0, box(0, 0, 100, 20), { what: 'X' });
    expect(analyseFocusLayout(withLayout([a]), withLayout([{ ...a, flow: false }]))).toBe('focusing took X out of the flow (absolutely or fixed positioned on focus)');
    expect(analyseFocusLayout(withLayout([{ ...a, flow: false }]), withLayout([a]))).toBe('focusing put X into the flow (absolutely or fixed positioned without focus)');
  });

  test('what moves with its parent is not reported apart; out of flow, moves are free', () => {
    const p0 = entry(0, box(0, 0, 100, 100), { what: 'P' });
    const c0 = entry(1, box(10, 10, 20, 20), { parent: 0, what: 'C' });
    const moved = (d: number, flow = true) => [
      entry(0, box(0, d, 100, 100 + d), { what: 'P', flow }),
      entry(1, box(10, 10 + d, 20, 20 + d), { parent: 0, what: 'C' }),
    ];
    expect(analyseFocusLayout(withLayout([p0, c0]), withLayout(moved(4)))).toMatch(/^focusing moved P by 4\.0px/);
    // The parent is absolutely positioned (a tooltip that moves): its content moves with it, nothing to report.
    expect(analyseFocusLayout(withLayout([{ ...p0, flow: false }, c0]), withLayout(moved(4, false)))).toBeNull();
    // A parent that grows at the bottom: the child did not move with it, but did not move either.
    expect(analyseFocusLayout(withLayout([p0, c0]), withLayout([entry(0, box(0, 0, 100, 120), { what: 'P' }), c0]))).toMatch(/^focusing moved P by 20\.0px/);
    // A child that moves inside a parent that does not: the child.
    expect(analyseFocusLayout(withLayout([p0, c0]), withLayout([p0, entry(1, box(10, 14, 20, 24), { parent: 0, what: 'C' })]))).toMatch(/^focusing moved C by 4\.0px/);
    // A child that grows at the right as much as its parent is a resize, not a move with it: the child is named.
    expect(analyseFocusLayout(withLayout([p0, c0]), withLayout([entry(0, box(0, 0, 104, 100), { what: 'P' }), entry(1, box(10, 10, 24, 20), { parent: 0, what: 'C' })]))).toMatch(
      /^focusing moved C by 4\.0px/,
    );
    // The same at the bottom.
    expect(analyseFocusLayout(withLayout([p0, c0]), withLayout([entry(0, box(0, 0, 100, 104), { what: 'P' }), entry(1, box(10, 10, 20, 24), { parent: 0, what: 'C' })]))).toMatch(
      /^focusing moved C by 4\.0px/,
    );
    // The child moved with its parent but by a different amount on one edge: reported.
    expect(analyseFocusLayout(withLayout([p0, c0]), withLayout([entry(0, box(0, 4, 100, 104), { what: 'P' }), entry(1, box(10, 14, 21, 24), { parent: 0, what: 'C' })]))).toMatch(
      /^focusing moved C by 4\.0px/,
    );
  });

  test('the target, then the owner, then the innermost element moved is named', () => {
    const before = [entry(0, box(0, 0, 100, 100), { what: 'Row' }), entry(1, box(0, 0, 40, 20), { parent: 0, what: 'Target' }), entry(2, box(50, 0, 90, 20), { parent: 0, what: 'Owner' })];
    const grown = [entry(0, box(0, 0, 100, 110), { what: 'Row' }), entry(1, box(0, 0, 44, 20), { parent: 0, what: 'Target' }), entry(2, box(54, 0, 94, 20), { parent: 0, what: 'Owner' })];
    expect(analyseFocusLayout(withLayout(before, { targetId: 1, ownerId: 2 }), withLayout(grown, { targetId: 1, ownerId: 2 }))).toMatch(/^focusing moved Target/);
    expect(analyseFocusLayout(withLayout(before, { targetId: 9, ownerId: 2 }), withLayout(grown, { targetId: 9, ownerId: 2 }))).toMatch(/^focusing moved Owner/);
    expect(analyseFocusLayout(withLayout(before, { targetId: 9, ownerId: 8 }), withLayout(grown, { targetId: 9, ownerId: 8 }))).toMatch(/^focusing moved Target/);
    // Only the row and a cell in it moved: the cell (innermost), not the row.
    const cell = [entry(0, box(0, 0, 100, 100), { what: 'Row' }), entry(1, box(0, 0, 40, 20), { parent: 0, what: 'Cell' })];
    const cellGrown = [entry(0, box(0, 0, 100, 110), { what: 'Row' }), entry(1, box(0, 0, 40, 30), { parent: 0, what: 'Cell' })];
    expect(analyseFocusLayout(withLayout(cell, { targetId: 9, ownerId: 8 }), withLayout(cellGrown, { targetId: 9, ownerId: 8 }))).toMatch(/^focusing moved Cell by 10\.0px/);
  });

  test('positions are compared net of the scroll of the page and of the containers', () => {
    const at = (b: FocusBox, scroll: { x: number; y: number }, over: Partial<FocusLayoutEntry> = {}) => entry(0, b, { what: 'N', scroll, ...over });
    const before = withLayout([at(box(0, 100, 10, 110), { x: 0, y: 0 })]);
    // The page scrolled by 41px: the box moved up by as much, nothing moved.
    expect(analyseFocusLayout(before, withLayout([at(box(0, 59, 10, 69), { x: 0, y: 41 })]))).toBeNull();
    expect(analyseFocusLayout(before, withLayout([at(box(-30, 100, -20, 110), { x: 30, y: 0 })]))).toBeNull();
    // Without the scroll it is a move; a move on top of the scroll is reported, and the scroll is named.
    expect(analyseFocusLayout(before, withLayout([at(box(0, 59, 10, 69), { x: 0, y: 0 })]))).toMatch(/^focusing moved N by 41\.0px/);
    expect(analyseFocusLayout(before, withLayout([at(box(0, 63, 10, 73), { x: 0, y: 41 })]))).toBe(
      'focusing moved N by 4.0px (0.0, 100.0, 10.0, 110.0 -> 0.0, 63.0, 10.0, 73.0; its ancestors scrolled by 0, 41px as well, which is not counted)',
    );
    expect(analyseFocusLayout(before, withLayout([at(box(-26, 100, -16, 110), { x: 30, y: 0 })]))).toMatch(/^focusing moved N by 4\.0px .*scrolled by 30, 0px/);
    // The parent check is net of the scroll too: a child that moved with its parent and the scroll is not reported.
    const p0 = entry(0, box(0, 0, 100, 100), { what: 'P', scroll: { x: 0, y: 0 } });
    const c0 = entry(1, box(10, 10, 20, 20), { parent: 0, what: 'C', scroll: { x: 0, y: 0 } });
    const p1 = entry(0, box(0, -36, 100, 64), { what: 'P', scroll: { x: 0, y: 40 } });
    const c1 = entry(1, box(10, -26, 20, -16), { parent: 0, what: 'C', scroll: { x: 0, y: 40 } });
    expect(analyseFocusLayout(withLayout([p0, c0]), withLayout([p1, c1]))).toMatch(/^focusing moved P by 4\.0px/);
  });

  test('a sticky element that stays put while the page scrolls is not a shift; its resize, or a move without a scroll, is', () => {
    const s0 = entry(0, box(0, 0, 100, 20), { what: 'Header', sticky: true, scroll: { x: 0, y: 0 } });
    const other0 = entry(1, box(0, 300, 100, 320), { what: 'Other', scroll: { x: 0, y: 0 } });
    const other1 = entry(1, box(0, 260, 100, 280), { what: 'Other', scroll: { x: 0, y: 40 } });
    expect(analyseFocusLayout(withLayout([s0, other0]), withLayout([{ ...s0, scroll: { x: 0, y: 40 } }, other1]))).toBeNull();
    expect(analyseFocusLayout(withLayout([s0, other0]), withLayout([{ ...s0, box: box(0, 0, 100, 30), scroll: { x: 0, y: 40 } }, other1]))).toMatch(/^focusing moved Header by 50\.0px/);
    expect(analyseFocusLayout(withLayout([s0, other0]), withLayout([{ ...s0, box: box(0, 4, 100, 24) }, other0]))).toMatch(/^focusing moved Header by 4\.0px/);
    // A sideways scroll counts as a scroll too.
    const side0 = entry(1, box(300, 0, 320, 20), { what: 'Other', scroll: { x: 0, y: 0 } });
    const side1 = entry(1, box(260, 0, 280, 20), { what: 'Other', scroll: { x: 40, y: 0 } });
    expect(analyseFocusLayout(withLayout([s0, side0]), withLayout([{ ...s0, scroll: { x: 40, y: 0 } }, side1]))).toBeNull();
    // Not sticky: staying put while the page scrolls is a move.
    expect(analyseFocusLayout(withLayout([{ ...s0, sticky: false }, other0]), withLayout([{ ...s0, sticky: false, scroll: { x: 0, y: 40 } }, other1]))).toMatch(/^focusing moved Header by 40\.0px/);
  });

  test('a sticky element is exempt only within the scroll of its own ancestors: a jump on top of a scroll is a shift', () => {
    const s0 = entry(0, box(0, 0, 100, 20), { what: 'Header', sticky: true, scroll: { x: 0, y: 0 } });
    const page40 = (t: number, b = t + 20) => withLayout([{ ...s0, box: box(0, t, 100, b), scroll: { x: 0, y: 40 } }]);
    // The page scrolls by 40 and the header jumps 8px down as well: 48 net of the scroll, more than 40.
    expect(analyseFocusLayout(withLayout([s0]), page40(8))).toMatch(/^focusing moved Header by 48\.0px .*its ancestors scrolled by 0, 40px as well/);
    // Legitimate: stuck (net 40), stuck half-way (net 20), not stuck yet, scrolled with the page (net 0).
    expect(analyseFocusLayout(withLayout([s0]), page40(0))).toBeNull();
    expect(analyseFocusLayout(withLayout([s0]), page40(-20))).toBeNull();
    expect(analyseFocusLayout(withLayout([s0]), page40(-40))).toBeNull();
    // The tolerance on both ends of the range.
    expect(analyseFocusLayout(withLayout([s0]), page40(0.5))).toBeNull();
    expect(analyseFocusLayout(withLayout([s0]), page40(0.6))).toMatch(/^focusing moved Header by 40\.6px/);
    expect(analyseFocusLayout(withLayout([s0]), page40(-40.5))).toBeNull();
    expect(analyseFocusLayout(withLayout([s0]), page40(-40.6))).toMatch(/^focusing moved Header by 0\.6px/);
    // A resize within the range is still a resize.
    expect(analyseFocusLayout(withLayout([s0]), page40(-20, -10))).toMatch(/^focusing moved Header by 20\.0px/);
    // Scrolling back up by 40: stuck (net -40) and scrolled with the page (net 0) pass; a jump up on top of it, or down, does not.
    const s40 = { ...s0, scroll: { x: 0, y: 40 } };
    const up = (t: number) => withLayout([{ ...s0, box: box(0, t, 100, t + 20), scroll: { x: 0, y: 0 } }]);
    expect(analyseFocusLayout(withLayout([s40]), up(0))).toBeNull();
    expect(analyseFocusLayout(withLayout([s40]), up(40))).toBeNull();
    expect(analyseFocusLayout(withLayout([s40]), up(-8))).toMatch(/^focusing moved Header by 48\.0px/);
    expect(analyseFocusLayout(withLayout([s40]), up(40.5))).toBeNull();
    expect(analyseFocusLayout(withLayout([s40]), up(40.6))).toMatch(/^focusing moved Header by 0\.6px/);
    // Both axes scroll: stuck sideways (net 40), the other axis at the ends of its range (a move of at most the
    // tolerance on its own would not be compared at all).
    const both = (from: { x: number; y: number }, to: { x: number; y: number }, t: number) =>
      analyseFocusLayout(withLayout([{ ...s0, scroll: from }]), withLayout([{ ...s0, box: box(0, t, 100, t + 20), scroll: to }]));
    expect(both({ x: 0, y: 0 }, { x: 40, y: 40 }, -40.5)).toBeNull();
    expect(both({ x: 0, y: 0 }, { x: 40, y: 40 }, -40.6)).toMatch(/^focusing moved Header by 40\.0px/);
    expect(both({ x: 0, y: 40 }, { x: 40, y: 0 }, 40)).toBeNull();
    expect(both({ x: 0, y: 40 }, { x: 40, y: 0 }, 40.5)).toBeNull();
    expect(both({ x: 0, y: 40 }, { x: 40, y: 0 }, 40.6)).toMatch(/^focusing moved Header by 40\.0px/);
    // Each axis against its own scroll: a sideways scroll does not cover a move down.
    expect(analyseFocusLayout(withLayout([s0]), withLayout([{ ...s0, box: box(0, 0.6, 100, 20.6), scroll: { x: 40, y: 0 } }]))).toMatch(/^focusing moved Header by 40\.0px/);
  });

  test('a sticky element whose own ancestors do not scroll is not exempt by an unrelated scroll', () => {
    const s0 = entry(0, box(0, 0, 100, 20), { what: 'Header', sticky: true, scroll: { x: 0, y: 0 } });
    const other0 = entry(1, box(200, 100, 300, 120), { what: 'Other', scroll: { x: 0, y: 0 } });
    const other1 = entry(1, box(200, 60, 300, 80), { what: 'Other', scroll: { x: 0, y: 40 } });
    expect(analyseFocusLayout(withLayout([s0, other0]), withLayout([{ ...s0, box: box(0, 8, 100, 28) }, other1]))).toBe(
      'focusing moved Header by 8.0px (0.0, 0.0, 100.0, 20.0 -> 0.0, 8.0, 100.0, 28.0)',
    );
    // The page was scrolled before the focus already and stays so; an out-of-flow tooltip disappears (unrendered, its
    // scroll reads 0): no scroll of the header's own ancestors, so its jump is a shift.
    const s100 = { ...s0, scroll: { x: 0, y: 100 } };
    const tip = entry(2, box(0, 40, 50, 60), { what: 'Tip', flow: false, scroll: { x: 0, y: 100 } });
    expect(analyseFocusLayout(withLayout([s100, tip]), withLayout([{ ...s100, box: box(0, 8, 100, 28) }, { ...tip, box: null, scroll: { x: 0, y: 0 } }]))).toMatch(
      /^focusing moved Header by 8\.0px/,
    );
    // Without the jump, nothing to report.
    expect(analyseFocusLayout(withLayout([s0, other0]), withLayout([s0, other1]))).toBeNull();
  });

  test('a sticky element inside an inner scroller is exempt within the scroll of that scroller, whatever the page does', () => {
    // An inner scroller (its ancestors: the page) with a header stuck at its top (`top: 0`). `scroll` sums the page and
    // the scroller, `scrollport` is the scroller alone; boxes are in the viewport. `jump`: how far the header leaves its
    // stuck place.
    const nested = (pageY: number, innerY: number, jump = 0) => {
      const top = 500 - pageY;
      return withLayout([
        entry(0, box(0, top, 100, top + 120), { what: 'Scroller', scroll: { x: 0, y: pageY }, scrollport: { x: 0, y: pageY } }),
        entry(1, box(0, top + jump, 100, top + jump + 20), { parent: 0, what: 'Header', sticky: true, scroll: { x: 0, y: pageY + innerY }, scrollport: { x: 0, y: innerY } }),
      ]);
    };
    const start = nested(100, 80);
    // The page scrolls down by 40 and the scroller up by 40 or 20: the header stays stuck in its scroller.
    expect(analyseFocusLayout(start, nested(140, 40))).toBeNull();
    expect(analyseFocusLayout(start, nested(140, 60))).toBeNull();
    // Control: both down by 40.
    expect(analyseFocusLayout(start, nested(140, 120))).toBeNull();
    // At the ends of the range of the scroller's scroll (-40): the tolerance, and past it.
    expect(analyseFocusLayout(start, nested(140, 40, -0.5))).toBeNull();
    expect(analyseFocusLayout(start, nested(140, 40, -0.6))).toMatch(/^focusing moved Header by 40\.6px/);
    // A real jump inside the scroller while the page scrolls the other way: up by 40, the scroller down by 40, the
    // header 8px down from its stuck place (48 net of the scroll, more than the scroller's 40); and 8px up.
    expect(analyseFocusLayout(start, nested(60, 120, 8))).toBe('focusing moved Header by 48.0px (0.0, 400.0, 100.0, 420.0 -> 0.0, 448.0, 100.0, 468.0)');
    expect(analyseFocusLayout(start, nested(140, 40, -8))).toMatch(/^focusing moved Header by 48\.0px/);
    // Only the page scrolls (40), not the scroller: the scroll above the scrollport exempts nothing, so a header that
    // jumps by less than the page's scroll is a shift (32 net, within the page's 40).
    expect(analyseFocusLayout(start, nested(140, 80))).toBeNull();
    expect(analyseFocusLayout(start, nested(140, 80, 32))).toBe(
      'focusing moved Header by 32.0px (0.0, 400.0, 100.0, 420.0 -> 0.0, 392.0, 100.0, 412.0; its ancestors scrolled by 0, 40px as well, which is not counted)',
    );
  });

  test('a sticky column is exempt within the sideways scroll of its scroller, whatever the page does', () => {
    // A table scroller and its first column (`left: 0`), stuck; on focus the page scrolls by `pageX`, `pageY` and the
    // scroller sideways by `innerX`.
    const col = (pageX: number, pageY: number, innerX: number, jump = 0) => {
      const page = { x: pageX, y: pageY };
      return withLayout([
        entry(0, box(200 - pageX, 500 - pageY, 500 - pageX, 620 - pageY), { what: 'Scroller', scroll: page, scrollport: page }),
        entry(1, box(200 - pageX + jump, 500 - pageY, 260 - pageX + jump, 620 - pageY), {
          parent: 0,
          what: 'Column',
          sticky: true,
          scroll: { x: pageX + innerX, y: pageY },
          scrollport: { x: innerX, y: 0 },
        }),
      ]);
    };
    const start = col(100, 100, 80);
    // The page scrolls down by 40 and the scroller sideways by 40; or the page sideways by 40 and the scroller back by 40.
    expect(analyseFocusLayout(start, col(100, 140, 120))).toBeNull();
    expect(analyseFocusLayout(start, col(140, 100, 40))).toBeNull();
    // Stuck half-way (20 of 40) passes.
    expect(analyseFocusLayout(start, col(100, 140, 120, -20))).toBeNull();
    // A jump sideways on top of it, or the other way.
    expect(analyseFocusLayout(start, col(100, 140, 120, 8))).toMatch(/^focusing moved Column by 48\.0px/);
    expect(analyseFocusLayout(start, col(100, 140, 120, -40.6))).toMatch(/^focusing moved Column by 0\.6px/);
    expect(analyseFocusLayout(start, col(140, 100, 40, -8))).toMatch(/^focusing moved Column by 48\.0px/);
  });

  test('a sticky element is exempt relative to its scrollport: a scroller in a fixed panel does not follow the page', () => {
    // A fixed panel (out of flow) with a 200px scroller in it, and a header stuck at the scroller's top (`top: 0`): the
    // scroller stays put on screen, so the page's scroll moves it net of that scroll. `scroll` sums the page and the
    // scroller, `scrollport` is the scroller alone; `jump`: how far the header leaves its stuck place.
    const fixed = (pageY: number, innerY: number, jump = 0, ids: { x: number | null; y: number | null } = { x: 1, y: 1 }) =>
      withLayout([
        entry(0, box(500, 0, 800, 300), { what: 'Panel', flow: false, scroll: { x: 0, y: pageY } }),
        entry(1, box(500, 0, 800, 200), { parent: 0, what: 'Scroller', scroll: { x: 0, y: pageY }, scrollport: { x: 0, y: pageY } }),
        entry(2, box(500, jump, 800, 32 + jump), {
          parent: 1,
          what: 'Header',
          sticky: true,
          scroll: { x: 0, y: pageY + innerY },
          scrollport: { x: 0, y: innerY },
          scrollportId: ids,
        }),
      ]);
    const start = fixed(1000, 80);
    // The page down by 40 and the scroller up by 40; only the page; only the scroller: the header stays stuck.
    expect(analyseFocusLayout(start, fixed(1040, 40))).toBeNull();
    expect(analyseFocusLayout(start, fixed(1040, 80))).toBeNull();
    expect(analyseFocusLayout(start, fixed(1000, 40))).toBeNull();
    // The page down by 40 and the scroller up by 20: the header moves 20 net of the scroll, 20 up relative to the
    // scroller (whose own parent check, 40, does not cover it).
    expect(analyseFocusLayout(start, fixed(1040, 60))).toBeNull();
    // The header jumps up 20px (or 38px) on top of it: within the page's 40 net of the scroll, but 60 (78) up relative to
    // the scroller, more than its 40.
    expect(analyseFocusLayout(start, fixed(1040, 40, -20))).toBe('focusing moved Header by 20.0px (500.0, 0.0, 800.0, 32.0 -> 500.0, -20.0, 800.0, 12.0)');
    expect(analyseFocusLayout(start, fixed(1040, 40, -38))).toMatch(/^focusing moved Header by 38\.0px/);
    // Only the page scrolls: the scroller does not, so a jump within the page's scroll is a shift.
    expect(analyseFocusLayout(start, fixed(1040, 80, -20))).toBe(
      'focusing moved Header by 20.0px (500.0, 0.0, 800.0, 32.0 -> 500.0, -20.0, 800.0, 12.0; its ancestors scrolled by 0, 40px as well, which is not counted)',
    );
    // The tolerance at the end of the scroller's range, relative to the scroller.
    expect(analyseFocusLayout(start, fixed(1040, 40, -0.5))).toBeNull();
    expect(analyseFocusLayout(start, fixed(1040, 40, -0.6))).toMatch(/^focusing moved Header by 0\.6px/);
    expect(analyseFocusLayout(start, fixed(1040, 80, 0.5))).toBeNull();
    expect(analyseFocusLayout(start, fixed(1040, 80, 0.6))).toMatch(/^focusing moved Header by 40\.6px/);
    // Each axis against its own scrollport: with the page as the vertical one, the jump is within the page's scroll.
    expect(analyseFocusLayout(start, fixed(1040, 40, -20, { x: null, y: 1 }))).toMatch(/^focusing moved Header by 20\.0px/);
    expect(analyseFocusLayout(start, fixed(1040, 40, -20, { x: 1, y: null }))).toBeNull();
    // A scrollport that is not in the layout counts as not moving (no error): a jump the scrollport's scroll does not
    // cover is still a shift.
    expect(analyseFocusLayout(start, fixed(1040, 80, -20, { x: 7, y: 7 }))).toMatch(/^focusing moved Header by 20\.0px/);
  });

  test('a sticky column is exempt relative to its scrollport: a sideways scroller in a fixed panel does not follow the page', () => {
    // The same sideways: a fixed panel with a table scroller, its first column stuck (`left: 0`); on focus the page
    // scrolls sideways by `pageX` and the scroller by `innerX`.
    const fixed = (pageX: number, innerX: number, jump = 0) =>
      withLayout([
        entry(0, box(0, 500, 300, 620), { what: 'Panel', flow: false, scroll: { x: pageX, y: 0 } }),
        entry(1, box(0, 500, 300, 620), { parent: 0, what: 'Scroller', scroll: { x: pageX, y: 0 }, scrollport: { x: pageX, y: 0 } }),
        entry(2, box(jump, 500, 60 + jump, 620), {
          parent: 1,
          what: 'Column',
          sticky: true,
          scroll: { x: pageX + innerX, y: 0 },
          scrollport: { x: innerX, y: 0 },
          scrollportId: { x: 1, y: 1 },
        }),
      ]);
    const start = fixed(100, 80);
    expect(analyseFocusLayout(start, fixed(140, 40))).toBeNull();
    expect(analyseFocusLayout(start, fixed(140, 80))).toBeNull();
    expect(analyseFocusLayout(start, fixed(140, 40, -20))).toBe('focusing moved Column by 20.0px (0.0, 500.0, 60.0, 620.0 -> -20.0, 500.0, 40.0, 620.0)');
    expect(analyseFocusLayout(start, fixed(140, 80, -20))).toMatch(/^focusing moved Column by 20\.0px .*its ancestors scrolled by 40, 0px as well/);
  });

  test('a sticky element is exempt relative to its scrollport: a sticky scroller stuck to the page does not follow it', () => {
    // A 200px scroller, itself sticky and stuck to the page (`top: 0`), with a header stuck at its top: the page's scroll
    // leaves the scroller in place (it is exempt as stuck), and the header relative to it.
    const nested = (pageY: number, innerY: number, jump = 0) =>
      withLayout([
        entry(0, box(0, 0, 300, 200), { what: 'Scroller', sticky: true, scroll: { x: 0, y: pageY }, scrollport: { x: 0, y: pageY } }),
        entry(1, box(0, jump, 300, 32 + jump), {
          parent: 0,
          what: 'Header',
          sticky: true,
          scroll: { x: 0, y: pageY + innerY },
          scrollport: { x: 0, y: innerY },
          scrollportId: { x: 0, y: 0 },
        }),
      ]);
    const start = nested(1400, 80);
    expect(analyseFocusLayout(start, nested(1440, 40))).toBeNull();
    expect(analyseFocusLayout(start, nested(1440, 80))).toBeNull();
    expect(analyseFocusLayout(start, nested(1440, 60))).toBeNull();
    expect(analyseFocusLayout(start, nested(1440, 40, -20))).toBe('focusing moved Header by 20.0px (0.0, 0.0, 300.0, 32.0 -> 0.0, -20.0, 300.0, 12.0)');
    expect(analyseFocusLayout(start, nested(1440, 40, -38))).toMatch(/^focusing moved Header by 38\.0px/);
    expect(analyseFocusLayout(start, nested(1440, 80, -20))).toMatch(/^focusing moved Header by 20\.0px .*its ancestors scrolled by 0, 40px as well/);
  });

  test('sticky is read on focus: an element that becomes sticky while its ancestors scroll is exempt, one that stops being sticky is not', () => {
    const h0 = entry(0, box(0, 0, 100, 20), { what: 'Header', scroll: { x: 0, y: 0 } });
    const h1 = { ...h0, scroll: { x: 0, y: 40 } };
    expect(analyseFocusLayout(withLayout([{ ...h0, sticky: false }]), withLayout([{ ...h1, sticky: true }]))).toBeNull();
    expect(analyseFocusLayout(withLayout([{ ...h0, sticky: true }]), withLayout([{ ...h1, sticky: false }]))).toMatch(/^focusing moved Header by 40\.0px/);
  });

  test('analyseFocusRing reports the layout last, after the ring', () => {
    const before = withLayout([entry(0, box(0, 0, 10, 10), { what: 'N' })]);
    const after = snapshot({ ...focusedWith(ring(-2, 1)), layout: [entry(0, box(5, 0, 15, 10), { what: 'N' })] });
    expect(analyseFocusRing(before, after)).toMatch(/is 1\.0px wide/);
  });
});

test.describe('focusRingSamples (pure): where the ring is looked at', () => {
  test('one point every 4px along the straight part of each side, at the middle of the line', () => {
    const samples = focusRingSamples(snapshot(), focusedWith(ring(-2)));
    const left = samples.filter((s) => s.side === 'left');
    expect(left.every((s) => s.x === 101 && s.inside && s.paint === 'layer')).toBe(true);
    expect(left.map((s) => s.y)).toEqual([102, 106, 110, 114, 118, 122, 126, 130, 134, 138]);
    expect(samples.filter((s) => s.side === 'top').every((s) => s.y === 101)).toBe(true);
    expect(samples.filter((s) => s.side === 'right').every((s) => s.x === 199)).toBe(true);
    expect(samples.filter((s) => s.side === 'bottom').every((s) => s.y === 139)).toBe(true);
    // The corner radius is left out; a box-shadow ring is painted with the background; outside the box is not inside.
    const rounded = focusRingSamples(snapshot(), focusedWith(part({ ringSignature: 's', bands: insetBands(2), radius: 8 })));
    expect(rounded.filter((s) => s.side === 'left').map((s) => s.y)).toEqual([110, 114, 118, 122, 126, 130]);
    expect(rounded.every((s) => s.paint === 'background')).toBe(true);
    const outset = focusRingSamples(snapshot(), focusedWith(ring(2)));
    expect(outset.every((s) => !s.inside)).toBe(true);
    expect(outset.filter((s) => s.side === 'left').every((s) => s.x === 97)).toBe(true);
    // A pseudo-element ring is a layer; a side too short for the corners gets its middle point; no ring, no point.
    const after = pseudo('::after', { present: true, ringSignature: 'on', bands: insetBands(2), box: box(100, 100, 200, 140), radius: 30 });
    const pill = focusRingSamples(snapshot(), snapshot({ owner: [part(), pseudo('::before'), after] }));
    expect(pill.every((s) => s.paint === 'layer')).toBe(true);
    expect(pill.filter((s) => s.side === 'left').map((s) => s.y)).toEqual([120]);
    expect(focusRingSamples(snapshot(), snapshot())).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Pure verdicts of the pixel check (the screenshots themselves are taken in the visual job).

const WHITE = [255, 255, 255, 255];
const FOCUS = [10, 110, 209, 255]; // a blue line, 5.0:1 on white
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

  test('a pixel that moves by one step of a channel does not change (the noise of a repaint); by two steps it does', () => {
    const spot = (colour: number[]) => analyse(image(W, H, WHITE, (x, y) => (frame(x, y) ? FOCUS : x === 18 && y === 10 ? colour : null)));
    expect(spot([254, 254, 254, 255])).toMatchObject({ error: null, changed: 2 * (W + H) - 4 });
    for (const colour of [[253, 255, 255, 255], [255, 253, 255, 255], [255, 255, 253, 255]]) {
      expect(spot(colour).error, colour.join()).toMatch(/1 changed pixels have a contrast below 3:1 .* at \(18, 10\)/);
    }
    expect(analyse(image(W, H, [254, 254, 254, 255])).error).toMatch(/nothing changes in the owner area/);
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

  test('the top and the bottom side count when their line lies within 5px of the edge of the contrasting area', () => {
    const rows = (inset: number) =>
      analyse(image(W, H, WHITE, (x, y) => (x < 2 || x >= W - 2 || y === inset || y === inset + 1 || y === H - 1 - inset || y === H - 2 - inset ? FOCUS : null))).error;
    expect(rows(4)).toBeNull();
    expect(rows(5)).toBeNull();
    expect(rows(6)).toMatch(/\(top: 36 of 36px with none, the first at \(2, 0\); bottom: 36 of 36px with none, the first at \(2, 19\)\)/);
    // Only the top line deeper, then only the bottom one: each window on its own.
    const one = (top: number, bottom: number) =>
      analyse(image(W, H, WHITE, (x, y) => (x < 2 || x >= W - 2 || y === top || y === top + 1 || y === H - 1 - bottom || y === H - 2 - bottom ? FOCUS : null))).error;
    expect(one(6, 0)).toMatch(/\(top: 36 of 36px with none, the first at \(2, 0\)\): the line/);
    expect(one(0, 6)).toMatch(/\(bottom: 36 of 36px with none, the first at \(2, 19\)\): the line/);
  });

  test('a change in one channel only is a change: a yellow highlight inside the ring (blue channel only) is a stray change', () => {
    const yellow = [255, 255, 0, 255];
    expect(analyse(image(W, H, WHITE, (x, y) => (frame(x, y) ? FOCUS : yellow))).error).toMatch(/changed pixels have a contrast below 3:1 and are not the anti-aliased edge/);
    // One pixel changed in a single channel, each channel in turn (all below 3:1 on white).
    for (const faint of [[200, 255, 255, 255], [255, 200, 255, 255], [255, 255, 200, 255]]) {
      expect(analyse(image(W, H, WHITE, (x, y) => (frame(x, y) ? FOCUS : x === 20 && y === 10 ? faint : null))).error, String(faint)).toMatch(/1 changed pixels have a contrast below 3:1/);
    }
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

// The exempt line of a disabled control that keeps the focus (`inactive`, no 3:1 threshold): enough pixels change AND the
// line runs along every side. A count alone is not enough: one side of a long box carries more than `width + height` pixels.
const GREY_LINE = [167, 180, 194, 255];
const analyseInactive = (focused: Uint8Array, over: Partial<Parameters<typeof analyseInactiveLine>[0]> = {}) =>
  analyseInactiveLine({ width: W, height: H, unfocused: image(W, H, WHITE), focused, owner: OWNER, ...over });
const insetLine = (sides: readonly ('left' | 'right' | 'top' | 'bottom')[], width = 2) => (x: number, y: number) =>
  (sides.includes('left') && x < width) || (sides.includes('right') && x >= W - width) || (sides.includes('top') && y < width) || (sides.includes('bottom') && y >= H - width) ? GREY_LINE : null;

test.describe('analyseInactiveLine (pure): the line runs along every side', () => {
  test('a 2px line on every side passes, with no contrast threshold (grey on white, below 3:1)', () => {
    const r = analyseInactive(image(W, H, WHITE, insetLine(['left', 'right', 'top', 'bottom'])));
    expect(r.error).toBeNull();
  });

  test('a line outside the box, within the reach of the ring, passes as well', () => {
    const wide = { width: W + 8, height: H + 8, owner: { left: 4, top: 4, right: 4 + W, bottom: 4 + H } };
    const ring = (x: number, y: number) => ((x === 3 || x === 4 + W) && y >= 3 && y <= 4 + H) || ((y === 3 || y === 4 + H) && x >= 3 && x <= 4 + W) ? GREY_LINE : null;
    const r = analyseInactiveLine({ ...wide, unfocused: image(W + 8, H + 8, WHITE), focused: image(W + 8, H + 8, WHITE, ring) });
    expect(r.error).toBeNull();
  });

  const SIDES = ['left', 'right', 'top', 'bottom'] as const;
  for (const missing of SIDES) {
    test(`the ${missing} side open fails, naming it`, () => {
      const r = analyseInactive(image(W, H, WHITE, insetLine(SIDES.filter((s) => s !== missing))));
      expect(r.error).toMatch(new RegExp(`leaves a side open \\(.*${missing}: `));
    });
  }

  test('a line on one side only fails, even with more pixels than width + height', () => {
    // A 40x20 box needs 60 changed pixels: a 12px-thick band on the left alone changes 240 and still leaves three sides open.
    const r = analyseInactive(image(W, H, WHITE, (x) => (x < 12 ? GREY_LINE : null)));
    expect(r.changed).toBeGreaterThan(W + H);
    expect(r.error).toMatch(/leaves a side open .*right: .*top: .*bottom: /);
  });

  test('too few pixels: a speck fails with the count', () => {
    const r = analyseInactive(image(W, H, WHITE, (x, y) => (x < 3 && y < 3 ? GREY_LINE : null)));
    expect(r.error).toMatch(/9 pixels change on focus, fewer than half the perimeter of the box \(60\)/);
  });

  test('nothing changes fails', () => {
    expect(analyseInactive(image(W, H, WHITE)).error).toMatch(/0 pixels change on focus/);
  });

  test('exactly the least number of pixels is enough for the count; one less is not', () => {
    const exact = (limit: number) => { let n = 0; return (x: number, y: number) => ((x < 2 || x >= W - 2 || y < 2 || y >= H - 2) && n++ < limit ? GREY_LINE : null); };
    expect(analyseInactive(image(W, H, WHITE, exact(60))).error).not.toMatch(/fewer than half the perimeter/);
    expect(analyseInactive(image(W, H, WHITE, exact(59))).error).toMatch(/59 pixels change on focus/);
  });

  test('the corners are left out: a line that does not reach the corners (rounded) passes', () => {
    // The first and last 6px of each side are empty (a radius of 6 and its anti-aliasing), the straight part is full.
    const rounded = (x: number, y: number) => {
      if (x < 6 && (y < 6 || y >= H - 6)) return null;
      if (x >= W - 6 && (y < 6 || y >= H - 6)) return null;
      return insetLine(['left', 'right', 'top', 'bottom'])(x, y);
    };
    expect(analyseInactive(image(W, H, WHITE, rounded)).error).toBeNull();
  });

  test('a gap of one pixel in the straight part of a side fails', () => {
    const gap = (x: number, y: number) => (x < 2 && y === 9 ? null : insetLine(['left', 'right', 'top', 'bottom'])(x, y));
    expect(analyseInactive(image(W, H, WHITE, gap)).error).toMatch(/left: 1 px of the side with no changed pixel/);
  });

  test('the reach: a 1px frame 5px inside the edge still counts as that side; 6px inside does not', () => {
    const frameAt = (inset: number) => (x: number, y: number) =>
      x >= inset && x < W - inset && y >= inset && y < H - inset && (x === inset || x === W - inset - 1 || y === inset || y === H - inset - 1) ? GREY_LINE : null;
    expect(analyseInactive(image(W, H, WHITE, frameAt(5))).error).toBeNull();
    expect(analyseInactive(image(W, H, WHITE, frameAt(6))).error).toMatch(/leaves a side open \(left: .*right: .*top: .*bottom: /);
  });

  test('a capture of the wrong size throws', () => {
    expect(() => analyseInactive(new Uint8Array(8))).toThrow(/expected 3200 bytes per capture/);
  });
});

test.describe('expectFocusContrastChange: the exempt names', () => {
  test('the list holds exactly the one line that is exempt by name', () => {
    expect(INACTIVE_FOCUS_LINES).toEqual(['Button, aria-disabled with a reason']);
  });

  test('a name outside the list is refused before anything is read', async ({ page }) => {
    await expect(expectFocusContrastChange(page.locator('#nothing'), { inactive: 'Link, anything' as never })).rejects.toThrow(
      /"Link, anything" is not an exempt line of INACTIVE_FOCUS_LINES/,
    );
  });
});

// Self-tests of `expectFocusFillVisible` (#1033), on links mounted in the canvas of a fixture story (the real tokens are
// loaded). Each bad fixture differs from the conforming one by one thing and fails with the message of that check.
const OUTLINE = 'outline: 2px solid transparent;';
const COLOURS = 'background: #0a6ed1; color: #ffffff;';
const FILL = `${COLOURS} ${OUTLINE}`;

/** The declarations of the link in its focused `state` (`focus`) and in every state (`rest`), of its block (`around`), more rules. */
type LinkFixture = Partial<Record<'focus' | 'state' | 'rest' | 'around' | 'css' | 'content', string>>;

async function mountLink(page: Page, { focus = FILL, state = ':focus-visible', rest = '', around = '', css = '', content = 'Purchase orders' }: LinkFixture = {}) {
  // One load per test: each fixture replaces the one before it.
  if (!page.url().includes(story('focus-inside-healthy'))) await gotoStory(page, story('focus-inside-healthy'));
  await page.evaluate(
    (html) => {
      document.querySelector('#storybook-root')!.innerHTML = html;
    },
    `<style>[data-testid='target'] { color: var(--color-rop-primary); border-radius: 2px; outline: none; ${rest} }
      [data-testid='target']${state} { ${focus} } ${css}</style>
      <div style="margin: 16px; padding: 16px; font: 14px/20px sans-serif; ${around}"><span><a data-testid="target" href="#there">${content}</a> opens the list</span></div>`,
  );
  return target(page);
}

test.describe('fill focus', () => {
  const rejects = async (page: Page, fixture: LinkFixture, message: RegExp) =>
    expect(expectFocusFillVisible(await mountLink(page, fixture))).rejects.toThrow(message);
  const LINK = '<a data-testid="target"> "Purchase orders"';

  test('fill focus: a conforming link passes @engines', async ({ page }) => {
    const link = await mountLink(page);
    const styles = () => page.evaluate(() => document.querySelectorAll('style').length);
    const before = await styles();
    await link.focus(); // the unfocused state is read with the focus elsewhere, even if the target had it
    await expectFocusFillVisible(link);
    await expect(link).toBeFocused();
    expect(await styles(), 'the freeze of the motion is removed').toBe(before);
    await expectFocusFillVisible(await mountLink(page, { around: 'background: var(--color-rop-surface-subtle)' }));
    await expectFocusFillVisible(await mountLink(page, { focus: `${FILL} transition: background 5s;` }));
    await expectFocusFillVisible(await mountLink(page, { rest: 'text-decoration: underline 10px #fff; text-underline-offset: -10px; text-decoration-skip-ink: none;' }));
  });

  test('fill focus: the page is left as it was after a failure', async ({ page }) => {
    const link = await mountLink(page, { focus: `background: #eee; ${OUTLINE}`, rest: 'transition: background 5s;' });
    const styles = () => page.evaluate(() => document.querySelectorAll('style').length);
    const before = await styles();
    await expect(expectFocusFillVisible(link)).rejects.toThrow(/below 3:1/);
    expect(await styles(), 'the freeze of the motion is removed').toBe(before);
    await expect(link).toHaveCSS('transition-duration', '5s');
  });

  test('fill focus: a faint fill fails', async ({ page }) => {
    const focus = (background: string) => `background: ${background}; color: #000; ${OUTLINE}`;
    const faint = (on: string, off: string, ratio: string) =>
      new RegExp(`the background of ${LINK} is rgb\\(${on}\\) on focus and rgb\\(${off}\\) without: ${ratio}:1, below 3:1`);
    await rejects(page, { focus: focus('var(--color-rop-surface-subtle)') }, faint('245, 246, 247', '255, 255, 255', '1\\.08'));
    await rejects(page, { focus: focus('#969696') }, faint('150, 150, 150', '255, 255, 255', '2\\.96'));
    await expectFocusFillVisible(await mountLink(page, { focus: focus('#949494') }));
    // The unfocused background is the one behind the link: of the link, else of the nearest opaque ancestor, with the
    // translucent ones in between over it.
    const around = 'background: var(--color-rop-surface-subtle)';
    await rejects(page, { around, focus: focus('#ffffff') }, faint('255, 255, 255', '245, 246, 247', '1\\.08'));
    await rejects(page, { around, rest: 'background: #000', focus: focus('#222222') }, faint('34, 34, 34', '0, 0, 0', '1\\.32'));
    await rejects(page, { around: 'background: #ff0000', css: 'span { background: rgb(0 0 0 / 0.5); }', focus: focus('#808080') }, faint('128, 128, 128', '12[78], 0, 0', '2\\.7\\d'));
  });

  // The look of the links of the library: a pale fill, and a line under the text.
  const PALE = `background: #d8e8f8; color: #064482; ${OUTLINE}`;
  const under = (px: number, colour = '#064482') => `box-shadow: inset 0 -${px}px 0 ${colour};`;
  const noLine = (box = '1 of 1') => new RegExp(`without: 1\\.\\d\\d:1, below 3:1, and no line of 2px under line box ${box} does`);

  test('fill focus: a faint fill with a line of 2px under the text passes @engines', async ({ page }) => {
    await expectFocusFillVisible(await mountLink(page, { focus: `${PALE} ${under(2)}` }));
    const link = target(page);
    await expect(link).toBeFocused();
    await expectFocusFillVisible(await mountLink(page, { focus: `${PALE} ${under(3)}`, rest: 'text-decoration: underline;' }));
    await expectFocusFillVisible(await mountLink(page, { focus: `${PALE} ${under(2)}`, content: 'Purchase orders awaiting approval', around: 'width: 130px;' }));
    // A link whose box ends between two pixels, in every engine whatever its fonts: the line is painted on whole ones.
    for (const px of [0.25, 0.5, 0.75]) {
      await expectFocusFillVisible(await mountLink(page, { focus: `${PALE} ${under(2)}`, around: `margin-top: ${16 + px}px;` }));
    }
  });

  test('fill focus: a faint fill without such a line fails', async ({ page }) => {
    await rejects(page, { focus: PALE }, noLine());
    await rejects(page, { focus: `${PALE} ${under(1)}` }, noLine());
    await rejects(page, { focus: `${PALE} ${under(1)}`, around: 'margin-top: 16.75px;' }, noLine());
    await rejects(page, { focus: `${PALE} ${under(2, '#9db8d4')}` }, noLine()); // a faint line
    await rejects(page, { focus: `${PALE} box-shadow: inset 0 2px 0 #064482;` }, noLine()); // over the text
    await rejects(page, { focus: `${PALE} background-image: none; text-decoration: underline 2px;` }, noLine()); // it is the text's
    // A line that is there without the focus too.
    await rejects(page, { focus: PALE, rest: under(2) }, noLine());
    // A line as wide as half of the text, and one under the last line alone.
    const half = `[data-testid='target']:focus-visible::after { content: ''; position: absolute; left: 0; bottom: 0; width: 50%; height: 2px; background: #064482; }`;
    await rejects(page, { focus: PALE, rest: 'position: relative; display: inline-block;', css: half }, noLine());
    await rejects(page, { focus: PALE, rest: 'position: relative; display: inline;', content: 'Purchase orders <b style="box-shadow: inset 0 -2px 0 #064482">awaiting approval</b>', around: 'width: 130px;' }, noLine('1 of 2'));
    // The text on the pale fill is still read.
    await rejects(page, { focus: `${PALE} ${under(2)} color: #0a6ed1;` }, /the text in the <a> of .* 4\.\d\d:1, below 4\.5:1/);
  });

  test('fill focus: a background image cannot be read, on the link or behind it', async ({ page }) => {
    const gradient = 'background-image: linear-gradient(#ffffff, #f5f6f7);';
    await rejects(page, { around: gradient }, /the background of <a .* cannot be read: an image hides the colour of <div> \(background-image linear-gradient/);
    await rejects(page, { focus: `${FILL} ${gradient}` }, /cannot be read: an image hides the colour of <a> \(/);
    await rejects(page, { content: `Purchase <b style="${gradient}">orders</b>` }, /cannot be read: an image hides the colour of <b> \(/);
    await expectFocusFillVisible(await mountLink(page, { around: 'background: #fff;', css: `body { ${gradient} }` }));
  });

  test('fill focus: unreadable text fails', async ({ page }) => {
    const unreadable = (tag: string, text: string, on: string, ratio: string) =>
      new RegExp(`the text in the <${tag}> of ${LINK} is rgb\\(${text}\\) on rgb\\(${on}\\) on focus: ${ratio}:1, below 4\\.5:1`);
    await rejects(page, { focus: `background: #0a6ed1; ${OUTLINE}` }, unreadable('a', '10, 110, 209', '10, 110, 209', '1\\.00'));
    await rejects(page, { focus: `background: #777777; color: #fff; ${OUTLINE}` }, unreadable('a', '255, 255, 255', '119, 119, 119', '4\\.48'));
    await expectFocusFillVisible(await mountLink(page, { focus: `background: #767676; color: #fff; ${OUTLINE}` }));
    await rejects(page, { focus: `${FILL} color: rgb(255 255 255 / 0.5);` }, unreadable('a', '13\\d, 18\\d, 23\\d', '10, 110, 209', '2\\.\\d\\d'));
    // A nested text keeps its own colour, or its own background.
    await rejects(page, { content: 'Purchase <b style="color: #000">orders</b>' }, unreadable('b', '0, 0, 0', '10, 110, 209', '4\\.\\d\\d'));
    await rejects(page, { content: 'Purchase <b style="background: #eee">orders</b>' }, unreadable('b', '255, 255, 255', '238, 238, 238', '1\\.16'));
    // The opacity of a nested text, over the background of its own too, and the colour its glyphs are filled with.
    await rejects(page, { content: 'Purchase <b style="opacity: 0.5">orders</b>' }, unreadable('b', '13\\d, 18\\d, 23\\d', '10, 110, 209', '2\\.\\d\\d'));
    await rejects(page, { content: 'Purchase <b style="opacity: 0.5; background: #555">orders</b>' }, unreadable('b', '13\\d, 18\\d, 23\\d', '48, 98, 147', '\\d\\.\\d\\d'));
    await expectFocusFillVisible(await mountLink(page, { content: 'Purchase <b style="opacity: 0.95">orders</b>' }));
    await rejects(page, { focus: `${FILL} -webkit-text-fill-color: #0a6ed1;` }, unreadable('a', '10, 110, 209', '10, 110, 209', '1\\.00'));
    // Without a text, the colour an icon takes from the link; the icon itself is not a hole in the fill.
    const icon = '<svg width="16" height="16"><rect width="16" height="16" fill="#fff" /></svg>';
    await expectFocusFillVisible(await mountLink(page, { content: icon }));
    await expectFocusFillVisible(await mountLink(page, { content: icon, focus: `${FILL} -webkit-text-fill-color: #000;` }));
    await rejects(page, { content: icon, focus: `background: #0a6ed1; ${OUTLINE}` }, /the text in the <a> of <a data-testid="target"> is .* 1\.00:1/);
  });

  const NARROW = 'display: inline-block; white-space: nowrap; width: 60px;';
  const CUT = 'overflow: hidden; text-overflow: ellipsis;';
  const outside = (px: string, word: string) =>
    new RegExp(`${px}px of the text "${word}" lie outside the line boxes on focus, where the fill is not behind it, in <a data-testid="target">`);

  test('fill focus: a text that overflows the link fails @engines', async ({ page }) => {
    await rejects(page, { rest: NARROW }, outside('\\d\\d\\.\\d', 'orders'));
    await rejects(page, { rest: NARROW, around: 'direction: rtl;' }, outside('\\d\\d\\.\\d', 'Purchase'));
    await rejects(page, { rest: 'display: inline-block; width: 70px; height: 20px;' }, outside('\\d\\d\\.\\d', 'orders')); // a second line
    for (const top of [-20, 20]) {
      await rejects(page, { content: `Purchase <span style="position: relative; top: ${top}px">orders</span>` }, outside('\\d\\d\\.\\d', 'orders'));
    }
  });

  test('fill focus: a text that lies outside the link by more than the tolerance fails @engines', async ({ page }) => {
    // A word as wide as its link, moved.
    const moved = (px: number) => ({ rest: 'display: inline-block;', content: `<span style="position: relative; left: ${px}px">Orders</span>` });
    for (const px of [-4, 4]) await rejects(page, moved(px), outside('4\\.0', 'Orders'));
    await rejects(page, moved(2), outside('2\\.0', 'Orders'));
    for (const px of [-1, 1]) await expectFocusFillVisible(await mountLink(page, moved(px)));
  });

  test('fill focus: a text that nothing cuts fails, in an element with overflow hidden too @engines', async ({ page }) => {
    // What does not clip: an inline element, and an ancestor of an absolute text that is not its containing block.
    await rejects(page, { content: `<span style="${CUT}"><b style="${NARROW}">Purchase orders</b></span>` }, outside('\\d\\d\\.\\d', 'orders'));
    const placed = (position: string, link = '') => ({
      rest: `display: inline-block; width: 60px; height: 20px; ${CUT} ${link}`,
      content: `<span style="position: ${position}; margin-left: 4px; white-space: nowrap">Purchase orders</span>`,
    });
    await rejects(page, placed('absolute'), outside('\\d\\d\\.\\d', 'orders'));
    await rejects(page, placed('fixed', 'position: relative;'), outside('\\d\\d\\.\\d', 'orders'));
    await expectFocusFillVisible(await mountLink(page, placed('absolute', 'position: relative;')));
    await expectFocusFillVisible(await mountLink(page, placed('fixed', 'transform: translateX(0);')));
  });

  for (const dir of ['ltr', 'rtl']) {
    test(`fill focus: a text cut by the link, in it or around it passes, ${dir} @engines`, async ({ page }) => {
      const passes = async (fixture: LinkFixture) => expectFocusFillVisible(await mountLink(page, fixture));
      const around = `direction: ${dir};`;
      await passes({ around, rest: NARROW + CUT });
      await passes({ around, rest: 'display: inline-flex; width: 60px;', content: `<span style="white-space: nowrap; min-width: 0; ${CUT}">Purchase orders</span>` });
      await passes({ around, css: 'span { display: block; overflow: hidden; box-sizing: content-box; width: 60px; border: 12px solid #fff; }', rest: 'display: block; white-space: nowrap; width: 60px;' });
      await passes({ around: `${around} width: 130px; white-space: pre-wrap;`, content: 'Purchase orders      awaiting approval   ' });
    });
  }

  test('fill focus: a text cut above or below the link passes', async ({ page }) => {
    for (const top of [-20, 20]) {
      const css = 'div > span { display: block; overflow: hidden; box-sizing: content-box; height: 20px; border: 12px solid #fff; }';
      await expectFocusFillVisible(await mountLink(page, { css, rest: 'display: block; height: 20px;', content: `Purchase <b style="position: relative; top: ${top}px">orders</b>` }));
    }
  });

  test('fill focus: a text hidden, or taller than its line, passes @engines', async ({ page }) => {
    const passes = async (fixture: LinkFixture) => expectFocusFillVisible(await mountLink(page, fixture));
    const hidden = 'position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; white-space: nowrap; clip-path: inset(50%)';
    await passes({ content: `<span style="${hidden}">Open the </span>Purchase orders<span style="${hidden}"> in a new tab</span>` });
    await passes({ rest: 'position: relative; display: inline-block; margin-top: 8px;', content: `Orders<b style="position: absolute; left: 100%; visibility: hidden">New</b>` });
    for (const line of ['0.8', '3']) await passes({ around: `line-height: ${line};`, rest: 'display: inline-block;' });
    await passes({ content: 'Purchase<sup style="font-size: 75%">1</sup> <small>orders</small>' });
  });

  test('fill focus: no transparent outline fails', async ({ page }) => {
    const forced = (problem: string) => new RegExp(`${problem}: forced colours removes the fill, so ${LINK} needs a 2px transparent outline, added by the focus`);
    await rejects(page, { focus: `${COLOURS} outline: none;` }, forced('no outline on focus'));
    await rejects(page, { focus: `${COLOURS} outline: 2px none;` }, forced('no outline on focus'));
    await rejects(page, { focus: `${COLOURS} outline: 1px solid transparent;` }, forced('the outline on focus is 1px wide'));
    await rejects(page, { rest: OUTLINE }, forced('the outline is the same with and without focus'));
    await expectFocusFillVisible(await mountLink(page, { focus: `${COLOURS} outline: 3px solid transparent;` }));
  });

  test('fill focus: a link that grows on focus fails', async ({ page }) => {
    await rejects(page, { focus: `${FILL} padding: 0 4px;` }, new RegExp(`focusing moved ${LINK} by 8\\.0px`));
    await rejects(page, { focus: `${FILL} border: 1px solid;` }, new RegExp(`focusing moved ${LINK} by 2\\.0px`));
    await rejects(page, { css: '[data-testid="target"]:focus-visible::after { content: " (here)"; }' }, new RegExp(`focusing moved ${LINK} by`));
  });

  test('fill focus: a hover-only fill fails', async ({ page }) => {
    const none = new RegExp(`the background of ${LINK} is rgb\\(255, 255, 255\\) on focus and rgb\\(255, 255, 255\\) without: 1\\.00:1`);
    const css = `[data-testid='target']:focus-visible { ${OUTLINE} }`;
    await rejects(page, { state: ':hover', focus: COLOURS, css }, none);
    const link = await mountLink(page, { state: ':hover', focus: COLOURS, css });
    await link.hover();
    await expect(expectFocusFillVisible(link)).rejects.toThrow(/is rgb\(10, 110, 209\) on focus and rgb\(10, 110, 209\) without: 1\.00:1/);
  });

  test('fill focus: a :focus style passes, what a click shows is for the test of the component', async ({ page }) => {
    const link = await mountLink(page, { state: ':focus' });
    await link.click();
    // The defect the helper does not look for: the mouse shows the keyboard's indicator.
    await expect(link).toHaveCSS('background-color', 'rgb(10, 110, 209)');
    await expectFocusFillVisible(link);
  });

  // @engines: Chromium's emulation paints every outline in Highlight on its own, so there the two fixtures without the
  // rule opt out of it (`forced-color-adjust: none`), and the one that keeps it proves nothing; Firefox forces an
  // outline to CanvasText and WebKit forces nothing: there the conforming fixture proves the colour is read.
  test('fill focus: forced colours require a Highlight outline @engines', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    const highlight = "@media (forced-colors: active) { [data-testid='target']:focus-visible { outline-color: Highlight; } }";
    await expectFocusFillVisible(await mountLink(page, { css: highlight }));
    await expectFocusFillVisible(await mountLink(page, { css: highlight, focus: OUTLINE })); // the fill is not looked at
    const not = /with forced colours the outline of <a .* on focus is rgb\(\d+, \d+, \d+\), not the system colour Highlight rgb\(\d+, \d+, \d+\)/;
    await rejects(page, { rest: 'forced-color-adjust: none;' }, not);
    await rejects(page, { rest: 'forced-color-adjust: none;', focus: `${COLOURS} outline: 2px solid CanvasText;` }, not);
    await rejects(page, { css: highlight, focus: `${COLOURS} outline: 1px solid;` }, /the outline on focus is 1px wide/);
    await rejects(page, { css: highlight, rest: 'outline: 2px solid Highlight;' }, /the outline is the same with and without focus/);
    await rejects(page, { css: highlight, focus: `${OUTLINE} padding: 0 4px;` }, /focusing moved <a .* by 8\.0px/);
  });

  // `box-decoration-break` decides how the lines end (each one rounded and padded, or cut straight), not whether they
  // are filled: `slice` is also what a browser without the property draws.
  for (const dir of ['ltr', 'rtl']) {
    test(`fill focus: wrapped link, with and without clone, ${dir} @engines`, async ({ page }) => {
      const content = 'Purchase orders awaiting approval';
      const around = `width: 130px; direction: ${dir};`;
      const lines = (link: Locator) => link.evaluate((el) => new Set(Array.from(el.getClientRects(), (r) => Math.round(r.top))).size);
      for (const value of ['clone', 'slice']) {
        const link = await mountLink(page, { content, around, rest: `padding: 0 2px; -webkit-box-decoration-break: ${value}; box-decoration-break: ${value};` });
        expect(await lines(link)).toBe(2);
        await expectFocusFillVisible(link);
      }
      // The second line covered by its own background, then cut by the block.
      const covered = 'Purchase orders <span style="background: #fff; color: #000">awaiting approval</span>';
      await rejects(page, { content: covered, around }, /line box 2 of 2 is not filled: \d+% of it shows the focused background rgb\(10, 110, 209\), at least 90% is needed .*, in <a data-testid="target">/);
      await rejects(page, { content, around: `${around} padding: 0; height: 20px; overflow: clip;` }, /line box 2 of 2 is not filled: 0%/);
    });
  }

  test('fill focus: what is drawn over the fill fails beyond a tenth of it', async ({ page }) => {
    const cover = (css: string) => ({
      rest: 'display: inline-block; position: relative; width: 200px;',
      css: `[data-testid='target']::after { content: ''; position: absolute; background: #fff; left: 2px; ${css} }`,
    });
    await rejects(page, cover('top: 0; bottom: 0; width: 24px;'), /line box 1 of 1 is not filled: 88%/);
    await expectFocusFillVisible(await mountLink(page, cover('top: 0; bottom: 0; width: 16px;')));
    await rejects(page, { focus: `${FILL} opacity: 0.9;` }, /line box 1 of 1 is not filled: 0%/);
  });

  test.describe('device scale 2', () => {
    test.use({ deviceScaleFactor: 2 });
    test('fill focus: every part of the line box is looked at on a screen of high density', async ({ page }) => {
      await expectFocusFillVisible(await mountLink(page));
      const css = "[data-testid='target']::after { content: ''; position: absolute; background: #fff; right: 0; top: 0; bottom: 0; width: 60px; }";
      await rejects(page, { rest: 'display: inline-block; position: relative; width: 200px;', css }, /line box 1 of 1 is not filled: 70%/);
    });
  });

  test('fill focus: a target without a box, outside the viewport or not focusable has its own message', async ({ page }) => {
    await rejects(page, { rest: 'display: contents;' }, new RegExp(`${LINK} has no box \\(display: contents, not rendered, or without a size\\)`));
    await rejects(page, { rest: 'display: inline-block; width: 0; height: 0; overflow: hidden;' }, new RegExp(`${LINK} has no box`));
    await rejects(page, { rest: 'position: fixed; left: -9999px;' }, new RegExp(`${LINK} lies outside the viewport \\(a line box at -9999\\.0, .*, the viewport 1280 x 720\\)`));
    for (const side of ['left', 'right', 'top', 'bottom']) {
      await rejects(page, { rest: `position: fixed; ${side}: -5px;` }, /lies outside the viewport \(a line box at/);
      await expectFocusFillVisible(await mountLink(page, { rest: `position: fixed; ${side}: 0;` }));
    }
    await expectFocusFillVisible(await mountLink(page, { around: 'margin-top: 3000px;' })); // brought into view
    const link = await mountLink(page);
    await link.evaluate((el) => el.removeAttribute('href'));
    await expect(expectFocusFillVisible(link)).rejects.toThrow('expectFocusFillVisible: the target is not :focus-visible after a keyboard focus');
  });

  // The pixel check of the rings accepts a filled box (its pixels go around it, each at 3:1) and rejects two line boxes,
  // whose bounding box is not filled: the fill family uses only `expectFocusFillVisible`.
  test('fill focus: pixel contrast helper on a filled link', async ({ page }) => {
    await expectFocusContrastChange(await mountLink(page));
    const wrapped = await mountLink(page, { content: 'Purchase orders awaiting approval', around: 'width: 130px;' });
    await expect(expectFocusContrastChange(wrapped)).rejects.toThrow(/leave a side of the ring open/);
  });
});
