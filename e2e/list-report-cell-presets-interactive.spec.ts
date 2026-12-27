import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations, settleMotion } from './helpers/a11y';
import { contrastRatio } from './helpers/colour';
import { gotoStory } from './helpers/story';
import { MOBILE_VIEWPORT } from './helpers/viewports';

// Ticket #1144, part 5: the two cell presets a user can act on, `linkCell` and `tagsCell`.

const LINK = 'data-cell-presets--link-no-play';
const TAGS = 'data-cell-presets--tags-no-play';
const LONG = 'Pellegrini Packaging and Industrial Logistics Ltd';

const rows = (page: Page): Locator => page.locator('#storybook-root tbody tr:not([data-rop-filler])');
const row = (page: Page, name: string): Locator => rows(page).filter({ hasText: name });
const tooltip = (page: Page): Locator => page.getByRole('tooltip');
const more = (page: Page, name = 'Amber'): Locator => row(page, name).getByRole('button');
/** The panel of the "+N" button in the row "Amber". */
const HIDDEN = 'Fragile, Insured';

async function open(page: Page, story: string, args?: string): Promise<void> {
  await gotoStory(page, story, args);
  await expect(rows(page)).toHaveCount(10);
}

/** Opens a panel by a gesture and waits until it has stopped moving, before any measure. */
async function shown(page: Page, text: string): Promise<Locator> {
  await expect(tooltip(page)).toHaveText(text);
  await settleMotion(page);
  return page.locator('[data-radix-popper-content-wrapper]');
}

const box = async (locator: Locator) => (await locator.boundingBox())!;

/** The panel is beside the button, does not cover it, and is whole inside the window. */
async function expectAnchored(page: Page, panel: Locator, anchor: Locator): Promise<void> {
  await expect(async () => {
    const [p, a, view] = [await box(panel), await box(anchor), page.viewportSize()!];
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x + p.width).toBeLessThanOrEqual(view.width);
    expect(p.y).toBeGreaterThanOrEqual(0);
    expect(p.y + p.height).toBeLessThanOrEqual(view.height);
    const gap = p.y >= a.y + a.height ? p.y - a.y - a.height : a.y - p.y - p.height;
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(8);
    expect(p.x).toBeLessThanOrEqual(a.x + a.width);
    expect(p.x + p.width).toBeGreaterThanOrEqual(a.x);
  }).toPass({ timeout: 3000 });
}

test('link: no tooltip before a real hover or focus, and only for a cut text @engines', async ({ page }) => {
  await open(page, LINK);
  await expect(tooltip(page)).toHaveCount(0);
  await row(page, 'Birch').getByRole('link').hover();
  await page.waitForTimeout(700);
  await expect(tooltip(page)).toHaveCount(0);
  const long = page.getByRole('link', { name: LONG });
  expect(await long.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
  await long.hover();
  await expect(tooltip(page)).toHaveText(LONG);
});

test('link: one tab stop, focus ring visible inside the cell, tooltip of a cut text on the keyboard focus @engines', async ({ page, browserName }) => {
  // Safari moves to links with Option+Tab.
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  await open(page, LINK);
  await row(page, 'Amber').getByRole('checkbox').focus();
  await page.keyboard.press(tab);
  const link = page.getByRole('link', { name: LONG });
  await expect(link).toBeFocused();
  await expect(tooltip(page)).toHaveText(LONG);
  const ring = await link.evaluate((node) => {
    const cell = node.closest('td')!;
    const line = getComputedStyle(cell, '::after');
    return {
      style: line.outlineStyle,
      width: parseFloat(line.outlineWidth),
      offset: parseFloat(line.outlineOffset),
      inset: [line.top, line.right, line.bottom, line.left].map(parseFloat),
      own: getComputedStyle(node).outlineStyle,
    };
  });
  // The line is the cell's, whole inside its box; the link draws none of its own.
  expect(ring).toMatchObject({ style: 'solid', width: 2, offset: -2, own: 'none' });
  for (const side of ring.inset) expect(side).toBeGreaterThanOrEqual(1);
  // The next stop is the checkbox of the next row: nothing else in the cell takes the focus.
  await page.keyboard.press(tab);
  await expect(row(page, 'Birch').getByRole('checkbox')).toBeFocused();
  await expect(tooltip(page)).toHaveCount(0);
});

test('link: click does not select the row, Enter follows the link, Space does neither @engines', async ({ page }) => {
  await open(page, LINK);
  const clicks = () => page.evaluate(() => (window as unknown as { linkClicks: number }).linkClicks);
  await page.evaluate(() => {
    const w = window as unknown as { linkClicks: number };
    w.linkClicks = 0;
    document.addEventListener('click', (event) => {
      if ((event.target as Element).closest('a')) w.linkClicks += 1;
    });
  });
  const birch = row(page, 'Birch');
  await birch.getByRole('link').click();
  expect(await clicks()).toBe(1);
  await birch.getByRole('link').focus();
  await page.keyboard.press('Enter');
  await expect.poll(clicks).toBe(2);
  await page.keyboard.press('Space');
  expect(await clicks()).toBe(2);
  await expect(birch.getByRole('checkbox')).not.toBeChecked();
  await expect(birch).not.toHaveAttribute('data-selected');
});

test('link: an unsafe or a missing address is plain text; an external link says so once', async ({ page }) => {
  await open(page, LINK, 'external:!true');
  for (const name of ['Grove', 'Ember']) await expect(row(page, name).getByRole('link')).toHaveCount(0);
  await expect(row(page, 'Grove')).toContainText('Unsafe Imports');
  const link = row(page, 'Birch').getByRole('link');
  await expect(link).toHaveAccessibleName('Brooks Timber (opens in a new tab)');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  // The hidden text takes no room: neither the table nor the page scrolls sideways.
  await page.setViewportSize(MOBILE_VIEWPORT);
  await expect
    .poll(() => page.locator('#storybook-root table').evaluate((table) => table.parentElement!.scrollWidth - table.parentElement!.clientWidth))
    .toBeLessThanOrEqual(0);
  await expectNoA11yViolations(page);
});

for (const [name, story, target] of [
  ['link: target size', LINK, (page: Page) => page.locator('#storybook-root tbody a')],
  ['tags: chip target size', TAGS, (page: Page) => page.locator('#storybook-root tbody button')],
] as const) {
  for (const touch of ['', ' on touch @touch']) {
    test(`${name}${touch}: at least 24 x 24 px, whole inside the cell`, async ({ page }) => {
      await open(page, story);
      const sizes = await target(page).evaluateAll((nodes) =>
        nodes.map((node) => {
          node.scrollIntoView({ block: 'center' });
          const [r, c] = [node.getBoundingClientRect(), node.closest('td')!.getBoundingClientRect()];
          // What really answers, from the centre up and down near the start edge: the hit area of "+N" is taller than its box.
          const answers = (y: number) => node.contains(document.elementFromPoint(r.left + 3, (r.top + r.bottom) / 2 + y));
          let [up, down] = [0, 0];
          while (up < 40 && answers(-up - 0.5)) up += 0.5;
          while (down < 40 && answers(down + 0.5)) down += 0.5;
          const hit = answers(-10) && answers(10);
          // The last half pixel on each side is the edge itself.
          return { width: r.width, height: up + down + 1, inside: r.top >= c.top && r.bottom <= c.bottom && r.right <= c.right, hit };
        }),
      );
      expect(sizes.length).toBeGreaterThanOrEqual(4);
      for (const size of sizes) {
        expect(size.width).toBeGreaterThanOrEqual(24);
        expect(size.height).toBeGreaterThanOrEqual(24);
        expect(size).toMatchObject({ inside: true, hit: true });
      }
    });
  }
}

test('link: a text of one character keeps a target 24px wide @engines', async ({ page }) => {
  await open(page, LINK);
  const widths = await row(page, 'Birch').getByRole('link').evaluate((node) => {
    node.textContent = 'I';
    const text = document.createRange();
    text.selectNodeContents(node);
    return { text: text.getBoundingClientRect().width, link: node.getBoundingClientRect().width };
  });
  expect(widths.text).toBeLessThan(12);
  expect(widths.link).toBeGreaterThanOrEqual(24);
});

test('tags: +N on hover, focus and click, never at mount @engines', async ({ page }) => {
  await open(page, TAGS);
  await expect(page.locator('[data-radix-popper-content-wrapper]')).toHaveCount(0);
  await expect(tooltip(page)).toHaveCount(0);
  const button = more(page);
  await expect(button).toHaveText('+2');
  await expect(button).toHaveAccessibleName(`2 more: ${HIDDEN}`);

  // Hover: opens, and a click on the panel it opened keeps it; the pointer going away closes it.
  await button.hover();
  await expectAnchored(page, await shown(page, HIDDEN), button);
  await button.click();
  await page.waitForTimeout(700);
  await expect(tooltip(page)).toHaveText(HIDDEN);
  await expect(button).toHaveAccessibleName(`2 more: ${HIDDEN}`);
  await expect(button).not.toHaveAttribute('aria-describedby');
  await button.click();
  await page.waitForTimeout(700);
  await expect(tooltip(page)).toHaveCount(0);
  await button.click();
  await expect(tooltip(page)).toHaveCount(1);
  await page.mouse.move(0, 0, { steps: 10 });
  await expect(tooltip(page)).toHaveCount(0);

  // Keyboard: the focus opens it, Enter and Space toggle it, leaving closes it.
  await row(page, 'Amber').getByRole('checkbox').focus();
  await page.keyboard.press('Tab');
  await expect(button).toBeFocused();
  await expect(tooltip(page)).toHaveText(HIDDEN);
  await page.keyboard.press('Enter');
  await expect(tooltip(page)).toHaveCount(0);
  await page.keyboard.press('Space');
  await expect(tooltip(page)).toHaveText(HIDDEN);
  await page.keyboard.press('Tab');
  await expect(tooltip(page)).toHaveCount(0);
  await expect(row(page, 'Amber').getByRole('checkbox')).not.toBeChecked();
});

test('tags: Escape closes and the focus stays on the chip @engines', async ({ page }) => {
  await open(page, TAGS);
  const button = more(page);
  await row(page, 'Amber').getByRole('checkbox').focus();
  await page.keyboard.press('Tab');
  await expect(tooltip(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(tooltip(page)).toHaveCount(0);
  await expect(button).toBeFocused();
  const line = await button.evaluate((node) => ({ style: getComputedStyle(node).outlineStyle, offset: parseFloat(getComputedStyle(node).outlineOffset) }));
  // Drawn inside the button, so nothing cuts it.
  expect(line).toEqual({ style: 'solid', offset: -2 });
});

for (const button of ['right', 'middle'] as const) {
  test(`tags: after a press of the ${button} button, Escape and Tab still close the panel @engines`, async ({ page }) => {
    await open(page, TAGS);
    for (const key of ['Escape', 'Tab']) {
      await page.mouse.move(0, 0);
      await row(page, 'Amber').getByRole('checkbox').focus();
      await page.keyboard.press('Tab');
      await expect(tooltip(page)).toHaveText(HIDDEN);
      // The pointer stays on the button: its leaving would close the panel, or end the press, by itself.
      await more(page).click({ button });
      await page.keyboard.press(key);
      await expect(tooltip(page), key).toHaveCount(0);
    }
    // The panel of another row is the only one.
    await more(page, 'Ember').hover();
    await expect(tooltip(page)).toHaveText('Export');
  });
}

test('tags: a click at once opens the panel, and the next one closes it also after the hover delay @engines', async ({ page }) => {
  await open(page, TAGS);
  const button = more(page);
  await button.click();
  await page.waitForTimeout(700);
  await expect(tooltip(page)).toHaveText(HIDDEN);
  await button.click();
  await expect(tooltip(page)).toHaveCount(0);
});

test('tags: a press dragged out of the button and released there leaves nothing stuck @engines', async ({ page }) => {
  await open(page, TAGS);
  const button = more(page);
  await button.click();
  await expect(tooltip(page)).toHaveText(HIDDEN);
  await page.mouse.down();
  await page.mouse.move(2, 2, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await expect(tooltip(page)).toHaveCount(0);
  await button.click();
  await expect(tooltip(page)).toHaveText(HIDDEN);
  await button.click();
  await expect(tooltip(page)).toHaveCount(0);
});

test('tags: Enter on the chip closes the tooltip of the cut tag under the pointer @engines', async ({ page }) => {
  await open(page, TAGS);
  const ember = row(page, 'Ember');
  await more(page, 'Ember').focus();
  await ember.getByText('Needs the approval').hover();
  await expect(tooltip(page)).toHaveText('Needs the approval of the regional team');
  await page.keyboard.press('Enter');
  await expect(tooltip(page)).toHaveCount(1);
  await expect(tooltip(page)).toHaveText('Export');
});

test('tags: a tap opens the panel, a second one closes it, a tap outside closes it @touch', async ({ page }) => {
  await page.setViewportSize(MOBILE_VIEWPORT);
  await open(page, TAGS);
  const button = more(page);
  await button.tap();
  await expectAnchored(page, await shown(page, HIDDEN), button);
  await page.waitForTimeout(700);
  await expect(tooltip(page)).toHaveCount(1);
  await button.tap();
  await expect(tooltip(page)).toHaveCount(0);
  await button.tap();
  await expect(tooltip(page)).toHaveCount(1);
  await page.getByRole('columnheader', { name: 'Name' }).tap({ position: { x: 4, y: 4 } });
  await expect(tooltip(page)).toHaveCount(0);
  // From one button to another: one panel at a time.
  await button.tap();
  await more(page, 'Ember').tap();
  await expect(tooltip(page)).toHaveCount(1);
  await expect(tooltip(page)).toHaveText('Export');
  await expect(rows(page).locator('input:checked')).toHaveCount(0);
});

test('tags: the panel follows a layout shift, stays in a smaller window, and closes on a scroll of the table @engines', async ({ page }) => {
  await open(page, TAGS);
  const button = more(page);
  await row(page, 'Amber').getByRole('checkbox').focus();
  await page.keyboard.press('Tab');
  const panel = await shown(page, HIDDEN);
  await expectAnchored(page, panel, button);
  const root = page.locator('#storybook-root');
  await root.evaluate((node) => node.insertAdjacentHTML('beforebegin', '<div id="shift" style="height:60px"></div>'));
  await expectAnchored(page, panel, button);
  await page.locator('#shift').evaluate((node) => node.remove());
  await expectAnchored(page, panel, button);
  for (const size of [{ width: 700, height: 420 }, { width: 420, height: 700 }]) {
    await page.setViewportSize(size);
    if ((await tooltip(page).count()) > 0) await expectAnchored(page, panel, button);
  }
  await page.setViewportSize({ width: 700, height: 420 });
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(tooltip(page)).toHaveCount(1);
  await page.locator('#storybook-root table').evaluate((table) => table.parentElement!.scrollBy(0, 60));
  await expect(tooltip(page)).toHaveCount(0);
});

test('tags: in a column too narrow for them the "+N" stays whole, and a short tag beside a long one too @engines', async ({ page }) => {
  await open(page, TAGS);
  const measure = () =>
    page.locator('#storybook-root tbody button').evaluateAll((buttons) =>
      buttons.map((button) => {
        const wrapper = button.closest('td')!.firstElementChild!.getBoundingClientRect();
        const r = button.getBoundingClientRect();
        return { width: r.width, whole: r.left >= wrapper.left - 0.5 && r.right <= wrapper.right + 0.5, cut: button.scrollWidth > button.clientWidth };
      }),
    );
  const vip = row(page, 'Ember').getByText('VIP');
  expect(await vip.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  for (const width of [150, 100, 60]) {
    await page.locator('#storybook-root table').evaluate((table, width) => {
      const index = [...table.querySelectorAll('thead th')].findIndex((th) => th.textContent!.includes('Tags'));
      const col = table.querySelectorAll('col')[index] as HTMLElement;
      col.style.width = `${width}px`;
      col.style.minWidth = `${width}px`;
    }, width);
    await expect.poll(() => page.getByRole('columnheader', { name: 'Tags' }).evaluate((th) => Math.round(th.getBoundingClientRect().width))).toBeLessThanOrEqual(width + 1);
    for (const button of await measure()) {
      expect(button.width, `at ${width}`).toBeGreaterThanOrEqual(24);
      expect(button, `at ${width}`).toMatchObject({ whole: true, cut: false });
    }
  }
});

test('tags: right to left, the "+N" is on the left of the tags and the panel stays by it', async ({ page }) => {
  await open(page, TAGS);
  await page.locator('html').evaluate((html) => html.setAttribute('dir', 'rtl'));
  const button = more(page);
  const first = await box(row(page, 'Amber').getByText('Urgent'));
  expect((await box(button)).x + (await box(button)).width).toBeLessThanOrEqual(first.x);
  await button.hover();
  await expectAnchored(page, await shown(page, HIDDEN), button);
  // A right-to-left tag has its own direction, in either page.
  expect(await row(page, 'Harbor').getByText('قابل للكسر').evaluate((node) => getComputedStyle(node).direction)).toBe('rtl');
});

test('tags: right to left, the tags in the panel read from the right @engines', async ({ page }) => {
  await open(page, TAGS);
  await page.locator('html').evaluate((html) => html.setAttribute('dir', 'rtl'));
  await more(page).click();
  const panel = await shown(page, HIDDEN);
  // The position of each word, whatever element holds it: two Latin tags are one left-to-right run unless isolated.
  const lefts = await panel.evaluate((node, words) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const found: number[] = [];
    while (walker.nextNode() && found.length < words.length) {
      const text = walker.currentNode;
      const at = text.textContent!.indexOf(words[found.length]!);
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(text, at);
      range.setEnd(text, at + words[found.length]!.length);
      found.push(range.getBoundingClientRect().left);
    }
    return found;
  }, HIDDEN.split(', '));
  expect(lefts).toHaveLength(2);
  expect(lefts[0]).toBeGreaterThan(lefts[1]!);
});

/** The WCAG contrast of the text of each node against everything painted behind it. */
const textContrasts = async (nodes: Locator): Promise<number[]> => {
  const colours = await nodes.evaluateAll((all) => {
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const paint = (layers: string[]) => {
      canvas.fillStyle = '#fff';
      canvas.fillRect(0, 0, 1, 1);
      for (const layer of layers) {
        canvas.fillStyle = layer;
        canvas.fillRect(0, 0, 1, 1);
      }
      return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    return all.map((node) => {
      const behind: string[] = [];
      for (let el: Element | null = node; el; el = el.parentElement) behind.unshift(getComputedStyle(el).backgroundColor);
      return [paint(behind), paint([...behind, getComputedStyle(node).color])] as const;
    });
  });
  return colours.map(([back, text]) => contrastRatio(back, text));
};

for (const [name, story, parts] of [
  ['link', LINK, ['tbody a']],
  ['tags', TAGS, ['tbody button', 'tbody [dir="auto"]']],
] as const) {
  test(`${name}: at least 4.5:1 on a row at rest, hovered, selected, and both`, async ({ page }) => {
    await open(page, story);
    const amber = row(page, 'Amber');
    const back = () => amber.evaluate((tr) => getComputedStyle(tr).backgroundColor);
    const check = async (state: string) => {
      for (const part of parts) {
        const ratios = await textContrasts(page.locator(`#storybook-root ${part}`));
        expect(ratios.length).toBeGreaterThan(3);
        for (const ratio of ratios) expect(ratio, `${part}, ${state}`).toBeGreaterThanOrEqual(4.5);
      }
    };
    const rest = await back();
    await check('at rest');
    await amber.getByRole('cell').nth(1).hover();
    await expect.poll(back).not.toBe(rest);
    await check('hovered');
    await amber.getByRole('checkbox').check();
    await settleMotion(page);
    await check('selected and hovered');
    await page.mouse.move(0, 0);
    await settleMotion(page);
    await check('selected');
  });
}

test('link and tags: readable in forced colours and in print', async ({ page }) => {
  for (const media of [{ forcedColors: 'active' }, { forcedColors: 'none', media: 'print' }] as const) {
    await page.emulateMedia(media);
    await open(page, LINK);
    const link = row(page, 'Birch').getByRole('link');
    await expect(link).toBeVisible();
    expect(await link.evaluate((node) => getComputedStyle(node).textDecorationLine)).toBe('underline');
    for (const ratio of await textContrasts(page.locator('#storybook-root tbody a'))) expect(ratio).toBeGreaterThanOrEqual(4.5);
    await open(page, TAGS);
    await expect(more(page)).toBeVisible();
    for (const ratio of await textContrasts(page.locator('#storybook-root tbody button'))) expect(ratio).toBeGreaterThanOrEqual(4.5);
    // The box of the button is a border, which forced colours and a print without backgrounds keep.
    expect(await more(page).evaluate((node) => [getComputedStyle(node).borderTopStyle, getComputedStyle(node).borderTopWidth])).toEqual(['solid', '1px']);
  }
});

test('tags: no violation with the panel open, and no panel left behind when the row goes', async ({ page }) => {
  await open(page, TAGS);
  await more(page).click();
  await expect(tooltip(page)).toHaveCount(1);
  await expectNoA11yViolations(page);
  await page.keyboard.press('Escape');
  await more(page).focus();
  await page.keyboard.press('Enter');
  await expect(tooltip(page)).toHaveCount(1);
  await page.locator('#storybook-root input:not([type="checkbox"])').first().fill('Birch');
  await expect(rows(page)).toHaveCount(1);
  await expect(tooltip(page)).toHaveCount(0);
  await expect(page.locator('[data-radix-popper-content-wrapper]')).toHaveCount(0);
});

test('tags: at the same height in every row, with and without the "+N"', async ({ page }) => {
  await open(page, TAGS);
  const middles = await page.locator('#storybook-root tbody td > div > span > span:first-child').evaluateAll((lists) =>
    lists.map((list) => {
      const [tags, tr] = [list.getBoundingClientRect(), list.closest('tr')!.getBoundingClientRect()];
      return tags.top + tags.height / 2 - tr.top - tr.height / 2;
    }),
  );
  expect(middles).toHaveLength(7);
  for (const middle of middles) expect(Math.abs(middle)).toBeLessThanOrEqual(0.5);
});
