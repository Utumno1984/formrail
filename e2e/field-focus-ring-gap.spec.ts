import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectPlayToPass, gotoStory } from './helpers/story';

/** Gap in px between the label's bottom and the focus ring's top (outline width + offset). */
async function ringGap(page: Page, control: Locator, label: Locator): Promise<number> {
  await page.keyboard.press('Shift'); // keyboard modality so :focus-visible matches
  await control.focus();
  const outline = await control.evaluate((el) => {
    const s = getComputedStyle(el);
    return { w: parseFloat(s.outlineWidth), o: parseFloat(s.outlineOffset), style: s.outlineStyle };
  });
  expect(outline.style).toBe('solid');
  expect(outline.w).toBeGreaterThanOrEqual(2); // WCAG 2.4.11: indicator not thinned to gain space
  const c = (await control.boundingBox())!;
  const l = (await label.boundingBox())!;
  return c.y - (outline.w + outline.o) - (l.y + l.height);
}

/** Gap in px between the focus ring's bottom and the top of the FieldMessage text under it (#147). */
async function bottomGap(page: Page, control: Locator, message: Locator): Promise<number> {
  await page.keyboard.press('Shift'); // keyboard modality so :focus-visible matches
  await control.focus();
  expect(await control.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
  const outline = await control.evaluate((el) => {
    const s = getComputedStyle(el);
    return { w: parseFloat(s.outlineWidth), o: parseFloat(s.outlineOffset), style: s.outlineStyle };
  });
  expect(outline.style).toBe('solid');
  expect(outline.w).toBeGreaterThanOrEqual(2); // WCAG 2.4.11: indicator not thinned to gain space
  const c = (await control.boundingBox())!;
  const m = (await message.boundingBox())!;
  return m.y - (c.y + c.height + outline.w + outline.o);
}

const VIEWPORTS = [
  ['desktop', { width: 1280, height: 800 }],
  ['tablet', { width: 768, height: 1024 }],
  ['mobile', { width: 375, height: 667 }],
] as const;

for (const [vp, size] of VIEWPORTS) {
  test.describe(`Field focus ring vs FieldMessage (#147) ${vp}`, () => {
    test.use({ viewport: size });

    // The Input's line is inside its box (#1032): the gap to the first message is the whole message offset, 4px (#1040; it was
    // 8px while the ring of fields was drawn outside). The error of f-error follows the help, so only the threshold applies to it.
    for (const [testId, suffix, expected] of [
      ['f-help', 'help', 4],
      ['f-error', 'error', null],
      ['f-forced', 'reason', 4],
      ['f-locked', 'reason', 4],
    ] as const) {
      test(`Input ${testId}: the ring keeps >=4px from the ${suffix} text`, async ({ page }) => {
        await gotoStory(page, 'forms-field--overview');
        const field = page.getByTestId(testId);
        const gap = await bottomGap(page, field.getByRole('textbox'), field.locator(`[id$="-${suffix}"]`));
        expect(gap).toBeGreaterThanOrEqual(4);
        if (expected !== null) expect(gap).toBeCloseTo(expected, 0);
      });
    }

    // Select and Combobox draw the line inside their box too (#1034): the whole message offset, 4px (#1040), as the Input.
    test('Select: the ring keeps >=4px from the reason text', async ({ page }) => {
      await expectPlayToPass(page, 'forms-select--forced');
      const trigger = page.locator('button[role="combobox"]').first();
      const gap = await bottomGap(page, trigger, page.locator('[id$="-reason"]').first());
      expect(gap).toBeGreaterThanOrEqual(4);
      expect(gap).toBeCloseTo(4, 0);
    });

    test('Combobox: the ring keeps >=4px from the reason text', async ({ page }) => {
      await expectPlayToPass(page, 'forms-combobox--forced');
      const input = page.getByRole('combobox').first();
      const gap = await bottomGap(page, input, page.locator('[id$="-reason"]').first());
      expect(gap).toBeGreaterThanOrEqual(4);
      expect(gap).toBeCloseTo(4, 0);
    });
  });
}

test.describe('Field focus ring vs label (#138)', () => {
  test('Input: the ring keeps >=4px from the label', async ({ page }) => {
    await gotoStory(page, 'forms-field--overview');
    const field = page.getByTestId('f-plain');
    const gap = await ringGap(page, field.getByRole('textbox'), field.locator('label'));
    expect(gap).toBeGreaterThanOrEqual(4);
    // The whole label margin, 8px (#1032; it was 4px with the ring outside).
    expect(gap).toBeCloseTo(8, 0);
  });

  test('Select: the ring keeps >=4px from the label', async ({ page }) => {
    await gotoStory(page, 'forms-select--manual');
    const trigger = page.locator('button[role="combobox"]').first();
    const label = page.locator(`label[for="${await trigger.getAttribute('id')}"]`);
    const gap = await ringGap(page, trigger, label);
    expect(gap).toBeGreaterThanOrEqual(4);
    // The whole label margin, 8px (#1034; it was 4px with the ring outside), as the Input.
    expect(gap).toBeCloseTo(8, 0);
  });

  test('Combobox: the ring keeps >=4px from the label', async ({ page }) => {
    await expectPlayToPass(page, 'forms-combobox--base');
    const input = page.getByRole('combobox').first();
    const label = page.locator(`label[for="${await input.getAttribute('id')}"]`);
    const gap = await ringGap(page, input, label);
    expect(gap).toBeGreaterThanOrEqual(4);
    expect(gap).toBeCloseTo(8, 0);
  });
});
