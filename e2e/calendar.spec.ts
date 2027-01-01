import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations, settleMotion } from './helpers/a11y';
import { expectFocusRingVisible, expectNoHorizontalOverflow } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

const STORY = (name: string) => `forms-calendar--${name}`;
const day = (scope: Page | Locator, name: string): Locator => scope.getByRole('gridcell', { name, exact: true });
const focusedIso = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('data-iso') ?? null);
const selectedIsos = (page: Page) =>
  page.locator('[role="gridcell"][aria-selected="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-iso')));

/** Tab from the page start into the grid: four arrows, the month and the year, then the grid's tab stop. */
async function tabIntoGrid(page: Page) {
  for (let i = 0; i < 7; i++) await page.keyboard.press('Tab');
}

test.describe('Forms/Calendar: stories play', () => {
  for (const name of ['playground', 'async-hydration', 'disabled-dates', 'months-and-years']) {
    test(`${name}: the play function passes`, async ({ page }) => {
      await expectPlayToPass(page, STORY(name));
    });
  }
});

test.describe('keyboard', () => {
  test('Tab lands on today, a single tab stop; Tab leaves the grid', async ({ page }) => {
    await gotoStory(page, STORY('manual'));
    await tabIntoGrid(page);
    await expect(day(page, 'Tuesday, March 10, 2026')).toBeFocused();
    await expect(page.locator('[role="grid"] [tabindex="0"]')).toHaveCount(1);
    await expectFocusRingVisible(day(page, 'Tuesday, March 10, 2026'));
    await page.keyboard.press('Tab');
    expect(await focusedIso(page)).toBeNull();
  });

  test('arrows, Home/End, PageUp/PageDown, Shift+PageDown, Enter', async ({ page }) => {
    await gotoStory(page, STORY('manual'));
    await tabIntoGrid(page);
    await page.keyboard.press('ArrowRight');
    expect(await focusedIso(page)).toBe('2026-03-11');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    expect(await focusedIso(page)).toBe('2026-03-09');
    await page.keyboard.press('ArrowUp');
    expect(await focusedIso(page)).toBe('2026-03-02');
    await page.keyboard.press('ArrowUp');
    expect(await focusedIso(page)).toBe('2026-02-23');
    await expect(page.getByText('February 2026')).toBeVisible();
    await page.keyboard.press('ArrowDown');
    expect(await focusedIso(page)).toBe('2026-03-02');
    // en-US: the week runs Sunday..Saturday.
    await page.keyboard.press('Home');
    expect(await focusedIso(page)).toBe('2026-03-01');
    await page.keyboard.press('End');
    expect(await focusedIso(page)).toBe('2026-03-07');
    await page.keyboard.press('PageDown');
    expect(await focusedIso(page)).toBe('2026-04-07');
    await page.keyboard.press('PageUp');
    expect(await focusedIso(page)).toBe('2026-03-07');
    await page.keyboard.press('Shift+PageDown');
    expect(await focusedIso(page)).toBe('2027-03-07');
    await expect(page.getByText('March 2027')).toBeVisible();
    await page.keyboard.press('Shift+PageUp');
    await page.keyboard.press('Enter');
    expect(await selectedIsos(page)).toEqual(['2026-03-07']);
    await expect(page.getByTestId('value')).toHaveText('2026-03-07');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Space');
    await expect(page.getByTestId('value')).toHaveText('2026-03-08');
  });

  test('PageDown from January 31 goes to February 28, not March', async ({ page }) => {
    await gotoStory(page, STORY('controlled-month'));
    await tabIntoGrid(page);
    expect(await focusedIso(page)).toBe('2026-01-31');
    await page.keyboard.press('PageDown');
    expect(await focusedIso(page)).toBe('2026-02-28');
    await expect(page.getByTestId('month')).toHaveText('2026-02');
  });

  test('the page does not scroll on Space/PageDown/arrows inside the grid', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 300 });
    await gotoStory(page, STORY('manual'));
    await tabIntoGrid(page);
    const before = await page.evaluate(() => window.scrollY);
    for (const key of ['PageDown', 'ArrowDown', 'Space', 'PageUp', 'End']) await page.keyboard.press(key);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });
});

test.describe('mouse', () => {
  test('click selects; month buttons change month; heading is announced', async ({ page }) => {
    await gotoStory(page, STORY('manual'));
    await day(page, 'Friday, March 20, 2026').click();
    await expect(page.getByTestId('value')).toHaveText('2026-03-20');
    await expect(day(page, 'Friday, March 20, 2026')).toHaveAttribute('aria-selected', 'true');
    const heading = page.locator('[aria-live="polite"]');
    await expect(heading).toHaveText('March 2026');
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(heading).toHaveText('April 2026');
    await expect(page.getByRole('grid')).toHaveAccessibleName('April 2026');
    await page.getByRole('button', { name: 'Previous month' }).click();
    await page.getByRole('button', { name: 'Previous month' }).click();
    await expect(heading).toHaveText('February 2026');
  });
});

test.describe('limits', () => {
  test('past max: reachable, not selectable; next month disabled at the last reachable month', async ({ page }) => {
    await gotoStory(page, STORY('manual'), 'max:2026-04-20');
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled();
    // The click disabled the button under the focus: the focus moved to "Previous month".
    await expect(page.getByRole('button', { name: 'Previous month' })).toBeFocused();
    // `force`: Playwright treats an aria-disabled cell as not actionable; this is still a real mouse click.
    await day(page, 'Saturday, April 25, 2026').click({ force: true });
    await expect(day(page, 'Saturday, April 25, 2026')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('value')).toHaveText('none');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    expect(await focusedIso(page)).toBe('2026-04-20');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('value')).toHaveText('2026-04-20');
    await page.keyboard.press('PageDown');
    expect(await focusedIso(page)).toBe('2026-04-20');
  });

  test('a visible month before min can be left towards the range (buttons and PageDown), never away', async ({ page }) => {
    await gotoStory(page, STORY('manual'), 'defaultMonth:2025-06;min:2026-01-01;max:2026-03-31');
    const heading = page.locator('[aria-live="polite"]');
    await expect(heading).toHaveText('June 2025');
    await expect(page.getByRole('button', { name: 'Previous month' })).toBeDisabled();
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(heading).toHaveText('July 2025');
    await page.keyboard.press('Tab'); // next year
    await page.keyboard.press('Tab');
    expect(await focusedIso(page)).toBe('2025-07-01');
    await page.keyboard.press('PageUp');
    await expect(heading).toHaveText('July 2025');
    for (let i = 0; i < 6; i++) await page.keyboard.press('PageDown');
    await expect(heading).toHaveText('January 2026');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('value')).toHaveText('2026-01-01');
    await expect(page.getByRole('button', { name: 'Previous month' })).toBeDisabled();
  });

  test('disabled weekends are skipped by selection, not by the arrows', async ({ page }) => {
    await gotoStory(page, STORY('manual'), 'disableWeekends:!true');
    await tabIntoGrid(page);
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
    expect(await focusedIso(page)).toBe('2026-03-14'); // Saturday
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('value')).toHaveText('none');
  });
});

test.describe('isDateDisabled from a list of dates and ranges', () => {
  test('keyboard: single dates and range ends are not selectable, the days around the range are', async ({ page }) => {
    await gotoStory(page, STORY('disabled-dates-manual'));
    await tabIntoGrid(page);
    // The grid opens on June 1; two ArrowRight reach June 3, a disabled single date.
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    expect(await focusedIso(page)).toBe('2026-06-03');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('value')).toHaveText('none');
    // June 28 (the day before the range) is selectable, June 29 (range start) is not.
    for (let i = 0; i < 25; i++) await page.keyboard.press('ArrowRight');
    expect(await focusedIso(page)).toBe('2026-06-28');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('value')).toHaveText('2026-06-28');
    await page.keyboard.press('ArrowRight');
    expect(await focusedIso(page)).toBe('2026-06-29');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('value')).toHaveText('2026-06-28');
  });
});

test.describe('disabled / readOnly / Field states', () => {
  test('disabled: out of the tab order, nothing reacts', async ({ page }) => {
    await gotoStory(page, STORY('manual'), 'disabled:!true');
    await page.keyboard.press('Tab');
    expect(await focusedIso(page)).toBeNull();
    await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled();
    await day(page, 'Friday, March 20, 2026').click({ force: true });
    await expect(page.getByTestId('value')).toHaveText('none');
    expect(await page.locator('[role="grid"] [tabindex]').count()).toBe(0);
  });

  test('readOnly: navigable, nothing selected by click, Enter or Space', async ({ page }) => {
    await gotoStory(page, STORY('manual'), 'readOnly:!true');
    await tabIntoGrid(page);
    expect(await focusedIso(page)).toBe('2026-03-10');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await day(page, 'Friday, March 20, 2026').click();
    await expect(page.getByTestId('value')).toHaveText('none');
    await page.keyboard.press('PageDown');
    await expect(page.getByText('April 2026')).toBeVisible();
  });

  for (const state of ['forced', 'locked'] as const) {
    test(`Field ${state}: focusable, reason read, nothing selectable`, async ({ page }) => {
      await gotoStory(page, STORY('in-field'));
      await page.getByRole('button', { name: `Make ${state}` }).click();
      const group = page.getByRole('group', { name: 'Contract start' });
      await expect(group).toHaveAccessibleDescription(/Set by the framework agreement/);
      await expect(page.getByRole('grid')).toHaveAttribute('aria-readonly', 'true');
      await day(page, 'Friday, March 20, 2026').click();
      await page.keyboard.press('Enter');
      await expect(day(page, 'Monday, March 16, 2026')).toHaveAttribute('aria-selected', 'true');
      await expect(day(page, 'Friday, March 20, 2026')).toHaveAttribute('aria-selected', 'false');
      await expectFocusRingVisible(day(page, 'Friday, March 20, 2026'));
    });
  }

  test('Field disabled: no tab stop in the grid', async ({ page }) => {
    await gotoStory(page, STORY('in-field'));
    await page.getByRole('button', { name: 'Make disabled' }).click();
    await expect(page.getByRole('grid')).toHaveAttribute('aria-disabled', 'true');
    expect(await page.locator('[role="grid"] [tabindex]').count()).toBe(0);
  });
});

test.describe('controlled month from outside', () => {
  test('focus stays in the grid, on the same day or the last valid one', async ({ page }) => {
    await gotoStory(page, STORY('controlled-month'));
    await tabIntoGrid(page);
    expect(await focusedIso(page)).toBe('2026-01-31');
    await page.getByRole('button', { name: 'Show 2026-02' }).click();
    await expect(page.getByText('February 2026')).toBeVisible();
    expect(await focusedIso(page)).toBe('2026-02-28');
    await page.getByRole('button', { name: 'Show 2026-07' }).click();
    expect(await focusedIso(page)).toBe('2026-07-28');
    await page.keyboard.press('ArrowRight');
    expect(await focusedIso(page)).toBe('2026-07-29');
  });
});

test.describe('layout', () => {
  test('February 2026 (4 weeks) and August 2026 (6 weeks) have the same height, 6 rows each', async ({ page }) => {
    await gotoStory(page, STORY('stable-footprint'));
    const feb = await page.getByTestId('february').boundingBox();
    const aug = await page.getByTestId('august').boundingBox();
    expect(feb && aug).toBeTruthy();
    expect(feb!.height).toBe(aug!.height);
    for (const id of ['february', 'august']) {
      await expect(page.getByTestId(id).locator('tbody tr')).toHaveCount(6);
    }
  });

  test('day cells are at least 32×32 and the month buttons 32px', async ({ page }) => {
    await gotoStory(page, STORY('manual'));
    const box = await day(page, 'Tuesday, March 10, 2026').boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(32);
    expect(box!.height).toBeGreaterThanOrEqual(32);
    const button = await page.getByRole('button', { name: 'Next month' }).boundingBox();
    expect(button!.height).toBeGreaterThanOrEqual(32);
  });

  test('no horizontal overflow at 375px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    for (const story of ['manual', 'states', 'locales']) {
      await gotoStory(page, STORY(story));
      await expectNoHorizontalOverflow(page.locator('#storybook-root'));
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
  });

  test('focus ring of a day is visible and not clipped, also on the selected day', async ({ page }) => {
    await gotoStory(page, STORY('states'));
    const first = page.getByRole('group', { name: 'Selected and today' });
    await expectFocusRingVisible(day(first, 'Tuesday, March 17, 2026'));
    await expectFocusRingVisible(day(first, 'Wednesday, March 18, 2026'));
  });
});

test.describe('locales', () => {
  test('it-IT starts on Monday, en-US on Sunday', async ({ page }) => {
    await gotoStory(page, STORY('locales'));
    const it = page.getByRole('group', { name: 'it-IT' });
    const us = page.getByRole('group', { name: 'en-US' });
    await expect(it.getByRole('columnheader').first()).toHaveAttribute('aria-label', 'lunedì');
    await expect(us.getByRole('columnheader').first()).toHaveAttribute('aria-label', 'Sunday');
    await expect(day(it, 'martedì 17 marzo 2026')).toHaveAttribute('aria-selected', 'true');
  });

  test('ar-EG in RTL: Saturday first, ArrowLeft moves forward (best effort)', async ({ page }) => {
    await gotoStory(page, STORY('right-to-left'));
    await expect(page.getByRole('columnheader').first()).toHaveAttribute('aria-label', 'السبت');
    await tabIntoGrid(page);
    expect(await focusedIso(page)).toBe('2026-03-17');
    await page.keyboard.press('ArrowLeft');
    expect(await focusedIso(page)).toBe('2026-03-18');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    expect(await focusedIso(page)).toBe('2026-03-16');
  });
});

test.describe('accessibility', () => {
  for (const story of ['manual', 'states', 'locales', 'in-field', 'stable-footprint', 'controlled-month', 'right-to-left']) {
    test(`${story}: no axe violations`, async ({ page }) => {
      await gotoStory(page, STORY(story));
      await expectNoA11yViolations(page);
    });
  }

  test('in-field disabled / locked: no axe violations', async ({ page }) => {
    await gotoStory(page, STORY('in-field'));
    for (const state of ['disabled', 'locked']) {
      await page.getByRole('button', { name: `Make ${state}` }).click();
      await expectNoA11yViolations(page);
    }
  });
});

test.describe('months, years and Today', () => {
  const root = (page: Page) => page.getByRole('group').first();
  const title = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
  const focusOnBody = (page: Page) => page.evaluate(() => document.activeElement === document.body);
  const box = async (page: Page) => (await root(page).boundingBox())!;

  test('keyboard: open, choose, open again, Escape; the focus is never on the page @engines', async ({ page }) => {
    await gotoStory(page, STORY('manual'));
    const year = title(page, /^Choose year/);
    await year.focus();
    for (const [key, target] of [
      ['Enter', '2027'],
      ['Space', '2028'],
    ] as const) {
      await page.keyboard.press(key);
      await expect(page.getByRole('gridcell', { selected: true })).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await expect(page.getByRole('gridcell', { name: target })).toBeFocused();
      await page.keyboard.press(key);
      await expect(page.getByRole('grid')).toHaveAccessibleName(`March ${target}`);
      await expect(year).toBeFocused();
      await expect(year).toHaveAttribute('aria-expanded', 'false');
      expect(await focusOnBody(page)).toBe(false);
    }
    await expectFocusRingVisible(year);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(year).toBeFocused();
    await expect(page.getByRole('grid')).toHaveAccessibleName('March 2028');
    // From the months straight to the years, then back to the days by the same button.
    await title(page, /^Choose month/).click();
    await expect(page.getByRole('gridcell', { name: 'March 2028, Mar' })).toBeFocused();
    await year.click();
    await expect(page.getByRole('gridcell', { name: '2028' })).toBeFocused();
    await year.click();
    await expect(year).toBeFocused();
    await expect(page.getByTestId('value')).toHaveText('none');
  });

  test('2026 to 1984 is four presses; Today comes back and selects', async ({ page }) => {
    await gotoStory(page, STORY('manual'));
    await title(page, 'Choose year, 2026').click();
    await title(page, 'Previous years').click();
    await title(page, 'Previous years').click();
    await page.getByRole('gridcell', { name: '1984' }).click();
    await expect(page.getByRole('grid')).toHaveAccessibleName('March 1984');
    await expect(page.getByTestId('value')).toHaveText('none');
    await title(page, 'Today').click();
    await expect(page.getByTestId('value')).toHaveText('2026-03-10');
    await expect(day(page, 'Tuesday, March 10, 2026')).toHaveAttribute('aria-selected', 'true');
  });

  for (const width of [320, 375, 768, 1280]) {
    test(`${width}px: nothing moves between days, months and years, whatever the month @engines`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await gotoStory(page, STORY('manual'));
      const before = await box(page);
      const today = await title(page, 'Today').boundingBox();
      for (const name of [/^Choose month/, /^Choose year/]) {
        await title(page, name).click();
        await expect(page.getByRole('gridcell', { selected: true })).toBeFocused();
        expect(await box(page)).toEqual(before);
        expect(await title(page, 'Today').boundingBox()).toEqual(today);
        await expectNoHorizontalOverflow(root(page));
        // Every choice is a target of at least 44px, the text inside it.
        for (const r of await page.getByRole('gridcell').evaluateAll((els) => els.map((e) => [e.clientWidth, e.clientHeight, e.scrollWidth - e.clientWidth]))) {
          expect(r[0]).toBeGreaterThanOrEqual(44);
          expect(r[1]).toBeGreaterThanOrEqual(44);
          expect(r[2]).toBeLessThanOrEqual(0);
        }
      }
      await page.keyboard.press('Escape');
      for (let i = 0; i < 12; i++) {
        await title(page, 'Next month').click();
        expect(await box(page)).toEqual(before);
      }
    });
  }

  // The locales with the widest titles: they are never on one line in one month and on two in another.
  for (const locale of ['ar-EG', 'ar-SA', 'vi-VN', 'fa-IR']) {
    test(`${locale}: twelve months, the same height, also with a font 10% wider @engines`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 800 });
      await gotoStory(page, STORY('manual'), `locale:${locale};defaultMonth:2026-01`);
      const heading = page.locator('button[id$="-months"]').locator('..');
      const before = await box(page);
      for (const wider of [false, true]) {
        if (wider) await heading.evaluate((el) => el.querySelectorAll('button').forEach((b) => (b.style.fontSize = '17.6px')));
        await title(page, 'Previous year').click();
        for (let i = 0; i < 12; i++) {
          expect(await box(page)).toEqual(before);
          // The two buttons side by side, not one under the other.
          expect(new Set(await heading.getByRole('button').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top))).size).toBe(1);
          await title(page, 'Next month').click();
        }
      }
    });
  }

  test('text at 200%, 320px: no overflow, the title whole on its own line', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await gotoStory(page, STORY('manual'));
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    const arrows = (await title(page, 'Next month').boundingBox())!;
    const year = (await title(page, 'Choose year, 2026').boundingBox())!;
    expect(year.y + year.height).toBeLessThanOrEqual(arrows.y);
    for (const name of ['Choose year, 2026', 'Choose month, March, Mar']) {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
      await expectNoHorizontalOverflow(root(page));
      await title(page, name).click();
    }
  });

  test('forced colours: the month shown and an open title are told apart', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await gotoStory(page, STORY('manual'), 'max:2026-06-20');
    const border = () => title(page, /^Choose month/).evaluate((el) => getComputedStyle(el).borderTopColor);
    const closed = await border();
    await title(page, /^Choose month/).click();
    const face = (name: string) => page.getByRole('gridcell', { name }).locator('span').evaluate((el) => [getComputedStyle(el).borderTopColor, getComputedStyle(el).color].join());
    expect(new Set([await face('March 2026, Mar'), await face('April 2026, Apr'), await face('July 2026, Jul')]).size).toBe(3);
    expect(await border()).not.toBe(closed);
  });

  /** Opens the panel and gives the centre of the choice `to`. */
  async function openAt(page: Page, button: RegExp, to: string | RegExp) {
    await title(page, button).click();
    const r = (await page.getByRole('gridcell', { name: to }).boundingBox())!;
    return [r.x + r.width / 2, r.y + r.height / 2] as const;
  }
  /** The day at a point: the tests below are about one that is really there. */
  const dayAt = (page: Page, [x, y]: readonly [number, number]) =>
    page.evaluate(([px, py]) => document.elementFromPoint(px!, py!)?.closest('[data-iso]')?.getAttribute('data-iso') ?? null, [x, y]);
  const CHOICES = [
    ['month', /^Choose month/, /^June/],
    ['year', /^Choose year/, '2030'],
  ] as const;

  for (const [what, button, to] of CHOICES) {
    test(`a double click on a ${what} chooses it and selects no day; a click after it does @engines`, async ({ page }) => {
      await gotoStory(page, STORY('manual'));
      const point = await openAt(page, button, to);
      await page.mouse.click(...point, { clickCount: 2 });
      const under = await dayAt(page, point);
      expect(under).not.toBeNull();
      await expect(title(page, button)).toBeFocused();
      await expect(page.getByTestId('value')).toHaveText('none');
      await page.mouse.click(...point);
      await expect(page.getByTestId('value')).toHaveText(under!);
    });
  }

  test.describe('touch', () => {
    test.use({ hasTouch: true });
    for (const [what, button, to] of CHOICES) {
      test(`a double tap on a ${what} chooses it and selects no day; a tap 600 ms later does @engines`, async ({ page }) => {
        // The time of the events is the one of this clock, never the real one.
        await page.clock.install({ time: new Date('2026-03-10T10:00:00') });
        await gotoStory(page, STORY('manual'));
        const point = await openAt(page, button, to);
        await page.clock.pauseAt(new Date('2026-03-10T11:00:00'));
        await page.touchscreen.tap(...point);
        await expect(title(page, button)).toHaveAttribute('aria-expanded', 'false');
        const under = await dayAt(page, point);
        expect(under).not.toBeNull();
        await page.clock.runFor(120);
        await page.touchscreen.tap(...point);
        await page.clock.runFor(480);
        await expect(page.getByTestId('value')).toHaveText('none');
        await page.touchscreen.tap(...point);
        await expect(page.getByTestId('value')).toHaveText(under!);
      });
    }

    test('a tap on a day far from the month just chosen selects it at once @engines', async ({ page }) => {
      await page.clock.install({ time: new Date('2026-03-10T10:00:00') });
      await gotoStory(page, STORY('manual'));
      const point = await openAt(page, /^Choose month/, /^June/);
      await page.clock.pauseAt(new Date('2026-03-10T11:00:00'));
      await page.touchscreen.tap(...point);
      await expect(title(page, /^Choose month/)).toHaveAttribute('aria-expanded', 'false');
      const far = await page.locator('[data-iso="2026-06-27"]').boundingBox();
      const to = [far!.x + far!.width / 2, far!.y + far!.height / 2] as const;
      expect(Math.max(Math.abs(to[0] - point[0]), Math.abs(to[1] - point[1]))).toBeGreaterThan(24);
      // The clock is paused: the two taps are 0 ms apart.
      await page.touchscreen.tap(...to);
      await expect(page.getByTestId('value')).toHaveText('2026-06-27');
    });
  });

  for (const key of ['Enter', 'Space']) {
    test(`${key} held down on a year chooses it once, and does not open the years again @engines`, async ({ page }) => {
      await gotoStory(page, STORY('manual'));
      const year = title(page, /^Choose year/);
      await year.focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('ArrowRight');
      for (let i = 0; i < 4; i++) await page.keyboard.down(key);
      await page.keyboard.up(key);
      await expect(year).toHaveText('2027');
      await expect(year).toHaveAttribute('aria-expanded', 'false');
      await expect(year).toBeFocused();
      await page.keyboard.press(key);
      await expect(year).toHaveAttribute('aria-expanded', 'true');
    });
  }

  // Not ps-AF: Chromium has no data for it and writes English months.
  for (const locale of ['fa-IR', 'ckb-IR', 'en-u-ca-islamic']) {
    test(`${locale}: the months of another year say it, on one line and in the same room`, async ({ page }) => {
      for (const width of [320, 412]) {
        await page.setViewportSize({ width, height: 800 });
        await gotoStory(page, STORY('manual'), `locale:${locale};defaultMonth:2026-01`);
        const before = await box(page);
        await page.locator('button[id$="-months"]').click();
        expect(await box(page)).toEqual(before);
        const faces = await page.getByRole('gridcell').evaluateAll((cells) =>
          cells.map((cell) => {
            const face = cell.firstElementChild!;
            const range = document.createRange();
            range.selectNodeContents(face);
            return { text: face.textContent!, lines: new Set(Array.from(range.getClientRects(), (r) => Math.round(r.top))).size, spare: face.clientWidth - range.getBoundingClientRect().width, cell: `${cell.clientWidth}x${cell.clientHeight}` };
          }),
        );
        expect(faces.filter((f) => /\d{4}|[۰-۹]{4}|[٠-٩]{4}/.test(f.text)).length).toBeGreaterThan(5);
        expect(new Set(faces.map((f) => f.cell)).size).toBe(1);
        for (const f of faces) {
          expect(f.lines, f.text).toBe(1);
          expect(f.spare, f.text).toBeGreaterThanOrEqual(0);
        }
      }
    });
  }

  // The text itself (a Range), not the box around it: inside its cell, and 2px or more from the text next to it.
  const spilling = (page: Page) =>
    page.getByRole('gridcell').evaluateAll((cells) => {
      const all = cells.map((cell) => {
        const range = document.createRange();
        range.selectNodeContents(cell.firstElementChild!);
        return { name: cell.textContent, cell: cell.getBoundingClientRect(), text: range.getBoundingClientRect() };
      });
      return all.flatMap(({ name, cell, text }, i) => {
        const out = text.left < cell.left - 0.5 || text.right > cell.right + 0.5 || text.top < cell.top - 0.5 || text.bottom > cell.bottom + 0.5;
        const touching = all.some(
          (other, j) => j !== i && Math.abs(other.cell.top - cell.top) < 1 && other.text.left >= text.left && other.text.left - text.right < 2,
        );
        return out || touching ? [name] : [];
      });
    });
  const LONG_NAMES = [
    { size: 100, widths: [320, 412], locales: ['ar-SA', 'ar-SA-u-ca-islamic-umalqura', 'ar-EG-u-ca-islamic', 'ar-u-ca-islamic-civil'] },
    { size: 200, widths: [320, 375], locales: ['vi-VN', 'fa-IR', 'en-US'] },
    { size: 200, widths: [320, 375, 412, 1280], locales: ['ar-SA'] },
  ];
  for (const { size, widths, locales } of LONG_NAMES) {
    for (const locale of locales) {
      test(`${locale}, text at ${size}%: every month and year stays in its cell @engines`, async ({ page }) => {
        for (const width of widths) {
          await page.setViewportSize({ width, height: 800 });
          await gotoStory(page, STORY('manual'), `locale:${locale};defaultMonth:2026-03`);
          if (size !== 100) await page.addStyleTag({ content: `:root { font-size: ${size}%; }` });
          // The size, not the place: at 200% the page scrolls to the button pressed.
          const sizeOf = async () => {
            const { width: w, height: h } = await box(page);
            return { w, h };
          };
          const before = await sizeOf();
          for (const view of ['months', 'years']) {
            const opener = page.locator(`button[id$="-${view}"]`);
            await opener.click();
            await expect(page.getByRole('gridcell')).toHaveCount(view === 'months' ? 12 : 24);
            await settleMotion(page);
            expect(await spilling(page), `${view} at ${width}px`).toEqual([]);
            expect(await sizeOf()).toEqual(before);
            await opener.click();
          }
        }
      });
    }
  }

  // A word wider than a third of the room: 2 columns, and the keys follow the rows that are shown. The width of a month
  // name depends on the fonts installed, so the letters of the cells are sized from the names measured here: the widest
  // word takes `share` of a cell of the 3-column grid.
  for (const { share, columns, title } of [
    { share: 1.2, columns: 2, title: 'a word too wide for 3 columns has 2' },
    { share: 0.8, columns: 3, title: 'words that fit keep 3 columns' },
  ]) {
    test(`ckb-IR, text at 200% on 320px: ${title}, and the arrows follow @engines`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await gotoStory(page, STORY('manual'), 'locale:ckb-IR;defaultMonth:2026-03');
      await page.addStyleTag({ content: ':root { font-size: 200%; }' });
      // One size of letters and one word on each line, so that the widest line, which the panel measures, is the widest word.
      await page.addStyleTag({ content: '[role="gridcell"] > span { font-size: 20px !important; word-spacing: 320px; }' });
      const opener = page.locator('button[id$="-months"]');
      await opener.focus();
      // The widest single word of the month names, in px, and a third of the grid.
      const measure = () =>
        page.getByRole('grid').evaluate((grid) => {
          const range = document.createRange();
          const words = [...grid.querySelectorAll('[role="gridcell"] > span')].flatMap((face) => {
            const node = face.firstChild!;
            return [...node.textContent!.matchAll(/\S+/g)].map((word) => {
              range.setStart(node, word.index);
              range.setEnd(node, word.index + word[0].length);
              return range.getBoundingClientRect().width;
            });
          });
          return { word: Math.max(...words), third: grid.clientWidth / 3 };
        });
      await page.keyboard.press('Enter');
      await expect(page.getByRole('gridcell')).toHaveCount(12);
      await settleMotion(page);
      const own = await measure();
      const size = await page.getByRole('gridcell').first().locator('span').evaluate((face) => parseFloat(getComputedStyle(face).fontSize));
      await page.keyboard.press('Escape');
      await expect(opener).toBeFocused();
      // Before the panel opens again: the columns are decided once, on opening.
      await page.addStyleTag({ content: `[role="gridcell"] > span { font-size: ${(size * share * own.third) / own.word}px !important; }` });
      await page.keyboard.press('Enter');
      await expect(page.getByRole('gridcell')).toHaveCount(12);
      await settleMotion(page);
      // The premise: the word is wider than a cell of 3 columns, or fits in it.
      const { word, third } = await measure();
      if (columns === 2) expect(word).toBeGreaterThan(third);
      else expect(word).toBeLessThan(third - 2);
      await expect(page.getByRole('row')).toHaveCount(12 / columns);
      expect(await spilling(page)).toEqual([]);
      const focused = () => page.evaluate(() => Number((document.activeElement as HTMLElement).dataset.value));
      const from = await focused();
      expect(from).toBeGreaterThan(0);
      await page.keyboard.press(from > 12 - columns ? 'ArrowUp' : 'ArrowDown');
      expect(await focused()).toBe(from > 12 - columns ? from - columns : from + columns);
      await page.keyboard.press('Escape');
      await expect(opener).toBeFocused();
    });
  }

  test('no axe violations with the months and the years open', async ({ page }) => {
    await gotoStory(page, STORY('months-and-years'));
    await expectNoA11yViolations(page);
  });
});
