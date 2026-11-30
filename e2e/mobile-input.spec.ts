import { expect, test, type Locator, type Page } from '@playwright/test';
import { MOBILE_VIEWPORT } from './helpers/viewports';
import { expectPlayToPass } from './helpers/story';

// Control text token (#808): 16 px below 768 px and on a coarse pointer at any width (no iOS focus
// zoom), 14 px otherwise, with the same control height at every width.

const CONTROLS = 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea, [role="combobox"]';

/** Stories that hold text controls, with the play function that has to pass first. */
const STORIES = [
  'forms-input--looks',
  'forms-textarea--looks',
  'forms-numberinput--quantity',
  'forms-select--base',
  'forms-combobox--base',
  'forms-multiselect--chips',
  'forms-datepicker--example',
];

const fontSize = (el: Locator) => el.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
const height = (el: Locator) => el.evaluate((node) => node.getBoundingClientRect().height);

async function visibleControls(page: Page): Promise<Locator[]> {
  const all = page.locator(CONTROLS);
  const count = await all.count();
  const out: Locator[] = [];
  for (let i = 0; i < count; i++) {
    const el = all.nth(i);
    if (await el.isVisible()) out.push(el);
  }
  return out;
}

test.describe('375 px, any pointer', () => {
  test.use({ viewport: MOBILE_VIEWPORT });

  for (const id of STORIES) {
    test(`${id}: every visible control is at least 16 px`, async ({ page }) => {
      await expectPlayToPass(page, id);
      const controls = await visibleControls(page);
      expect(controls.length).toBeGreaterThan(0);
      for (const el of controls) expect(await fontSize(el)).toBeGreaterThanOrEqual(16);
    });
  }

  test('the List Report search is at least 16 px, type=search, with the search key', async ({ page }) => {
    await page.goto('/iframe.html?id=floorplans-list-report--playground&viewMode=story');
    const search = page.locator('input[type="search"]').first();
    await expect(search).toBeVisible();
    expect(await fontSize(search)).toBeGreaterThanOrEqual(16);
    await expect(search).toHaveAttribute('enterkeyhint', 'search');
  });

  test('size sm is 16 px too, and the placeholder follows the control', async ({ page }) => {
    await expectPlayToPass(page, 'forms-input--looks');
    const sm = page.getByRole('textbox', { name: 'Size sm' });
    expect(await fontSize(sm)).toBeGreaterThanOrEqual(16);
    const placeholderSize = await sm.evaluate((node) => parseFloat(getComputedStyle(node, '::placeholder').fontSize));
    expect(placeholderSize).toBeGreaterThanOrEqual(16);
  });

  test('no page-level horizontal overflow with the larger text', async ({ page }) => {
    await expectPlayToPass(page, 'forms-input--looks');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe('1280 px, fine pointer', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  for (const id of STORIES) {
    test(`${id}: controls keep the 14 px of today`, async ({ page }) => {
      await expectPlayToPass(page, id);
      const controls = await visibleControls(page);
      expect(controls.length).toBeGreaterThan(0);
      for (const el of controls) expect(await fontSize(el)).toBe(14);
    });
  }
});

test.describe('768 px wide, fine pointer: the breakpoint is below 768', () => {
  test.use({ viewport: { width: 768, height: 1024 } });

  test('14 px at 768, 16 px at 767', async ({ page }) => {
    await expectPlayToPass(page, 'forms-input--looks');
    const input = page.getByRole('textbox', { name: 'Size sm' });
    expect(await fontSize(input)).toBe(14);
    await page.setViewportSize({ width: 767, height: 1024 });
    expect(await fontSize(input)).toBe(16);
  });
});

test.describe('wide screen, coarse pointer (tablet)', () => {
  test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true });

  test('a touch device zooms at any width, so the text is 16 px there too', async ({ page }) => {
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    await expectPlayToPass(page, 'forms-input--looks');
    expect(await fontSize(page.getByRole('textbox', { name: 'Size sm' }))).toBe(16);
  });
});

test.describe('control height does not change with the text size', () => {
  const GEOMETRY: Array<[string, string, string]> = [
    ['forms-input--looks', 'textbox', 'Size md (default)'],
    ['forms-input--looks', 'textbox', 'Size sm'],
    ['forms-select--base', 'combobox', ''],
    ['forms-numberinput--quantity', 'spinbutton', ''],
  ];

  for (const [id, role, name] of GEOMETRY) {
    test(`${id} ${role} ${name}: same box at 375 px and at 1280 px`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await expectPlayToPass(page, id);
      // The Select's play leaves its list open, which hides the page from the role queries: use CSS there.
      const target = () =>
        role === 'combobox'
          ? page.locator('[role="combobox"]').first()
          : name
            ? page.getByRole(role as 'textbox', { name })
            : page.getByRole(role as 'textbox').first();
      const wide = await height(target());
      await page.setViewportSize(MOBILE_VIEWPORT);
      expect(Math.abs((await height(target())) - wide)).toBeLessThanOrEqual(0.5);
    });
  }

  test('Textarea: same box at 375 px and at 1280 px', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await expectPlayToPass(page, 'forms-textarea--looks');
    const target = () => page.getByRole('textbox', { name: 'Empty with placeholder' });
    const wide = await height(target());
    await page.setViewportSize(MOBILE_VIEWPORT);
    expect(Math.abs((await height(target())) - wide)).toBeLessThanOrEqual(0.5);
  });
});

test.describe('a consumer override of the tokens (mode a: un-layered CSS over styles.css)', () => {
  const OVERRIDE = ':root { --text-rop-control: 1.25rem; --text-rop-control-touch: 1.5rem; }';

  test('wins on desktop (--text-rop-control) and on a phone (--text-rop-control-touch)', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await expectPlayToPass(page, 'forms-input--looks');
    await page.addStyleTag({ content: OVERRIDE });
    const input = page.getByRole('textbox', { name: 'Size sm' });
    expect(await fontSize(input)).toBe(20);
    await page.setViewportSize(MOBILE_VIEWPORT);
    expect(await fontSize(input)).toBe(24);
  });

});

test.describe('a consumer override of the tokens on a wide touch screen', () => {
  test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true });

  test('the touch token wins, and the line height stays 20 px', async ({ page }) => {
    await expectPlayToPass(page, 'forms-input--looks');
    await page.addStyleTag({ content: ':root { --text-rop-control: 1.25rem; --text-rop-control-touch: 1.5rem; }' });
    const input = page.getByRole('textbox', { name: 'Size sm' });
    expect(await fontSize(input)).toBe(24);
    expect(await input.evaluate((node) => getComputedStyle(node).lineHeight)).toBe('20px');
  });
});
