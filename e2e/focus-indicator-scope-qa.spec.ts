import { expect, test, type Page } from '@playwright/test';
import { describeElement, expectFocusRingInside } from './helpers/geometry';
import { gotoStory } from './helpers/story';

// Independent cases for the narrowed scope of `expectFocusRingInside` (#864): contact measured from the inner edge of
// the line, a scroll caused by the focus is not a shift, the messages, the hard shadow lines and backdrops at their
// boundary, and the helper used on real components the way the control family migration (#865) will use it. Each case
// is mounted in the canvas of an existing fixture story (the real tokens are loaded); no published story changes.

async function mount(page: Page, html: string) {
  await gotoStory(page, 'internal-geometryfixtures--focus-inside-healthy');
  await page.evaluate((markup) => {
    document.querySelector('#storybook-root')!.innerHTML = markup;
  }, html);
  return page.getByTestId('target');
}

const FIELD = `height: 36px; width: 220px; box-sizing: border-box; border: 1px solid #7b8fa5; border-radius: 8px; background: #ffffff; padding: 0 8px`;
const ring = (offset: number) =>
  `<style>[data-testid='target']:focus-visible { outline: 2px solid var(--color-rop-focus); outline-offset: ${offset}px; }</style>`;
const SHADOW_RING = `<style>[data-testid='target']:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--color-rop-focus); }</style>`;

/** An input with a 16px square drawn over it by a sibling, `at` px from one of its sides (vertically centred). */
const overInput = (style: string, side: 'left' | 'right', at: number) =>
  `${style}<div style="padding: 16px"><span style="position: relative; display: inline-flex"><input data-testid="target" aria-label="Find" style="${FIELD}" />` +
  `<span data-q="icon" style="position: absolute; top: 10px; ${side}: ${at}px; width: 16px; height: 16px; background: #556b82"></span></span></div>`;

test.describe('inner edge of the line: an obstacle within the ring', () => {
  test('a prefix icon on the left: 0px from the line fails by its left side, exactly 1px passes', async ({ page }) => {
    await expect(expectFocusRingInside(await mount(page, overInput(ring(-2), 'left', 2)))).rejects.toThrow(
      /ring 0\.0px from the background of the <span> \(inside it, by its left side\); it needs at least 1px/,
    );
    await expectFocusRingInside(await mount(page, overInput(ring(-2), 'left', 3)));
  });

  test('an icon reaching 1px into the line reports the real depth (1px), not the rectangle depth', async ({ page }) => {
    await expect(expectFocusRingInside(await mount(page, overInput(ring(-2), 'right', 1)))).rejects.toThrow(
      /ring overlaps the background of the <span> by 1\.0px \(inside it, by its right side\); it needs at least 1px/,
    );
  });

  test('a ring drawn by an inset box-shadow (inside the 1px border: 1px to 3px in): touching its inner edge fails, 12px inside passes', async ({ page }) => {
    await expect(expectFocusRingInside(await mount(page, overInput(SHADOW_RING, 'right', 3)))).rejects.toThrow(
      /ring 0\.0px from the background of the <span> \(inside it, by its right side\)/,
    );
    await expect(expectFocusRingInside(await mount(page, overInput(SHADOW_RING, 'right', 2)))).rejects.toThrow(
      /ring overlaps the background of the <span> by 1\.0px \(inside it, by its right side\)/,
    );
    await expectFocusRingInside(await mount(page, overInput(SHADOW_RING, 'right', 15)));
  });

  test('a deeper ring (-4px) moves the inner edge: 4px from the border touches it, 5px passes', async ({ page }) => {
    await expect(expectFocusRingInside(await mount(page, overInput(ring(-4), 'right', 4)))).rejects.toThrow(
      /ring 0\.0px from the background of the <span> \(inside it, by its right side\)/,
    );
    await expectFocusRingInside(await mount(page, overInput(ring(-4), 'right', 5)));
  });

  const tile = (top: number) =>
    `${ring(-2)}<div style="padding: 16px; font: 14px/20px sans-serif"><div style="position: relative; display: inline-flex">` +
    `<a href="#tile" data-testid="target" style="display: block; box-sizing: border-box; width: 240px; height: 96px; padding: 12px; border: 1px solid #7b8fa5; border-radius: 8px; color: #1d2d3e; text-decoration: none"></a>` +
    `<span style="pointer-events: none; position: absolute; left: 24px; top: ${top}px; height: 16px; width: 60px; background: #eef2f6"></span></div></div>`;

  test('a badge at the top of a tile: touching the line fails by its top side, 12px inside passes', async ({ page }) => {
    await expect(expectFocusRingInside(await mount(page, tile(2)))).rejects.toThrow(/ring 0\.0px from the background of the <span> \(inside it, by its top side\)/);
    await expectFocusRingInside(await mount(page, tile(14)));
  });
});

test.describe('a scroll caused by the focus is not a shift', () => {
  const page2 = (extra = '') =>
    `${ring(-2)}<style>body { margin: 0 } ${extra}</style>
     <div style="position: fixed; top: 0; left: 0; right: 0; height: 40px; background: #eef2f6; display: flex; gap: 8px; align-items: center; padding: 0 8px; font: 14px/20px sans-serif">
       <button type="button">Menu</button><span>App header</span>
     </div>
     <div style="position: sticky; top: 40px; height: 24px; background: #fafafa; font: 14px/24px sans-serif">Sticky toolbar</div>
     <div style="height: 1200px"></div>
     <div style="padding: 16px; font: 14px/20px sans-serif">
       <input data-testid="target" aria-label="Deep" style="${FIELD}; display: block" />
       <p id="q-hint" style="margin: 8px 0 0">Hint under the field</p>
     </div>
     <div style="height: 1200px"></div>`;

  test('passes: the page itself scrolls on focus, with a fixed header (and its content) and a sticky toolbar', async ({ page }) => {
    const target = await mount(page, page2());
    await target.evaluate((el) => el.addEventListener('focus', () => window.scrollBy(0, 60)));
    await expectFocusRingInside(target);
  });

  test('fails: the same page scroll plus a hint that really moves 3px; the scroll is named', async ({ page }) => {
    const target = await mount(page, page2('#storybook-root:focus-within #q-hint { margin-top: 11px !important; }'));
    await target.evaluate((el) => el.addEventListener('focus', () => window.scrollBy(0, 60)));
    await expect(expectFocusRingInside(target)).rejects.toThrow(/focusing moved <p> "Hint under the field" by 3\.0px \(.*; its ancestors scrolled by 0, 60px as well, which is not counted\)/);
  });
});

test.describe('messages', () => {
  test('fails: an owner left of the viewport is named as outside it', async ({ page }) => {
    const target = await mount(page, `${ring(-2)}<input data-testid="target" aria-label="Left" style="${FIELD}; position: fixed; top: 40px; left: -400px" />`);
    await expect(expectFocusRingInside(target)).rejects.toThrow(/^expectFocusRingInside: the owner lies outside the viewport \(its box -400\.0, 40\.0, -180\.0, 76\.0/);
  });

  test('fails: an explicit owner with display: none has no box', async ({ page }) => {
    const target = await mount(
      page,
      `${ring(-2)}<div style="padding: 16px"><input data-testid="target" aria-label="Amount" style="${FIELD}" /><span data-testid="owner" style="display: none"></span></div>`,
    );
    await expect(expectFocusRingInside(target, { owner: page.getByTestId('owner') })).rejects.toThrow(/the owner <span data-testid="owner"> has no box/);
  });

  test('fails: a :focus-within label with display: contents has no box', async ({ page }) => {
    const target = await mount(
      page,
      `<style>label:focus-within { outline: 2px solid var(--color-rop-focus); outline-offset: -2px; }</style><div style="padding: 16px"><label data-testid="owner" style="display: contents">City <input data-testid="target" style="${FIELD}" /></label></div>`,
    );
    await expect(expectFocusRingInside(target, { owner: page.getByTestId('owner') })).rejects.toThrow(/the owner <label data-testid="owner"> "City" has no box/);
  });

  test('a neighbour input wrapped in its label, a textarea and a select are named without a test id', async ({ page }) => {
    const next = (other: string) =>
      `${ring(-2)}<div style="padding: 16px; display: flex; align-items: flex-start; font: 14px/20px sans-serif"><input data-testid="target" aria-label="Street" style="${FIELD}" />${other}</div>`;
    await expect(expectFocusRingInside(await mount(page, next(`<label style="display: contents"><input style="${FIELD}" /> Town</label>`)))).rejects.toThrow(
      /ring 0\.0px from <input labelled "Town"> \(on its right\)/,
    );
    await expect(expectFocusRingInside(await mount(page, next(`<textarea name="notes" style="${FIELD}"></textarea>`)))).rejects.toThrow(/ring 0\.0px from <textarea name="notes"> \(on its right\)/);
    await expect(expectFocusRingInside(await mount(page, next(`<select name="country" style="${FIELD}"></select>`)))).rejects.toThrow(/ring 0\.0px from <select name="country"> \(on its right\)/);
  });

  test('the text of an ancestor is read with its text nodes apart, whitespace collapsed', async ({ page }) => {
    const target = await mount(
      page,
      `${ring(-2)}<div style="padding: 16px; background: #ffffff; font: 14px/20px sans-serif">
         <div style="overflow: hidden; width: 80px"><span>Order</span><span>total</span>
           <button type="button" data-testid="target" style="display: block; width: 140px; height: 36px; border: 1px solid #7b8fa5; background: #ffffff">Go</button>
         </div>
       </div>`,
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(/ring overlaps the right clip edge of the ancestor <div> "Order total Go" \(overflow hidden\/hidden\)/);
    expect(await page.locator('#storybook-root > div > div').evaluate(describeElement)).toBe('<div> "Order total Go"');
  });
});

test.describe('hard shadow lines and backdrops at their boundary', () => {
  const next = (shadow: string, where: 'above' | 'below' | 'left', gap: number) => {
    const n = `<div style="${where === 'left' ? 'width: 40px; height: 36px' : 'height: 20px; width: 220px'}; box-shadow: ${shadow}; flex: none"></div>`;
    const t = `<input data-testid="target" aria-label="Me" style="${FIELD}; display: block; flex: none" />`;
    const dir = where === 'left' ? 'row' : 'column';
    const body = where === 'below' ? `${t}${n}` : `${n}${t}`;
    return `${ring(-2)}<div style="padding: 16px; display: flex; flex-direction: ${dir}; gap: ${gap}px">${body}</div>`;
  };

  test('a neighbour below whose hard shadow reaches up (0 -2px 0 0): 1px away fails, 3px passes', async ({ page }) => {
    await expect(expectFocusRingInside(await mount(page, next('0 -2px 0 0 #7b8fa5', 'below', 1)))).rejects.toThrow(/ring overlaps the box-shadow line of the <div> by 1\.0px/);
    await expectFocusRingInside(await mount(page, next('0 -2px 0 0 #7b8fa5', 'below', 3)));
  });

  test('a neighbour on the left whose hard shadow reaches right (2px 0 0 0): 1px away fails, 3px passes', async ({ page }) => {
    await expect(expectFocusRingInside(await mount(page, next('2px 0 0 0 #7b8fa5', 'left', 1)))).rejects.toThrow(/ring overlaps the box-shadow line of the <div> by 1\.0px/);
    await expectFocusRingInside(await mount(page, next('2px 0 0 0 #7b8fa5', 'left', 3)));
  });

  test('passes: a ::before tint 1px larger than the owner on every side is a backdrop too', async ({ page }) => {
    const target = await mount(
      page,
      `${ring(-2)}<style>.q-veil::before { content: ''; position: absolute; inset: -1px; background: rgba(10, 110, 209, 0.08); }</style>
       <div style="padding: 16px; background: #ffffff"><span class="q-veil" style="position: relative; display: inline-flex"><input data-testid="target" aria-label="Veiled" style="${FIELD}" /></span></div>`,
    );
    await expectFocusRingInside(target);
  });
});

test.describe('used the way the control families will use it (#865)', () => {
  test('real Buttons: light variants at -2px and filled variants at -4px (white line) pass; today\'s ring fails with a clear message', async ({ page }) => {
    await gotoStory(page, 'primitives-button--overview');
    await expect(expectFocusRingInside(page.getByTestId('matrix-secondary-md'))).rejects.toThrow(
      /^expectFocusRingInside: the ring lies \d\.\dpx outside the border box of the owner <button data-testid="matrix-secondary-md"> "secondary md"/,
    );
    await page.addStyleTag({
      content: `[data-testid^="matrix-secondary-"]:focus-visible, [data-testid^="matrix-ghost-"]:focus-visible { outline: 2px solid var(--color-rop-focus) !important; outline-offset: -2px !important; }
        [data-testid^="matrix-primary-"]:focus-visible, [data-testid^="matrix-danger-"]:focus-visible { outline: 2px solid var(--color-rop-primary-contrast) !important; outline-offset: -4px !important; }`,
    });
    for (const variant of ['primary', 'secondary', 'ghost', 'danger']) {
      for (const size of ['sm', 'md', 'lg', 'lead', 'trail']) {
        await expectFocusRingInside(page.getByTestId(`matrix-${variant}-${size}`));
      }
    }
  });
});

test.describe('an outset ring (allowOutset) over a sibling mark, as on an unlabelled Checkbox', () => {
  const box = (checked: boolean) =>
    `<style>[data-testid='target'] { appearance: none; margin: 0; display: block; width: 14px; height: 14px; border: 1px solid #556b82; border-radius: 4px; background: #ffffff; }
       [data-testid='target']:checked { background: var(--color-rop-primary); border-color: var(--color-rop-primary); }
       [data-testid='target']:focus-visible { outline: 2px solid var(--color-rop-focus); outline-offset: 2px; }
       .q-mark { pointer-events: none; position: absolute; inset: 0; margin: auto; width: 12px; height: 12px; display: none; }
       [data-testid='target']:checked + .q-mark { display: block; }</style>
     <div style="padding: 24px"><span style="position: relative; display: inline-flex"><input type="checkbox" aria-label="Select row" data-testid="target" ${checked ? 'checked' : ''} />` +
    `<svg class="q-mark" viewBox="0 0 12 12"><path d="M2 6l3 3 5-6" stroke="#fff" stroke-width="2" fill="none"/></svg></span></div>`;

  test('passes: the check mark drawn by a sibling SVG over the box is not a contact, checked or not', async ({ page }) => {
    await expectFocusRingInside(await mount(page, box(false)), { allowOutset: 2 });
    await expectFocusRingInside(await mount(page, box(true)), { allowOutset: 2 });
  });
});
