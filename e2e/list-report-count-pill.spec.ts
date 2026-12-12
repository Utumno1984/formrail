import { expect, test, type Locator, type Page } from '@playwright/test';
import { resultCount, searchList } from './helpers/list-report';
import { gotoStory } from './helpers/story';

const NO_PLAY = 'floorplans-list-report--no-play';

const tone = (count: Locator): Promise<string> => count.evaluate((el) => getComputedStyle(el).color);

/** Resolves a token to the color the browser computes for it (the count's own rest and flash tones). */
async function tokenColor(page: Page, token: string): Promise<string> {
  return page.evaluate((name) => {
    const probe = document.createElement('div');
    probe.style.backgroundColor = `var(${name})`;
    document.body.append(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  }, token);
}

test.describe('ListReport count', () => {
  test('is not there at rest; narrowed, it is a muted text with no box, at the resting tone', async ({ page }) => {
    await gotoStory(page, NO_PLAY);
    await expect(page.getByRole('table')).toBeVisible();
    await expect(resultCount(page)).toHaveCount(0);
    await searchList(page, 'Plan');
    const pill = resultCount(page);
    await expect(pill).toHaveText(/^\d+ of 200$/);
    await expect.poll(() => tone(pill)).toBe(await tokenColor(page, '--color-rop-text-muted'));
    // no box: its one line is the one that closes the table, in the grey of the lines of the rows
    await expect(pill).toHaveCSS('border-width', '1px 0px 0px');
    await expect(pill).toHaveCSS('border-top-color', await tokenColor(page, '--color-rop-border-subtle'));
    await expect(pill).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    // still resting a moment later: nothing flashed on its own
    await page.waitForTimeout(400);
    await expect(pill).not.toHaveAttribute('data-changed');
  });

  test('eases to a stronger tone when the count changes, then returns to rest', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await gotoStory(page, NO_PLAY);
    await searchList(page, 'Plan');
    const pill = resultCount(page);
    const rest = await tokenColor(page, '--color-rop-text-muted');
    const strong = await tokenColor(page, '--color-rop-text');
    expect(await pill.evaluate((el) => getComputedStyle(el).transitionDuration)).toBe('0.12s');

    await page.getByRole('radio', { name: 'Pending' }).click();
    await expect(pill).toHaveAttribute('data-changed', '');
    // the flash is short: poll every frame for the stronger tone
    await page.waitForFunction(
      ([el, color]) => getComputedStyle(el as Element).color === color,
      [await pill.elementHandle(), strong] as const,
      { polling: 'raf', timeout: 2_000 },
    );
    await expect(pill).not.toHaveAttribute('data-changed');
    await expect.poll(() => tone(pill)).toBe(rest);
  });

  test('with prefers-reduced-motion: reduce the value just changes: no transition, the tone never moves', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await gotoStory(page, NO_PLAY);
    await searchList(page, 'Plan');
    const pill = resultCount(page);
    const rest = await tokenColor(page, '--color-rop-text-muted');
    expect(await pill.evaluate((el) => getComputedStyle(el).transitionProperty)).toBe('none');

    // record every tone the count takes from now on
    await pill.evaluate((el) => {
      const seen = new Set<string>([getComputedStyle(el).color]);
      (window as unknown as { __seen: Set<string> }).__seen = seen;
      const tick = () => {
        seen.add(getComputedStyle(el).color);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.getByRole('radio', { name: 'Pending' }).click();
    await expect(pill).toHaveAttribute('data-changed', '');
    await expect(pill).not.toHaveAttribute('data-changed');
    const seen = await page.evaluate(() => [...(window as unknown as { __seen: Set<string> }).__seen]);
    expect(seen).toEqual([rest]);
  });

  test('does not change the live region: it still announces the new count', async ({ page }) => {
    await gotoStory(page, NO_PLAY);
    const live = page.locator('[aria-live="polite"]');
    await expect(live).toHaveText('');
    await page.getByRole('radio', { name: 'Pending' }).click();
    await expect(live).toHaveText(/\d+ results/);
    await expect(live.locator('[data-rop-count]')).toHaveCount(0);
  });

  test('keeps the footprint of the header: the count does not move the actions or the table', async ({ page }) => {
    await gotoStory(page, NO_PLAY);
    const button = page.getByRole('button', { name: 'New record' });
    const before = await button.boundingBox();
    await page.getByRole('radio', { name: 'Pending' }).click();
    await expect(resultCount(page)).not.toHaveAttribute('data-changed');
    const after = await button.boundingBox();
    expect(after?.y).toBeCloseTo(before?.y ?? -1, 0);
  });
});
