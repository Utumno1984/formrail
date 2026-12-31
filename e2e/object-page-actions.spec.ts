import { devices, expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { settle } from './helpers/motion';
import { expectPlayToPass, gotoStory } from './helpers/story';

// #1185, part 2: the actions of the header as data, the ones that do not fit behind "⋯".
const DOCS = 'floorplans-object-page-header-actions--';
const DATA = 'internal-objectpageheaderfixtures--actions-as-data';
const MATRIX = 'internal-objectpageheaderfixtures--actions-matrix';

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Page actions' });
const more = (page: Page) => page.getByRole('button', { name: /^More actions, \d+$/, includeHidden: true });
const button = (page: Page, name: string) => bar(page).getByRole('button', { name, exact: true });
/** The buttons of the bar; "⋯" is the number of actions behind it. */
const line = (page: Page) =>
  page.locator('[role="toolbar"] > button').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')?.replace('More actions, ', '+') ?? el.textContent!));
const frames = (page: Page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const size = async (page: Page, width: number, height: number) => {
  await page.setViewportSize({ width, height });
  await frames(page);
};
/** Updates the args of the story as the Controls panel does (no remount). */
const setArgs = async (page: Page, updatedArgs: Record<string, unknown>) => {
  await page.evaluate((args) => {
    const w = window as unknown as {
      __STORYBOOK_ADDONS_CHANNEL__: { emit: (e: string, p: unknown) => void };
      __STORYBOOK_PREVIEW__: { currentRender: { id: string } };
    };
    w.__STORYBOOK_ADDONS_CHANNEL__.emit('updateStoryArgs', { storyId: w.__STORYBOOK_PREVIEW__.currentRender.id, updatedArgs: args });
  }, updatedArgs);
  await frames(page);
};
const scrollTo = async (page: Page, top: number) => {
  await page.locator('[data-object-page-scroller]').evaluate((el, y) => (el.scrollTop = y), top);
  await frames(page);
};
const condense = async (page: Page) => {
  await scrollTo(page, 1_000_000);
  await expect(page.locator('.rop-op-header')).toHaveAttribute('data-object-page-condensed', '');
};
/** Counts the "ResizeObserver loop" errors, which are events of the window. Before `gotoStory`. */
const trackLoops = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { loops: string[] };
    w.loops = [];
    window.addEventListener('error', (event) => /ResizeObserver loop/.test(event.message) && w.loops.push(`${innerWidth}px`));
  });
const loops = (page: Page) => page.evaluate(() => (window as unknown as { loops: string[] }).loops);

test.describe('Object Page: the header actions as data (#1185)', () => {
  test('the Playground play function passes; axe is clean, with the menu open too', async ({ page }) => {
    await expectPlayToPass(page, `${DOCS}playground`);
    await expectNoA11yViolations(page);
    await expectPlayToPass(page, `${DOCS}menu-open`);
    await expectNoA11yViolations(page);
  });

  // Letters of another font are some per cent wider or narrower: 0.05em on each is about 10%.
  for (const [lang, spacing] of [['en', '0'], ['en', '0.05em'], ['en', '-0.05em'], ['ar', '0'], ['ar', '0.05em']] as const) {
    test(`120 headers are never taller than with the actions as buttons (${lang}, letters ${spacing}) @engines`, async ({ page }) => {
      test.setTimeout(120_000);
      await size(page, 375, 800);
      await gotoStory(page, MATRIX, `lang:${lang}`);
      await page.addStyleTag({ content: `* { letter-spacing: ${spacing} !important }` });
      const taller: string[] = [];
      let lower = 0;
      for (const width of [320, 375, 412, 480, 560, 600, 639, 640, 700, 768, 1280]) {
        await size(page, width, 800);
        const cases = await page.locator('[data-case]').evaluateAll((els) =>
          els.map((el) => ({ name: el.getAttribute('data-case')!, height: el.querySelector('.rop-op-header')!.getBoundingClientRect().height })),
        );
        expect(cases).toHaveLength(240);
        for (let i = 0; i < cases.length; i += 2) {
          const by = cases[i]!.height - cases[i + 1]!.height;
          if (by > 0.5) taller.push(`${width}px, ${cases[i]!.name}: ${cases[i + 1]!.height} -> ${cases[i]!.height}`);
          if (by < -0.5) lower += 1;
        }
      }
      expect(taller).toEqual([]);
      expect(lower).toBeGreaterThan(100);
    });
  }

  test('1280, 375, 1280px: the same actions are back; the primary never leaves @engines', async ({ page }) => {
    await size(page, 1280, 800);
    await gotoStory(page, DATA);
    const wide = await line(page);
    expect(wide).toEqual(['Edit', 'Duplicate', 'Export', '+1', 'Approve']);
    await size(page, 375, 800);
    expect(await line(page)).toEqual(['+4', 'Approve']);
    await size(page, 1280, 800);
    expect(await line(page)).toEqual(wide);
  });

  test('the natural header and its one row have the same actions, and nothing is split again @engines', async ({ page }) => {
    await size(page, 375, 667);
    await gotoStory(page, DATA);
    const before = await line(page);
    await bar(page).evaluate((el) => {
      const w = window as unknown as { splits: number };
      w.splits = 0;
      new MutationObserver(() => (w.splits += 1)).observe(el, { childList: true });
    });
    for (let i = 0; i < 20; i += 1) {
      await condense(page);
      expect(await line(page)).toEqual(before);
      await scrollTo(page, 0);
      await expect(page.locator('.rop-op-header')).not.toHaveAttribute('data-object-page-condensed');
    }
    expect(await page.evaluate(() => (window as unknown as { splits: number }).splits)).toBe(0);
  });

  // What the one row shows: the actions whole, with no scroll of their own, and some of the title.
  const row = (page: Page) =>
    page.locator('.rop-op-header').evaluate((el) => {
      const slot = el.children[1]!;
      const title = el.querySelector('h1')!.getBoundingClientRect();
      const buttons = [...slot.querySelectorAll('button')].map((b) => b.getBoundingClientRect());
      const broken = [...slot.querySelectorAll('button')].some((b) => {
        const walker = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        while (walker.nextNode()) {
          for (const word of (walker.currentNode as Text).data.matchAll(/\S+/g)) {
            range.setStart(walker.currentNode, word.index);
            range.setEnd(walker.currentNode, word.index + word[0].length);
            if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) return true;
          }
        }
        return false;
      });
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      return {
        sideways: slot.scrollWidth - slot.clientWidth,
        out: buttons.filter((b) => b.left < 0 || b.right > innerWidth || b.top < 0).length,
        // 4px of room on each side of the title, for its focus line.
        title: (title.width - 8) / rem,
        over: buttons.filter((b) => b.left < title.right - 4.5 && b.right > title.left + 4.5 && b.top < title.bottom - 4.5 && b.bottom > title.top + 4.5).length,
        broken,
        page: document.documentElement.scrollWidth - innerWidth,
      };
    });

  for (const [width, height] of [[320, 667], [375, 667], [412, 830], [667, 375]] as const) {
    for (const back of [false, true]) {
      test(`the one row at ${width}x${height}${back ? ', with the arrow' : ''}: the actions are whole and the title keeps 5rem @engines`, async ({ page }) => {
        await size(page, width, height);
        await gotoStory(page, DATA, `back:!${back}`);
        for (const labels of [['Approve and pay the bills!', 'Edit', 'Duplicate'], ['Request more information!', 'Put on hold', 'Print the summary sheet', 'Export', 'Delete~'], ['Approve!']]) {
          await setArgs(page, { labels });
          await condense(page);
          const seen = await row(page);
          expect(seen, labels.join()).toMatchObject({ sideways: 0, out: 0, over: 0, broken: false, page: 0 });
          expect(seen.title, labels.join()).toBeGreaterThanOrEqual(5);
          await scrollTo(page, 0);
          await expect(page.locator('.rop-op-header')).not.toHaveAttribute('data-object-page-condensed');
        }
      });
    }
  }

  for (const width of [320, 375]) {
    for (const back of [false, true]) {
      test(`text at 200% at ${width}px${back ? ', with the arrow' : ''}: no broken word, and the title keeps 5rem in the one row @engines`, async ({ page }) => {
        await size(page, width, 667);
        await gotoStory(page, DATA, `back:!${back}`);
        await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
        await frames(page);
        expect(await line(page)).toEqual(['+4', 'Approve']);
        expect(await row(page)).toMatchObject({ sideways: 0, out: 0, broken: false, page: 0 });
        await condense(page);
        const seen = await row(page);
        expect(seen).toMatchObject({ sideways: 0, out: 0, over: 0, broken: false, page: 0 });
        expect(seen.title).toBeGreaterThanOrEqual(5);
      });
    }
  }

  test('right to left: the primary at the end, "⋯" before it, in both forms @engines', async ({ page }) => {
    await size(page, 375, 667);
    await gotoStory(page, DATA, 'dir:rtl;back:!true');
    const order = async () => (await more(page).boundingBox())!.x - (await button(page, 'Approve').boundingBox())!.x;
    expect(await order()).toBeGreaterThan(0);
    await condense(page);
    expect(await order()).toBeGreaterThan(0);
    expect(await row(page)).toMatchObject({ sideways: 0, out: 0, over: 0 });
    await more(page).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(button(page, 'Approve')).toBeFocused();
  });

  test('the rows of the panel are at least 44px under a mouse; a panel at 639px, a menu from 640px @engines', async ({ page }) => {
    await size(page, 639, 700);
    await gotoStory(page, DATA, 'labels[0]:Edit;labels[1]:Archive?;labels[2]:Delete~');
    await more(page).click();
    const menu = page.getByRole('menu');
    await expect(menu).toHaveAttribute('data-presentation', 'sheet');
    const items = page.getByRole('menuitem').filter({ hasText: /./ });
    for (const height of await items.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))) expect(height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press('Escape');
    await expect(more(page)).toBeFocused();
    await size(page, 640, 700);
    await more(page).click();
    await expect(menu).not.toHaveAttribute('data-presentation');
  });

  test('an unavailable action behind "⋯" is reached, says why and does nothing', async ({ page }) => {
    await size(page, 320, 667);
    await gotoStory(page, DATA);
    await setArgs(page, { labels: ['Request more information!', 'Archive?', 'Delete~'] });
    await more(page).focus();
    await page.keyboard.press('Enter');
    const archive = page.getByRole('menuitem', { name: 'Archive' });
    await expect(archive).toBeFocused();
    await expect(archive).toHaveAccessibleDescription('Only the owner can do this');
    await page.keyboard.press('Enter');
    await expect(archive).toBeVisible();
    await expect(page.getByRole('menuitem').filter({ hasText: /./ }).last()).toHaveText('Delete');
  });

  for (const width of [375, 1280]) {
    test(`a dialog opened from "⋯" and cancelled gives the focus back to it (${width}px) @engines`, async ({ page }) => {
      await size(page, width, 800);
      await gotoStory(page, DATA);
      await more(page).focus();
      await page.keyboard.press('Enter');
      await page.getByRole('menuitem', { name: 'Delete' }).press('Enter');
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.getByRole('button', { name: 'Cancel' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(more(page)).toBeFocused();
    });
  }

  for (const [from, to] of [[[375, 667], [667, 375]], [[667, 375], [375, 667]]] as const) {
    test(`the phone turned from ${from.join('x')} with the menu open: same form, same item, the primary in view, the focus back on "⋯" @engines`, async ({ page }) => {
      await size(page, ...from);
      await gotoStory(page, DATA);
      const before = await line(page);
      await more(page).focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('ArrowDown');
      const form = await page.getByRole('menu').getAttribute('data-presentation');
      const item = await page.locator(':focus').textContent();
      await size(page, ...to);
      expect(await page.getByRole('menu').getAttribute('data-presentation')).toBe(form);
      await expect(page.locator(':focus')).toHaveText(item!);
      expect(await line(page)).toEqual(before);
      const primary = (await page.locator('[role="toolbar"] > button').last().boundingBox())!;
      expect(primary.x).toBeGreaterThanOrEqual(0);
      expect(primary.x + primary.width).toBeLessThanOrEqual(to[0]);
      await page.keyboard.press('Escape');
      await expect(more(page)).toBeFocused();
      await expect(button(page, 'Approve')).toBeInViewport({ ratio: 1 });
    });
  }

  test('a focused action that goes behind "⋯" gives it the focus; "⋯" that goes away gives it to an action, never the primary @engines', async ({ page }) => {
    await size(page, 1280, 800);
    await gotoStory(page, DATA);
    await setArgs(page, { labels: ['Edit', 'Duplicate', 'Export', 'Approve!'] });
    expect(await line(page)).toEqual(['Edit', 'Duplicate', 'Export', 'Approve']);
    await button(page, 'Export').focus();
    await size(page, 375, 800);
    await expect(more(page)).toBeFocused();
    await size(page, 1280, 800);
    await expect(button(page, 'Export')).toBeFocused();
  });

  // The room changes with the menu open: the press that closes it is followed by another split of the line, in which another
  // button takes the place of the one that was pressed.
  for (const [name, from, to, pressed, before, after] of [
    ['wider', 640, 1280, 'Edit', ['Edit', '+3', 'Approve'], ['Edit', 'Duplicate', 'Export', '+1', 'Approve']],
    ['narrower', 1280, 640, 'Duplicate', ['Edit', 'Duplicate', 'Export', '+1', 'Approve'], ['Edit', '+3', 'Approve']],
  ] as const) {
    test(`the header gets ${name} with the menu open: a double click on an action is two clicks on it @engines`, async ({ page }) => {
      await size(page, from, 800);
      await gotoStory(page, DATA);
      expect(await line(page)).toEqual(before);
      await page.evaluate(() => {
        const w = window as unknown as { ran: string[] };
        w.ran = [];
        document.addEventListener('click', (event) => w.ran.push((event.target as Element).closest('button')?.textContent || 'nothing'), true);
      });
      await more(page).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('menu')).toBeVisible();
      await size(page, to, 800);
      expect(await line(page)).toEqual(before);
      const box = (await page.locator('[role="toolbar"] > button', { hasText: pressed }).boundingBox())!;
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      await page.mouse.click(x, y, { delay: 40 });
      await frames(page);
      await page.mouse.click(x, y, { delay: 40, clickCount: 2 });
      expect(await page.evaluate(() => (window as unknown as { ran: string[] }).ran)).toEqual([pressed, pressed]);
      await expect.poll(() => line(page)).toEqual(after);
    });
  }

  test('a page that is hidden, then shown at another width, is split for that width @engines', async ({ page }) => {
    await size(page, 1280, 800);
    await gotoStory(page, DATA);
    const wide = await line(page);
    const root = page.locator('#storybook-root');
    await root.evaluate((el) => (el.style.display = 'none'));
    await size(page, 375, 800);
    await root.evaluate((el) => (el.style.display = ''));
    await expect.poll(() => line(page)).toEqual(['+4', 'Approve']);
    await root.evaluate((el) => (el.style.display = 'none'));
    await size(page, 1280, 800);
    await root.evaluate((el) => (el.style.display = ''));
    await expect.poll(() => line(page)).toEqual(wide);
  });

  test('on paper: the actions in view, without "⋯"', async ({ page }) => {
    await size(page, 1280, 800);
    await gotoStory(page, DATA);
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('[data-rop-overflow-more]')).toBeHidden();
    await expect(button(page, 'Edit')).toBeVisible();
    await expect(button(page, 'Approve')).toBeVisible();
  });

  test('on a phone, in a row of their own, the primary fills it and "⋯" stays square @engines', async ({ page }) => {
    await size(page, 375, 667);
    await gotoStory(page, DATA);
    const [dots, primary, slot] = [(await more(page).boundingBox())!, (await button(page, 'Approve').boundingBox())!, (await bar(page).boundingBox())!];
    expect(slot.width).toBeCloseTo(343, 0);
    expect([dots.width, dots.height, primary.height]).toEqual([36, 36, 36]);
    expect(primary.width).toBeCloseTo(343 - 36 - 8, 0);
  });
});

test.describe('Object Page: the header actions with a scrollbar that takes room', () => {
  test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

  // The height of the content at which the scrollbar comes or goes with the split: about the height of the page.
  for (const sectionHeight of [105, 125]) {
    test(`from 320 to 1280px, one px at a time (content of ${sectionHeight}px): one split at most for each width, and no loop`, async ({ page }) => {
      test.setTimeout(180_000);
      await trackLoops(page);
      await size(page, 320, 700);
      await gotoStory(page, DATA, `sectionHeight:${sectionHeight}`);
      await bar(page).evaluate((el) => {
        const w = window as unknown as { seen: Record<string, string[]> };
        w.seen = {};
        const read = () => [...el.children].map((child) => child.getAttribute('aria-label') ?? child.textContent).join();
        let last = read();
        new MutationObserver(() => {
          const now = read();
          if (now !== last) (w.seen[innerWidth] ??= []).push((last = now));
        }).observe(el, { childList: true });
      });
      for (const step of [1, -1]) {
        for (let i = 0; i <= 960; i += 1) await size(page, step > 0 ? 320 + i : 1280 - i, 700);
        const seen = await page.evaluate(() => {
          const w = window as unknown as { seen: Record<string, string[]> };
          const all = w.seen;
          w.seen = {};
          return all;
        });
        expect(Object.keys(seen).length).toBeGreaterThanOrEqual(3);
        expect(Object.entries(seen).filter(([, splits]) => splits.length > 1)).toEqual([]);
      }
      expect(await loops(page)).toEqual([]);
    });
  }
});

test.describe('Object Page: the header actions under a finger', () => {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { defaultBrowserType: _ignored, ...phone } = devices['Pixel 5'];
  test.use({ ...phone, viewport: { width: 375, height: 667 } });

  test('"⋯" has an area of 44x44 that does not cover the primary, in both forms, and is no taller', async ({ page }) => {
    await gotoStory(page, DATA);
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'precondition').toBe(true);
    for (const condensed of [false, true]) {
      if (condensed) await condense(page);
      const area = await more(page).evaluate((el) => {
        const { left, right, top, bottom, height } = el.getBoundingClientRect();
        const [x, y] = [(left + right) / 2, (top + bottom) / 2];
        const hit = (dx: number, dy: number) => el.contains(document.elementFromPoint(x + dx, y + dy));
        const primary = el.nextElementSibling!.getBoundingClientRect();
        return {
          height,
          all: [hit(-21.5, 0), hit(21.5, 0), hit(0, -21.5), hit(0, 21.5)],
          primary: el.nextElementSibling!.contains(document.elementFromPoint(primary.left + 1, y)),
        };
      });
      expect(area).toEqual({ height: 36, all: [true, true, true, true], primary: true });
    }
  });

  test('lifting the finger that opened the panel selects nothing', async ({ page }) => {
    await gotoStory(page, DATA);
    await setArgs(page, { labels: ['Approve!', 'Delete~'] });
    await more(page).tap();
    await settle(page.getByRole('menu'));
    await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Are you sure?' })).toHaveCount(0);
  });
});
