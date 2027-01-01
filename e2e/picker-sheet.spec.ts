// The phone surface of the picking controls (#802, part 1), through its internal fixture: a stand-in field that opens
// `PickerSheet` as a Combobox, a Select, a MultiSelect and a DatePicker will.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { settleMotion } from './helpers/a11y';
import { waitForOutsidePressArmed } from './helpers/overlay';
import { gotoStory } from './helpers/story';

const PHONES = [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 412, height: 830 },
];
const PHONE = PHONES[2]!;
const LONG_TITLE = 'Delivery address for the replacement parts of this order';

/** What shows of the page above a panel with a search: more on a phone held upright, from 360px. */
const gapAbove = (width: number) => (width >= 360 && width < 560 ? 40 : 8);

const fieldOf = (page: Page) => page.locator('[data-form]');
const panelOf = (page: Page) => page.locator('[role="dialog"][data-presentation="sheet"]');
const searchOf = (page: Page) => page.getByRole('searchbox', { name: 'Search' });
/** The part of the panel that scrolls. */
const listOf = (page: Page) => panelOf(page).getByRole('listbox').locator('..');
const largeText = (page: Page) => page.addStyleTag({ content: 'html { font-size: 200%; }' });
const frames = (page: Page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

const goto = (page: Page, args?: string) => gotoStory(page, 'internal-pickersheetfixture--manual', args);

async function openPicker(page: Page) {
  await fieldOf(page).click();
  await expect(panelOf(page)).toBeVisible();
  await settleMotion(page);
  return panelOf(page);
}

async function rect(locator: Locator) {
  return locator.evaluate((el) => {
    const { top, bottom, left, right, height } = el.getBoundingClientRect();
    return { top, bottom, left, right, height };
  });
}

function expectNear(actual: number, expected: number) {
  expect(Math.abs(actual - expected), `${actual} instead of ${expected}`).toBeLessThanOrEqual(1);
}

/** A stand-in for the keyboard: it shrinks the visual viewport and, on iOS, moves it down the page (`offsetTop`). */
async function stubKeyboard(page: Page) {
  await page.addInitScript(() => {
    const target = new EventTarget();
    let keyboard = 0;
    let offset = 0;
    const vv = Object.defineProperties(target, {
      offsetTop: { get: () => offset },
      offsetLeft: { value: 0 },
      pageTop: { value: 0 },
      pageLeft: { value: 0 },
      scale: { value: 1 },
      height: { get: () => window.innerHeight - keyboard },
      width: { get: () => window.innerWidth },
    });
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    (window as unknown as { __setKeyboard: (px: number, top: number) => void }).__setKeyboard = (px, top) => {
      keyboard = px;
      offset = top;
      target.dispatchEvent(new Event('resize'));
      target.dispatchEvent(new Event('scroll'));
    };
  });
  return (px: number, top = 0) =>
    page.evaluate(([a, b]) => (window as unknown as { __setKeyboard: (px: number, top: number) => void }).__setKeyboard(a!, b!), [px, top]);
}

/** What can be seen and pressed now: the search and Done whole (1px of tolerance), and how many whole rows between them. */
async function inView(page: Page, visibleBottom: number) {
  return panelOf(page).evaluate((panel, visible) => {
    const { top, bottom } = panel.getBoundingClientRect();
    const end = Math.min(bottom, visible);
    const whole = (el: Element, from = top, to = end) => {
      const box = el.getBoundingClientRect();
      const hit = document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2);
      return box.top >= from - 1 && box.bottom <= to + 1 && el.contains(hit);
    };
    const search = panel.querySelector('input[type="search"]')!;
    const done = [...panel.querySelectorAll('button')].find((button) => button.textContent === 'Done')!;
    const [from, to] = [search.getBoundingClientRect().bottom, Math.min(end, done.getBoundingClientRect().top)];
    return {
      search: whole(search),
      // Not under the search, which stays in place while the panel scrolls.
      done: whole(done, Math.max(top, from)),
      rows: [...panel.querySelectorAll('[role="option"]')].filter((row) => whole(row, from, to)).length,
      title: panel.querySelector('h2')!.getBoundingClientRect().top >= top,
    };
  }, visibleBottom);
}

/** The element with the focus, and whether all of it is in view: in the panel, above the keyboard, not under the search. */
async function focused(page: Page, visibleBottom: number) {
  return panelOf(page).evaluate((panel, visible) => {
    const el = document.activeElement!;
    const search = panel.querySelector('input[type="search"]')!;
    const box = el.getBoundingClientRect();
    const { top, bottom } = panel.getBoundingClientRect();
    const hits = [box.top + 3, (box.top + box.bottom) / 2, box.bottom - 3].every((y) =>
      el.contains(document.elementFromPoint((box.left + box.right) / 2, y)),
    );
    const name =
      el === search
        ? 'search'
        : el.matches('[data-rop-picker-close]')
          ? 'close'
          : el.textContent === 'Done'
            ? 'done'
            : el.getAttribute('role') === 'option'
              ? 'row'
              : el.querySelector('[role="listbox"]') && el !== panel
                ? 'list'
                : el.tagName;
    return { name, inView: panel.contains(el) && hits && box.top >= top - 1 && box.bottom <= Math.min(bottom, visible) + 1 };
  }, visibleBottom);
}

/** From a script: these fields are partly out of the screen, and `Field` scrolls the page between press and release. */
async function openFromScript(page: Page) {
  await fieldOf(page).evaluate((field: HTMLElement) => {
    field.focus();
    field.click();
  });
  await expect(panelOf(page)).toBeVisible();
  await settleMotion(page);
  return panelOf(page);
}

test.describe('popover or sheet', () => {
  for (const [width, presentation, expected] of [
    [767, 'auto', 'sheet'],
    [768, 'auto', 'popover'],
    [375, 'popover', 'popover'],
    [1280, 'sheet', 'sheet'],
  ] as const) {
    test(`${presentation} at ${width}px: ${expected}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await goto(page, `presentation:${presentation}`);
      await expect(fieldOf(page)).toHaveAttribute('data-form', expected);
      await fieldOf(page).click();
      await expect(page.locator('[data-presentation]')).toHaveAttribute('data-presentation', expected);
      await expect(page.locator('[data-presentation]')).toHaveCount(1);
    });
  }

  test('a phone turned while the sheet is open keeps it, with its nodes, until the close; the next opening decides again @engines', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await goto(page);
    const panel = await openPicker(page);
    const search = await searchOf(page).elementHandle();
    await page.keyboard.type('City 1');
    await page.setViewportSize({ width: PHONE.height, height: PHONE.width });
    await expect.poll(async () => (await rect(panel)).bottom).toBe(PHONE.width);
    expect((await rect(panel)).top).toBeGreaterThanOrEqual(0);
    expect(await searchOf(page).evaluate((el, before) => el === before, search)).toBe(true);
    await expect(searchOf(page)).toBeFocused();
    await expect(searchOf(page)).toHaveValue('City 1');
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(fieldOf(page)).toBeFocused();
    await fieldOf(page).click();
    await expect(page.locator('[data-presentation]')).toHaveAttribute('data-presentation', 'popover');
  });
});

test.describe('focus', () => {
  test.use({ viewport: PHONE });

  for (const strict of [false, true]) {
    test(`the search has the focus before the click handler returns, at each opening${strict ? ', under StrictMode' : ''} @engines`, async ({ page }) => {
      await goto(page, `strict:!${strict}`);
      for (let opening = 0; opening < 2; opening += 1) {
        // From a script: after a real click, the test would read the focus too late to tell the two apart.
        const focused = await fieldOf(page).evaluate((field: HTMLElement) => {
          field.focus();
          field.click();
          return document.activeElement?.getAttribute('aria-label');
        });
        expect(focused).toBe('Search');
        await settleMotion(page);
        await expect(searchOf(page)).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(panelOf(page)).toHaveCount(0);
        await expect(fieldOf(page)).toBeFocused();
      }
    });
  }

  test('a character typed on the field opens the sheet and lands in the search @engines', async ({ page }) => {
    await goto(page);
    await fieldOf(page).focus();
    await page.keyboard.press('c');
    await page.keyboard.type('ity 7');
    await expect(searchOf(page)).toHaveValue('city 7');
    await expect(fieldOf(page)).toHaveValue('');
  });

  test('opened again while it is leaving, the search has the focus before the click handler returns', async ({ page }) => {
    await goto(page);
    await openPicker(page);
    const focused = await fieldOf(page).evaluate(async (field: HTMLElement) => {
      const panel = document.querySelector<HTMLElement>('[role="dialog"]')!;
      panel.querySelector<HTMLElement>('[data-rop-picker-close]')!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const leaving = panel.isConnected && panel.dataset.state === 'closed';
      field.click();
      return [leaving, document.querySelector('[role="dialog"]') === panel, document.activeElement?.getAttribute('aria-label')];
    });
    expect(focused).toEqual([true, true, 'Search']);
  });

  test('opened from the label of the field, the focus goes to the field at the close @engines', async ({ page }) => {
    await goto(page);
    for (let opening = 0; opening < 2; opening += 1) {
      await page.locator('label', { hasText: 'City' }).click();
      await expect(searchOf(page)).toBeFocused();
      await settleMotion(page);
      await page.keyboard.press('Escape');
      await expect(panelOf(page)).toHaveCount(0);
      await expect(fieldOf(page)).toBeFocused();
      // The next opening starts from a page where nothing has the focus.
      await fieldOf(page).evaluate((field: HTMLElement) => field.blur());
    }
  });

  // What takes the focus as the label is pressed is the box around the field. WebKit sends the click before the focus.
  for (const around of ['a Dialog', 'a Sheet', 'a page that can take the focus'] as const) {
    test(`opened from the label of a field in ${around}, the focus goes to the field at the close @engines`, async ({ page }) => {
      await goto(page, around === 'a Dialog' ? 'inside:dialog;footer:!true' : around === 'a Sheet' ? 'inside:sheet;footer:!true' : 'footer:!true');
      if (around === 'a page that can take the focus') await page.locator('#storybook-root').evaluate((root) => root.setAttribute('tabindex', '-1'));
      else {
        await page.getByRole('button', { name: 'Edit order' }).click();
        await expect(page.getByRole('dialog', { name: 'Order' })).toBeVisible();
        await settleMotion(page);
      }
      for (const close of [
        () => page.keyboard.press('Escape'),
        () => page.getByRole('button', { name: 'Close: City' }).click(),
        () => page.getByRole('button', { name: 'Done' }).click(),
      ]) {
        await page.locator('label', { hasText: 'City' }).click();
        await expect(searchOf(page)).toBeFocused();
        await settleMotion(page);
        await close();
        await expect(panelOf(page)).toHaveCount(0);
        await expect(fieldOf(page)).toBeFocused();
        expect(await scrollY(page)).toBe(0);
      }
    });
  }

  test('opened from code, the search has the focus too', async ({ page }) => {
    await goto(page);
    await page.getByRole('button', { name: 'Open from code' }).click();
    await expect(searchOf(page)).toBeFocused();
  });

  for (const [way, close] of [
    ['the close button', (page: Page) => page.getByRole('button', { name: 'Close: City' }).click()],
    ['Escape', (page: Page) => page.keyboard.press('Escape')],
    ['the backdrop', (page: Page) => page.mouse.click(200, 4)],
    ['a choice', (page: Page) => page.getByRole('option', { name: 'City 3', exact: true }).click()],
  ] as const) {
    test(`closed with ${way}, the focus is back on the field and the page has not scrolled @engines`, async ({ page }) => {
      await goto(page);
      await page.evaluate(() => window.scrollTo(0, 120));
      const panel = await openPicker(page);
      const before = await scrollY(page);
      await waitForOutsidePressArmed(page, panel);
      await close(page);
      await expect(panel).toHaveCount(0);
      await expect(fieldOf(page)).toBeFocused();
      expectNear(await scrollY(page), before);
      expect(before).toBe(120);
      if (way === 'a choice') await expect(fieldOf(page)).toHaveValue('City 3');
    });
  }

  test('at the close the search gives the focus to the panel at once, while the sheet is still there @engines', async ({ page }) => {
    await goto(page);
    await openPicker(page);
    await searchOf(page).evaluate((search) => {
      search.addEventListener('focusout', (event) => {
        const next = (event as FocusEvent).relatedTarget as HTMLElement | null;
        (window as unknown as { __next: unknown }).__next = [next?.getAttribute('role') ?? 'nothing', search.isConnected];
      });
    });
    await page.keyboard.press('Escape');
    await expect(panelOf(page)).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __next: unknown }).__next)).toEqual(['dialog', true]);
  });

  for (const inside of ['dialog', 'sheet'] as const) {
    for (const [way, close] of [
      ['Escape', (page: Page) => page.keyboard.press('Escape')],
      ['the backdrop', (page: Page) => page.mouse.click(200, 4)],
    ] as const) {
      test(`inside a ${inside}: above it, and ${way} closes only the picker`, async ({ page }) => {
        await goto(page, `inside:${inside}`);
        await page.getByRole('button', { name: 'Edit order' }).click();
        const outer = page.getByRole('dialog', { name: 'Order' });
        await expect(outer).toBeVisible();
        const panel = await openPicker(page);
        await expect(searchOf(page)).toBeFocused();
        const box = await rect(panel);
        expect(await panel.evaluate((el, y) => el.contains(document.elementFromPoint(200, y)), box.top + 20)).toBe(true);
        expect(await panel.evaluate((el, y) => el.contains(document.elementFromPoint(200, y)), box.bottom - 20)).toBe(true);
        await waitForOutsidePressArmed(page, panel);
        await close(page);
        await expect(panel).toHaveCount(0);
        await expect(outer).toBeVisible();
        await expect(fieldOf(page)).toBeFocused();
        // Near the top, where nothing of the outer one can take the wheel: only the lock keeps the page still.
        await page.mouse.move(200, 20);
        await page.mouse.wheel(0, 400);
        await frames(page);
        expect(await scrollY(page)).toBe(0);
        await page.keyboard.press('Escape');
        await expect(outer).toHaveCount(0);
      });
    }
  }
});

test.describe('on-screen keyboard', () => {
  for (const viewport of PHONES) {
    for (const offset of [0, 60]) {
      test(`${viewport.width}x${viewport.height}, visual viewport ${offset}px down: only the list gets shorter @engines`, async ({ page }) => {
        await page.setViewportSize(viewport);
        const setKeyboard = await stubKeyboard(page);
        await goto(page, 'footer:!true');
        const panel = await openPicker(page);
        const [panelBefore, searchBefore] = [await rect(panel), await rect(searchOf(page))];
        expectNear(panelBefore.top, gapAbove(viewport.width));
        expectNear(panelBefore.bottom, viewport.height);
        const keyboard = Math.round(viewport.height * 0.45);
        await setKeyboard(keyboard, offset);
        const visibleBottom = offset + viewport.height - keyboard;
        await expect.poll(async () => Math.round((await rect(panel)).bottom)).toBe(visibleBottom);
        // From the top of what is visible, neither moves.
        expectNear((await rect(panel)).top - offset, panelBefore.top);
        const search = await rect(searchOf(page));
        expectNear(search.top - offset, searchBefore.top);
        const row = await rect(page.getByRole('option').first());
        expect(row.top).toBeGreaterThanOrEqual(search.bottom);
        const done = await rect(page.getByRole('button', { name: 'Done' }));
        expect(row.bottom).toBeLessThanOrEqual(done.top);
        expect(done.bottom).toBeLessThanOrEqual(visibleBottom);
        await setKeyboard(0);
        await expect.poll(async () => Math.round((await rect(panel)).height)).toBe(Math.round(panelBefore.height));
        expectNear((await rect(panel)).top, panelBefore.top);
      });
    }
  }
});

// A long title, large text, a phone on its side with its keyboard up: the title gives its room, then the panel scrolls.
test.describe('when the parts do not fit', () => {
  for (const [width, height, percent, keyboard, title] of [
    [320, 568, 200, 0, LONG_TITLE],
    [375, 667, 200, 0, LONG_TITLE],
    [667, 375, 200, 0, LONG_TITLE],
    [320, 568, 200, 256, 'City'],
    [375, 667, 200, 300, LONG_TITLE],
    [667, 375, 100, 169, 'City'],
    [667, 375, 100, 206, 'City'],
    [667, 375, 100, 206, LONG_TITLE],
    // So low that the title has no room: the panel scrolls.
    [320, 240, 200, 0, LONG_TITLE],
  ] as const) {
    test(`${width}x${height}, text at ${percent}%, keyboard of ${keyboard}px, ${title.length > 4 ? 'long' : 'short'} title: search, a row and Done in view, the title ${height === 240 ? 'a scroll away' : 'too'} @engines`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const setKeyboard = await stubKeyboard(page);
      await goto(page, `footer:!true;title:${title}`);
      if (percent === 200) await largeText(page);
      const panel = await openFromScript(page);
      const page0 = await scrollY(page);
      await setKeyboard(keyboard);
      const bottom = height - keyboard;
      await expect.poll(async () => Math.round((await rect(panel)).bottom)).toBe(bottom);
      await expect(searchOf(page)).toBeFocused();
      const now = () => inView(page, bottom);
      await expect.poll(now).toMatchObject({ search: true, done: true, title: height !== 240 });
      expect((await now()).rows).toBeGreaterThanOrEqual(1);
      // From the list, which has nothing above: the panel takes the scroll, the page does not.
      const list = await rect(listOf(page));
      await page.mouse.move(width / 2, list.top + 20);
      // More than one turn: Firefox scrolls by a page at most.
      const wheelUntil = (by: number, seen: Partial<Awaited<ReturnType<typeof now>>>) =>
        expect
          .poll(async () => {
            await page.mouse.wheel(0, by);
            await frames(page);
            return now();
          })
          .toMatchObject(seen);
      await wheelUntil(-2000, { title: true });
      expect(await scrollY(page)).toBe(page0);
      await panel.getByRole('heading').hover();
      await wheelUntil(2000, { search: true, done: true });
      expect(await scrollY(page)).toBe(page0);
      expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    });
  }

  test('text at 200% on a phone on its side with the keyboard up: the search stays, a row and Done are a scroll away @engines', async ({ page }) => {
    await page.setViewportSize({ width: 667, height: 375 });
    const setKeyboard = await stubKeyboard(page);
    await goto(page, `footer:!true;title:${LONG_TITLE}`);
    await largeText(page);
    const panel = await openFromScript(page);
    await setKeyboard(206);
    const now = () => inView(page, 375 - 206);
    await expect.poll(now).toMatchObject({ search: true });
    const reached = { row: false, done: false };
    // A few pixels at a time, as a finger does.
    for (let step = 0; step < 16; step += 1) {
      const seen = await now();
      expect(seen.search).toBe(true);
      reached.row ||= seen.rows > 0;
      reached.done ||= seen.done;
      await panel.evaluate((el) => el.scrollBy({ top: -8, behavior: 'instant' }));
    }
    expect(reached).toEqual({ row: true, done: true });
  });

  for (const [width, height, percent, keyboard, title, args] of [
    [667, 375, 100, 206, 'City', ''],
    [667, 375, 100, 206, LONG_TITLE, ''],
    [320, 256, 100, 0, LONG_TITLE, ''],
    [320, 568, 200, 0, LONG_TITLE, ''],
    [320, 568, 200, 0, LONG_TITLE, ';inside:dialog'],
    [320, 568, 200, 0, LONG_TITLE, ';strict:!true'],
  ] as const) {
    test(`${width}x${height}, text at ${percent}%, keyboard of ${keyboard}px, ${title.length > 4 ? 'long' : 'short'} title${args}: Tab goes round the panel, both ways, and what has the focus is in view @engines`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      const setKeyboard = await stubKeyboard(page);
      await goto(page, `footer:!true;title:${title}${args}`);
      if (percent === 200) await largeText(page);
      if (args === ';strict:!true') await page.evaluate(() => (document.documentElement.dir = 'rtl'));
      if (args === ';inside:dialog') await page.getByRole('button', { name: 'Edit order' }).click();
      const panel = await openFromScript(page);
      await setKeyboard(keyboard);
      const bottom = height - keyboard;
      await expect.poll(async () => Math.round((await rect(panel)).bottom)).toBe(bottom);
      const page0 = await scrollY(page);
      const now = () => focused(page, bottom);
      await expect.poll(now).toEqual({ name: 'search', inView: true });
      const forward = ['list', 'done', 'close', 'search'];
      // One step back and one forward, then the whole round each way: each crosses the ends of the focus trap.
      for (const [key, names] of [
        ['Shift+Tab', ['close']],
        ['Tab', ['search', ...forward]],
        ['Shift+Tab', ['close', 'done', 'list', 'search', 'close']],
      ] as const) {
        for (const name of names) {
          await page.keyboard.press(key);
          await expect.poll(now, `${key} to ${name}`).toEqual({ name, inView: true });
        }
      }
      expect(await scrollY(page)).toBe(page0);
    });
  }

  test('the keyboard goes away with the focus on the close button: it stays in view @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    const setKeyboard = await stubKeyboard(page);
    await goto(page, `footer:!true;title:${LONG_TITLE}`);
    await largeText(page);
    const panel = await openFromScript(page);
    await setKeyboard(300);
    await expect.poll(async () => Math.round((await rect(panel)).bottom)).toBe(367);
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('Tab');
    await expect.poll(() => focused(page, 367)).toEqual({ name: 'close', inView: true });
    await setKeyboard(0);
    await expect.poll(async () => Math.round((await rect(panel)).bottom)).toBe(667);
    await frames(page);
    expect(await focused(page, 667)).toEqual({ name: 'close', inView: true });
  });

  test('a keyboard that comes and goes a step at a time, and a rotation: what has the focus stays in view @engines', async ({ page }) => {
    await page.addInitScript(() => {
      // The message of a ResizeObserver that loops is an error of the window, not of the console.
      const errors: string[] = ((window as unknown as { __errors: string[] }).__errors = []);
      window.addEventListener('error', (event) => errors.push(event.message));
    });
    const setKeyboard = await stubKeyboard(page);
    await page.setViewportSize({ width: 375, height: 667 });
    await goto(page, `footer:!true;title:${LONG_TITLE}`);
    await largeText(page);
    const panel = await openFromScript(page);
    // A row far enough down to be out of the list once it gets shorter.
    await page.getByRole('option').evaluateAll((rows) => rows.forEach((row) => row.setAttribute('tabindex', '-1')));
    for (const name of ['search', 'done', 'close', 'row'] as const) {
      const target = {
        search: searchOf(page),
        done: page.getByRole('button', { name: 'Done' }),
        close: panel.getByRole('button', { name: /^Close:/ }),
        row: page.getByRole('option').nth(3),
      }[name];
      // From code, with no scroll of its own.
      await target.evaluate((el: HTMLElement) => el.focus({ preventScroll: true }));
      expect(await focused(page, 667)).toEqual({ name, inView: true });
      for (const keyboard of [1, 60, 140, 220, 300, 301, 220, 100, 0]) {
        await setKeyboard(keyboard);
        await frames(page);
        expect(await focused(page, 667 - keyboard), `${name}, keyboard of ${keyboard}px`).toEqual({ name, inView: true });
      }
      for (const [width, height] of [
        [667, 375],
        [375, 667],
      ] as const) {
        await page.setViewportSize({ width, height });
        // The stand-in does not follow the window by itself.
        await setKeyboard(0);
        await expect.poll(async () => Math.round((await rect(panel)).bottom)).toBe(height);
        await frames(page);
        expect(await focused(page, height), `${name}, ${width}x${height}`).toEqual({ name, inView: true });
      }
    }
    expect(await scrollY(page)).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __errors: string[] }).__errors)).toEqual([]);
  });

  test('scrolled up to the title, a press on a row that is partly in view chooses it @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await goto(page, `footer:!true;title:${LONG_TITLE}`);
    await largeText(page);
    const panel = await openFromScript(page);
    // The list starts 60px above the bottom of the screen: its first row is there, most of the list is not.
    await panel.evaluate((el) => {
      const list = el.querySelector('[role="listbox"]')!.parentElement!;
      el.scrollTop -= el.getBoundingClientRect().bottom - 60 - list.getBoundingClientRect().top;
    });
    await frames(page);
    const row = await rect(page.getByRole('option').first());
    expect(row.top).toBeLessThan(655);
    await page.mouse.move(187, row.top + 8);
    await page.mouse.down();
    await frames(page);
    expect((await rect(page.getByRole('option').first())).top).toBe(row.top);
    await page.mouse.up();
    await expect(panel).toHaveCount(0);
    await expect(fieldOf(page)).toHaveValue('City 1');
  });

  test('a drag that starts on the list goes on to the panel, never to the page @touch', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 240 });
    await goto(page, `footer:!true;title:${LONG_TITLE}`);
    await largeText(page);
    await openFromScript(page);
    const page0 = await scrollY(page);
    const cdp = await page.context().newCDPSession(page);
    const drag = async (from: number, by: number) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 160, y: from }] });
      for (let step = 1; step <= 6; step += 1) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 160, y: from + (by * step) / 6 }] });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await frames(page);
    };
    const title = page.getByRole('dialog').getByRole('heading');
    const [before, list] = [(await rect(title)).top, await rect(listOf(page))];
    await drag(list.top + 20, 80);
    expect((await rect(title)).top).toBeGreaterThan(before + 60);
    for (let i = 0; i < 6 && !(await inView(page, 240)).title; i += 1) await drag(120, 110);
    expect((await inView(page, 240)).title).toBe(true);
    // Past the start, and past the end.
    await drag(120, 110);
    for (let i = 0; i < 6; i += 1) await drag(140, -130);
    await expect.poll(() => inView(page, 240)).toMatchObject({ search: true, done: true });
    expect(await scrollY(page)).toBe(page0);
  });

  test('with room for everything the panel has nothing to scroll, and a short list is not stretched', async ({ page }) => {
    for (const args of ['footer:!true', 'footer:!true;search:!false', 'search:!false;rows:1', 'search:!false;rows:0']) {
      await page.setViewportSize(PHONE);
      await goto(page, args);
      const panel = await openPicker(page);
      expect(await panel.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
      if (args.includes('rows')) {
        const content = panel.locator('[role="option"], p');
        // 16px below the last row; the text of an empty list has 32px of its own.
        expectNear((await rect(panel)).bottom - (await rect(content.first())).bottom, args.includes('rows:0') ? 48 : 16);
      }
    }
  });
});

test.describe('size', () => {
  test.use({ viewport: PHONE });

  test('with a search the height is the same with many rows, a few and none', async ({ page }) => {
    for (const rows of [200, 3, 0]) {
      await goto(page, `rows:${rows}`);
      const box = await rect(await openPicker(page));
      expectNear(box.top, gapAbove(PHONE.width));
      expectNear(box.bottom, PHONE.height);
    }
    await expect(panelOf(page)).toContainText('No results');
  });

  test('without a search the height is the one of the content, up to 85%', async ({ page }) => {
    await goto(page, 'search:!false;rows:3');
    const few = await rect(await openPicker(page));
    expect(few.height).toBeLessThan(PHONE.height / 2);
    expectNear(few.bottom, PHONE.height);
    expect(await listOf(page).evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
    await goto(page, 'search:!false;rows:200');
    expectNear((await rect(await openPicker(page))).height, PHONE.height * 0.85);
  });

  for (const reset of [false, true]) {
    for (const [args, top] of [
      ['footer:!true', 47 + 8],
      ['footer:!false', 47 + 8],
      ['search:!false', PHONE.height * 0.15],
    ] as const) {
      test(`the safe areas stay free, ${reset ? 'with' : 'without'} a border-box reset in the page: ${args}`, async ({ page }) => {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, bottom: 34 } });
        await goto(page, args);
        if (reset) await page.addStyleTag({ content: '*, *::before, *::after { box-sizing: border-box; }' });
        const box = await rect(await openPicker(page));
        expectNear(box.top, top);
        expectNear(box.bottom, PHONE.height);
        await listOf(page).evaluate((el) => el.scrollTo(0, el.scrollHeight));
        const last = args === 'footer:!true' ? page.getByRole('button', { name: 'Done' }) : page.getByRole('option').last();
        expect((await rect(last)).bottom).toBeLessThanOrEqual(PHONE.height - 34);
        await expect(last).toBeInViewport({ ratio: 1 });
      });
    }
  }

  test('text at 200% and a long title at 320px: the title wraps beside the close button, nothing scrolls sideways', async ({ page }) => {
    await page.setViewportSize(PHONES[0]!);
    await goto(page, `footer:!true;title:${LONG_TITLE}`);
    await largeText(page);
    const panel = await openPicker(page);
    const seen = await inView(page, 568);
    expect(seen).toMatchObject({ search: true, done: true });
    expect(seen.rows).toBeGreaterThanOrEqual(1);
    // The rest is about the start of the title.
    await panel.evaluate((el) => el.scrollTo({ top: 0, behavior: 'instant' }));
    const close = panel.getByRole('button', { name: /^Close:/ });
    const [title, button, search] = [await rect(panel.getByRole('heading')), await rect(close), await rect(searchOf(page))];
    // Two lines of 45px at most, 32px of text.
    expectNear(title.height, 90);
    expect(title.right).toBeLessThanOrEqual(button.left);
    expect(search.top).toBeGreaterThanOrEqual(Math.max(title.bottom, button.bottom));
    expect(button.right).toBeLessThanOrEqual(320);
    expect(await close.evaluate((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(left + width / 2, top + height / 2));
    })).toBe(true);
    for (const part of [panel, listOf(page)]) expect(await part.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  });

  test('with reduced motion nothing is animated', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await goto(page);
    await fieldOf(page).click();
    expect(await panelOf(page).evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    await page.keyboard.press('Escape');
    await expect(panelOf(page)).toHaveCount(0);
    await expect(fieldOf(page)).toBeFocused();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await fieldOf(page).click();
    expect(await panelOf(page).evaluate((el) => getComputedStyle(el).animationName)).not.toBe('none');
  });
});

test.describe('the page behind does not scroll', () => {
  test.use({ viewport: PHONE });

  for (const rows of [200, 3]) {
    test(`wheel and drag on the backdrop and at the end of the list, ${rows} rows @touch`, async ({ page }) => {
      await goto(page, `rows:${rows}`);
      await page.evaluate(() => window.scrollTo(0, 120));
      const panel = await openPicker(page);
      await listOf(page).evaluate((el) => el.scrollTo(0, el.scrollHeight));
      const end = await listOf(page).evaluate((el) => el.scrollTop);
      const cdp = await page.context().newCDPSession(page);
      // 4px down the screen is the backdrop, above the panel.
      for (const y of [4, 500]) {
        await page.mouse.move(200, y);
        await page.mouse.wheel(0, 300);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y }] });
        for (let step = 1; step <= 6; step += 1) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y: y === 4 ? y + step * 40 : y - step * 40 }] });
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await frames(page);
        expect(await scrollY(page)).toBe(120);
      }
      await expect(panel).toBeVisible();
      expect(await listOf(page).evaluate((el) => el.scrollTop)).toBe(end);
    });
  }
});
