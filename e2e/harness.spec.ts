import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { gotoStory } from './helpers/story';

test.describe('gotoStory', () => {
  test('opens an existing story and waits for it to render', async ({ page }) => {
    await gotoStory(page, 'internal-harness--valid');
    await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
  });

  test('fails with an explicit error (not a timeout) for an unknown story id', async ({ page }) => {
    const started = Date.now();
    await expect(gotoStory(page, 'internal-harness--does-not-exist')).rejects.toThrow(
      /story "internal-harness--does-not-exist" not found in index\.json/,
    );
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  test('fails explicitly when the story renders nothing', async ({ page }) => {
    await expect(gotoStory(page, 'internal-harness--renders-nothing')).rejects.toThrow(
      /rendered nothing in #storybook-root/,
    );
  });

  test('fails explicitly when the story throws on render', async ({ page }) => {
    await expect(gotoStory(page, 'internal-harness--throws-on-render')).rejects.toThrow(
      /failed to render/,
    );
  });
});

test.describe('expectNoA11yViolations', () => {
  test('passes on a valid fixture', async ({ page }) => {
    await gotoStory(page, 'internal-harness--valid');
    await expectNoA11yViolations(page);
  });

  test('detects a button without an accessible name', async ({ page }) => {
    await gotoStory(page, 'internal-harness--button-without-name');
    await expect(page.getByTestId('nameless')).toBeVisible();
    await expect(expectNoA11yViolations(page)).rejects.toThrow(/button-name/);
  });

  test('exclude: leaving out the nameless button lets the scan pass', async ({ page }) => {
    await gotoStory(page, 'internal-harness--button-without-name');
    await expectNoA11yViolations(page, { exclude: '[data-testid="nameless"]' });
  });

  test('exclude: leaving out an unrelated node still reports the nameless button', async ({ page }) => {
    await gotoStory(page, 'internal-harness--portal-button-without-name');
    await expect(page.getByTestId('portal-nameless')).toBeVisible();
    // The "Open" button is a real, named node that has nothing to do with the violation.
    await expect(expectNoA11yViolations(page, { exclude: 'button:not([data-testid])' })).rejects.toThrow(/button-name/);
  });

  test('detects a violation inside a portal', async ({ page }) => {
    await gotoStory(page, 'internal-harness--portal-button-without-name');
    await expect(page.getByTestId('portal-nameless')).toBeVisible();
    await expect(expectNoA11yViolations(page)).rejects.toThrow(/button-name/);
  });
});

test.describe('touch project', () => {
  test('@touch emulates a touch device', async ({ page }) => {
    await gotoStory(page, 'internal-harness--valid');
    expect(await page.evaluate(() => navigator.maxTouchPoints)).toBeGreaterThan(0);
  });
});
