import { expect, test } from '@playwright/test';
import { colourOf } from './helpers/colour';
import { expectPlayToPass } from './helpers/story';
import { VIEWPORTS } from './helpers/viewports';

// Foundations/Disabled states, the story of the disabled look: as its play leaves it (the menu open, for the picture).
const STATES = 'foundations-disabled-states--families';

for (const [name, width, height] of VIEWPORTS) {
  test(`${name}: the open menu covers no other control of the story`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await expectPlayToPass(page, STATES);
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    const covered = await page.evaluate(() => {
      const panel = document.querySelector('[role="menu"]')!.getBoundingClientRect();
      const trigger = Array.from(document.querySelectorAll('#storybook-root button')).find((b) => b.textContent === 'Record actions');
      const parts = document.querySelectorAll<HTMLElement>(
        '#storybook-root :is(h3, button, a, input, textarea, label, [role="tab"], [role="combobox"], [role="gridcell"], [role="radiogroup"])',
      );
      return Array.from(parts)
        .filter((el) => el !== trigger)
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && r.height > 0)
        .filter(({ r }) => r.left < panel.right && r.right > panel.left && r.top < panel.bottom && r.bottom > panel.top)
        .map(({ el }) => `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}"`);
    });
    expect(covered, 'controls under the open menu').toEqual([]);
  });
}

test('a pending Button beside the disabled one: aria-disabled and aria-busy, in the colours of its variant, never the grey', async ({ page }) => {
  await expectPlayToPass(page, STATES);
  // The play leaves the menu open, which hides the rest of the page from the accessibility tree.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  const saving = page.getByRole('button', { name: 'Saving…' });
  const approve = page.getByRole('button', { name: 'Approve' });
  await expect(saving).toHaveAttribute('aria-disabled', 'true');
  await expect(saving).toHaveAttribute('aria-busy', 'true');
  // Beside the disabled primary, in the same row.
  const [a, s] = [(await approve.boundingBox())!, (await saving.boundingBox())!];
  expect(Math.abs(a.y - s.y)).toBeLessThanOrEqual(1);
  expect(await colourOf(saving, 'backgroundColor')).toEqual(await colourOf(page, '--color-rop-primary'));
  expect(await colourOf(saving, 'color')).toEqual(await colourOf(page, '--color-rop-primary-contrast'));
  expect(await colourOf(saving, 'backgroundColor')).not.toEqual(await colourOf(page, '--color-rop-disabled-surface'));
  expect(await colourOf(saving, 'color')).not.toEqual(await colourOf(page, '--color-rop-disabled-content'));
  expect(await saving.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  // The disabled one beside it is the grey: the two differ.
  expect(await colourOf(approve, 'backgroundColor')).toEqual(await colourOf(page, '--color-rop-disabled-surface'));
});
