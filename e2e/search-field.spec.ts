import { expect, test, type Locator, type Page } from '@playwright/test';
import { makeRecords } from '../packages/core/src/internal/demo-data';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectFocusRingVisible, expectNoHorizontalOverflow } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

const STORY = (name: string) => `data-searchfield--${name}`;

// The rows of the stories, computed from the fixture: no count is copied.
const RECORDS = makeRecords(12);
const found = (query: string): number => RECORDS.filter((r) => r.name.toLowerCase().includes(query)).length;

const search = (page: Page): Locator => page.getByRole('searchbox', { name: 'Search' });
const clear = (page: Page): Locator => page.getByRole('button', { name: 'Clear search' });
// The header row and one row per record.
const rows = (page: Page): Locator => page.getByRole('table', { name: 'Records' }).getByRole('row');
const box = async (locator: Locator) => (await locator.boundingBox())!;

test.describe('Data/SearchField', () => {
  for (const name of ['playground', 'search-with-text', 'next-to-custom-control']) {
    test(`${name}: the play function passes`, async ({ page }) => {
      await expectPlayToPass(page, STORY(name));
    });
  }

  for (const name of ['search-with-text', 'next-to-custom-control']) {
    test(`${name}: no axe violations`, async ({ page }) => {
      await expectPlayToPass(page, STORY(name));
      await expectNoA11yViolations(page);
    });
  }

  test('typing filters the table; the clear button and Escape bring it back, the focus stays in the box', async ({ page }) => {
    await gotoStory(page, STORY('inside-form'));
    await search(page).click();
    await page.keyboard.type('indigo');
    await expect(search(page)).toHaveValue('indigo');
    // "Enter only" in this story: the draft is kept and the rows are untouched until Enter.
    await expect(rows(page)).toHaveCount(RECORDS.length + 1);
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveCount(found('indigo') + 1);
    await expect(page.getByTestId('submits')).toHaveText('0');
    await page.keyboard.press('Escape');
    await expect(search(page)).toHaveValue('');
    await expect(search(page)).toBeFocused();
    await expect(rows(page)).toHaveCount(RECORDS.length + 1);

    await page.keyboard.type('indigo');
    await page.keyboard.press('Enter');
    await clear(page).click();
    await expect(search(page)).toHaveValue('');
    await expect(search(page)).toBeFocused();
    await expect(rows(page)).toHaveCount(RECORDS.length + 1);
    await expect(clear(page)).toHaveCount(0);
  });

  test('the delayed commit filters without Enter', async ({ page }) => {
    await gotoStory(page, STORY('inside-dialog'));
    await page.getByRole('button', { name: 'Open search' }).click();
    await search(page).fill('indigo');
    await expect(rows(page)).toHaveCount(found('indigo') + 1);
  });

  test('from the keyboard: the box and its clear button show a focus ring, Enter on the button clears', async ({ page }) => {
    await gotoStory(page, STORY('search-with-text'));
    await page.keyboard.press('Tab');
    await expect(search(page)).toBeFocused();
    await expectFocusRingVisible(search(page));
    await page.keyboard.press('Tab');
    await expect(clear(page)).toBeFocused();
    await expectFocusRingVisible(clear(page));
    await page.keyboard.press('Enter');
    await expect(search(page)).toBeFocused();
    await expect(rows(page)).toHaveCount(RECORDS.length + 1);
  });

  test('the clear button appearing changes neither the width nor the height of the field', async ({ page }) => {
    await gotoStory(page, STORY('inside-form'));
    const before = await box(search(page));
    await search(page).fill('a');
    await expect(clear(page)).toBeVisible();
    const after = await box(search(page));
    expect([after.width, after.height, after.x, after.y]).toEqual([before.width, before.height, before.x, before.y]);
  });

  test('a decorative magnifier marks the field also with a value, and leaves the row aligned', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 830 });
    await gotoStory(page, STORY('next-to-custom-control'));
    await search(page).fill('indigo');
    const icon = search(page).locator('xpath=..').locator('svg[aria-hidden="true"]').first();
    await expect(icon).toBeVisible();
    const textStart = (locator: Locator) =>
      locator.evaluate((el) => {
        const style = getComputedStyle(el);
        return el.getBoundingClientRect().left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
      });
    const [field, glyph, date] = [await box(search(page)), await box(icon), page.getByRole('textbox', { name: 'Created from' })];
    // At the inline start, inside the box, and the text begins after it.
    expect(glyph.x).toBeGreaterThan(field.x);
    expect(glyph.x + glyph.width).toBeLessThanOrEqual(await textStart(search(page)));
    // The other fields of the row: same height and top edge, and their text starts where the magnifier does.
    const neighbour = await box(date);
    expect([neighbour.y, neighbour.height]).toEqual([field.y, field.height]);
    expect(Math.abs((await textStart(date)) - neighbour.x - (glyph.x - field.x))).toBeLessThanOrEqual(1.5);
  });

  for (const width of [375, 412, 768, 1280]) {
    test(`at ${width}px the field fills the row, with no horizontal overflow`, async ({ page }) => {
      await page.setViewportSize({ width, height: 830 });
      await gotoStory(page, STORY('search-with-text'));
      const field = await box(search(page));
      expect(field.x).toBeCloseTo(16, 0);
      expect(Math.abs(field.width - (width - 32))).toBeLessThanOrEqual(1);
      await expectNoHorizontalOverflow(page.locator('#storybook-root'));
    });
  }

  test('in a Dialog, Escape with a draft clears it and the dialog stays; with an empty draft it closes', async ({ page }) => {
    await gotoStory(page, STORY('inside-dialog'));
    await page.getByRole('button', { name: 'Open search' }).click();
    const dialog = page.getByRole('dialog', { name: 'Find a record' });
    await search(page).fill('indigo');
    await page.keyboard.press('Escape');
    await expect(search(page)).toHaveValue('');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('the committed search is in the URL and Back restores the previous one', async ({ page }) => {
    await gotoStory(page, STORY('url-state'));
    await search(page).fill('indigo');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('url-search')).toContainText('q=indigo');
    await expect(rows(page)).toHaveCount(found('indigo') + 1);
    await search(page).fill('zzzz');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('url-search')).toContainText('q=zzzz');
    await page.goBack();
    await expect(search(page)).toHaveValue('indigo');
    await expect(rows(page)).toHaveCount(found('indigo') + 1);
    await page.goBack();
    await expect(search(page)).toHaveValue('');
    await expect(rows(page)).toHaveCount(RECORDS.length + 1);
  });

  test('with a server search: one call per commit, the caller picks the rows, a value from outside is not echoed', async ({ page }) => {
    await gotoStory(page, STORY('server-search'));
    const calls = page.getByTestId('calls');
    await search(page).fill('zzzz');
    await page.keyboard.press('Enter');
    await expect(calls).toHaveText('zzzz');
    await page.keyboard.press('Escape');
    await expect(calls).toHaveText('zzzz, ');
    await page.getByRole('button', { name: 'Set the query from outside' }).click();
    await expect(search(page)).toHaveValue('indigo');
    await expect(rows(page)).toHaveCount(found('indigo') + 1);
    await expect(calls).toHaveText('zzzz, ');
  });

  // Between 640 and 768px the filter bar gives its own field a column of 18rem at most: a field the page puts in the
  // place of the bar keeps the width of its container.
  for (const width of [620, 700, 760, 900]) {
    test(`in the toolbarStart of a ${width}px List Report the input is as wide as the field, with the clear button inside`, async ({ page }) => {
      await page.setViewportSize({ width: width + 32, height: 830 });
      await gotoStory(page, STORY('in-toolbar-start'));
      await search(page).fill('indigo');
      const field = page.locator('.demo-toolbar-search');
      // Wider than the column of the bar (18rem), then narrower than its 12rem minimum.
      for (const size of [480, 160]) {
        await field.evaluate((el: HTMLElement, px) => (el.style.width = `${px}px`), size);
        const [root, input, button] = [await box(field), await box(search(page)), await box(clear(page))];
        expect(root.width).toBe(size);
        expect(Math.abs(input.width - root.width)).toBeLessThanOrEqual(1);
        expect(button.x).toBeGreaterThan(input.x);
        expect(button.x + button.width).toBeLessThanOrEqual(input.x + input.width);
      }
    });
  }

  test('in a flex row narrower than its input the field shrinks with the row', async ({ page }) => {
    await gotoStory(page, STORY('in-narrow-row'));
    const row = await box(page.getByTestId('narrow-row'));
    const input = await box(search(page));
    expect(row.width).toBe(120);
    expect(input.width).toBeLessThanOrEqual(row.width);
    expect(input.x + input.width).toBeLessThanOrEqual(row.x + row.width);
  });

  // The two dates of the story are a pair: side by side wherever the page holds them, on the line of the search.
  for (const width of [632, 768]) {
    test(`next to custom controls at ${width}px the two dates are side by side`, async ({ page }) => {
      await page.setViewportSize({ width, height: 830 });
      await gotoStory(page, STORY('next-to-custom-control'));
      const from = await box(page.getByRole('textbox', { name: 'Created from' }));
      const to = await box(page.getByRole('textbox', { name: 'Created to' }));
      expect(to.y).toBe(from.y);
      expect(to.x).toBeGreaterThan(from.x + from.width);
      if (width === 768) expect((await box(search(page))).y).toBe(from.y);
    });
  }

  test('a paste with a line break is one step of the undo history', async ({ page }) => {
    await gotoStory(page, STORY('inside-form'));
    // Copied from a text area, as a reader would: no clipboard permission needed.
    await page.evaluate(() => {
      const source = document.body.appendChild(document.createElement('textarea'));
      source.value = 'one\ntwo';
      source.select();
    });
    await page.keyboard.press('ControlOrMeta+c');
    await page.evaluate(() => document.querySelector('textarea')!.remove());
    await search(page).click();
    await page.keyboard.type('ab ');
    // Moving the caret ends the undo step of the typing.
    await page.keyboard.press('Home');
    await page.keyboard.press('End');
    await page.keyboard.press('ControlOrMeta+v');
    await expect(search(page)).toHaveValue('ab one two');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(search(page)).toHaveValue('ab ');
  });

  test.describe('touch', () => {
    test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

    test('a search key, 16px text, a 44px box, and a tap on the clear button clears', async ({ page, browserName }) => {
      test.skip(browserName === 'firefox', 'Firefox has no isMobile');
      // Not in the dialog: its opening animation scales the box while it is measured.
      await gotoStory(page, STORY('inside-form'));
      await expect(search(page)).toHaveAttribute('type', 'search');
      await expect(search(page)).toHaveAttribute('enterkeyhint', 'search');
      expect(await search(page).evaluate((el) => getComputedStyle(el).fontSize)).toBe('16px');
      expect((await box(search(page))).height).toBeGreaterThanOrEqual(44);
      await search(page).fill('indigo');
      await clear(page).tap();
      await expect(search(page)).toHaveValue('');
    });
  });

  test.describe('virtual keyboard', () => {
    test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

    // Same stand-in for the visual viewport as e2e/sheet.spec.ts.
    test('the focused search stays above the keyboard', async ({ page }) => {
      await page.addInitScript(() => {
        const target = new EventTarget();
        let keyboard = 0;
        const vv = Object.defineProperties(target, {
          offsetTop: { value: 0 },
          offsetLeft: { value: 0 },
          pageTop: { value: 0 },
          pageLeft: { value: 0 },
          scale: { value: 1 },
          height: { get: () => window.innerHeight - keyboard },
          width: { get: () => window.innerWidth },
        });
        Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
        (window as unknown as { __setKeyboard: (px: number) => void }).__setKeyboard = (px) => {
          keyboard = px;
          target.dispatchEvent(new Event('resize'));
        };
      });
      await gotoStory(page, STORY('keyboard-safe'));
      const keyboard = 300;
      const limit = 667 - keyboard;
      const bottom = () => search(page).evaluate((el) => el.getBoundingClientRect().bottom);
      await search(page).evaluate((el) => el.scrollIntoView({ block: 'end' }));
      expect(await bottom()).toBeGreaterThan(limit);
      await search(page).focus();
      await page.evaluate((px) => (window as unknown as { __setKeyboard: (n: number) => void }).__setKeyboard(px), keyboard);
      await expect.poll(bottom).toBeLessThanOrEqual(limit);
    });
  });
});
