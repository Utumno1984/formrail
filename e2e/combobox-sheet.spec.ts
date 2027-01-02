// The Combobox with its options in the sheet of a phone (#802), as an application uses it: a fixture with a form and what
// can change from outside, and a record page of the showcase. What the sheet does by itself is in `picker-sheet.spec.ts`.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations, settleMotion } from './helpers/a11y';
import { stubKeyboard } from './helpers/keyboard';
import { waitForOutsidePressArmed } from './helpers/overlay';
import { expectPlayToPass, gotoStory } from './helpers/story';

const PHONE = { width: 375, height: 667 };
const PHONES = [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  PHONE,
  { width: 412, height: 830 },
  { width: 412, height: 915 },
  { width: 667, height: 375 },
];

const fieldOf = (page: Page) => page.getByTestId('carrier');
const sheetOf = (page: Page) => page.locator('[role="dialog"][data-presentation="sheet"]');
const searchOf = (page: Page) => sheetOf(page).getByRole('searchbox', { name: 'Search' });
const rowOf = (page: Page, name: string) => sheetOf(page).getByRole('option', { name, exact: true });
const clearOf = (page: Page) => sheetOf(page).getByRole('button', { name: 'Clear', exact: true });
/** The part of the sheet that scrolls. */
const listOf = (page: Page) => sheetOf(page).getByRole('listbox', { includeHidden: true }).locator('..');
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);
const frames = (page: Page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const textSize = (page: Page, percent: number) => page.addStyleTag({ content: `html { font-size: ${percent}%; }` });
/** What the application was told since the last time: changes of the value, focus and blur of the Combobox, change and blur of the form. */
const takeLog = (page: Page) =>
  page.getByTestId('log').evaluate((log) => {
    const heard = log.textContent!.split(';').filter(Boolean);
    log.textContent = '';
    return heard;
  });
/** The point of the field that is at a height of the window, once the page is scrolled for it. */
async function placeField(page: Page, y: number, field = fieldOf(page)) {
  const { top, height } = await rect(field);
  await page.evaluate((by) => window.scrollBy({ top: by, behavior: 'instant' }), top + height / 2 - y);
  await frames(page);
}
/** Real taps and clicks, at the times that are given: the events say these, whatever the machine takes. */
async function stubTime(page: Page) {
  await page.addInitScript(() => {
    const real = Object.getOwnPropertyDescriptor(Event.prototype, 'timeStamp')!.get!;
    // One for each event, as it comes: read later it is still that one.
    const times = new WeakMap<Event, number>();
    Object.defineProperty(Event.prototype, 'timeStamp', {
      configurable: true,
      get(this: Event) {
        return times.get(this) ?? (real.call(this) as number);
      },
    });
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'click']) {
      window.addEventListener(type, (event) => {
        const { now } = window as unknown as { now?: number };
        if (now !== undefined) times.set(event, now);
      }, true);
    }
  });
  // Later than anything the page has read from its clock.
  return (ms: number) => page.evaluate((at) => void Object.assign(window, { now: at }), 1e8 + ms);
}
const rowAt = (page: Page, x: number, y: number) =>
  page.evaluate(([a, b]) => document.elementFromPoint(a!, b!)?.closest('[role="option"]')?.textContent ?? null, [x, y]);
/** A button of the page, which the sheet covers: the application does it by itself. */
const fromOutside = async (page: Page, name: string) => {
  await page.getByRole('button', { name, exact: true, includeHidden: true }).evaluate((button: HTMLElement) => button.click());
  await frames(page);
};

const goto = (page: Page, args?: string) => gotoStory(page, 'internal-comboboxsheetfixture--manual', args);

async function opened(page: Page) {
  await expect(sheetOf(page)).toHaveAttribute('data-state', 'open');
  await settleMotion(page);
  await waitForOutsidePressArmed(page, sheetOf(page));
  return sheetOf(page);
}

async function open(page: Page) {
  await fieldOf(page).click();
  return opened(page);
}

async function closed(page: Page) {
  await expect(page.locator('[data-presentation="sheet"]')).toHaveCount(0);
  await expect(fieldOf(page)).toBeFocused();
}

const rect = (locator: Locator) =>
  locator.evaluate((el) => {
    const { top, bottom, left, right, height, width } = el.getBoundingClientRect();
    return { top, bottom, left, right, height, width };
  });

function expectNear(actual: number, expected: number, what = '') {
  expect(Math.abs(actual - expected), `${what} ${actual} instead of ${expected}`).toBeLessThanOrEqual(1);
}

/** All of it can be seen and pressed: in the sheet, above the keyboard, under nothing. */
async function expectWhole(page: Page, locator: Locator, visibleBottom?: number) {
  const { box, hit, top, bottom } = await locator.evaluate((el) => {
    const { top, bottom, left, right } = el.getBoundingClientRect();
    const panel = el.closest('[role="dialog"]')!.getBoundingClientRect();
    const hit = [top + 3, (top + bottom) / 2, bottom - 3].every((y) => el.contains(document.elementFromPoint((left + right) / 2, y)));
    return { box: { top, bottom }, hit, top: panel.top, bottom: Math.min(panel.bottom, innerHeight) };
  });
  const end = Math.min(bottom, visibleBottom ?? bottom);
  expect(box.top, 'top').toBeGreaterThanOrEqual(top - 1);
  expect(box.bottom, 'bottom').toBeLessThanOrEqual(end + 1);
  expect(hit, 'nothing over it').toBe(true);
}

test.describe('the form of the list', () => {
  for (const size of PHONES) {
    test(`${size.width}x${size.height}: a press opens the sheet, with the name of the field, the search and the chosen option @engines`, async ({ page }) => {
      await page.setViewportSize(size);
      await goto(page);
      const before = await scrollY(page);
      const sheet = await open(page);
      await expect(sheet).toHaveAccessibleName('Carrier');
      await expect(page.locator('[data-radix-popper-content-wrapper]')).toHaveCount(0);
      await expect(searchOf(page)).toBeFocused();
      await expect(searchOf(page)).toHaveValue('');
      await expect(sheet.getByRole('option')).toHaveCount(16);
      await expect(sheet.getByRole('option', { selected: true })).toHaveText('Meridian Haulage');
      await expectWhole(page, rowOf(page, 'Meridian Haulage'));
      const box = await rect(sheet);
      expectNear(box.bottom, size.height, 'the bottom of the sheet');
      expectNear(box.width, size.width, 'its width');
      expect(await sheet.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      for (const row of await sheet.getByRole('option').all()) expect((await rect(row)).height).toBeGreaterThanOrEqual(44);
      await page.keyboard.press('Escape');
      await closed(page);
      expect(await scrollY(page)).toBe(before);
      expect(await takeLog(page)).toEqual(['focus']);
    });
  }

  for (const size of [{ width: 768, height: 1024 }, { width: 1280, height: 800 }]) {
    test(`${size.width}x${size.height}: the list next to the field, as before @engines`, async ({ page }) => {
      await page.setViewportSize(size);
      await goto(page);
      await expect(fieldOf(page)).not.toHaveAttribute('inputmode');
      await fieldOf(page).click();
      const list = page.getByRole('listbox');
      await expect(list).toBeVisible();
      await expect(sheetOf(page)).toHaveCount(0);
      await expect(fieldOf(page)).toBeFocused();
      await settleMotion(page);
      expect(Math.abs((await rect(list)).left - (await rect(fieldOf(page))).left)).toBeLessThanOrEqual(6);
      await fieldOf(page).fill('mar');
      await page.keyboard.press('Enter');
      await expect(fieldOf(page)).toHaveValue('Marina Express');
    });
  }

  test('a page that resets the box model changes no size @engines', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await goto(page, 'clearOnEmpty:!true');
    const sizes = async () => {
      await open(page);
      const all = await Promise.all([sheetOf(page), searchOf(page), rowOf(page, 'Meridian Haulage'), clearOf(page)].map(rect));
      await page.keyboard.press('Escape');
      await closed(page);
      return all.map(({ height, width }) => [height, width]);
    };
    const before = await sizes();
    await page.addStyleTag({ content: '*, *::before, *::after { box-sizing: border-box; }' });
    expect(await sizes()).toEqual(before);
  });

  test('a phone turned with the sheet open keeps it, with its rows; the next opening is the list @engines', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 830 });
    await goto(page);
    await open(page);
    await searchOf(page).fill('li');
    await sheetOf(page).evaluate((el) => Object.assign(el, { mark: true }));
    await page.setViewportSize({ width: 830, height: 412 });
    await frames(page);
    expect(await sheetOf(page).evaluate((el) => (el as unknown as { mark?: boolean }).mark)).toBe(true);
    await expect(searchOf(page)).toHaveValue('li');
    await expect(sheetOf(page).getByRole('option')).toHaveText(['Baltic Lines', 'Polar Line']);
    await rowOf(page, 'Polar Line').click();
    await closed(page);
    await expect(fieldOf(page)).toHaveValue('Polar Line');
    await fieldOf(page).click();
    await expect(page.getByRole('listbox')).toBeVisible();
    await expect(sheetOf(page)).toHaveCount(0);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE });

  // One test each: together they are too long for one on a slow machine.
  for (const story of ['playground', 'base', 'no-results', 'with-error', 'long-list', 'long-labels', 'focus-state', 'inside-dialog', 'inside-sheet', 'adaptive-presentation', 'headless-hook']) {
    test(`the story ${story} plays`, async ({ page }) => {
      await expectPlayToPass(page, `forms-combobox--${story}`);
    });
  }

  test('choosing is one call, the same again none; both close @engines', async ({ page }) => {
    await goto(page);
    await open(page);
    await rowOf(page, 'Marina Express').click();
    await closed(page);
    await expect(fieldOf(page)).toHaveValue('Marina Express');
    expect(await takeLog(page)).toEqual(['focus', 'value marina express']);
    await open(page);
    await rowOf(page, 'Marina Express').click();
    await closed(page);
    expect(await takeLog(page)).toEqual([]);
  });

  for (const [way, close] of [
    ['Escape', (page: Page) => page.keyboard.press('Escape')],
    ['the close button', (page: Page) => sheetOf(page).getByRole('button', { name: 'Close: Carrier' }).click()],
    ['the page above it', (page: Page) => page.mouse.click(180, 10)],
  ] as const) {
    test(`closed with ${way}, nothing is chosen, and the next opening has an empty search @engines`, async ({ page }) => {
      await goto(page);
      await open(page);
      await searchOf(page).fill('pol');
      await expect(sheetOf(page).getByRole('option')).toHaveCount(1);
      await close(page);
      await closed(page);
      await expect(fieldOf(page)).toHaveValue('Meridian Haulage');
      await open(page);
      await expect(searchOf(page)).toHaveValue('');
      await expect(sheetOf(page).getByRole('option')).toHaveCount(16);
      expect(await takeLog(page)).toEqual(['focus']);
    });
  }

  test('"Clear" clears once and closes; an emptied search does not; without a value it is not there @engines', async ({ page }) => {
    await goto(page, 'clearOnEmpty:!true');
    await open(page);
    await searchOf(page).fill('p');
    await searchOf(page).fill('');
    await page.keyboard.press('Enter');
    expect(await takeLog(page)).toEqual(['focus']);
    await expectWhole(page, clearOf(page));
    await clearOf(page).click();
    await closed(page);
    await expect(fieldOf(page)).toHaveValue('');
    expect(await takeLog(page)).toEqual(['value undefined']);
    await open(page);
    await expect(clearOf(page)).toHaveCount(0);
  });

  test('with the keys: the arrows start from the chosen option, and each one is in view; Tab stays in the sheet @engines', async ({ page }) => {
    await goto(page);
    await fieldOf(page).focus();
    await page.keyboard.press('ArrowDown');
    await opened(page);
    await page.keyboard.press('Enter');
    await expect(sheetOf(page)).toHaveAttribute('data-state', 'open');
    for (const name of ['Meridian Haulage', 'Northway Couriers', 'Polar Line', 'Rapid Post', 'Swift Parcel']) {
      await page.keyboard.press('ArrowDown');
      await expect(searchOf(page)).toHaveAttribute('aria-activedescendant', (await rowOf(page, name).getAttribute('id'))!);
      await expectWhole(page, rowOf(page, name));
    }
    await page.keyboard.press('Home');
    await expectWhole(page, rowOf(page, 'Alpine Freight'));
    await expect(searchOf(page)).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(sheetOf(page).getByRole('button', { name: 'Close: Carrier' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(searchOf(page)).toBeFocused();
    await expect(sheetOf(page)).toHaveAttribute('data-state', 'open');
    await page.keyboard.press('Enter');
    await closed(page);
    expect(await takeLog(page)).toEqual(['focus', 'value alpine freight']);
  });

  test('a character typed on the field is the first of the search, and so is a text that no key announced @engines', async ({ page }) => {
    await goto(page);
    await fieldOf(page).focus();
    await page.keyboard.press('p');
    await opened(page);
    await page.keyboard.type('o');
    await expect(searchOf(page)).toHaveValue('po');
    await page.keyboard.press('Escape');
    await closed(page);
    // No `keydown`, as with the Android keyboards that say only "229".
    await page.keyboard.insertText('s');
    await opened(page);
    await expect(searchOf(page)).toBeFocused();
    await expect(searchOf(page)).toHaveValue('s');
    await expect(fieldOf(page)).toHaveValue('Meridian Haulage');
    await page.keyboard.type('w');
    await expect(sheetOf(page).getByRole('option')).toHaveText(['Swift Parcel']);
    // The form heard nothing of what was written.
    expect(await takeLog(page)).toEqual(['focus']);
  });

  test('a composition is confirmed with Enter and cancelled with Escape: nothing is chosen and nothing closes', async ({ page }) => {
    await goto(page);
    await open(page);
    await page.keyboard.press('ArrowDown');
    const ime = await page.context().newCDPSession(page);
    await ime.send('Input.imeSetComposition', { text: 'p', selectionStart: 1, selectionEnd: 1 });
    await expect(searchOf(page)).toHaveValue('p');
    await page.keyboard.press('ArrowDown');
    for (const key of ['Enter', 'Escape']) {
      await searchOf(page).evaluate((el, which) => {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: which, isComposing: true, bubbles: true, cancelable: true }));
      }, key);
    }
    await frames(page);
    await expect(sheetOf(page)).toHaveAttribute('data-state', 'open');
    await ime.send('Input.insertText', { text: 'pol' });
    await expect(searchOf(page)).toHaveValue('pol');
    expect(await takeLog(page)).toEqual(['focus']);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await closed(page);
    expect(await takeLog(page)).toEqual(['value polar line']);
  });

  test('a press on the label opens it; a focus moved by code does not @engines', async ({ page }) => {
    await goto(page);
    await fieldOf(page).focus();
    await frames(page);
    await expect(sheetOf(page)).toHaveCount(0);
    await fieldOf(page).blur();
    await page.locator('label', { hasText: 'Carrier' }).click();
    await opened(page);
    await expect(searchOf(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await closed(page);
  });

  test('a form that validates on blur says nothing for the sheet, and once when the field is left @engines', async ({ page }) => {
    await goto(page, 'chosen:-1');
    const error = page.getByText('Choose a carrier');
    for (let opening = 0; opening < 2; opening += 1) {
      await open(page);
      await sheetOf(page).getByRole('button', { name: 'Close: Carrier' }).focus();
      await page.keyboard.press('Escape');
      await closed(page);
    }
    await expect(error).toHaveCount(0);
    expect(await takeLog(page)).toEqual(['focus']);
    await page.keyboard.press('Tab');
    await expect(error).toBeVisible();
    expect(await takeLog(page)).toEqual(['blur', 'form blur']);
  });

  test('another field pressed while the sheet leaves keeps the focus, and the form hears that this one was left @engines', async ({ page }) => {
    // Long enough to press during it.
    await page.addStyleTag({ content: '[role="dialog"][data-state="closed"], :has(> [role="dialog"][data-state="closed"]) { animation-duration: 1.5s !important; }' });
    await goto(page, 'chosen:-1');
    await page.addStyleTag({ content: '[role="dialog"][data-state="closed"], :has(> [role="dialog"][data-state="closed"]) { animation-duration: 1.5s !important; }' });
    await open(page);
    await takeLog(page);
    await page.keyboard.press('Escape');
    const other = page.getByRole('textbox', { name: 'Customer reference' });
    const { left, top, height } = await rect(other);
    await page.mouse.click(left + 20, top + height / 2);
    await expect(other).toBeFocused();
    expect(await takeLog(page)).toEqual(['blur', 'form blur']);
    await expect(sheetOf(page)).toHaveCount(0);
    await frames(page);
    await expect(other).toBeFocused();
    await fieldOf(page).focus();
    expect((await takeLog(page)).filter((heard) => heard === 'focus')).toHaveLength(1);
  });

  test('under StrictMode, and with no motion: the same at the second opening @engines', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await goto(page, 'strict:!true');
    for (let opening = 0; opening < 2; opening += 1) {
      const moving = await fieldOf(page).evaluate((field: HTMLElement) => {
        field.focus();
        field.click();
        const isThere = document.activeElement?.getAttribute('type') === 'search';
        return [isThere, document.getAnimations().length];
      });
      expect(moving).toEqual([true, 0]);
      await opened(page);
      await expect(searchOf(page)).toHaveValue('');
      await page.keyboard.type('pol');
      await expect(sheetOf(page).getByRole('option')).toHaveCount(1);
      await page.keyboard.press('Escape');
      await closed(page);
    }
    expect(await takeLog(page)).toEqual(['focus']);
  });

  test('no id is there twice, closed, open or leaving, and the field and the search control a list @engines', async ({ page }) => {
    await goto(page);
    const check = () =>
      page.evaluate(() => {
        const ids = [...document.querySelectorAll('#storybook-root [id], [role="dialog"] [id]')].map((el) => el.id);
        const controllers = [...document.querySelectorAll('[data-testid="carrier"], [type="search"]')];
        return {
          twice: ids.filter((id, i) => ids.indexOf(id) !== i),
          spaces: ids.filter((id) => /\s/.test(id)),
          lists: controllers.map((el) => document.getElementById(el.getAttribute('aria-controls')!)?.getAttribute('role')),
          leaving: !!document.querySelector('[role="dialog"][data-state="closed"]'),
        };
      });
    expect(await check()).toEqual({ twice: [], spaces: [], lists: ['listbox'], leaving: false });
    await open(page);
    expect(await check()).toEqual({ twice: [], spaces: [], lists: ['listbox', 'listbox'], leaving: false });
    await searchOf(page).evaluate((el) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    expect(await check()).toEqual({ twice: [], spaces: [], lists: ['listbox', 'listbox'], leaving: true });
    await closed(page);
  });

  test('no results: the message is said once, with a way back, and the sheet keeps its height; so it does with few options @engines', async ({ page }) => {
    await goto(page);
    await open(page);
    const before = await rect(sheetOf(page));
    const region = sheetOf(page).getByRole('status');
    await expect(region).toBeEmpty();
    await region.evaluate((el) => {
      const said: string[] = [];
      Object.assign(window, { said });
      new MutationObserver(() => said.push(el.textContent!)).observe(el, { childList: true, characterData: true, subtree: true });
    });
    await page.keyboard.type('zzz');
    await expect(region).toHaveText('No results');
    expect(await page.evaluate(() => (window as unknown as { said: string[] }).said)).toEqual(['No results']);
    expect(await rect(sheetOf(page))).toEqual(before);
    await expectNoA11yViolations(page);
    await sheetOf(page).getByRole('button', { name: 'Clear search' }).last().click();
    await expect(sheetOf(page).getByRole('option')).toHaveCount(16);
    await expect(searchOf(page)).toBeFocused();
    await expectNoA11yViolations(page);
    await goto(page, 'data:few;chosen:0');
    await open(page);
    expect(await rect(sheetOf(page))).toEqual(before);
  });

  test.describe('changed from outside while it is open', () => {
    test('the value: the check moves, the search stays, and nothing is called @engines', async ({ page }) => {
      await goto(page);
      await open(page);
      await searchOf(page).fill('e');
      await fromOutside(page, 'Set value');
      await expect(sheetOf(page).getByRole('option', { selected: true })).toHaveText('Alpine Freight');
      await expect(searchOf(page)).toHaveValue('e');
      await fromOutside(page, 'Unknown value');
      await expect(sheetOf(page).getByRole('option', { selected: true })).toHaveCount(0);
      await expect(fieldOf(page)).toHaveValue('retired carrier');
      expect(await takeLog(page)).toEqual(['focus']);
    });

    test('the options: the list follows, and the active one stays as long as it is there @engines', async ({ page }) => {
      await goto(page, 'chosen:-1');
      await open(page);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      const active = () => searchOf(page).getAttribute('aria-activedescendant');
      const second = await active();
      await fromOutside(page, 'Drop first option');
      await expect(sheetOf(page).getByRole('option')).toHaveCount(15);
      expect(await active()).toBe(second);
      await fromOutside(page, 'Drop first option');
      expect(await active()).toBeNull();
      await page.keyboard.press('Enter');
      expect(await takeLog(page)).toEqual(['focus']);
    });

    for (const state of ['Lock', 'Disable']) {
      test(`${state}: it closes, and does not come back with "Unblock" @engines`, async ({ page }) => {
        await goto(page);
        await open(page);
        await fromOutside(page, state);
        await expect(sheetOf(page)).toHaveCount(0);
        if (state === 'Lock') await expect(fieldOf(page)).toBeFocused();
        await fieldOf(page).click({ force: true });
        await page.keyboard.press('p');
        await frames(page);
        await expect(sheetOf(page)).toHaveCount(0);
        await fromOutside(page, 'Unblock');
        await expect(sheetOf(page)).toHaveCount(0);
        await open(page);
      });
    }

    test('the field is gone: the sheet goes with it, and the page is free @engines', async ({ page }) => {
      await goto(page);
      await open(page);
      await fromOutside(page, 'Remove');
      await expect(sheetOf(page)).toHaveCount(0);
      await page.getByRole('textbox', { name: 'Tracking number' }).click();
      await expect(page.getByRole('textbox', { name: 'Tracking number' })).toBeFocused();
    });

    for (const [size, percent, focus] of [
      [PHONE, 100, 'search'],
      [{ width: 320, height: 568 }, 200, 'search'],
      [{ width: 320, height: 568 }, 200, 'close'],
      [{ width: 667, height: 375 }, 200, 'search'],
      [{ width: 667, height: 375 }, 200, 'close'],
    ] as const) {
      test(`"Clear" comes with a value: whole, and the last option can be read; ${size.width}x${size.height}, text at ${percent}%, focus on the ${focus} @engines`, async ({ page }) => {
        await page.setViewportSize(size);
        await goto(page, 'chosen:-1;clearOnEmpty:!true');
        await textSize(page, percent);
        await open(page);
        if (focus === 'close') await sheetOf(page).getByRole('button', { name: 'Close: Carrier' }).focus();
        await frames(page);
        await fromOutside(page, 'Set value');
        await frames(page);
        await expectWhole(page, clearOf(page));
        await listOf(page).evaluate((el) => el.scrollTo(0, el.scrollHeight));
        await frames(page);
        await expectWhole(page, rowOf(page, 'Swift Parcel'));
        await expectWhole(page, clearOf(page));
      });
    }
  });

  test.describe('with the on-screen keyboard', () => {
    for (const size of [{ width: 320, height: 568 }, PHONE, { width: 412, height: 830 }]) {
      test(`${size.width}x${size.height}: the sheet and its search stay, the chosen option is in view again, and "Clear" yields @engines`, async ({ page }) => {
        await page.setViewportSize(size);
        const setKeyboard = await stubKeyboard(page);
        await goto(page, 'clearOnEmpty:!true');
        await open(page);
        const [sheet, search] = [await rect(sheetOf(page)), await rect(searchOf(page))];
        const keyboard = Math.round(size.height * 0.45);
        await setKeyboard(keyboard);
        await frames(page);
        await frames(page);
        expectNear((await rect(sheetOf(page))).top, sheet.top, 'top');
        expectNear((await rect(sheetOf(page))).bottom, size.height - keyboard, 'bottom');
        expectNear((await rect(searchOf(page))).top, search.top, 'search');
        await expect(clearOf(page)).toBeHidden();
        await expectWhole(page, rowOf(page, 'Meridian Haulage'), size.height - keyboard);
        await setKeyboard(0);
        await expect(clearOf(page)).toBeVisible();
        expectNear((await rect(sheetOf(page))).bottom, size.height, 'bottom');
      });
    }

    test('one that is still up at the close does not move the page @engines', async ({ page }) => {
      const setKeyboard = await stubKeyboard(page);
      await goto(page, 'above:420');
      await page.evaluate(() => window.scrollTo(0, 60));
      await open(page);
      const before = await scrollY(page);
      await setKeyboard(300);
      await page.keyboard.press('Escape');
      await closed(page);
      for (const keyboard of [300, 150, 0]) {
        await setKeyboard(keyboard);
        await frames(page);
        expectNear(await scrollY(page), before, 'scroll');
      }
    });

    test('one that is still up at the close does not move what the page keeps above a keyboard @engines', async ({ page }) => {
      const setKeyboard = await stubKeyboard(page);
      await goto(page);
      // As the toasts and the shell of an application do.
      await page.addStyleTag({ content: '[aria-label="Demo"] { position: fixed; bottom: var(--rop-keyboard-inset, 0px); }' });
      const bar = page.getByRole('group', { name: 'Demo', includeHidden: true });
      // Its top moves with the log in it, which takes another line.
      const before = (await rect(bar)).bottom;
      await open(page);
      await setKeyboard(300);
      await page.keyboard.press('Escape');
      await closed(page);
      for (const keyboard of [300, 150, 0]) {
        await setKeyboard(keyboard);
        await frames(page);
        expectNear((await rect(bar)).bottom, before, `keyboard of ${keyboard}px`);
      }
    });

    for (const fromBottom of [40, 50, 60]) {
      test(`the first press opens it, ${fromBottom}px from the bottom @engines`, async ({ page }) => {
        await stubKeyboard(page);
        await goto(page, 'above:600');
        const { top, height } = await rect(fieldOf(page));
        await page.evaluate((by) => window.scrollBy({ top: by, behavior: 'instant' }), top + height / 2 - (PHONE.height - fromBottom));
        await page.mouse.move(180, PHONE.height - fromBottom);
        await page.mouse.down();
        await frames(page);
        await page.mouse.up();
        await opened(page);
      });
    }

    test('a phone on its side, text at 200%: the option the arrows are on is in view @engines', async ({ page }) => {
      await page.setViewportSize({ width: 667, height: 375 });
      const setKeyboard = await stubKeyboard(page);
      await goto(page);
      await textSize(page, 200);
      await open(page);
      await setKeyboard(206);
      await frames(page);
      await frames(page);
      for (const key of ['ArrowDown', 'ArrowDown', 'Home', 'ArrowDown', 'End', 'ArrowUp']) {
        await page.keyboard.press(key);
        await frames(page);
        const id = (await searchOf(page).getAttribute('aria-activedescendant'))!;
        await expectWhole(page, page.locator(`[id="${id}"]`), 169);
      }
    });
  });

  for (const around of ['dialog', 'sheet']) {
    test(`inside a ${around}: above it, and only the sheet of the options closes @engines`, async ({ page }) => {
      await goto(page, `inside:${around};chosen:-1`);
      await page.getByRole('button', { name: 'Edit delivery' }).click();
      const outer = page.getByRole('dialog', { name: 'Edit delivery', includeHidden: true });
      await expect(outer).toBeVisible();
      await settleMotion(page);
      await open(page);
      // The first field of the form had the focus.
      expect(await takeLog(page)).toEqual(['form blur', 'focus']);
      await expectWhole(page, rowOf(page, 'Alpine Freight'));
      await page.keyboard.press('Escape');
      await closed(page);
      await expect(outer).toHaveAttribute('data-state', 'open');
      await open(page);
      await page.mouse.click(180, 10);
      await closed(page);
      await expect(outer).toHaveAttribute('data-state', 'open');
      expect(await takeLog(page)).toEqual([]);
      await open(page);
      await rowOf(page, 'Polar Line').click();
      await closed(page);
      await expect(outer).toHaveAttribute('data-state', 'open');
      expect(await takeLog(page)).toEqual(['value polar line']);
      // The page under the two is still locked.
      expect(await page.evaluate(() => getComputedStyle(document.body).pointerEvents)).toBe('none');
      await page.keyboard.press('Escape');
      await expect(outer).toHaveCount(0);
    });
  }

  test('in an Object Page with unsaved changes the save bar does not move, and a search is no change @engines', async ({ page }) => {
    await gotoStory(page, 'showcase-record-editing--customer-record-page-manual', 'loadDelayMs:0;saveDelayMs:0;recordId:cus-1');
    const bar = page.getByRole('region', { name: 'Save actions', includeHidden: true });
    const manager = page.locator('input[role="combobox"]');
    await manager.click();
    await opened(page);
    await expect(sheetOf(page)).toHaveAccessibleName('Account manager');
    await page.keyboard.type('a');
    await page.keyboard.press('Escape');
    await expect(sheetOf(page)).toHaveCount(0);
    await expect(bar).toBeHidden();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Another name');
    await expect(bar).toBeVisible();
    await manager.scrollIntoViewIfNeeded();
    await settleMotion(page);
    const before = [await rect(bar), await rect(manager)];
    await manager.click();
    await opened(page);
    expect(await rect(bar)).toEqual(before[0]);
    await sheetOf(page).getByRole('option', { selected: false }).first().click();
    await expect(sheetOf(page)).toHaveCount(0);
    await expect(manager).toBeFocused();
    expect([await rect(bar), await rect(manager)]).toEqual(before);
  });

  test.describe('large text, and the other direction', () => {
    for (const [size, percent] of [
      [{ width: 320, height: 568 }, 150],
      [{ width: 320, height: 568 }, 200],
      [{ width: 412, height: 915 }, 200],
      [{ width: 667, height: 375 }, 200],
    ] as const) {
      test(`${size.width}x${size.height}, text at ${percent}%: long labels wrap and nothing is cut at the side @engines`, async ({ page }) => {
        await page.setViewportSize(size);
        await goto(page, 'data:long;chosen:1;clearOnEmpty:!true;label:Carrier for the replacement parts of this order');
        await textSize(page, percent);
        await open(page);
        const sheet = sheetOf(page);
        expect(await sheet.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
        for (const row of await sheet.getByRole('option').all()) {
          const cut = await row.evaluate((el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            const [text, box] = [range.getBoundingClientRect(), el.getBoundingClientRect()];
            return Math.max(box.left - text.left, text.right - box.right, box.top - text.top, text.bottom - box.bottom);
          });
          expect(cut).toBeLessThanOrEqual(0.5);
        }
        await expectWhole(page, clearOf(page));
        await expectWhole(page, searchOf(page));
      });
    }

    test('right to left: the close button and the check are at the left @engines', async ({ page }) => {
      await goto(page);
      await page.evaluate(() => document.documentElement.setAttribute('dir', 'rtl'));
      await open(page);
      const close = await rect(sheetOf(page).getByRole('button', { name: 'Close: Carrier' }));
      expect(close.right).toBeLessThan(PHONE.width / 4);
      expect((await rect(rowOf(page, 'Meridian Haulage').locator('svg'))).right).toBeLessThan(PHONE.width / 4);
      expect(await sheetOf(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    });
  });

  test('with forced colours the chosen option and the one the arrows are on are told apart', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await goto(page);
    await open(page);
    await expect(rowOf(page, 'Meridian Haulage').locator('svg')).toBeVisible();
    await expect(rowOf(page, 'Polar Line').locator('svg')).toBeHidden();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    const line = (name: string) => rowOf(page, name).evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(await line('Northway Couriers')).toBe('solid');
    expect(await line('Meridian Haulage')).not.toBe('solid');
  });
});

// Two taps in a row on the field: the sheet has come under the second one.
test.describe('the focus back on the field', () => {
  test.use({ viewport: { width: 412, height: 740 } });

  // On an iPhone Safari centres a text field that takes the focus, also one in view. The engines here do not: what is
  // checked is how the focus is given.
  test('in view it takes it with no scroll @engines', async ({ page }) => {
    await page.addInitScript(() => {
      const calls: unknown[] = [];
      const real = HTMLElement.prototype.focus;
      HTMLElement.prototype.focus = function (this: HTMLElement, options?: FocusOptions) {
        if (this.dataset.testid === 'carrier') calls.push(options ?? null);
        real.call(this, options);
      };
      Object.assign(window, { focusCalls: calls });
    });
    await goto(page);
    for (const way of ['a choice', 'Escape']) {
      await open(page);
      await page.evaluate(() => void ((window as unknown as { focusCalls: unknown[] }).focusCalls.length = 0));
      if (way === 'Escape') await page.keyboard.press('Escape');
      else await rowOf(page, 'Polar Line').click();
      await closed(page);
      expect(await page.evaluate(() => (window as unknown as { focusCalls: unknown[] }).focusCalls), way).toEqual([{ preventScroll: true }]);
    }
  });

  test('out of view, in a phone turned with the sheet open, it comes into view @engines', async ({ page }) => {
    await goto(page, 'above:420');
    await open(page);
    await page.setViewportSize({ width: 740, height: 412 });
    await frames(page);
    await expect(sheetOf(page)).toBeVisible();
    expect((await rect(fieldOf(page))).top, 'out of view').toBeGreaterThan(412);
    await page.keyboard.press('Escape');
    await closed(page);
    await frames(page);
    const { top, bottom } = await rect(fieldOf(page));
    expect(top).toBeGreaterThanOrEqual(0);
    // Its text: WebKit brings the line of the caret into view, and here leaves 10px of the field below the edge.
    expect((top + bottom) / 2 + 8).toBeLessThanOrEqual(412);
  });
});

test.describe('a double tap on the field', () => {
  test.use({ viewport: PHONE, hasTouch: true });
  const X = 120;
  const Y = 330;

  async function start(page: Page, args?: string) {
    const at = await stubTime(page);
    await goto(page, args ?? 'above:300');
    await placeField(page, Y);
    return at;
  }
  const untouched = async (page: Page) => {
    await opened(page);
    await expect(searchOf(page)).toBeFocused();
    await expect(fieldOf(page)).toHaveValue('Meridian Haulage');
    expect(await takeLog(page)).toEqual(['focus']);
  };

  for (const ms of [40, 150, 300]) {
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      test(`the second tap after ${ms} ms chooses nothing, motion: ${reducedMotion} @engines`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion });
        const at = await start(page);
        await at(0);
        await page.touchscreen.tap(X, Y);
        await at(ms);
        await expect.poll(() => rowAt(page, X, Y)).not.toBeNull();
        await page.touchscreen.tap(X, Y);
        await untouched(page);
      });
    }
  }

  test('nor do a third tap and a double click of a mouse; the next opening is the same, and a later tap chooses @engines', async ({ page }) => {
    const at = await start(page);
    for (const press of [() => page.touchscreen.tap(X, Y), () => page.mouse.click(X, Y)]) {
      await at(0);
      await press();
      for (const ms of [300, 600]) {
        await at(ms);
        await expect.poll(() => rowAt(page, X, Y)).not.toBeNull();
        await press();
      }
      await untouched(page);
      await page.keyboard.press('Escape');
      await closed(page);
      await fieldOf(page).blur();
      await takeLog(page);
    }
    await at(0);
    await page.touchscreen.tap(X, Y);
    await opened(page);
    await at(500);
    const row = (await rowAt(page, X, Y))!;
    await page.touchscreen.tap(X, Y);
    await closed(page);
    await expect(fieldOf(page)).toHaveValue(row);
  });

  test('on the page above, the close button or "Clear" that came under it: the sheet stays, with its value @engines', async ({ page }) => {
    const at = await start(page, 'above:600;clearOnEmpty:!true');
    // Room to have the field at any height of the screen.
    await page.addStyleTag({ content: '#storybook-root { padding-bottom: 100vh; }' });
    await open(page);
    const places: [number, number][] = [[180, 20]];
    for (const button of [sheetOf(page).getByRole('button', { name: 'Close: Carrier' }), clearOf(page)]) {
      const { left, right, top, bottom } = await rect(button);
      places.push([(left + right) / 2, (top + bottom) / 2]);
    }
    await page.keyboard.press('Escape');
    await closed(page);
    for (const [x, y] of places) {
      await placeField(page, y);
      await at(0);
      await page.touchscreen.tap(x, y);
      await opened(page);
      await at(300);
      await page.touchscreen.tap(x, y);
      await frames(page);
      await expect(sheetOf(page)).toHaveAttribute('data-state', 'open');
      await expect(searchOf(page)).toBeFocused();
      await expect(fieldOf(page)).toHaveValue('Meridian Haulage');
      await page.keyboard.press('Escape');
      await closed(page);
    }
    expect(await takeLog(page)).toEqual(['focus']);
  });

  test('opened from the label it is the same @engines', async ({ page }) => {
    const at = await start(page);
    const label = page.locator('label', { hasText: 'Carrier' });
    await placeField(page, Y, label);
    const { left } = await rect(label);
    await at(0);
    await page.touchscreen.tap(left + 20, Y);
    await at(200);
    await expect.poll(() => rowAt(page, left + 20, Y)).not.toBeNull();
    await page.touchscreen.tap(left + 20, Y);
    await untouched(page);
  });

  test('a quick tap on a row that is elsewhere chooses it; after a key, a tap anywhere does @engines', async ({ page }) => {
    const at = await start(page);
    await at(0);
    await page.touchscreen.tap(X, Y);
    await opened(page);
    await at(40);
    const far = (await rowAt(page, X, Y + 100))!;
    await page.touchscreen.tap(X, Y + 100);
    await closed(page);
    await expect(fieldOf(page)).toHaveValue(far);
    // The tap on the field that gives it the focus is not what opens this time.
    await at(1000);
    await page.keyboard.press('ArrowDown');
    await opened(page);
    await at(1040);
    const under = (await rowAt(page, X, Y))!;
    await page.touchscreen.tap(X, Y);
    await closed(page);
    await expect(fieldOf(page)).toHaveValue(under);
  });

  test('on a record page the record is not modified @engines', async ({ page }) => {
    const at = await stubTime(page);
    await gotoStory(page, 'showcase-record-editing--customer-record-page-manual', 'loadDelayMs:0;saveDelayMs:0;recordId:cus-1');
    const manager = page.locator('input[role="combobox"]');
    await manager.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await settleMotion(page);
    const value = await manager.inputValue();
    const { left, top, height } = await rect(manager);
    await at(0);
    await page.touchscreen.tap(left + 80, top + height / 2);
    await at(200);
    await expect.poll(() => rowAt(page, left + 80, top + height / 2)).not.toBeNull();
    await page.touchscreen.tap(left + 80, top + height / 2);
    await opened(page);
    await expect(manager).toHaveValue(value);
    await page.keyboard.press('Escape');
    await expect(sheetOf(page)).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Save actions', includeHidden: true })).toBeHidden();
  });
});

test.describe('the field after the sheet, with a keyboard of its own', () => {
  test.use({ viewport: { width: 412, height: 830 } });
  const KEYBOARD = 200;
  const turned = { width: 830, height: 412 };

  /** The list next to the field is open, and the keyboard comes over the field. */
  async function expectClear(page: Page, field: Locator, setKeyboard: (px: number) => Promise<unknown>, height: number, isMoved = true) {
    await field.evaluate((el, bottom) => {
      let scroller: Element = el;
      while (scroller.parentElement && !(/auto|scroll/.test(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight)) scroller = scroller.parentElement;
      scroller.scrollBy({ top: el.getBoundingClientRect().bottom - bottom, behavior: 'instant' });
    }, height - 80);
    await frames(page);
    await field.click();
    await expect(sheetOf(page)).toHaveCount(0);
    await setKeyboard(KEYBOARD);
    await frames(page);
    await frames(page);
    await expect(field).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--rop-keyboard-inset'))).toBe(`${KEYBOARD}px`);
    if (isMoved) expect((await rect(field)).bottom).toBeLessThanOrEqual(height - KEYBOARD + 1);
  }

  for (const when of ['after the choice', 'with the sheet open', 'never, another presentation']) {
    test(`the phone turned ${when}: the field stays above it @engines`, async ({ page }) => {
      const setKeyboard = await stubKeyboard(page);
      await goto(page, 'above:420');
      await open(page);
      await setKeyboard(350);
      await frames(page);
      if (when === 'with the sheet open') {
        await page.setViewportSize(turned);
        await setKeyboard(0);
      }
      await rowOf(page, 'Polar Line').click();
      await closed(page);
      await setKeyboard(0);
      if (when === 'after the choice') await page.setViewportSize(turned);
      if (when.startsWith('never')) {
        await page.evaluate(() => {
          const channel = (window as unknown as { __STORYBOOK_ADDONS_CHANNEL__: { emit: (name: string, payload: object) => void } }).__STORYBOOK_ADDONS_CHANNEL__;
          channel.emit('updateStoryArgs', { storyId: 'internal-comboboxsheetfixture--manual', updatedArgs: { presentation: 'popover' } });
        });
        await expect(fieldOf(page)).not.toHaveAttribute('inputmode');
      }
      await setKeyboard(0);
      expect(await takeLog(page)).toEqual(['focus', 'value polar line']);
      await expectClear(page, fieldOf(page), setKeyboard, when.startsWith('never') ? 830 : turned.height);
      expect(await takeLog(page)).toEqual([]);
    });
  }

  test('another field of the form, after the sheet @engines', async ({ page }) => {
    const setKeyboard = await stubKeyboard(page);
    await goto(page, 'above:420');
    await open(page);
    await setKeyboard(350);
    await rowOf(page, 'Polar Line').click();
    await closed(page);
    await setKeyboard(0);
    await expectClear(page, page.getByRole('textbox', { name: 'Tracking number' }), setKeyboard, 830);
    expect(await takeLog(page)).toEqual(['focus', 'value polar line', 'blur', 'form blur']);
  });

  test('in an Object Page with the save bar @engines', async ({ page, browserName }) => {
    const setKeyboard = await stubKeyboard(page);
    await gotoStory(page, 'showcase-record-editing--customer-record-page-manual', 'loadDelayMs:0;saveDelayMs:0;recordId:cus-1');
    const manager = page.locator('input[role="combobox"]');
    await manager.click();
    await opened(page);
    await setKeyboard(350);
    await frames(page);
    await sheetOf(page).getByRole('option', { selected: false }).first().click();
    await expect(sheetOf(page)).toHaveCount(0);
    await setKeyboard(0);
    await expect(page.getByRole('region', { name: 'Save actions' })).toBeVisible();
    await page.setViewportSize(turned);
    await setKeyboard(0);
    await settleMotion(page);
    // Firefox does not scroll a field in a page as low as this one, whether the sheet was opened before or not.
    await expectClear(page, manager, setKeyboard, turned.height, browserName !== 'firefox');
  });
});

test.describe('with a finger @touch', () => {
  test.use({ viewport: PHONE, hasTouch: true });

  // The finger comes down on one thing, and another is there when it goes up: the browser gives the click to that one.
  for (const [what, args, before, place, change] of [
    ['a row that comes with the options', 'data:few;chosen:0', null, 'Danube Shipping', (page: Page) => fromOutside(page, 'All options')],
    ['a row that comes with an emptied search', 'chosen:0', 'pol', 'Danube Shipping', (page: Page) => searchOf(page).fill('')],
    ['"Clear", on nothing before', 'data:few;chosen:-1;clearOnEmpty:!true', null, 'Clear', (page: Page) => fromOutside(page, 'Set value')],
    ['"Clear", over a row', 'chosen:-1;clearOnEmpty:!true', null, 'Clear', (page: Page) => fromOutside(page, 'Set value')],
  ] as const) {
    test(`what was not pressed does nothing: ${what}`, async ({ page }) => {
      const target = () => (place === 'Clear' ? clearOf(page) : rowOf(page, place));
      // Where it will be.
      await goto(page, args);
      await fieldOf(page).focus();
      await page.keyboard.press('ArrowDown');
      await opened(page);
      await change(page);
      await frames(page);
      const { left, top, height } = await rect(target());
      await goto(page, args);
      await fieldOf(page).focus();
      await page.keyboard.press('ArrowDown');
      await opened(page);
      if (before) await searchOf(page).fill(before);
      await frames(page);
      const point = { x: left + 40, y: top + height / 2 };
      const isThere = () => target().evaluateAll((els, { x, y }) => els.some((el) => el.contains(document.elementFromPoint(x, y))), point);
      expect(await isThere()).toBe(false);
      await takeLog(page);
      const finger = await page.context().newCDPSession(page);
      const clicks = await page.evaluateHandle(() => {
        const seen: string[] = [];
        window.addEventListener('click', (event) => event.detail > 0 && seen.push((event.target as Element).textContent!), true);
        return seen;
      });
      await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await frames(page);
      await change(page);
      await frames(page);
      expect(await isThere()).toBe(true);
      const value = await fieldOf(page).inputValue();
      await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      // The click came, and for that one.
      await expect.poll(() => clicks.jsonValue()).toEqual([place]);
      await frames(page);
      await expect(sheetOf(page)).toHaveAttribute('data-state', 'open');
      await expect(fieldOf(page)).toHaveValue(value);
      expect(await takeLog(page)).toEqual([]);
      // The next tap is another one.
      await target().tap();
      await closed(page);
    });
  }

  test('a tap opens, another chooses, and a tap on the page above closes', async ({ page }) => {
    await goto(page);
    await fieldOf(page).tap();
    await opened(page);
    await expect(searchOf(page)).toBeFocused();
    await rowOf(page, 'Marina Express').tap();
    await closed(page);
    await expect(fieldOf(page)).toHaveValue('Marina Express');
    await fieldOf(page).tap();
    await opened(page);
    await page.touchscreen.tap(180, 10);
    await closed(page);
    expect(await takeLog(page)).toEqual(['focus', 'value marina express']);
  });

  test('a press on the footer, just above "Clear": the click that the browser gives to the row that is cut there chooses nothing', async ({ page }) => {
    await goto(page, 'clearOnEmpty:!true');
    await fieldOf(page).tap();
    await opened(page);
    await takeLog(page);
    // Safari on a phone: the press is on the footer, the click on what is nearest.
    await rowOf(page, 'Polar Line').evaluate((row) => {
      const footer = [...row.closest('[role="dialog"]')!.querySelectorAll('button')].find((button) => button.textContent === 'Clear')!.parentElement!;
      const init = { bubbles: true, cancelable: true, isPrimary: true, pointerId: 9, pointerType: 'touch' };
      footer.dispatchEvent(new PointerEvent('pointerdown', init));
      footer.dispatchEvent(new PointerEvent('pointerup', init));
      row.dispatchEvent(new PointerEvent('click', { ...init, detail: 1 }));
    });
    await frames(page);
    await expect(sheetOf(page)).toHaveAttribute('data-state', 'open');
    await expect(fieldOf(page)).toHaveValue('Meridian Haulage');
    expect(await takeLog(page)).toEqual([]);
  });

  test('a phone on its side does not make the text of some rows larger', async ({ page }) => {
    await page.setViewportSize({ width: 667, height: 375 });
    await goto(page);
    await fieldOf(page).tap();
    await opened(page);
    // Chromium reads the standard property, Safari on a phone only the prefixed one.
    expect(await rowOf(page, 'Meridian Haulage').evaluate((el) => getComputedStyle(el).getPropertyValue('text-size-adjust'))).toBe('100%');
  });

  test('a tap on "Clear", and one on the edge of it that the browser gives to it, clear', async ({ page }) => {
    await goto(page, 'clearOnEmpty:!true');
    await fieldOf(page).tap();
    await opened(page);
    // Safari on a phone: the press is on the footer, the click on the button that is nearest.
    await clearOf(page).evaluate((button) => {
      const beside = button.parentElement!;
      const init = { bubbles: true, cancelable: true, isPrimary: true, pointerId: 9, pointerType: 'touch' };
      beside.dispatchEvent(new PointerEvent('pointerdown', init));
      beside.dispatchEvent(new PointerEvent('pointerup', init));
      button.dispatchEvent(new PointerEvent('click', { ...init, detail: 1 }));
    });
    await closed(page);
    await expect(fieldOf(page)).toHaveValue('');
  });
});
