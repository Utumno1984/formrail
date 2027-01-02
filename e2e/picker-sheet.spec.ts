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
    const done = [...panel.querySelectorAll('button')].find((button) => button.textContent!.startsWith('Done'))!;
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

test.describe('a field that opens no keyboard, near the bottom of the screen', () => {
  test.use({ viewport: { width: 375, height: 667 } });

  /** The middle of the field at `fromBottom` from the bottom of the screen; its help is out of it. */
  const place = async (page: Page, fromBottom: number) => {
    await page.addStyleTag({ content: '#storybook-root { padding-top: 600px !important; }' });
    const { top, height } = await rect(fieldOf(page));
    await page.evaluate((by) => window.scrollBy({ top: by, behavior: 'instant' }), top + height / 2 - (667 - fromBottom));
    return scrollY(page);
  };

  for (const fromBottom of [40, 50, 60]) {
    test(`${fromBottom}px from the bottom, the first press opens the sheet and the page stays, also with a keyboard that is still up at the close @engines`, async ({ page }) => {
      const setKeyboard = await stubKeyboard(page);
      await goto(page);
      const before = await place(page, fromBottom);
      await page.mouse.move(187, 667 - fromBottom);
      await page.mouse.down();
      await frames(page);
      expect(await scrollY(page)).toBe(before);
      await page.mouse.up();
      await expect(panelOf(page)).toBeVisible();
      await settleMotion(page);
      await setKeyboard(300);
      await page.keyboard.press('Escape');
      await expect(panelOf(page)).toHaveCount(0);
      await expect(fieldOf(page)).toBeFocused();
      for (const keyboard of [300, 150, 0]) {
        await setKeyboard(keyboard);
        await frames(page);
        expectNear(await scrollY(page), before);
        expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--rop-keyboard-inset'))).toBe(`${keyboard}px`);
      }
    });
  }

  test('a phone turned with the focus on it takes it into view; a keyboard after that does not move it @engines', async ({ page }) => {
    const setKeyboard = await stubKeyboard(page);
    await goto(page);
    await place(page, 50);
    await fieldOf(page).evaluate((field: HTMLElement) => field.focus({ preventScroll: true }));
    const before = await scrollY(page);
    await setKeyboard(200);
    await frames(page);
    expect(await scrollY(page)).toBe(before);
    await page.setViewportSize({ width: 667, height: 375 });
    // The stand-in does not follow the window by itself.
    await setKeyboard(0);
    await expect.poll(async () => (await rect(fieldOf(page))).bottom).toBeLessThanOrEqual(375);
    expect((await rect(fieldOf(page))).top).toBeGreaterThanOrEqual(0);
    await frames(page);
    const turned = await scrollY(page);
    await setKeyboard(200);
    await frames(page);
    expect(await scrollY(page)).toBe(turned);
  });

  test('one that brings a keyboard is still taken into view @engines', async ({ page }) => {
    const setKeyboard = await stubKeyboard(page);
    await goto(page);
    await fieldOf(page).evaluate((field) => field.removeAttribute('inputmode'));
    const before = await place(page, 50);
    await fieldOf(page).evaluate((field: HTMLElement) => field.focus({ preventScroll: true }));
    await expect.poll(() => scrollY(page)).toBeGreaterThan(before);
    await setKeyboard(300);
    await expect.poll(async () => (await rect(page.getByText('Opens the list of the cities'))).bottom).toBeLessThanOrEqual(367);
  });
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

// The row pressed must be the one chosen, whatever the keyboard does to the panel in the meantime.
test.describe('a press that is on while the keyboard comes', () => {
  test.use({ viewport: PHONE });
  const CITIES = ['Milan', 'Modena', 'Monaco', 'Montpellier', 'Munich', 'Madrid', 'Malaga'];
  const optionOf = (page: Page, index: number) => page.getByRole('option').nth(index);
  const topOf = async (page: Page, index: number) => (await rect(optionOf(page, index))).top;
  const middleOf = async (page: Page, index: number) => {
    const { top, height } = await rect(optionOf(page, index));
    return top + height / 2;
  };
  /** How far the row is from the middle of the list. */
  const fromMiddle = async (page: Page, index: number) => {
    const list = await rect(listOf(page));
    return Math.abs((await middleOf(page, index)) - (list.top + list.bottom) / 2);
  };
  const start = async (page: Page, args: string) => {
    const setKeyboard = await stubKeyboard(page);
    await goto(page, `data:cities;${args}`);
    await openPicker(page);
    return setKeyboard;
  };
  const touch = async (page: Page) => {
    const cdp = await page.context().newCDPSession(page);
    return (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: [number, number][]) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  };

  for (const multiple of [false, true]) {
    for (const title of ['City', LONG_TITLE]) {
      for (const steps of [[300], [60, 140, 220, 300]]) {
        const name = `${multiple ? 'more values' : 'one value'}, ${title === 'City' ? 'short' : 'long'} title, keyboard in ${steps.length} step${steps.length > 1 ? 's' : ''}`;
        const args = `multiple:!${multiple};title:${title};chosen[0]:5`;
        const expectChosen = async (page: Page, index: number) => {
          await expect(fieldOf(page)).toHaveValue(multiple ? `Madrid, ${CITIES[index]}` : CITIES[index]!);
          await expect(panelOf(page)).toHaveCount(multiple ? 1 : 0);
        };

        test(`${name}: a finger chooses the row it is on, and nothing moves under it @touch`, async ({ page }) => {
          for (const index of [0, 2, 4]) {
            const setKeyboard = await start(page, args);
            const send = await touch(page);
            const top = await topOf(page, index);
            await send('touchStart', [100, await middleOf(page, index)]);
            for (const keyboard of steps) {
              await setKeyboard(keyboard);
              await frames(page);
              expect(await topOf(page, index), `keyboard of ${keyboard}px`).toBe(top);
            }
            await send('touchEnd');
            await expectChosen(page, index);
          }
        });

        test(`${name}: a mouse does too @engines`, async ({ page }) => {
          const setKeyboard = await start(page, args);
          const top = await topOf(page, 2);
          await page.mouse.move(100, await middleOf(page, 2));
          await page.mouse.down();
          for (const keyboard of steps) {
            await setKeyboard(keyboard);
            await frames(page);
            expect(await topOf(page, 2), `keyboard of ${keyboard}px`).toBe(top);
          }
          await page.mouse.up();
          await expectChosen(page, 2);
          // The list stays at the row just chosen: the first one of the values is not brought to the middle.
          if (multiple && title === 'City') {
            await frames(page);
            expect(await topOf(page, 2)).toBe(top);
          }
        });
      }
    }
  }

  test('released out of the panel, with no choice: the chosen row then goes to the middle, and a long title takes one line @engines', async ({ page }) => {
    const setKeyboard = await start(page, `title:${LONG_TITLE};chosen[0]:5`);
    await page.mouse.move(100, await middleOf(page, 2));
    await page.mouse.down();
    await setKeyboard(300);
    await frames(page);
    await expect(panelOf(page)).not.toHaveAttribute('data-keyboard');
    expect(await fromMiddle(page, 5)).toBeGreaterThan(20);
    await page.mouse.move(100, 10);
    await page.mouse.up();
    await expect.poll(() => fromMiddle(page, 5)).toBeLessThanOrEqual(1);
    await expect(panelOf(page)).toHaveAttribute('data-keyboard');
    await expect(fieldOf(page)).toHaveValue('Madrid');
  });

  test('a finger that goes on to scroll has the list where it takes it @touch', async ({ page }) => {
    const setKeyboard = await start(page, 'chosen[0]:5');
    const send = await touch(page);
    const y = await middleOf(page, 2);
    await send('touchStart', [100, y]);
    await setKeyboard(300);
    await frames(page);
    for (let step = 1; step <= 6; step += 1) await send('touchMove', [100, y - step * 5]);
    await send('touchEnd');
    await expect.poll(() => listOf(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await frames(page);
    // No more than the finger did; the middle would be much farther.
    expect(await listOf(page).evaluate((el) => el.scrollTop)).toBeLessThanOrEqual(30);
    await expect(fieldOf(page)).toHaveValue('Madrid');
  });

  for (const name of ['Clear', 'Done']) {
    test(`a finger held on a row, which the footer covers as the keyboard comes, does not press "${name}" @touch`, async ({ page }) => {
      const setKeyboard = await start(page, 'multiple:!true;chosen[0]:5');
      const send = await touch(page);
      const button = panelOf(page).getByRole('button', { name: new RegExp(`^${name}`) });
      const centre = async () => {
        const { top, bottom, left, right } = await rect(button);
        return [(left + right) / 2, (top + bottom) / 2] as [number, number];
      };
      const under = ([x, y]: [number, number], selector: string) =>
        page.evaluate(([left, top, what]) => document.elementFromPoint(left, top)?.closest(what)?.textContent ?? '', [x, y, selector] as const);
      // Where the button will be: there is a row there without the keyboard.
      await setKeyboard(300);
      await expect(panelOf(page)).toHaveAttribute('data-keyboard');
      const point = await centre();
      await setKeyboard(0);
      await expect(panelOf(page)).not.toHaveAttribute('data-keyboard');
      await frames(page);
      expect(await under(point, '[role="option"]')).not.toBe('');
      // The browser gives the click to the button: without that there would be nothing to stop.
      await page.evaluate(() => {
        const clicks: string[] = [];
        Object.assign(window, { clicks });
        window.addEventListener('click', (event) => clicks.push((event.target as Element).closest('button')?.textContent ?? ''), true);
      });
      const clicks = () => page.evaluate(() => (window as unknown as { clicks: string[] }).clicks);
      await send('touchStart', point);
      await setKeyboard(300);
      await frames(page);
      expect(await under(point, 'button')).toContain(name);
      await send('touchEnd');
      await expect.poll(clicks).toEqual([expect.stringContaining(name)]);
      await frames(page);
      await expect(panelOf(page)).toHaveAttribute('data-state', 'open');
      await expect(fieldOf(page)).toHaveValue('Madrid');
      // A press of the button itself is one.
      await expect(panelOf(page)).toHaveAttribute('data-keyboard');
      await frames(page);
      const again = await centre();
      await send('touchStart', again);
      await send('touchEnd');
      if (name === 'Clear') await expect(fieldOf(page)).toHaveValue('');
      else await expect(panelOf(page)).toHaveCount(0);
    });
  }

  test('with two fingers down, the one that is lifted first moves nothing under the other @touch', async ({ page }) => {
    const setKeyboard = await start(page, 'chosen[0]:5');
    const send = await touch(page);
    const [first, second] = [await middleOf(page, 1), await middleOf(page, 2)];
    const top = await topOf(page, 1);
    await send('touchStart', [100, first]);
    await send('touchStart', [100, first], [300, second]);
    await setKeyboard(300);
    await send('touchEnd', [100, first]);
    // Longer than the wait for a click: there is nothing else to wait for when nothing has to happen.
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 500)));
    expect(await topOf(page, 1)).toBe(top);
    await send('touchEnd');
    await expect.poll(() => fromMiddle(page, 5)).toBeLessThanOrEqual(1);
  });

  test('closed with the button still down, the next opening follows the keyboard @engines', async ({ page }) => {
    const setKeyboard = await start(page, 'chosen[0]:5');
    await page.mouse.move(100, await middleOf(page, 2));
    await page.mouse.down();
    await setKeyboard(300);
    await page.keyboard.press('Escape');
    await expect(panelOf(page)).toHaveCount(0);
    await setKeyboard(0);
    await fieldOf(page).evaluate((field: HTMLElement) => field.click());
    await settleMotion(page);
    await setKeyboard(300);
    await expect.poll(() => fromMiddle(page, 5)).toBeLessThanOrEqual(1);
    await page.mouse.up();
  });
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

  for (const name of ['search', 'done', 'close', 'row'] as const) {
    /** The panel with the focus on `name`, in view, and the errors of the window since the start. */
    const focusOn = async (page: Page) => {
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
      const target = {
        search: searchOf(page),
        done: page.getByRole('button', { name: 'Done' }),
        close: panel.getByRole('button', { name: /^Close:/ }),
        row: page.getByRole('option').nth(3),
      }[name];
      // From code, with no scroll of its own.
      await target.evaluate((el: HTMLElement) => el.focus({ preventScroll: true }));
      expect(await focused(page, 667)).toEqual({ name, inView: true });
      return { panel, setKeyboard };
    };
    const expectStill = async (page: Page) => {
      expect(await scrollY(page)).toBe(0);
      expect(await page.evaluate(() => (window as unknown as { __errors: string[] }).__errors)).toEqual([]);
    };

    test(`a keyboard that comes and goes a step at a time, with the focus on ${name}: it stays in view @engines`, async ({ page }) => {
      const { setKeyboard } = await focusOn(page);
      for (const keyboard of [1, 60, 140, 220, 300, 301, 220, 100, 0]) {
        await setKeyboard(keyboard);
        await frames(page);
        expect(await focused(page, 667 - keyboard), `keyboard of ${keyboard}px`).toEqual({ name, inView: true });
      }
      await expectStill(page);
    });

    test(`a phone turned and turned back, with the focus on ${name}: it stays in view @engines`, async ({ page }) => {
      const { panel, setKeyboard } = await focusOn(page);
      for (const [width, height] of [
        [667, 375],
        [375, 667],
      ] as const) {
        await page.setViewportSize({ width, height });
        // The stand-in does not follow the window by itself.
        await setKeyboard(0);
        await expect.poll(async () => Math.round((await rect(panel)).bottom)).toBe(height);
        await frames(page);
        expect(await focused(page, height), `${width}x${height}`).toEqual({ name, inView: true });
      }
      await expectStill(page);
    });
  }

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

  test('typing after a scroll up to the title brings the search back, whole @engines', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 240 });
    const setKeyboard = await stubKeyboard(page);
    await goto(page, `footer:!true;title:${LONG_TITLE}`);
    await largeText(page);
    const panel = await openFromScript(page);
    await setKeyboard(130);
    await expect.poll(async () => Math.round((await rect(panel)).bottom)).toBe(110);
    await expect.poll(() => inView(page, 110)).toMatchObject({ search: true });
    // The second character leaves fewer rows: what the browser keeps in place must not take the panel back up.
    for (const text of ['1', '11', '111']) {
      await panel.evaluate((el) => el.scrollTo({ top: 0, behavior: 'instant' }));
      await frames(page);
      expect((await inView(page, 110)).search).toBe(false);
      await page.keyboard.type('1');
      await expect(searchOf(page)).toHaveValue(text);
      await frames(page);
      expect((await inView(page, 110)).search, text).toBe(true);
      // At its end, with the rows that are left.
      expectNear(await panel.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop), 0);
    }
  });

  // The message of no results is not as tall as the rows: the panel has another end once they are back.
  for (const [width, height, percent, keyboard] of [
    [667, 375, 200, 206],
    [844, 390, 200, 210],
    [320, 568, 200, 300],
    [568, 320, 150, 160],
    [640, 360, 100, 220],
  ] as const) {
    test(`${width}x${height}, text at ${percent}%, keyboard of ${keyboard}px: the rows are back after no results, and Done is whole @engines`, async ({ page }) => {
      await page.addInitScript(() => {
        const errors: string[] = ((window as unknown as { __errors: string[] }).__errors = []);
        window.addEventListener('error', (event) => errors.push(event.message));
      });
      await page.setViewportSize({ width, height });
      const setKeyboard = await stubKeyboard(page);
      await goto(page, 'presentation:sheet;data:cities;multiple:!true;start:list');
      await page.addStyleTag({ content: `html { font-size: ${percent}%; }` });
      const panel = await openFromScript(page);
      await setKeyboard(keyboard);
      const bottom = height - keyboard;
      await expect.poll(async () => Math.round((await rect(panel)).bottom)).toBe(bottom);
      await searchOf(page).focus();
      for (const [way, back] of [
        ['Backspace', () => page.keyboard.press('Backspace')],
        ['the button in the search', () => page.getByRole('button', { name: 'Clear search' }).first().click()],
        ['the button under the message', () => page.getByRole('button', { name: 'Clear search' }).last().click()],
      ] as const) {
        await searchOf(page).fill('');
        await page.keyboard.type('mx');
        await expect(page.getByRole('option')).toHaveCount(0);
        await frames(page);
        await back();
        await expect(page.getByRole('option')).not.toHaveCount(0);
        await frames(page);
        await expect(searchOf(page)).toBeFocused();
        expect(await inView(page, bottom), way).toMatchObject({ search: true, done: true });
        expectNear(await panel.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop), 0);
      }
      expect(await page.evaluate(() => (window as unknown as { __errors: string[] }).__errors)).toEqual([]);
    });
  }

  // The tenth choice: "Done (10)" has no room beside "Clear", and the footer takes a second line.
  for (const [width, start, keyboard, clearLabel] of [
    [320, 'search', 256, 'Clear'],
    [320, 'search', 300, 'Clear'],
    [320, 'list', 256, 'Clear'],
    [320, 'list', 300, 'Clear'],
    [412, 'search', 300, 'Clear the list'],
    [412, 'list', 300, 'Clear the list'],
  ] as const) {
    test(`${width}x568, text at 200%, keyboard of ${keyboard}px, focus on the ${start}, “${clearLabel}”: the tenth choice leaves Done whole @engines`, async ({ page }) => {
      await page.setViewportSize({ width, height: 568 });
      const setKeyboard = await stubKeyboard(page);
      const chosen = Array.from({ length: 9 }, (_, i) => `chosen[${i}]:${i}`).join(';');
      await goto(page, `presentation:sheet;data:cities;multiple:!true;start:${start};clearLabel:${clearLabel};${chosen}`);
      await largeText(page);
      const panel = await openFromScript(page);
      await searchOf(page).focus();
      await setKeyboard(keyboard);
      const bottom = 568 - keyboard;
      await expect.poll(async () => Math.round((await rect(panel)).bottom)).toBe(bottom);
      const row = page.getByRole('option').nth(9);
      await listOf(page).evaluate((list) => {
        list.scrollTop += list.querySelectorAll('[role="option"]')[9]!.getBoundingClientRect().top - list.getBoundingClientRect().top - (parseFloat(list.style.paddingTop) || 0);
      });
      await frames(page);
      expect(await inView(page, bottom)).toMatchObject({ search: true, done: true });
      const footer = panel.getByRole('button', { name: 'Done (9)' }).locator('..');
      const [before, line] = [(await rect(row)).top, (await rect(footer)).height];
      if (start === 'list') {
        await page.mouse.move(width / 2, (await rect(searchOf(page))).bottom + 30);
        await page.mouse.down();
        await frames(page);
        expect((await rect(row)).top).toBe(before);
        await page.mouse.up();
        // The rows of a control to type in leave the focus where it is, and these do not: from a script.
      } else await row.evaluate((el: HTMLElement) => el.click());
      await expect(row).toHaveAttribute('aria-selected', 'true');
      await expect(panel.getByRole('button', { name: 'Done (10)' })).toBeVisible();
      await frames(page);
      expect((await rect(panel.getByRole('button', { name: 'Done (10)' }).locator('..'))).height).toBeGreaterThan(line + 40);
      await expect(start === 'list' ? page.getByRole('listbox') : searchOf(page)).toBeFocused();
      expect(await inView(page, bottom)).toMatchObject({ search: true, done: true });
      // Of the row just chosen, the letters of the name: their foot is 28px down a line of 40px.
      const name = await row.locator('[data-label]').evaluate((el) => {
        const { top, left, width } = el.getBoundingClientRect();
        return [2, 28].map((y) => el.closest('[role="option"]')!.contains(document.elementFromPoint(left + width / 2, top + y)));
      });
      expect(name).toEqual([true, true]);
    });
  }

  // Lower than one row with its second line: the name is what can be read, and Done is whole.
  for (const [chosen, extra] of [
    [0, ''],
    [8, ''],
    [8, ';groups:!true'],
    [0, ';search:!false'],
    [8, ';search:!false'],
  ] as const) {
    test(`667x375, text at 200%, keyboard of 206px, city ${chosen} chosen${extra}: its name and Done are in view @engines`, async ({ page }) => {
      await page.setViewportSize({ width: 667, height: 375 });
      const setKeyboard = await stubKeyboard(page);
      await goto(page, `presentation:sheet;data:cities;multiple:!true;start:${extra.includes('search') ? 'list' : 'search'};chosen[0]:${chosen}${extra}`);
      await largeText(page);
      const panel = await openFromScript(page);
      await setKeyboard(206);
      await expect.poll(async () => Math.round((await rect(panel)).bottom)).toBe(169);
      await frames(page);
      const seen = await panel.evaluate((el) => {
        const hit = (target: Element, y: number) => {
          const { left, width } = target.getBoundingClientRect();
          return target.contains(document.elementFromPoint(left + width / 2, y));
        };
        const row = el.querySelector('[aria-selected="true"]')!;
        const name = row.querySelector('[data-label]')!.getBoundingClientRect();
        const done = [...el.querySelectorAll('button')].find((button) => button.textContent === 'Done (1)')!;
        const box = done.getBoundingClientRect();
        // The letters stand in the middle of a 40px line, and their foot is 28px down.
        return { name: hit(row, name.top + 2) && hit(row, name.top + 28), done: hit(done, box.top + 1) && hit(done, box.bottom - 1) && box.bottom <= 169 };
      });
      expect(seen).toEqual({ name: true, done: true });
    });
  }

  test('the first row stays under the search while the panel scrolls up, until the list is whole @engines', async ({ page }) => {
    await page.setViewportSize({ width: 667, height: 375 });
    const setKeyboard = await stubKeyboard(page);
    await goto(page, 'data:cities;multiple:!true');
    await largeText(page);
    const panel = await openFromScript(page);
    await setKeyboard(206);
    await expect.poll(async () => Math.round((await rect(panel)).bottom)).toBe(169);
    await frames(page);
    const row = page.getByRole('option').first();
    const top = (await rect(row)).top;
    const hidden = await panel.evaluate((el) => el.scrollTop);
    expect(hidden).toBeGreaterThan(40);
    for (let up = 8; up < hidden; up += 8) {
      await panel.evaluate((el) => el.scrollBy({ top: -8, behavior: 'instant' }));
      await frames(page);
      expectNear((await rect(row)).top, top);
    }
    await panel.evaluate((el) => el.scrollTo({ top: 0, behavior: 'instant' }));
    await expect.poll(() => listOf(page).evaluate((el) => el.style.paddingTop)).toBe('');
    expectNear((await rect(row)).top, (await rect(listOf(page))).top);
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

// What the controls will draw in the panel, on a phone of 375x667.
test.describe('the look', () => {
  test.use({ viewport: { width: 375, height: 667 } });
  const CITIES = 'start:list;data:cities';
  const row = (page: Page, name: string) => page.getByRole('option', { name });

  test('a control to choose from: the list has the focus, and a character typed there goes to the search @engines', async ({ page }) => {
    await goto(page, CITIES);
    await openPicker(page);
    await expect(page.getByRole('listbox')).toBeFocused();
    await page.keyboard.press('m');
    await expect(searchOf(page)).toBeFocused();
    await page.keyboard.type('al');
    await expect(searchOf(page)).toHaveValue('mal');
    await expect(page.getByRole('option')).toHaveCount(2);
  });

  test('"Clear search", in the search and with no results: the text goes, the focus is in the search @engines', async ({ page }) => {
    await goto(page, CITIES);
    await openPicker(page);
    const clear = page.getByRole('button', { name: 'Clear search' });
    await expect(clear).toHaveCount(0);
    await page.keyboard.type('mal');
    const box = await rect(clear);
    expect([box.right - box.left, box.height]).toEqual([44, 44]);
    await clear.click();
    await expect(searchOf(page)).toHaveValue('');
    await expect(searchOf(page)).toBeFocused();
    await page.keyboard.type('zzz');
    await panelOf(page).getByText('Clear search').click();
    await expect(searchOf(page)).toHaveValue('');
    await expect(searchOf(page)).toBeFocused();
    await expect(page.getByRole('option')).toHaveCount(14);
  });

  test('"Clear" of a single value empties the field and closes; a keyboard takes it away @engines', async ({ page }) => {
    const setKeyboard = await stubKeyboard(page);
    await goto(page, `${CITIES};clearable:!true;chosen[0]:1`);
    await openPicker(page);
    const clear = page.getByRole('button', { name: 'Clear', exact: true });
    await setKeyboard(260);
    await expect(clear).toBeHidden();
    await setKeyboard(0);
    await expect(clear).toBeVisible();
    await clear.click();
    await expect(panelOf(page)).toHaveCount(0);
    await expect(fieldOf(page)).toHaveValue('');
    await expect(fieldOf(page)).toBeFocused();
  });

  test('"Clear" of more values empties them and stays, disabled; from the keyboard the focus goes to Done @engines', async ({ page }) => {
    await goto(page, `${CITIES};multiple:!true;chosen[0]:0;chosen[1]:1`);
    await openPicker(page);
    const clear = page.getByRole('button', { name: 'Clear', exact: true });
    await expect(page.getByRole('button', { name: 'Done (2)' })).toBeVisible();
    await clear.focus();
    await page.keyboard.press('Enter');
    await expect(clear).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeFocused();
    await expect(page.locator('[aria-selected="true"]')).toHaveCount(0);
    await expect(fieldOf(page)).toHaveValue('');
  });

  test('the row the keys are on is never under the title of its group @engines', async ({ page }) => {
    await goto(page, `${CITIES};groups:!true`);
    await openPicker(page);
    for (let i = 0; i < 13; i += 1) await page.keyboard.press('ArrowDown');
    for (let i = 0; i < 13; i += 1) {
      await page.keyboard.press('ArrowUp');
      const free = await page.locator('[data-rop-key-active]').evaluate((el) => {
        const box = el.getBoundingClientRect();
        return [box.top + 2, box.bottom - 2].every((y) => el.contains(document.elementFromPoint(100, y)));
      });
      expect(free, `${i + 1} up`).toBe(true);
    }
  });

  test('a chosen row out of view is in the middle at the opening @engines', async ({ page }) => {
    await goto(page, 'start:list;rows:200;chosen[0]:120');
    await openPicker(page);
    const [list, chosen] = [await rect(listOf(page)), await rect(row(page, 'City 121'))];
    expectNear((chosen.top + chosen.bottom) / 2, (list.top + list.bottom) / 2);
  });

  test('a keyboard takes the chosen row back to the middle, step by step, until the user scrolls or types @engines', async ({ page }) => {
    const setKeyboard = await stubKeyboard(page);
    for (const how of ['nothing', 'scroll', 'type'] as const) {
      await goto(page, 'data:cities;chosen[0]:5');
      await openPicker(page);
      const chosen = row(page, 'Madrid');
      const middle = async () => {
        await frames(page);
        const [list, box] = [await rect(listOf(page)), await rect(chosen)];
        return (box.top + box.bottom - list.top - list.bottom) / 2;
      };
      const top = async () => (await rect(chosen)).top;
      // In view at the opening: where it is.
      expect(await listOf(page).evaluate((el) => el.scrollTop)).toBe(0);
      if (how === 'scroll') await listOf(page).evaluate((el) => (el.scrollTop = 20));
      if (how === 'type') {
        await page.keyboard.type('m');
        await expect(searchOf(page)).toHaveValue('m');
      }
      await frames(page);
      const before = await top();
      for (const keyboard of [90, 200, 300]) {
        await setKeyboard(keyboard);
        if (how === 'nothing') expectNear(await middle(), 0);
        else await frames(page);
      }
      if (how !== 'nothing') expect(await top()).toBe(before);
    }
  });

  test('a title on one line fills it, also in the middle of a word @engines', async ({ page }) => {
    const setKeyboard = await stubKeyboard(page);
    for (const [width, keyboard] of [
      [320, 250],
      [600, 0],
    ] as const) {
      await page.setViewportSize({ width, height: 568 });
      await goto(page, 'title:Representative Organizationaldepartment');
      if (width === 320) await largeText(page);
      const panel = await openFromScript(page);
      await setKeyboard(keyboard);
      await frames(page);
      const left = await panel.getByRole('heading').evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const box = el.getBoundingClientRect();
        const lines = [...range.getClientRects()].filter((line) => line.top < box.top + 5);
        return { room: box.right - Math.max(...lines.map((line) => line.right)), letter: parseFloat(getComputedStyle(el).fontSize), lines: Math.round(box.height / parseFloat(getComputedStyle(el).lineHeight)) };
      });
      expect(left.lines).toBe(1);
      expect(left.room, `${width}px`).toBeLessThanOrEqual(left.letter);
    }
  });

  test('Escape while an IME composes stays in the search: the sheet does not close @engines', async ({ page }) => {
    await goto(page, CITIES.replace('list', 'search'));
    await openPicker(page);
    for (const init of [{ isComposing: true }, { keyCode: 229 }]) {
      await searchOf(page).evaluate((el, more) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...more })), init);
      await frames(page);
      await expect(panelOf(page)).toHaveAttribute('data-state', 'open');
    }
    await page.keyboard.press('Escape');
    await expect(panelOf(page)).toHaveCount(0);
  });

  test('a choice moves no row, also of a label that is bold on one line more @engines', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await goto(page, 'start:list;data:terms;multiple:!true');
    await openPicker(page);
    const tops = () => page.getByRole('option').evaluateAll((rows) => rows.map((el) => el.getBoundingClientRect().top));
    expect(await tops()).toHaveLength(14);
    // Every width between two phones, so that one of them breaks the bold line and not the other.
    for (let width = 320; width <= 360; width += 4) {
      await page.setViewportSize({ width, height: 568 });
      const plain = await tops();
      await row(page, 'Net 7 days from').click();
      await expect(row(page, 'Net 7 days from')).toHaveAttribute('aria-selected', 'true');
      expect(await tops(), `${width}px`).toEqual(plain);
      await row(page, 'Net 7 days from').click();
    }
  });

  test('title, search and close button share one line from 560px', async ({ page }) => {
    for (const [width, lines] of [
      [559, 2],
      [560, 1],
      [767, 1],
    ] as const) {
      await page.setViewportSize({ width, height: 667 });
      await goto(page, `presentation:sheet;${CITIES}`);
      const panel = await openPicker(page);
      const middle = async (locator: Locator) => {
        const { top, bottom } = await rect(locator);
        return (top + bottom) / 2;
      };
      const [title, search, close] = [await middle(panel.getByRole('heading')), await middle(searchOf(page)), await middle(panel.getByRole('button', { name: 'Close: City' }))];
      expectNear(close, title);
      if (lines === 1) expectNear(search, title);
      else expect(search).toBeGreaterThan(title + 30);
    }
  });

  // The width a browser gives an input grows with the text: on one line the search must give it up, not the title.
  for (const [width, height] of [
    [560, 800],
    [568, 320],
    [600, 800],
    [667, 375],
  ] as const) {
    for (const percent of [150, 200]) {
      for (const inside of ['page', 'dialog']) {
        test(`one line at ${width}px, text at ${percent}%, in a ${inside}: the title, the search and the close button have their room @engines`, async ({ page }) => {
          await page.setViewportSize({ width, height });
          for (const title of ['Cities', LONG_TITLE]) {
            await goto(page, `presentation:sheet;${CITIES};multiple:!true;inside:${inside};title:${title}`);
            await page.addStyleTag({ content: `html { font-size: ${percent}%; }` });
            if (inside === 'dialog') await page.getByRole('button', { name: 'Edit order' }).click();
            const panel = await openFromScript(page);
            const seen = await panel.evaluate((el) => {
              const edge = el.getBoundingClientRect();
              const [heading, search, close] = [el.querySelector('h2')!, el.querySelector('input')!, el.querySelector('[data-rop-picker-close]')!];
              const text = document.createRange();
              text.selectNodeContents(heading);
              const [letters, box, field, button] = [text, heading, search, close].map((part) => part.getBoundingClientRect());
              const style = getComputedStyle(search);
              const context = document.createElement('canvas').getContext('2d')!;
              context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
              // Not from `clientWidth`, which in Firefox is already without the padding of an input.
              const room = field!.width - 2 - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
              return {
                // The letters, not the box: a title that is cut has lines below it.
                titleWhole: letters!.right <= box!.right + 1 && letters!.bottom <= box!.bottom + 1,
                titleWidth: box!.width,
                placeholderFits: room >= context.measureText(search.placeholder).width,
                inOrder: box!.right <= field!.left && field!.right <= button!.left && button!.right <= edge.right,
                close: [button!.width, button!.height],
                closeCanBePressed: [button!.left + 2, button!.right - 2].every((x) => close.contains(document.elementFromPoint(x, (button!.top + button!.bottom) / 2))),
                sideways: [el, el.querySelector('[role="listbox"]')!.parentElement!].map((part) => part.scrollWidth - part.clientWidth),
              };
            });
            const { titleWidth, ...rest } = seen;
            expect(rest, title).toEqual({ titleWhole: title === 'Cities', placeholderFits: true, inOrder: true, close: [44, 44], closeCanBePressed: true, sideways: [0, 0] });
            // A long one takes its share of the line: 45%.
            if (title === LONG_TITLE) expectNear(titleWidth, (width - 16) * 0.45);
          }
        });
      }
    }
  }

  test('every part has the same box with a border-box reset in the page @engines', async ({ page }) => {
    await goto(page, `${CITIES};multiple:!true;groups:!true;chosen[0]:0;query:m`);
    const panel = await openPicker(page);
    const boxes = () =>
      panel.evaluate((el) =>
        [...el.querySelectorAll('h2, input, button, [role="group"] > span, [role="option"], [role="option"] > span, [role="listbox"]')].map((part) => {
          const { top, left, width, height } = part.getBoundingClientRect();
          return [top, left, width, height].map(Math.round).join(' ');
        }),
      );
    const before = await boxes();
    expect(before.length).toBeGreaterThan(40);
    await page.addStyleTag({ content: '*, *::before, *::after { box-sizing: border-box; }' });
    expect(await boxes()).toEqual(before);
  });

  for (const [size, percent] of [
    [{ width: 412, height: 915 }, 100],
    [{ width: 767, height: 900 }, 100],
    [{ width: 320, height: 568 }, 150],
    [{ width: 375, height: 667 }, 150],
    [{ width: 667, height: 375 }, 150],
  ] as const) {
    for (const keyboard of [0, 0.45]) {
      test(`${size.width}x${size.height}, text at ${percent}%, keyboard of ${keyboard * 100}%: search, a row and Done are whole, nothing scrolls sideways`, async ({ page }) => {
        await page.setViewportSize(size);
        const setKeyboard = await stubKeyboard(page);
        await goto(page, `data:cities;footer:!true;title:${LONG_TITLE}`);
        await page.addStyleTag({ content: `html { font-size: ${percent}%; }` });
        const panel = await openFromScript(page);
        await setKeyboard(Math.round(size.height * keyboard));
        const bottom = size.height - Math.round(size.height * keyboard);
        await expect.poll(async () => Math.round((await rect(panel)).bottom)).toBe(bottom);
        await expect.poll(() => inView(page, bottom)).toMatchObject({ search: true, done: true, title: true });
        expect((await inView(page, bottom)).rows).toBeGreaterThanOrEqual(1);
        for (const part of [panel, listOf(page)]) expect(await part.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      });
    }
  }

  test('a theme with a light primary: the check and the line of a chosen box are dark, the box is filled with the primary', async ({ page }) => {
    const theme = ':root { --color-rop-primary: rgb(255, 212, 0); --color-rop-primary-text: rgb(92, 74, 0); --color-rop-primary-contrast: rgb(26, 26, 26); }';
    await goto(page, `${CITIES};chosen[0]:1`);
    await page.addStyleTag({ content: theme });
    await openPicker(page);
    expect(await row(page, 'Modena').locator('svg path').evaluate((el) => getComputedStyle(el).stroke)).toBe('rgb(92, 74, 0)');
    await goto(page, `${CITIES};multiple:!true;chosen[0]:1`);
    await page.addStyleTag({ content: theme });
    await openPicker(page);
    const box = await row(page, 'Modena').evaluate((el) => {
      const [square, tick] = [el.querySelector('rect')!, el.querySelector('svg path')!].map((part) => getComputedStyle(part));
      return { line: square!.stroke, fill: square!.fill, tick: tick!.stroke };
    });
    expect(box).toEqual({ line: 'rgb(92, 74, 0)', fill: 'rgb(255, 212, 0)', tick: 'rgb(26, 26, 26)' });
  });

  test.describe('forced colours', () => {
    test.beforeEach(({ page }) => page.emulateMedia({ forcedColors: 'active' }));

    test('the marks take the colours of the system', async ({ page }) => {
      const system = (names: string[]) =>
        page.evaluate((all) => {
          const probe = document.body.appendChild(document.createElement('i'));
          const colours = all.map((name) => {
            probe.style.color = name;
            return getComputedStyle(probe).color;
          });
          probe.remove();
          return colours;
        }, names);
      await goto(page, `${CITIES};chosen[0]:1`);
      await openPicker(page);
      const [text, highlight, onHighlight, grey, canvas, button] = await system(['CanvasText', 'Highlight', 'HighlightText', 'GrayText', 'Canvas', 'ButtonText']);
      const check = row(page, 'Modena').locator('svg path');
      expect(await check.evaluate((el) => getComputedStyle(el).stroke)).toBe(text);

      const box = (name: string) =>
        row(page, name).evaluate((el) => {
          const [square, tick] = [el.querySelector('rect')!, el.querySelector('svg path')].map((part) => part && getComputedStyle(part));
          return { line: square!.stroke, fill: square!.fill, tick: tick?.stroke };
        });
      await goto(page, `${CITIES};multiple:!true;chosen[0]:0;unavailable:1`);
      await openPicker(page);
      expect(await box('Milan')).toEqual({ line: highlight, fill: highlight, tick: onHighlight });
      expect(await box('Modena')).toEqual({ line: grey, fill: canvas, tick: undefined });
      expect(await box('Monaco')).toEqual({ line: button, fill: canvas, tick: undefined });
      await goto(page, `${CITIES};multiple:!true;chosen[0]:0;unavailable:0`);
      await openPicker(page);
      expect(await box('Milan')).toEqual({ line: grey, fill: canvas, tick: grey });
    });

    for (const width of [375, 667]) {
      test(`the line around the panel is whole at ${width}px, also beside the parts that stay in place`, async ({ page }) => {
        await page.setViewportSize({ width, height: 667 });
        await goto(page, `presentation:sheet;${CITIES};groups:!true;multiple:!true`);
        const panel = await openPicker(page);
        await listOf(page).evaluate((el) => el.scrollTo(0, 30));
        await frames(page);
        const box = await rect(panel);
        const search = await rect(searchOf(page));
        const shot = (await page.screenshot({ scale: 'css' })).toString('base64');
        const gaps = await page.evaluate(
          async ([data, top, side, field]) => {
            const image = new Image();
            image.src = `data:image/png;base64,${data as string}`;
            await image.decode();
            const canvas = document.createElement('canvas');
            [canvas.width, canvas.height] = [image.width, image.height];
            const context = canvas.getContext('2d')!;
            context.drawImage(image, 0, 0);
            const light = (x: number, y: number) => context.getImageData(x, y, 1, 1).data[0]! > 64;
            const found: string[] = [];
            // From below the round corners to the last pixel but one, which the bottom corner blends; the top between them.
            for (let y = (top as number) + 20; y < image.height - 1; y += 1) for (const x of [0, (side as number) - 1]) if (light(x, y)) found.push(`${x},${y}`);
            for (let x = 20; x < (side as number) - 20; x += 1) if (light(x, top as number)) found.push(`${x},top`);
            // The search keeps its own line.
            const { left, right, top: fieldTop, bottom } = field as { left: number; right: number; top: number; bottom: number };
            for (const [x, y] of [[(left + right) / 2, fieldTop], [(left + right) / 2, bottom - 1], [left, (fieldTop + bottom) / 2], [right - 1, (fieldTop + bottom) / 2]]) {
              if (light(Math.round(x!), Math.round(y!))) found.push(`search ${x},${y}`);
            }
            return found;
          },
          [shot, Math.round(box.top), width, search] as const,
        );
        expect(gaps).toEqual([]);
      });
    }
  });
});
