import { expect, test } from '@playwright/test';
import { resultCount as pill, searchList } from './helpers/list-report';
import { gotoStory } from './helpers/story';

const NO_PLAY = 'floorplans-list-report--no-play';

test.describe('ListReport count (QA extras)', () => {
  test('rapid repeated changes keep the flash on and end it once, after the last change', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await gotoStory(page, NO_PLAY);
    await searchList(page, 'Plan');
    // three changes 80ms apart, inside the 200ms flash window: it must stay on throughout, then end
    const samples = await page.evaluate(async () => {
      const radio = (name: string) =>
        [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find((el) => el.textContent?.trim() === name)!;
      const el = document.querySelector('[data-rop-count]')!;
      const out: boolean[] = [];
      for (const name of ['Pending', 'All', 'Pending']) {
        radio(name).click();
        await new Promise((r) => setTimeout(r, 80));
        out.push(el.hasAttribute('data-changed'));
      }
      return out;
    });
    expect(samples).toEqual([true, true, true]);
    await expect(pill(page)).not.toHaveAttribute('data-changed');
  });

  test('selecting the already selected filter does not flash', async ({ page }) => {
    await gotoStory(page, NO_PLAY);
    await searchList(page, 'Plan');
    await page.getByRole('radio', { name: 'All' }).click();
    await page.waitForTimeout(100);
    await expect(pill(page)).not.toHaveAttribute('data-changed');
  });

  test('loading and error: no count at mount; a narrowed list keeps it invisible', async ({ page }) => {
    for (const id of ['floorplans-list-report--loading', 'floorplans-list-report--error-state']) {
      await gotoStory(page, id);
      await expect(page.getByRole('table')).toBeVisible();
      await expect(pill(page)).toHaveCount(0);
      await searchList(page, 'Plan');
      await expect(pill(page)).toBeHidden();
    }
  });

  test('375px: no horizontal overflow with the count', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, NO_PLAY);
    await searchList(page, 'Plan');
    await expect(pill(page)).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBe(0);
    const box = await pill(page).boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  });

  test('RTL: the count stays inside the viewport and flashes on change', async ({ page }) => {
    await gotoStory(page, NO_PLAY);
    await page.evaluate(() => document.documentElement.setAttribute('dir', 'rtl'));
    await searchList(page, 'Plan');
    const box = await pill(page).boundingBox();
    const vw = page.viewportSize()!.width;
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(vw);
    await page.getByRole('radio', { name: 'Pending' }).click();
    await expect(pill(page)).toHaveAttribute('data-changed', '');
  });
});
