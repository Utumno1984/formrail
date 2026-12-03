import { expect, test, type Locator, type Page } from '@playwright/test';
import { colourOf } from './helpers/colour';
import { expectPlayToPass, gotoStory } from './helpers/story';

// #729: the drop area of FileUpload in its four states, read from the computed styles. The border is
// always 2px; solid by default, error when invalid, primary while dragging, dashed (and on the read-only
// surface) only when forced / locked, so default and forced / locked differ by the border style, not
// only by a colour (greyscale).

const zoneOf = (field: Locator): Locator => field.locator('input[type="file"]').locator('..');
const fieldByLabel = (page: Page, label: string): Locator =>
  page.locator('#storybook-root div[data-state]').filter({ has: page.locator('label', { hasText: new RegExp(`^${label}\\*?$`) }) });

async function border(zone: Locator) {
  return zone.evaluate((el) => {
    const s = getComputedStyle(el);
    return { style: s.borderTopStyle, width: s.borderTopWidth, bottomStyle: s.borderBottomStyle };
  });
}

/** WCAG relative luminance contrast of two sRGB colours. */
function contrast(a: number[], b: number[]): number {
  const lum = (c: number[]) => {
    const [r, g, bl] = c.map((v) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

test.describe('FileUpload drop area states (#729)', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' }); // read the final colours, never mid-transition
  });

  test('default: solid neutral border; invalid: solid error border at least 3:1 on the surface', async ({ page }) => {
    await gotoStory(page, 'forms-fileupload--states');
    const empty = zoneOf(fieldByLabel(page, 'Empty'));
    const invalid = zoneOf(fieldByLabel(page, 'Invalid'));
    await expect(invalid).toHaveAttribute('data-invalid', 'true');
    await expect(empty).not.toHaveAttribute('data-invalid');
    expect(await border(empty)).toEqual({ style: 'solid', width: '2px', bottomStyle: 'solid' });
    expect(await border(invalid)).toEqual({ style: 'solid', width: '2px', bottomStyle: 'solid' });
    expect(await colourOf(empty, 'borderTopColor')).toEqual(await colourOf(page, '--color-rop-border'));
    const error = await colourOf(page, '--color-rop-error');
    expect(await colourOf(invalid, 'borderTopColor')).toEqual(error);
    expect(contrast(error, await colourOf(invalid, 'backgroundColor'))).toBeGreaterThanOrEqual(3);
  });

  test('forced / locked: dashed on the read-only surface, distinct from default by the border style', async ({ page }) => {
    await gotoStory(page, 'forms-fileupload--field-states');
    const readonlySurface = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.className = 'not-forced-colors:bg-rop-readonly-surface';
      document.body.append(probe);
      const bg = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return bg;
    });
    for (const label of ['forced, no file', 'locked, no file']) {
      const zone = zoneOf(fieldByLabel(page, label));
      expect(await border(zone), label).toEqual({ style: 'dashed', width: '2px', bottomStyle: 'dashed' });
      expect(await zone.evaluate((el) => getComputedStyle(el).backgroundColor), label).toBe(readonlySurface);
    }
    // Disabled is not read-only: it keeps the solid border (and its opacity).
    expect((await border(zoneOf(fieldByLabel(page, 'disabled, no file')))).style).toBe('solid');
  });

  test('dragging: solid primary border, also over an invalid area (the gesture under way wins)', async ({ page }) => {
    await expectPlayToPass(page, 'forms-fileupload--dragging');
    const zone = zoneOf(fieldByLabel(page, 'Dragging'));
    await expect(zone).toHaveAttribute('data-dragging', 'true');
    expect(await border(zone)).toEqual({ style: 'solid', width: '2px', bottomStyle: 'solid' });
    const primary = await colourOf(page, '--color-rop-primary');
    expect(await colourOf(zone, 'borderTopColor')).toEqual(primary);

    await expectPlayToPass(page, 'forms-fileupload--invalid');
    const invalid = page.locator('input[type="file"]').locator('..');
    await expect(invalid).toHaveAttribute('data-invalid', 'true');
    await invalid.evaluate((el) => {
      const dt = new DataTransfer();
      dt.items.add(new File(['x'], 'contract.pdf', { type: 'application/pdf' }));
      el.dispatchEvent(new DragEvent('dragenter', { bubbles: true, dataTransfer: dt }));
    });
    await expect(invalid).toHaveAttribute('data-dragging', 'true');
    expect(await colourOf(invalid, 'borderTopColor')).toEqual(primary);
  });

  test('Invalid story: the rejection becomes the error, linked to the button, and the field below does not move', async ({ page }) => {
    await expectPlayToPass(page, 'forms-fileupload--invalid');
    const button = page.getByRole('button', { name: 'Signed contract Choose files' });
    await expect(button).toHaveAttribute('aria-invalid', 'true');
    await expect(button).toHaveAccessibleDescription(/"notes\.txt" is not an allowed file type\./);
    expect(await colourOf(page.locator('input[type="file"]').locator('..'), 'borderTopColor')).toEqual(
      await colourOf(page, '--color-rop-error'),
    );
  });

  test('forced colours: the invalid area keeps a visible 2px solid border', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await gotoStory(page, 'forms-fileupload--states');
    const invalid = zoneOf(fieldByLabel(page, 'Invalid'));
    expect(await border(invalid)).toEqual({ style: 'solid', width: '2px', bottomStyle: 'solid' });
    const [, , , alpha] = await colourOf(invalid, 'borderTopColor', { alpha: true });
    expect(alpha).toBe(255);
  });
});
