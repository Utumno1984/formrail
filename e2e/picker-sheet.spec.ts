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

const fieldOf = (page: Page) => page.locator('[data-form]');
const panelOf = (page: Page) => page.locator('[role="dialog"][data-presentation="sheet"]');
const searchOf = (page: Page) => page.getByRole('searchbox', { name: 'Search' });
/** The part of the panel that scrolls. */
const listOf = (page: Page) => panelOf(page).getByRole('listbox').locator('..');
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
      panel.querySelector<HTMLElement>('[data-rop-default-close]')!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const leaving = panel.isConnected && panel.dataset.state === 'closed';
      field.click();
      return [leaving, document.querySelector('[role="dialog"]') === panel, document.activeElement?.getAttribute('aria-label')];
    });
    expect(focused).toEqual([true, true, 'Search']);
  });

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
        await page.mouse.move(200, 400);
        await page.mouse.wheel(0, 400);
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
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
        expectNear(panelBefore.top, 8);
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

test.describe('size', () => {
  test.use({ viewport: PHONE });

  test('with a search the height is the same with many rows, a few and none', async ({ page }) => {
    for (const rows of [200, 3, 0]) {
      await goto(page, `rows:${rows}`);
      const box = await rect(await openPicker(page));
      expectNear(box.top, 8);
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
    await goto(page, 'longTitle:!true');
    await page.addStyleTag({ content: 'html { font-size: 200%; }' });
    const panel = await openPicker(page);
    const close = panel.getByRole('button', { name: /^Close:/ });
    const [title, button, search] = [await rect(panel.getByRole('heading')), await rect(close), await rect(searchOf(page))];
    expect(title.height).toBeGreaterThan(100);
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
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        expect(await scrollY(page)).toBe(120);
      }
      await expect(panel).toBeVisible();
      expect(await listOf(page).evaluate((el) => el.scrollTop)).toBe(end);
    });
  }
});
