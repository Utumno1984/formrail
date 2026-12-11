import { expect, test, type Locator, type Page } from '@playwright/test';
import { makeRecords, type DemoRecordStatus } from '../packages/core/src/internal/demo-data';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectNoHorizontalOverflow } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

const STORY = (name: string) => `data-listreportfilterbar--${name}`;

// The fixture of the stories: the first 12 neutral records. What each pill and each search must show is computed
// from it, not copied: the pills are All, Pending, Active, On hold (4 pending, 6 active, 1 on hold, 12 in all).
const RECORDS = makeRecords(12);
const names = (status?: DemoRecordStatus, query = ''): string[] =>
  RECORDS.filter((r) => (status === undefined || r.status === status) && `${r.code} ${r.name}`.toLowerCase().includes(query.toLowerCase())).map((r) => r.name);
const pill = (page: Page, name: string | RegExp): Locator => page.getByRole('radio', { name });
const search = (page: Page): Locator => page.getByRole('searchbox', { name: 'Search' });
const rows = (page: Page): Locator => page.getByTestId('rows').getByRole('listitem');
const checked = (page: Page): Promise<string[]> =>
  page.getByRole('radio').evaluateAll((els) => els.filter((el) => el.getAttribute('aria-checked') === 'true').map((el) => el.textContent ?? ''));

test.describe('Data/ListReportFilterBar: stories play', () => {
  for (const name of ['playground', 'active-filter', 'search-with-text', 'long-labels', 'search-only', 'rtl']) {
    test(`${name}: the play function passes`, async ({ page }) => {
      await expectPlayToPass(page, STORY(name));
    });
  }
});

test.describe('accessibility', () => {
  for (const name of ['active-filter', 'search-with-text', 'long-labels', 'search-only']) {
    test(`${name}: no axe violations`, async ({ page }) => {
      await expectPlayToPass(page, STORY(name));
      await expectNoA11yViolations(page);
    });
  }

  test('the bar is a named search landmark with a named radiogroup', async ({ page }) => {
    await gotoStory(page, STORY('active-filter'));
    const landmark = page.getByRole('search', { name: 'Filters and search' });
    await expect(landmark.getByRole('radiogroup', { name: 'Filters' }).getByRole('radio')).toHaveCount(4);
    await expect(landmark.getByRole('searchbox', { name: 'Search' })).toBeVisible();
  });
});

test.describe('pills', () => {
  test('pill label is optically centered like Button: box unchanged, text 1px up (real bounding boxes)', async ({ page }) => {
    await gotoStory(page, STORY('playground'));
    const pills = page.getByRole('radio');
    const count = await pills.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      const m = await pills.nth(i).evaluate((el) => {
        const box = el.getBoundingClientRect();
        const span = el.querySelector(':scope > span') as HTMLElement;
        const range = document.createRange();
        range.selectNodeContents(span.firstChild!);
        const text = range.getBoundingClientRect();
        const cs = getComputedStyle(span);
        return {
          boxHeight: box.height,
          boxCenter: box.top + box.height / 2,
          textCenter: text.top + text.height / 2,
          lineHeight: cs.lineHeight,
          fontSize: cs.fontSize,
        };
      });
      expect(m.boxHeight).toBe(36); // 20px line box + 2 * 7px padding + 2px border: as tall as a Button
      expect(m.fontSize).toBe('14px');
      expect(m.lineHeight).toBe('20px'); // keeps the normal line height (wrapped labels stay readable)
      expect(Math.abs(m.textCenter - m.boxCenter)).toBeLessThanOrEqual(1); // centering threshold of the optical QA
      expect(Math.abs(m.textCenter - (m.boxCenter - 1))).toBeLessThanOrEqual(0.5); // same 1px offset as Button
    }
  });

  test('a click selects exactly that pill and the rows follow', async ({ page }) => {
    await gotoStory(page, STORY('active-filter'));
    await pill(page, 'Pending').click();
    expect(await checked(page)).toEqual(['Pending']);
    await expect(rows(page)).toHaveCount(names('pending').length);
    await expect(rows(page).first()).toHaveText(names('pending')[0]!);
  });

  test('real keyboard: one tab stop, arrows move and select with wrap-around, Home/End jump', async ({ page }) => {
    await gotoStory(page, STORY('active-filter'));
    // The checked pill ("Active", the third of four) is the tab stop; the others are skipped.
    await search(page).focus();
    await page.keyboard.press('Tab');
    await expect(pill(page, 'Active')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(search(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(pill(page, 'Active')).toBeFocused();

    await page.keyboard.press('ArrowRight'); // On hold, the last
    await expect(pill(page, 'On hold')).toBeFocused();
    await page.keyboard.press('ArrowRight'); // wraps to the first
    await expect(pill(page, 'All')).toBeFocused();
    expect(await checked(page)).toEqual(['All']);
    await expect(rows(page)).toHaveCount(RECORDS.length);
    await page.keyboard.press('ArrowLeft'); // wraps to the last
    await expect(pill(page, 'On hold')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(pill(page, 'Active')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(pill(page, 'On hold')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(pill(page, 'All')).toBeFocused();
    expect(await checked(page)).toEqual(['All']);
    await page.keyboard.press('End');
    await expect(pill(page, 'On hold')).toBeFocused();
    expect(await checked(page)).toEqual(['On hold']);

    // roving tabindex: exactly one pill is a tab stop, the checked one
    const tabIndexes = await page.getByRole('radio').evaluateAll((els) => els.map((el) => (el as HTMLElement).tabIndex));
    expect(tabIndexes).toEqual([-1, -1, -1, 0]);
  });

  test('dir="rtl": Left goes forward and Right goes back', async ({ page }) => {
    await expectPlayToPass(page, STORY('rtl')); // the play leaves "Pending" focused and checked
    await expect(pill(page, 'Pending')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(pill(page, 'Active')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(pill(page, 'Pending')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(pill(page, 'All')).toBeFocused();
    expect(await checked(page)).toEqual(['All']);
  });
});

test.describe('search', () => {
  test('typing changes the rows only after the commit delay (page.clock); Enter commits at once', async ({ page }) => {
    await gotoStory(page, STORY('active-filter')); // "Active": its rows, delay 300 ms (the hook's default)
    // Frozen: time moves only with `runFor`, however long the typing takes.
    await page.clock.install({ time: 0 });
    await page.clock.pauseAt(1000);
    await search(page).click();
    await page.keyboard.type('indigo');
    await expect(search(page)).toHaveValue('indigo');
    await expect(rows(page)).toHaveCount(names('active').length);
    await page.clock.runFor(299);
    await expect(rows(page)).toHaveCount(names('active').length);
    await page.clock.runFor(1);
    expect(names('active', 'indigo')).not.toHaveLength(0);
    await expect(rows(page)).toHaveText(names('active', 'indigo'));

    // Enter does not wait
    await search(page).fill('');
    await page.clock.runFor(300);
    await expect(rows(page)).toHaveCount(names('active').length);
    await page.keyboard.type('tundra');
    await page.keyboard.press('Enter');
    expect(names('active', 'tundra')).not.toHaveLength(0);
    await expect(rows(page)).toHaveText(names('active', 'tundra'));
  });

  test('a name with an accent is found without typing it (Crème Review, searched as "creme")', async ({ page }) => {
    await gotoStory(page, STORY('playground'));
    await search(page).click();
    await page.keyboard.type('creme');
    await page.keyboard.press('Enter');
    const accented = RECORDS.filter((r) => r.name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().includes('creme')).map((r) => r.name);
    expect(accented.length).toBeGreaterThan(0);
    await expect(rows(page)).toHaveText(accented);
  });

  test('Enter never submits an enclosing form, and a quick double Enter is harmless', async ({ page }) => {
    await gotoStory(page, STORY('inside-form'));
    await search(page).click();
    await page.keyboard.type('kestrel');
    await expect(rows(page)).toHaveCount(RECORDS.length); // "Enter only": nothing committed yet
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    expect(names(undefined, 'kestrel')).not.toHaveLength(0);
    await expect(rows(page)).toHaveText(names(undefined, 'kestrel'));
    await expect(page.getByTestId('submits')).toHaveText('0');
  });

  test('the clear button empties draft and committed query at once and puts the focus back in the input', async ({ page }) => {
    await expectPlayToPass(page, STORY('search-with-text'));
    await expect(rows(page)).toHaveCount(names(undefined, 'indigo').length);
    await page.getByRole('button', { name: 'Clear search' }).click();
    await expect(search(page)).toHaveValue('');
    await expect(search(page)).toBeFocused();
    await expect(rows(page)).toHaveCount(RECORDS.length);
    await expect(page.getByRole('button', { name: 'Clear search' })).toHaveCount(0);
  });

  test('Escape with a draft clears it (and keeps the focus); with an empty draft it does nothing', async ({ page }) => {
    await expectPlayToPass(page, STORY('search-with-text'));
    await search(page).focus();
    await page.keyboard.press('Escape');
    await expect(search(page)).toHaveValue('');
    await expect(search(page)).toBeFocused();
    await expect(rows(page)).toHaveCount(RECORDS.length);
    await page.keyboard.press('Escape');
    await expect(search(page)).toBeFocused();
    await expect(rows(page)).toHaveCount(RECORDS.length);
  });

  test('Escape in a Dialog: the first clears the search, the Dialog stays; with an empty search it closes', async ({ page }) => {
    await gotoStory(page, STORY('inside-dialog'));
    await page.getByRole('button', { name: 'Open filters' }).click();
    const dialog = page.getByRole('dialog', { name: 'Filter records' });
    await expect(dialog).toBeVisible();
    await search(page).click();
    await page.keyboard.type('indigo');
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveCount(names(undefined, 'indigo').length);

    await page.keyboard.press('Escape');
    await expect(search(page)).toHaveValue('');
    await expect(rows(page)).toHaveCount(RECORDS.length);
    await expect(dialog).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('no going back: a controlled searchQuery changed from outside does not take the typed text away', async ({ page }) => {
    await gotoStory(page, STORY('external-search-query'));
    const input = search(page);
    await input.click();
    await page.keyboard.type('ross');
    await input.evaluate((el: HTMLInputElement) => el.setSelectionRange(2, 2));
    await page.getByRole('button', { name: 'Set “kestrel”' }).click();
    await expect(page.getByTestId('committed')).toHaveText('kestrel');
    await expect(input).toHaveValue('ross');
    expect(await input.evaluate((el: HTMLInputElement) => el.selectionStart)).toBe(2);
    // and the caret keeps working where it was
    await input.focus();
    await page.keyboard.type('X');
    await expect(input).toHaveValue('roXss');
  });
});

// Keyboard-safe focus (spec §1.10): same stand-in for the visual viewport as e2e/field.spec.ts.
for (const [name, viewport] of [
  ['mobile', { width: 375, height: 667 }],
  ['tablet', { width: 768, height: 1024 }],
] as const) {
  test.describe(`virtual keyboard (${name})`, () => {
    test.use({ viewport, hasTouch: true });

    test.beforeEach(async ({ page }) => {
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
    });

    test('the search box stays inside the visible viewport when it gets the focus', async ({ page }) => {
      await gotoStory(page, STORY('keyboard-safe'));
      const input = search(page);
      await input.evaluate((el) => el.scrollIntoView({ block: 'end' }));
      const keyboard = Math.round(viewport.height * 0.45);
      const rect = () => input.evaluate((el) => ({ top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom }));
      expect((await rect()).bottom).toBeGreaterThan(viewport.height - keyboard);

      await input.focus();
      await page.evaluate((px) => (window as unknown as { __setKeyboard: (n: number) => void }).__setKeyboard(px), keyboard);
      await expect.poll(async () => (await rect()).bottom).toBeLessThanOrEqual(viewport.height - keyboard);
      expect((await rect()).top).toBeGreaterThanOrEqual(0);
      expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--rop-keyboard-inset'))).toBe(`${keyboard}px`);

      await input.blur();
      await page.evaluate(() => (window as unknown as { __setKeyboard: (n: number) => void }).__setKeyboard(0));
      expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--rop-keyboard-inset'))).toBe('');
    });
  });
}

test.describe('responsive', () => {
  test('below 640px the search takes the whole row above the pills; no horizontal overflow at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await gotoStory(page, STORY('long-labels'));
    await expectNoHorizontalOverflow(page.locator('#storybook-root'));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    const bar = await page.getByRole('search').boundingBox();
    const field = await search(page).boundingBox();
    const firstPill = await page.getByRole('radio').first().boundingBox();
    expect(bar && field && firstPill).toBeTruthy();
    // full width of the bar (the input is the Field's column)
    expect(Math.abs(field!.width - bar!.width)).toBeLessThanOrEqual(1);
    // above the pills, not beside them
    expect(firstPill!.y).toBeGreaterThanOrEqual(field!.y + field!.height - 1);
    // long labels: every pill stays inside the bar and the text wraps, so the whole label is
    // visible (no tooltip needed, also from the keyboard and on touch)
    for (const radio of await page.getByRole('radio').all()) {
      const box = (await radio.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(bar!.x + bar!.width + 1);
    }
    const label = pill(page, /Pending review by/).locator('> *').first();
    expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const long = (await pill(page, /Pending review by/).boundingBox())!;
    const short = (await pill(page, 'Active').boundingBox())!;
    expect(long.height).toBeGreaterThan(short.height * 1.5);
    await pill(page, /Pending review by/).focus();
    await expect(pill(page, /Pending review by/)).toContainText('review team');
  });

  test('pills wrap onto more lines on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await gotoStory(page, STORY('long-labels'));
    const lines = await page.getByRole('radio').evaluateAll((els) => new Set(els.map((el) => Math.round(el.getBoundingClientRect().top))).size);
    expect(lines).toBeGreaterThanOrEqual(2);
    await expectNoHorizontalOverflow(page.locator('#storybook-root'));
  });

  test('from 640px up the search box sits beside the pills, before them', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 700 });
    await gotoStory(page, STORY('active-filter'));
    const field = (await search(page).boundingBox())!;
    const first = (await page.getByRole('radio').first().boundingBox())!;
    expect(first.x).toBeGreaterThanOrEqual(field.x + field.width);
    expect(first.y).toBeLessThan(field.y + field.height);
    expect(field.width).toBeLessThanOrEqual(288 + 1);
  });
});
