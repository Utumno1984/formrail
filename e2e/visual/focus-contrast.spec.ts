import { expect, test, type Page } from '@playwright/test';
import { expectFocusContrastChange } from '../helpers/focus-contrast';
import { gotoStory } from '../helpers/story';

// Self-test of the pixel check of the focus indicator (#864) on the fixtures of `Internal/GeometryFixtures`. It lives in
// e2e/visual/ on purpose: it runs only in the `visual` job (pinned Docker image, deterministic rendering), at the three
// viewports of the visual projects. Specs that apply `expectFocusContrastChange` to real components live here too.
// The rules of the check are unit-tested in e2e/focus-indicator-helpers.spec.ts (analyseFocusPixels).

const target = (page: Page) => page.getByTestId('target');
const story = (name: string) => `internal-geometryfixtures--${name}`;

test.describe('expectFocusContrastChange: fixtures', () => {
  test('passes: the focus token (5.0:1) as a -2px ring on white', async ({ page }) => {
    await gotoStory(page, story('focus-inside-healthy'));
    await expectFocusContrastChange(target(page));
    await expect(target(page)).toBeFocused();
  });

  test('passes: a cell ring, with owner: cell', async ({ page }) => {
    await gotoStory(page, story('focus-inside-cell-owner'));
    await expectFocusContrastChange(target(page), { owner: page.getByTestId('cell') });
  });

  test('passes: a region ring drawn by the ::after of a non-scrolling wrapper', async ({ page }) => {
    await gotoStory(page, story('focus-inside-region-after'));
    await expectFocusContrastChange(target(page), { owner: page.getByTestId('wrapper') });
  });

  test('passes: an outset ring on an unlabelled choice control', async ({ page }) => {
    await gotoStory(page, story('focus-inside-choice-healthy'));
    await expectFocusContrastChange(target(page));
  });

  test('passes: a ring that fades in is captured at its final value', async ({ page }) => {
    await gotoStory(page, story('focus-inside-transition'));
    await expectFocusContrastChange(target(page));
  });

  test('fails: a background-only highlight (about 1.08:1)', async ({ page }) => {
    await gotoStory(page, story('focus-inside-background-only'));
    await expect(expectFocusContrastChange(target(page))).rejects.toThrow(
      /expectFocusContrastChange: no pixel changes with a contrast of at least 3:1 \(\d+ pixels change, the strongest by 1\.0[89]:1\)/,
    );
  });

  test('fails: a faint ring (about 1.8:1)', async ({ page }) => {
    await gotoStory(page, story('focus-contrast-faint'));
    await expect(expectFocusContrastChange(target(page))).rejects.toThrow(/no pixel changes with a contrast of at least 3:1 .*the strongest by 1\.[5-9]\d:1/);
  });

  test('fails: a 1px line on three sides is less than the perimeter x 1px', async ({ page }) => {
    await gotoStory(page, story('focus-contrast-open-ring'));
    await expect(expectFocusContrastChange(target(page))).rejects.toThrow(/fewer than the ring's perimeter x 1px/);
  });

  test('fails: an underline does not go around the owner', async ({ page }) => {
    await gotoStory(page, story('focus-contrast-underline'));
    await expect(expectFocusContrastChange(target(page))).rejects.toThrow(/do not go around the owner: they stop short of its edge \(top /);
  });

  test('fails: a ring with a background highlight inside it (the highlight is below 3:1)', async ({ page }) => {
    await gotoStory(page, story('focus-contrast-ring-and-highlight'));
    await expect(expectFocusContrastChange(target(page))).rejects.toThrow(/changed pixels have a contrast below 3:1 and are not the anti-aliased edge of the line/);
  });

  test('fails: nothing changes when the owner draws nothing (cell fixture without its owner)', async ({ page }) => {
    await gotoStory(page, story('focus-inside-cell-owner'));
    await expect(expectFocusContrastChange(target(page))).rejects.toThrow(/nothing changes in the owner area/);
  });
});
