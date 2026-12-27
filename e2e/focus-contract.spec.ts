import { expect, test, type Locator, type Page } from '@playwright/test';
import { colourOf } from './helpers/colour';
import { keyboardFocus, ringOf } from './helpers/field-focus';
import { expectForcedColoursLine, expectIndicator, expectNoIndicatorFromPointer, FOCUS_ROWS, type FocusRow, itemBand } from './helpers/focus-contract';
import { expectFocusFillVisible } from './helpers/focus-fill';
import { expectFocusRingInside } from './helpers/geometry';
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
        // An open panel names its own direction.
        await page.evaluate(() => [document.documentElement, ...document.querySelectorAll<HTMLElement>('[dir]')].forEach((el) => (el.dir = 'rtl')));
        await expect(row.target(page)).toHaveCSS('direction', 'rtl');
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
  expect(await colourOf(link, 'backgroundColor')).toEqual(await colourOf(page, '--color-rop-focus-link'));
  expect(await colourOf(link, 'color')).toEqual(await colourOf(page, '--color-rop-focus'));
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
  expect((await ringOf(tab('Details'), '::after')).style).toBe('none');
  // The arrow keys move the focus a moment later (a timer): the line is looked for once the focus is there.
  await page.keyboard.press('ArrowRight');
  await expect(tab('Attachments')).toBeFocused();
  expect((await ringOf(tab('Attachments'), '::after')).style).toBe('solid');
  await page.keyboard.press('ArrowLeft');
  await expect(tab('Details')).toBeFocused();
  expect((await ringOf(tab('Details'), '::after')).style).toBe('solid');
  await tab('Details').click();
  await page.keyboard.press('Shift');
  expect((await ringOf(tab('Details'), '::after')).style, 'a key on the clicked tab').toBe('solid');
});

for (const [name, role, rowName, arrow] of [
  ['Menu', 'menuitem', 'Menu item', 'ArrowDown'],
  ['Select', 'option', 'Select option', 'ArrowUp'],
] as const) {
  test(`${name}: after the pointer, a key that moves the highlight brings the bar back: an arrow, a letter`, async ({ page }) => {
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
      expect(await itemBand(highlighted), key).toEqual({ band: true, bar: true });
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
    expect((await ringOf(tab('Attachments'), '::after')).style).toBe('solid');
  });
}

test('a cell whose only link is filled while focused draws no line, and one whose link is not draws it alone', async ({ page }) => {
  await gotoStory(page, 'showcase-record-editing--customer-list');
  const link = page.locator('tbody a[data-record-id]').first();
  const cell = link.locator('xpath=ancestor::td');
  await keyboardFocus(page, link);
  expect((await ringOf(cell, '::after')).style).toBe('solid');
  expect((await ringOf(link)).style).toBe('none');
  // The mark of an `inline` Button.
  await link.evaluate((el) => el.setAttribute('data-rop-focus-fill', ''));
  expect((await ringOf(cell, '::after')).style).toBe('none');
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
    expect((await ringOf(page.locator(box).first(), '::after')).style, box).toBe('none');
  }
});

test('a link of linkCell without :has(): it draws its own line, inside its box', async ({ page }) => {
  await gotoStory(page, 'data-cell-presets--link-no-play');
  await dropRules(page, 'has');
  const link = page.locator('tbody tr:nth-child(2) a');
  await keyboardFocus(page, link);
  expect(await ringOf(link)).toMatchObject({ style: 'solid', offset: '-2px' });
  expect((await ringOf(page.locator('tbody tr:nth-child(2) td:has(> div > a)'), '::after')).style).toBe('none');
});

for (const name of ['Tabs', 'Anchor Bar link', 'Tabs panel', 'Accordion', 'Table, sort button', 'Table, link', 'Table scroller', 'Object Page scroller', 'AppShell main', 'Dialog body']) {
  test(`${name}: the line has corners, and the box without the focus has its own`, async ({ page }) => {
    const row = FOCUS_ROWS.find((r) => r.name === name)!;
    await open(page, row);
    const drawn = (row.owner ?? row.target)(page);
    const radius = (pseudo?: '::after') => drawn.evaluate((el, part) => getComputedStyle(el, part).borderRadius, pseudo);
    const rest = await radius();
    await keyboardFocus(page, row.target(page));
    expect(await radius(row.pseudo)).toBe('6px');
    if (row.pseudo) expect(await radius(), 'the box itself keeps its corners').toBe(rest);
    else {
      await page.addStyleTag({ content: ':root { --focus-rop-radius: 9px; }' });
      expect(await radius(), 'the corners follow the variable').toBe('9px');
    }
  });
}

for (const [name, side] of [['Tabs', 'bottom'], ['Tabs, vertical', 'right'], ['Anchor Bar link, active', 'bottom']] as const) {
  test(`${name}: the line is clear of the bar of the selection, which keeps its colour`, async ({ page }) => {
    const row = FOCUS_ROWS.find((r) => r.name === name)!;
    await open(page, row);
    const tab = row.target(page);
    const bar = () => tab.evaluate((el, edge) => [getComputedStyle(el).getPropertyValue(`border-${edge}-width`), getComputedStyle(el).getPropertyValue(`border-${edge}-color`)], side);
    const rest = await bar();
    expect(parseFloat(rest[0]!), 'there is a bar').toBeGreaterThanOrEqual(2);
    await keyboardFocus(page, tab);
    expect(await bar()).toEqual(rest);
    // From the inner edge of the bar (the padding box) to the line.
    expect(await tab.evaluate((el, edge) => getComputedStyle(el, '::after').getPropertyValue(edge), side)).toBe('3px');
  });
}

for (const height of ['44px', '2rem', '24px']) {
  test(`a checkbox alone in a cell, rows of ${height}: the box around it touches no edge of the cell`, async ({ page }) => {
    await gotoStory(page, 'floorplans-list-report--row-actions-inline-wide');
    await page.locator('[tabindex="0"]:has(> table)').evaluate((el, value) => el.style.setProperty('--rop-list-report-row-height', value), height);
    for (const selector of ['thead input', 'tbody input']) {
      const box = page.locator(selector).first();
      await keyboardFocus(page, box);
      const reach = await box.evaluate((el) => parseFloat(getComputedStyle(el).outlineOffset) + parseFloat(getComputedStyle(el).outlineWidth));
      const [own, cell] = [(await box.boundingBox())!, (await box.locator('xpath=ancestor::*[self::th or self::td]').boundingBox())!];
      if (height === '44px') expect(own.width + 2 * reach, 'its size').toBe(28);
      expect(own.x - reach, selector).toBeGreaterThanOrEqual(cell.x + 1);
      expect(own.x + own.width + reach, selector).toBeLessThanOrEqual(cell.x + cell.width - 1);
      expect(own.y - reach, selector).toBeGreaterThanOrEqual(cell.y + 1);
      expect(own.y + own.height + reach, selector).toBeLessThanOrEqual(cell.y + cell.height - 1);
      await expectFocusRingInside(box, { allowOutset: Math.max(1, reach - 2) });
    }
  });
}

test('a checkbox alone in a cell of the consumer: nothing cuts the box around it', async ({ page }) => {
  // A checkbox without a label, in the wrapper of a cell whose content is the consumer's (a link).
  await gotoStory(page, 'floorplans-list-report--row-actions-inline-wide');
  const checkbox = await page.locator('#storybook-root tbody label').first().evaluate((el) => el.outerHTML);
  await gotoStory(page, 'showcase-record-editing--customer-list');
  const cell = page.locator('#storybook-root tbody td:has(> div > a)').first();
  await cell.evaluate((td, html) => {
    td.firstElementChild!.innerHTML = html;
    td.setAttribute('data-cell', '');
  }, checkbox);
  const box = page.locator('[data-cell] input');
  await expectFocusRingInside(box, { allowOutset: 5 });
  expect((await ringOf(box)).offset).toBe('5px');
});

for (const [name, story, panel, open] of [
  ['Menu', 'overlays-menu--playground', '[role="menu"]', 'More actions'],
  ['Select', 'forms-select--focus-state', '[role="listbox"]', null],
  ['Combobox', 'forms-combobox--manual', '[role="listbox"]', null],
  ['MultiSelect', 'forms-multiselect--manual', '[role="listbox"]', null],
  ['DatePicker', 'forms-datepicker--focus-state', '[role="dialog"] *', 'Choose date'],
] as const) {
  test(`${name}: the border of the panel is the light one`, async ({ page }) => {
    await gotoStory(page, story);
    const trigger = open ? page.getByRole('button', { name: open }).first() : page.getByRole('combobox').first();
    await trigger.focus();
    await page.keyboard.press(name === 'DatePicker' ? 'Enter' : 'ArrowDown');
    await expect(page.locator(panel).first()).toBeVisible();
    const borders = await page.locator(panel).first().evaluate((el) => {
      // The box that has a border: the panel, the box around it, or the one in the dialog of a calendar.
      const boxes = [el, el.parentElement!, el.parentElement!.parentElement!, ...el.parentElement!.querySelectorAll('div')];
      const box = boxes.find((b) => getComputedStyle(b).borderTopWidth !== '0px' && b.getBoundingClientRect().width > 100);
      box?.setAttribute('data-panel', '');
      return Boolean(box);
    });
    expect(borders).toBe(true);
    expect(await colourOf(page.locator('[data-panel]'), 'borderTopColor')).toEqual(await colourOf(page, '--color-rop-border-subtle'));
  });
}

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
