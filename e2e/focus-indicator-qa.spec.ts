import { expect, test, type Page } from '@playwright/test';
import { colourOf } from './helpers/colour';
import { describeElement, expectFocusRingInside } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

// Further negative and positive cases of `expectFocusRingInside` (#864), on top of the fixtures of
// `Internal/GeometryFixtures` (e2e/focus-indicator-helpers.spec.ts). Each case is mounted in the story canvas of an
// existing fixture (so the real tokens are loaded), replacing its markup; nothing is added to the published stories.
// The pixel side of the same cases is in e2e/visual/focus-contrast-qa.spec.ts.

const CSS = `
  .q-row { display: flex; align-items: center; gap: 12px; padding: 16px; background: #ffffff; }
  .q-btn {
    all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center;
    height: 36px; padding: 0 12px; border: 1px solid #7b8fa5; border-radius: 8px; background: #ffffff;
    color: #1d2d3e; font: 14px/1 sans-serif; white-space: nowrap;
  }
  .q-in:focus-visible { outline: 2px solid var(--color-rop-focus); outline-offset: -2px; }
  .q-mouse-only:focus:not(:focus-visible) { outline: 2px solid var(--color-rop-focus); outline-offset: -2px; }
  .q-wrap {
    box-sizing: border-box; display: inline-flex; align-items: center; height: 36px; padding: 0 8px;
    border: 1px solid #7b8fa5; border-radius: 8px; background: #ffffff;
  }
  .q-wrap input { all: unset; box-sizing: border-box; height: 30px; width: 140px; font: 14px/1 sans-serif; color: #1d2d3e; }
  .q-wrap:focus-within { outline: 2px solid var(--color-rop-focus); outline-offset: -2px; }
  .q-wrap.q-out:focus-within { outline-offset: 2px; }
  .q-wrap.q-double input:focus-visible { outline: 2px solid var(--color-rop-focus); outline-offset: -2px; }
  .q-field { display: grid; gap: 0; width: 220px; padding: 16px; background: #ffffff; font: 14px/20px sans-serif; color: #1d2d3e; }
  .q-field input {
    all: unset; box-sizing: border-box; height: 36px; padding: 0 8px; border: 1px solid #7b8fa5; border-radius: 8px;
    background: #ffffff; font: 14px/1 sans-serif;
  }
  .q-field input[aria-invalid='true'] { border-color: var(--color-rop-error); }
  .q-field input:focus-visible { outline: 2px solid var(--color-rop-focus); outline-offset: -2px; }
  .q-field input[aria-invalid='true']:focus-visible { outline-color: var(--color-rop-error); }
  .q-field label { margin-bottom: 8px; }
  .q-field p { margin: 4px 0 0; color: var(--color-rop-error); }
`;

/** Replaces the canvas of a fixture story with `html` (plus the shared CSS) and returns the `target` locator. */
async function mount(page: Page, html: string) {
  await gotoStory(page, 'internal-geometryfixtures--focus-inside-healthy');
  await page.evaluate(
    ({ css, markup }) => {
      const root = document.querySelector('#storybook-root')!;
      root.innerHTML = `<style>${css}</style>${markup}`;
    },
    { css: CSS, markup: html },
  );
  return page.getByTestId('target');
}

test.describe('expectFocusRingInside: further negatives', () => {
  test('fails: a ring drawn only on mouse focus (:focus:not(:focus-visible)) is absent from the keyboard', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="q-row"><button type="button" class="q-btn q-mouse-only" data-testid="target">Focus me</button></div>`,
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(
      /expectFocusRingInside: the owner <button data-testid="target"> "Focus me" draws no focus indicator \(no visible outline or box-shadow/,
    );
  });

  test('fails: a -2px ring on an owner that an overflow: hidden ancestor cuts on the right', async ({ page }) => {
    const target = await mount(
      page,
      `<div style="padding: 16px; background: #ffffff">
         <div style="overflow: hidden; width: 80px">
           <button type="button" class="q-btn q-in" style="width: 140px" data-testid="target">Focus me please</button>
         </div>
       </div>`,
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(
      /ring overlaps the right clip edge of the ancestor <div> "Focus me please" \(overflow hidden\/hidden\) by \d+\.\dpx \(overlapping it\); it needs at least 1px/,
    );
  });

  test('fails: a field wrapper with :focus-within, measured without its owner', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="q-row"><label class="q-wrap" data-testid="wrapper"><input aria-label="Amount" data-testid="target" /></label></div>`,
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(
      /the owner <input data-testid="target" aria-label="Amount"> draws no focus indicator .*pass the element that draws the ring as `owner`/,
    );
  });

  test('passes: the same field wrapper with owner: wrapper', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="q-row"><label class="q-wrap" data-testid="wrapper"><input aria-label="Amount" data-testid="target" /></label></div>`,
    );
    await expectFocusRingInside(target, { owner: page.getByTestId('wrapper') });
  });

  test('fails: a :focus-within wrapper whose input keeps its own ring', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="q-row"><label class="q-wrap q-double" data-testid="wrapper"><input aria-label="Amount" data-testid="target" /></label></div>`,
    );
    await expect(expectFocusRingInside(target, { owner: page.getByTestId('wrapper') })).rejects.toThrow(
      /the target draws its own focus indicator as well as the owner <label data-testid="wrapper">/,
    );
  });

  test('fails: a :focus-within wrapper ring drawn 2px outside', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="q-row"><label class="q-wrap q-out" data-testid="wrapper"><input aria-label="Amount" data-testid="target" /></label></div>`,
    );
    await expect(expectFocusRingInside(target, { owner: page.getByTestId('wrapper') })).rejects.toThrow(
      /the ring lies 4\.0px outside the border box of the owner <label data-testid="wrapper">/,
    );
  });

  test('fails: a field whose error message sits right under the control (no line-height room)', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="q-field"><label for="q-e">Email</label><input id="q-e" aria-invalid="true" data-testid="target" /><p style="margin: 0; line-height: 1">Enter an email address</p></div>`,
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(/ring (?:overlaps the text "Enter an email address" by \d+\.\dpx|-?0\.\dpx from the text "Enter an email address") \((?:below|overlapping) it\); it needs at least 1px/);
  });
});

test.describe('expectFocusRingInside: no false red', () => {
  test('passes: an invalid field whose red border becomes a 2px red line, between its label and its error', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="q-field"><label for="q-e">Email</label><input id="q-e" aria-invalid="true" data-testid="target" /><p>Enter an email address</p></div>`,
    );
    await expectFocusRingInside(target);
  });

  test('passes: the invalid field that becomes valid while focused keeps a ring and moves nothing', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="q-field"><label for="q-e">Email</label><input id="q-e" aria-invalid="true" data-testid="target" /><p>Enter an email address</p></div>`,
    );
    await expectFocusRingInside(target);
    await target.evaluate((el) => el.removeAttribute('aria-invalid'));
    expect(await colourOf(target, 'outlineColor')).toEqual([6, 68, 130]);
    await expectFocusRingInside(target);
  });

  test('passes: the real stacked Fields with errors, given the inside ring of the standard (the line of #865)', async ({ page }) => {
    await expectPlayToPass(page, 'forms-field--stacked-fields-with-errors');
    // The ring the field family moves to (FOCUS_RING_INSET, FOCUS_RING_INSET_ERROR), applied over today's ring: the
    // label above, the reason, the help and the error below must leave it 1px of room.
    await page.addStyleTag({
      content: `input:focus-visible { outline: 2px solid var(--color-rop-focus) !important; outline-offset: -2px !important; }
        input[aria-invalid='true']:focus-visible { outline-color: var(--color-rop-error) !important; }`,
    });
    for (const name of ['Email', 'Account', 'Postal code', 'City']) {
      await expectFocusRingInside(page.getByRole('textbox', { name, exact: true }));
    }
  });

  for (const [width, height] of [
    [1280, 720],
    [375, 667],
  ] as const) {
    test(`Foundations/Focus samples pass at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await gotoStory(page, 'foundations-focus--keyboard-focus');
      const sample = (ring: string) => page.locator(`[data-ring="${ring}"]`);
      for (const ring of ['inset', 'inset-error', 'filled', 'filled-xs', 'inset-deep']) {
        await expectFocusRingInside(sample(ring));
      }
      await expectFocusRingInside(sample('outset'), { allowOutset: 2 });
      await expect(expectFocusRingInside(sample('outset'))).rejects.toThrow(/the ring lies 4\.0px outside the border box/);
    });
  }
});

// What lies within the ring (an icon, a suffix, a stepper, a description drawn over the owner) is measured from the
// inner edge of the line: one that touches it from inside fails, one 12px inside passes.
const FIELD = `height: 36px; width: 220px; box-sizing: border-box; border: 1px solid #7b8fa5; border-radius: 8px; background: #ffffff; padding: 0 8px`;
const RING_INSIDE = `<style>[data-testid='target']:focus-visible { outline: 2px solid var(--color-rop-focus); outline-offset: -2px; }</style>`;
const withIcon = (right: number) =>
  `${RING_INSIDE}<div style="padding: 16px"><span style="position: relative; display: inline-flex"><input data-testid="target" aria-label="Search" style="${FIELD}" /><span style="position: absolute; top: 10px; right: ${right}px; width: 16px; height: 16px; background: #556b82"></span></span></div>`;
const withSuffix = (right: number) =>
  `${RING_INSIDE}<div style="padding: 16px"><span style="position: relative; display: inline-flex"><input data-testid="target" aria-label="Amount" style="${FIELD}" /><span style="position: absolute; top: 9px; right: ${right}px; font: 14px/18px sans-serif; color: #556b82">EUR</span></span></div>`;
const withDescription = (left: number) =>
  `${RING_INSIDE}<div style="padding: 16px; font: 14px/20px sans-serif"><div style="position: relative; display: inline-flex">` +
  `<a href="#tile" data-testid="target" style="display: block; box-sizing: border-box; width: 240px; height: 80px; padding: 12px; border: 1px solid #7b8fa5; border-radius: 8px; color: #1d2d3e; text-decoration: none">App one</a>` +
  `<span style="pointer-events: none; position: absolute; left: ${left}px; top: 40px; color: #556b82">Short description</span></div></div>`;

test.describe('expectFocusRingInside: what lies within the ring', () => {
  test('passes: an icon 8px inside the line of an input (the reported case)', async ({ page }) => {
    await expectFocusRingInside(await mount(page, withIcon(10)));
  });

  test('an icon touching the line from inside fails; 12px inside passes', async ({ page }) => {
    await expect(expectFocusRingInside(await mount(page, withIcon(2)))).rejects.toThrow(
      /ring 0\.0px from the background of the <span> \(inside it, by its right side\); it needs at least 1px/,
    );
    await expectFocusRingInside(await mount(page, withIcon(14)));
  });

  test('a suffix "EUR" touching the line from inside fails; 12px inside passes', async ({ page }) => {
    await expect(expectFocusRingInside(await mount(page, withSuffix(2)))).rejects.toThrow(/ring 0\.0px from the text "EUR" \(inside it, by its right side\); it needs at least 1px/);
    await expectFocusRingInside(await mount(page, withSuffix(14)));
  });

  test('an absolutely positioned description over a tile (as on the AppLauncher) touching the line fails; 12px inside passes', async ({ page }) => {
    await expect(expectFocusRingInside(await mount(page, withDescription(2)))).rejects.toThrow(
      /ring 0\.0px from the text "Short description" \(inside it, by its left side\); it needs at least 1px/,
    );
    await expectFocusRingInside(await mount(page, withDescription(14)));
  });

  test('passes: the real AppLauncher tiles, given the inside ring of the standard', async ({ page }) => {
    await gotoStory(page, 'navigation-applauncher--apps');
    await page.addStyleTag({ content: `a:focus-visible { outline: 2px solid var(--color-rop-focus) !important; outline-offset: -2px !important; }` });
    // The description of each tile is drawn over it, 12px inside its border. The current app's tile is left out: its
    // 2px primary frame is the colour of the focus line, so a ring at -2px adds nothing visible there (a real fail).
    const tiles = page.getByRole('link').and(page.locator(':not([aria-current])'));
    await expect(tiles).not.toHaveCount(0);
    for (const tile of await tiles.all()) await expectFocusRingInside(tile);
  });

  test('fails on the real NumberInput, given the inside ring: its steppers reach 1px into the line (their real depth)', async ({ page }) => {
    await gotoStory(page, 'forms-numberinput--quantity');
    await page.addStyleTag({ content: `input:focus-visible { outline: 2px solid var(--color-rop-focus) !important; outline-offset: -2px !important; }` });
    // The steppers now sit 3px in from the border, clear of the line (#1047): the fixture puts the real stepper group
    // back at its former 1px inset, so the helper still meets the real buttons reaching 1px into the line.
    await page.addStyleTag({ content: `div:has(> button[aria-label="Increase"]) { top: 1px !important; bottom: 1px !important; inset-inline-end: 1px !important; }` });
    await expect(expectFocusRingInside(page.getByRole('spinbutton'))).rejects.toThrow(
      /ring overlaps <button aria-label="(?:Decrease|Increase)"> by 1\.0px \(inside it, by its (?:top|right|bottom) side\); it needs at least 1px/,
    );
  });
});

test.describe('expectFocusRingInside: a scroll is not a layout shift', () => {
  test('passes: a Field that scrolls itself into view on focus (stacked Fields at 150% zoom, the City field)', async ({ page }) => {
    await expectPlayToPass(page, 'forms-field--stacked-fields-with-errors');
    await page.addStyleTag({
      content: `html { zoom: 1.5; } input:focus-visible { outline: 2px solid var(--color-rop-focus) !important; outline-offset: -2px !important; }
        input[aria-invalid='true']:focus-visible { outline-color: var(--color-rop-error) !important; }`,
    });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expectFocusRingInside(page.getByRole('textbox', { name: 'City', exact: true }));
    // The focus did scroll the page: the case is the one reported.
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  });

  test('fails: an element that moves on focus inside a container that scrolls is still a shift, and the scroll is named', async ({ page }) => {
    const target = await mount(
      page,
      `${RING_INSIDE}<style>#q-hint { margin: 8px 0 0; } #q-box:focus-within #q-hint { margin-top: 14px; }</style>
       <div id="q-box" style="height: 120px; overflow: auto; padding: 16px">
         <div style="height: 200px"></div>
         <input data-testid="target" aria-label="Late" style="${FIELD}; display: block" />
         <p id="q-hint" style="font: 14px/20px sans-serif">Hint</p>
         <div style="height: 200px"></div>
       </div>`,
    );
    await target.evaluate((el) => {
      el.addEventListener('focus', () => document.querySelector('#q-box')!.scrollBy(0, 30));
    });
    await expect(expectFocusRingInside(target)).rejects.toThrow(/focusing moved <p> "Hint" by 6\.0px \(.*; its ancestors scrolled by 0, 30px as well, which is not counted\)/);
  });
});

test.describe('expectFocusRingInside: a container that scrolls on focus', () => {
  test('passes: a container that scrolls both ways on focus, with a sticky header in it, moves nothing', async ({ page }) => {
    const target = await mount(
      page,
      `${RING_INSIDE}<div id="q-box" style="width: 300px; height: 160px; overflow: auto; padding: 16px; font: 14px/20px sans-serif">
         <div style="position: sticky; top: 0; left: 0; width: 200px; background: #eef2f6">Sticky header</div>
         <div style="width: 600px; height: 200px"></div>
         <input data-testid="target" aria-label="Late" style="${FIELD}; display: block; margin-left: 120px" />
         <div style="width: 600px; height: 200px"></div>
       </div>`,
    );
    await target.evaluate((el) => el.addEventListener('focus', () => document.querySelector('#q-box')!.scrollBy(30, 30)));
    await expectFocusRingInside(target);
    expect(await page.locator('#q-box').evaluate((el) => [el.scrollLeft > 0, el.scrollTop > 0])).toEqual([true, true]);
  });
});

test.describe('expectFocusRingInside: the messages', () => {
  test('fails: an owner outside the viewport is named as such, not as clipped', async ({ page }) => {
    const target = await mount(page, `${RING_INSIDE}<input data-testid="target" aria-label="Far" style="${FIELD}; position: fixed; top: 900px; left: 20px" />`);
    await expect(expectFocusRingInside(target)).rejects.toThrow(
      /^expectFocusRingInside: the owner lies outside the viewport \(its box 20\.0, 900\.0, 240\.0, 936\.0, the viewport \d+ x \d+\): its ring cannot be looked at; bring it into view first/,
    );
  });

  test('passes: an owner partly outside the viewport is looked at where it is shown', async ({ page }) => {
    const target = await mount(page, `${RING_INSIDE}<input data-testid="target" aria-label="Edge" style="${FIELD}; position: fixed; top: 700px; left: 20px" />`);
    await expectFocusRingInside(target);
    // Only its top 3px in view, 20px wide with an 8px radius: a single point of the ring is in the viewport, and that is enough.
    const sliver = await mount(
      page,
      `${RING_INSIDE}<button type="button" data-testid="target" style="position: fixed; top: calc(100vh - 3px); left: 20px; width: 20px; height: 36px; box-sizing: border-box; border: 1px solid #7b8fa5; border-radius: 8px; background: #ffffff"></button>`,
    );
    await expectFocusRingInside(sliver);
  });

  test('fails: an owner with display: contents has no box', async ({ page }) => {
    const target = await mount(
      page,
      `${RING_INSIDE}<div style="padding: 16px"><span data-testid="owner" style="display: contents"><input data-testid="target" aria-label="Amount" style="${FIELD}" /></span></div>`,
    );
    await expect(expectFocusRingInside(target, { owner: page.getByTestId('owner') })).rejects.toThrow(
      /the owner <span data-testid="owner"> has no box \(display: contents, or not rendered\): it cannot draw a ring/,
    );
  });

  test('an input without a test id or an aria-label is named by its name, its label or its position', async ({ page }) => {
    const next = (attrs: string, after = '') =>
      `${RING_INSIDE}<div style="padding: 16px; display: flex"><input data-testid="target" aria-label="Street" style="${FIELD}" /><input ${attrs} style="${FIELD}" />${after}</div>`;
    await expect(expectFocusRingInside(await mount(page, next('name="city"')))).rejects.toThrow(/ring 0\.0px from <input name="city"> \(on its right\)/);
    await expect(expectFocusRingInside(await mount(page, next('id="q-city"', '<label for="q-city" style="margin-left: 40px">City</label>')))).rejects.toThrow(
      /ring 0\.0px from <input labelled "City"> \(on its right\)/,
    );
    const target = await mount(page, next('data-q="plain"'));
    const at = (await page.locator('[data-q="plain"]').boundingBox())!;
    await expect(expectFocusRingInside(target)).rejects.toThrow(`ring 0.0px from <input at (${Math.round(at.x)}, ${Math.round(at.y)})> (on its right)`);
  });

  test('an input with a test id or an aria-label is named by them alone', async ({ page }) => {
    const next = (attrs: string) =>
      `${RING_INSIDE}<div style="padding: 16px; display: flex"><input data-testid="target" aria-label="Street" style="${FIELD}" /><input name="city" ${attrs} style="${FIELD}" /></div>`;
    await expect(expectFocusRingInside(await mount(page, next('data-testid="city"')))).rejects.toThrow('ring 0.0px from <input data-testid="city"> (on its right)');
    await expect(expectFocusRingInside(await mount(page, next('aria-label="Town"')))).rejects.toThrow('ring 0.0px from <input aria-label="Town"> (on its right)');
  });

  test('describeElement (the owner in the pixel helper) names the same way', async ({ page }) => {
    await mount(
      page,
      `<div style="padding: 16px"><button type="button" id="q-b"><span>Save</span><span>draft</span></button><input id="q-n" name="city" /><label for="q-l">City</label><input id="q-l" /><input id="q-p" /><textarea id="q-t" aria-label="Notes"></textarea><select id="q-s" data-testid="sel"></select></div>`,
    );
    const name = (id: string) => page.locator(`#${id}`).evaluate(describeElement);
    expect(await name('q-b')).toBe('<button> "Save draft"');
    expect(await name('q-n')).toBe('<input name="city">');
    expect(await name('q-l')).toBe('<input labelled "City">');
    const at = (await page.locator('#q-p').boundingBox())!;
    expect(await name('q-p')).toBe(`<input at (${Math.round(at.x)}, ${Math.round(at.y)})>`);
    expect(await name('q-t')).toBe('<textarea aria-label="Notes">');
    expect(await name('q-s')).toBe('<select data-testid="sel">');
  });

  test('the text of an element is read with its text nodes apart', async ({ page }) => {
    const target = await mount(
      page,
      `${RING_INSIDE}<div style="padding: 16px; display: flex"><input data-testid="target" aria-label="Street" style="${FIELD}" /><button type="button" class="q-btn"><span>Save</span><span>draft</span></button></div>`,
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(/ring 0\.0px from <button> "Save draft" \(on its right\)/);
  });
});

test.describe('expectFocusRingInside: lines and backdrops at the boundary', () => {
  const above = (gap: number) =>
    `${RING_INSIDE}<div style="padding: 16px"><div style="height: 20px; width: 220px; box-shadow: 0 2px 0 0 #7b8fa5; margin-bottom: ${gap}px"></div><input data-testid="target" aria-label="Below" style="${FIELD}; display: block" /></div>`;

  test('the bottom line of a hard box-shadow (0 2px 0 0) of a neighbour above reaches down: 1px above the owner fails, 3px passes', async ({ page }) => {
    await expect(expectFocusRingInside(await mount(page, above(1)))).rejects.toThrow(/ring overlaps the box-shadow line of the <div> by 1\.0px \(overlapping it\); it needs at least 1px/);
    await expectFocusRingInside(await mount(page, above(3)));
  });

  test('passes: a tint drawn by the ::before (inset: 0) of a wrapper without padding, exactly the size of the owner, is a backdrop', async ({ page }) => {
    const target = await mount(
      page,
      `${RING_INSIDE}<style>.q-veil::before { content: ''; position: absolute; inset: 0; background: rgba(10, 110, 209, 0.08); }</style>
       <div style="padding: 16px; background: #ffffff"><span class="q-veil" style="position: relative; display: inline-flex"><input data-testid="target" aria-label="Veiled" style="${FIELD}" /></span></div>`,
    );
    const [w, o] = await Promise.all([target.locator('..').boundingBox(), target.boundingBox()]);
    expect(w).toEqual(o);
    await expectFocusRingInside(target);
  });
});
