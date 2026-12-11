import { expect, test, type Locator, type Page } from '@playwright/test';
import { colourOf } from './helpers/colour';
import { keyboardFocus, ringOf } from './helpers/field-focus';
import { expectForcedColoursLine, expectIndicator, expectNoIndicatorFromPointer, FOCUS_ROWS, type FocusRow } from './helpers/focus-contract';
import { expectFocusFillVisible } from './helpers/focus-fill';
import { gotoStory } from './helpers/story';

// One focus indicator across every component (design principle 6): the same four checks on every row of the table in
// e2e/helpers/focus-contract.ts. A new component that takes the focus adds a row there, not a spec of its own.

async function open(page: Page, row: FocusRow): Promise<void> {
  if (row.viewport) await page.setViewportSize(row.viewport);
  await gotoStory(page, row.story, row.args);
  await row.open?.(page);
}

for (const row of FOCUS_ROWS) {
  test.describe(row.name, () => {
    test('keyboard: the indicator of its family', async ({ page }) => {
      await open(page, row);
      await expectIndicator(page, row);
    });

    if (typeof row.pointer !== 'string') {
      test('pointer: no indicator', async ({ page }) => {
        await open(page, row);
        await expectNoIndicatorFromPointer(page, row);
      });
    }

    test('forced colours: a Highlight line', async ({ page }) => {
      await page.emulateMedia({ forcedColors: 'active' });
      await open(page, row);
      await expectForcedColoursLine(page, row);
    });

    if (row.sides) {
      test('RTL: the indicator of its family', async ({ page }) => {
        await open(page, row);
        await page.evaluate(() => (document.documentElement.dir = 'rtl'));
        await expectIndicator(page, row);
      });
    }
  });
}

// What a row cannot say.

/** Deletes every CSS rule that `matches` picks, as a browser that does not know it would. */
async function dropRules(page: Page, kind: 'has' | 'supports'): Promise<void> {
  const dropped = await page.evaluate((what) => {
    let count = 0;
    const walk = (group: CSSStyleSheet | CSSGroupingRule | CSSStyleRule) => {
      for (let i = group.cssRules.length - 1; i >= 0; i--) {
        const rule = group.cssRules[i]!;
        const gone = what === 'has'
          ? rule instanceof CSSStyleRule && rule.selectorText.includes(':has(')
          : rule instanceof CSSSupportsRule && rule.conditionText.includes('box-decoration-break');
        if (gone) {
          group.deleteRule(i);
          count += 1;
        } else if ('cssRules' in rule) walk(rule as CSSGroupingRule);
      }
    };
    for (const sheet of document.styleSheets) walk(sheet);
    return count;
  }, kind);
  expect(dropped).toBeGreaterThan(0);
}

for (const clone of [true, false]) {
  test(`a link on two lines is filled on both, ${clone ? 'with' : 'without'} box-decoration-break`, async ({ page }) => {
    await gotoStory(page, 'primitives-button--text-decoration');
    if (!clone) await dropRules(page, 'supports');
    const link = page.getByTestId('deco-aschild-inline');
    await link.evaluate((el) => {
      el.textContent = 'A link long enough to take two lines';
      el.style.cssText = 'display: inline; white-space: normal; padding: 0;';
      el.parentElement!.style.cssText = 'display: block; width: 160px;';
    });
    expect(await link.evaluate((el) => el.getClientRects().length)).toBe(2);
    expect(await link.evaluate((el) => getComputedStyle(el).getPropertyValue('-webkit-box-decoration-break'))).toBe(clone ? 'clone' : 'slice');
    await expectFocusFillVisible(link);
  });
}

test('a link with the focus under the pointer keeps its fill', async ({ page }) => {
  await gotoStory(page, 'navigation-breadcrumb--playground');
  const link = page.getByRole('link', { name: 'Suppliers' });
  await link.hover();
  await expectFocusFillVisible(link);
  expect(await colourOf(link, 'backgroundColor')).toEqual(await colourOf(page, '--color-rop-focus'));
  expect(await colourOf(link, 'color')).toEqual(await colourOf(page, '--color-rop-primary-contrast'));
});

test('the current item of a Breadcrumb is not a link: no fill', async ({ page }) => {
  await gotoStory(page, 'navigation-breadcrumb--playground');
  const current = page.locator('nav [aria-current="page"]');
  await current.evaluate((el) => (el.tabIndex = -1));
  await keyboardFocus(page, current);
  expect((await colourOf(current, 'backgroundColor', { alpha: true }))[3]).toBe(0);
  expect(await colourOf(current, 'color')).toEqual(await colourOf(page, '--color-rop-text'));
});

test('Tabs: the arrow keys after a click show the line, on the clicked tab too', async ({ page }) => {
  await gotoStory(page, 'navigation-tabs--playground');
  const tab = (name: string) => page.getByRole('tab', { name });
  await tab('Details').click();
  expect((await ringOf(tab('Details'))).style).toBe('none');
  // The arrow keys move the focus a moment later (a timer): the line is looked for once the focus is there.
  await page.keyboard.press('ArrowRight');
  await expect(tab('Attachments')).toBeFocused();
  expect((await ringOf(tab('Attachments'))).style).toBe('solid');
  await page.keyboard.press('ArrowLeft');
  await expect(tab('Details')).toBeFocused();
  expect((await ringOf(tab('Details'))).style).toBe('solid');
  await tab('Details').click();
  await page.keyboard.press('Shift');
  expect((await ringOf(tab('Details'))).style, 'a key on the clicked tab').toBe('solid');
});

for (const [name, role, rowName, arrow] of [
  ['Menu', 'menuitem', 'Menu item', 'ArrowDown'],
  ['Select', 'option', 'Select option', 'ArrowUp'],
] as const) {
  test(`${name}: after the pointer, a key that moves the highlight brings the line back: an arrow, a letter`, async ({ page }) => {
    const row = FOCUS_ROWS.find((r) => r.name === rowName)!;
    await open(page, row);
    const target = row.target(page);
    const highlighted = page.locator(`[role="${role}"][data-highlighted]`);
    for (const key of [arrow, 'letter']) {
      await expectNoIndicatorFromPointer(page, row);
      // The first letter of an item other than the one under the pointer.
      await page.keyboard.press(key === 'letter' ? (await page.locator(`[role="${role}"]:not([data-highlighted]):not([data-disabled])`).first().innerText()).trim()[0]! : key);
      await expect(target).not.toBeFocused();
      await expect(highlighted).toBeFocused();
      expect((await ringOf(highlighted)).style, key).toBe('solid');
    }
  });
}

for (const [name, press] of [
  ['a right click', (tab: Locator) => tab.click({ button: 'right' })],
  ['a Ctrl+click', (tab: Locator) => tab.click({ modifiers: ['Control'] })],
] as const) {
  test(`Tabs: ${name} does not take the line from the tab the arrow keys reach later`, async ({ page }) => {
    await gotoStory(page, 'navigation-tabs--playground');
    const tab = (text: string) => page.getByRole('tab', { name: text });
    await tab('Details').focus();
    await press(tab('Attachments'));
    await expect(tab('Attachments')).not.toBeFocused();
    await tab('Details').focus();
    await page.keyboard.press('ArrowRight');
    await expect(tab('Attachments')).toBeFocused();
    expect((await ringOf(tab('Attachments'))).style).toBe('solid');
  });
}

test('a cell whose only link is filled while focused draws no line', async ({ page }) => {
  await gotoStory(page, 'showcase-record-editing--customer-list');
  const link = page.locator('tbody a[data-record-id]').first();
  const cell = link.locator('xpath=ancestor::td');
  await keyboardFocus(page, link);
  expect((await ringOf(cell)).style).toBe('solid');
  // The mark of an `inline` Button.
  await link.evaluate((el) => el.setAttribute('data-rop-focus-fill', ''));
  expect((await ringOf(cell)).style).toBe('none');
});

test('a table without :has(): each control draws its own line', async ({ page }) => {
  await gotoStory(page, 'floorplans-list-report--row-actions-inline-wide');
  await dropRules(page, 'has');
  for (const [control, box] of [
    ['thead input', 'thead th'],
    ['tbody input', 'tbody td'],
    ['thead th button', 'thead th:has(button)'],
  ] as const) {
    const target = page.locator(control).first();
    await keyboardFocus(page, target);
    expect((await ringOf(target)).style, control).toBe('solid');
    expect((await ringOf(page.locator(box).first())).style, box).toBe('none');
  }
});

test('error state of a table: the line is on Retry alone, not around the table (#307)', async ({ page }) => {
  await gotoStory(page, 'data-listreporttable--error-state');
  const retry = page.getByRole('button', { name: 'Retry' });
  await keyboardFocus(page, retry);
  expect((await ringOf(retry)).style).toBe('solid');
  for (let box = retry.locator('..'), depth = 0; depth < 10; box = box.locator('..'), depth++) {
    for (const pseudo of [undefined, '::after'] as const) expect((await ringOf(box, pseudo)).style).toBe('none');
  }
});

test('AppShell: the line of the content is on its cell, not around the navigation', async ({ page }) => {
  await gotoStory(page, 'floorplans-app-shell--playground');
  const cell = await page.locator('main').evaluate((el) => [(el as HTMLElement).offsetWidth, (el as HTMLElement).offsetHeight]);
  const line = await page.locator(':has(> main)').evaluate((el) => {
    const { width, height } = getComputedStyle(el, '::after');
    return [parseFloat(width), parseFloat(height)];
  });
  line.forEach((size, i) => expect(Math.abs(size - cell[i]!)).toBeLessThanOrEqual(1));
});

for (const [name, story, args, selector, sides] of [
  ['page title', 'floorplans-object-page-footer--manual', undefined, 'h1[tabindex]', ['Left', 'Right', 'Top', 'Bottom']],
  ['section title', 'floorplans-object-page-anchor-bar--playground', undefined, 'h2[tabindex]', ['Left', 'Right', 'Top', 'Bottom']],
  ['truncated message', 'floorplans-object-page-footer--long-error-manual', 'messageTone:info', '[data-object-page-footer-message] [tabindex="0"]', ['Left', 'Right']],
  ['error message', 'floorplans-object-page-footer--long-error-manual', undefined, '[data-object-page-footer-text]', ['Left', 'Right']],
] as const) {
  test(`Object Page, ${name}: 4px between the text and the line, and nothing moves`, async ({ page }) => {
    await gotoStory(page, story, args);
    const room = await page.locator(selector).first().evaluate((el, edges) => {
      const css = getComputedStyle(el) as unknown as Record<string, string>;
      return edges.map((edge) => `${css[`padding${edge}`]} ${css[`margin${edge}`]}`);
    }, [...sides]);
    expect(room).toEqual(sides.map(() => '4px -4px'));
  });
}
