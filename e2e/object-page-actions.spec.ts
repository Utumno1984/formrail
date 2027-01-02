import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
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
/** The size of the text, in per cent, as set for the page. */
const textSize = async (page: Page, percent: number) => {
  await page.evaluate((value) => (document.documentElement.style.fontSize = `${value}%`), percent);
  await frames(page);
};
const condense = async (page: Page) => {
  await scrollTo(page, 1_000_000);
  await expect(page.locator('.rop-op-header')).toHaveAttribute('data-object-page-condensed', '');
};
test.describe('Object Page: the header actions as data (#1185)', () => {
  test('the Playground play function passes; axe is clean, with the menu open too', async ({ page }) => {
    await expectPlayToPass(page, `${DOCS}playground`);
    await expectNoA11yViolations(page);
    await expectPlayToPass(page, `${DOCS}menu-open`);
    await expectNoA11yViolations(page);
  });

  // Letters of another font are some per cent wider or narrower: 0.05em on each is about 10%.
  const WIDTHS = [320, 375, 412, 480, 560, 600, 639, 640, 700, 768, 1280];
  const WIDTHS_LARGE_TEXT = [320, 375, 412, 480, 639, 640, 768, 960, 1280];
  for (const [lang, spacing, texts, back] of [
    ['en', '0', [100], false],
    ['en', '0.05em', [100], false],
    ['en', '-0.05em', [100], false],
    ['ar', '0', [100], false],
    ['ar', '0.05em', [100], false],
    ['en', '0', [100], true],
    ['en', '0', [150, 200], false],
    ['en', '0', [150, 200], true],
  ] as const) {
    for (const title of [1, 2, 3, 4, 5]) {
      test(`24 headers with title ${title} are never taller than with the actions as buttons (${lang}, letters ${spacing}, text at ${texts.join(' and ')}%${back ? ', with the arrow' : ''}) @engines`, async ({ page }) => {
        test.slow();
        await size(page, 375, 800);
        await gotoStory(page, MATRIX, `lang:${lang};title:${title};back:!${back}`);
        await page.addStyleTag({ content: `* { letter-spacing: ${spacing} !important }` });
        const taller: string[] = [];
        for (const text of texts) {
          await textSize(page, text);
          let lower = 0;
          for (const width of text > 100 ? WIDTHS_LARGE_TEXT : WIDTHS) {
            await size(page, width, 800);
            const cases = await page.locator('[data-case]').evaluateAll((els) =>
              els.map((el) => ({ name: el.getAttribute('data-case')!, height: el.querySelector('.rop-op-header')!.getBoundingClientRect().height })),
            );
            expect(cases).toHaveLength(48);
            for (let i = 0; i < cases.length; i += 2) {
              const by = cases[i]!.height - cases[i + 1]!.height;
              if (by > 0.5) taller.push(`${text}%, ${width}px, ${cases[i]!.name}: ${cases[i + 1]!.height} -> ${cases[i]!.height}`);
              if (by < -0.5) lower += 1;
            }
          }
          expect(lower).toBeGreaterThan(20);
        }
        expect(taller).toEqual([]);
      });
    }
  }

  test('1280, 375, 1280px: the same actions are back; the primary never leaves @engines', async ({ page }) => {
    await size(page, 1280, 800);
    await gotoStory(page, DATA);
    // What the actions ask for does not depend on the row they fill on a phone.
    const all = () => page.locator('.rop-op-header').evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue('--rop-object-page-actions-all')));
    const wide = await line(page);
    expect(wide).toEqual(['Edit', 'Duplicate', 'Export', '+1', 'Approve']);
    const natural = await all();
    await size(page, 375, 800);
    expect(await line(page)).toEqual(['+4', 'Approve']);
    await setArgs(page, { labels: ['Edit', 'Duplicate', 'Export', 'Approve!', 'Delete ~'] });
    expect(Math.abs((await all()) - natural)).toBeLessThan(8);
    await setArgs(page, { labels: ['Edit', 'Duplicate', 'Export', 'Approve!', 'Delete~'] });
    await size(page, 1280, 800);
    expect(await line(page)).toEqual(wide);
  });

  // Labels wider than the row of a phone (the bar shrinks to it, and they wrap) and narrower ones: not while they are measured.
  test('actions measured on a phone are as wide as on a desktop @engines', async ({ page }) => {
    const all = () => page.locator('.rop-op-header').evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue('--rop-object-page-actions-all')));
    await size(page, 1280, 800);
    await gotoStory(page, DATA);
    for (const labels of [
      ['Request more information from the supplier and its bank!', 'Put on hold until the next meeting', 'Print'],
      // Less than the row, which they fill.
      ['Edit!', 'Export'],
    ]) {
      await size(page, 1280, 800);
      await setArgs(page, { labels });
      const wide = await all();
      await size(page, 375, 800);
      await setArgs(page, { labels: ['Approve!'] });
      await setArgs(page, { labels });
      // The two sizes have the same text: only parts of a pixel.
      expect(Math.abs((await all()) - wide), labels.join()).toBeLessThan(2);
    }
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

  // At a larger text, and beside a label on two lines, "⋯" was of another height than the action next to it, and the header taller for it.
  for (const text of [100, 150, 200]) {
    for (const back of [false, true]) {
      test(`"⋯" is as tall as the actions beside it in both forms, with the text at ${text}%${back ? ' and the arrow' : ''} @engines`, async ({ page }) => {
        test.slow();
        await gotoStory(page, DATA, `back:!${back}`);
        await textSize(page, text);
        let wrapped = 0;
        for (const labels of [['Edit', 'Duplicate', 'Export', 'Approve!', 'Delete~'], ['Request more information!', 'Put on hold', 'Export', 'Delete~']]) {
          await setArgs(page, { labels });
          for (const [width, height] of [[320, 667], [375, 667], [412, 830], [667, 375], [768, 800], [1280, 800]] as const) {
            await size(page, width, height);
            for (const top of [0, 1_000_000]) {
              await scrollTo(page, top);
              const where = `${labels[0]}, ${width}px, scrolled to ${top}`;
              const boxes = await page.locator('[role="toolbar"] > button').evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((box) => [box.width, box.height] as const));
              const tallest = Math.max(...boxes.map((box) => box[1]));
              for (const box of boxes) expect(box[1], where).toBeCloseTo(tallest, 1);
              // One line of text, its padding and its border.
              const oneLine = (20 * text) / 100 + 16;
              expect((await more(page).boundingBox())!.width, where).toBeCloseTo(oneLine, 1);
              if (tallest > oneLine + 0.5) wrapped += 1;
            }
          }
        }
        // At 100% the actions leave the row of the title before a label wraps.
        if (text === 100) expect(wrapped).toBe(0);
        else expect(wrapped, 'precondition: a label on two lines').toBeGreaterThan(0);
      });
    }
  }

  test('only destructive actions: "⋯" alone is a square as tall as a button @engines', async ({ page }) => {
    await size(page, 375, 667);
    await gotoStory(page, DATA);
    await setArgs(page, { labels: ['Delete~', 'Erase~'] });
    for (const [text, side] of [[100, 36], [200, 56]] as const) {
      await textSize(page, text);
      const box = (await more(page).boundingBox())!;
      expect([box.width, box.height]).toEqual([side, side]);
    }
  });

  // The header is a size container, which has no natural width: a page as wide as its content was some 260px wide.
  for (const [name, style, aside] of [
    ['a flex item', 'display:flex', 0],
    ['a flex item in right to left', 'display:flex;direction:rtl', 0],
    ['fit-content', 'width:fit-content', 0],
    ['max-content', 'width:max-content', 0],
    ['a centred grid item', 'display:grid;justify-items:center', 0],
    ['a flex item beside a sidebar', 'display:flex', 200],
    ['a grid item beside a sidebar', 'display:grid;grid-template-columns:auto 1fr', 200],
  ] as const) {
    test(`a page as wide as its content (${name}) takes the room there is, and nothing scrolls sideways @engines`, async ({ page }) => {
      await size(page, 1280, 800);
      await gotoStory(page, DATA);
      await page.locator('.rop-op-header').evaluate((header, [css, side]) => {
        const around = header.closest('[data-object-page-scroller]')!.parentElement!.parentElement!.parentElement!;
        around.style.cssText += `;${css}`;
        if (!side) return;
        const sidebar = document.createElement('div');
        sidebar.style.cssText = `width:${side}px;flex:none`;
        around.prepend(sidebar);
      }, [style, aside] as const);
      for (const width of [320, 375, 639, 640, 768, 1280]) {
        await size(page, width, 800);
        const box = (await page.locator('.rop-op-header').boundingBox())!;
        expect(box.width, `${width}px`).toBeCloseTo(width - aside, 0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px`).toBe(0);
      }
    });
  }

  test('a font that comes after the page: the actions are measured and split again @engines', async ({ page }) => {
    await size(page, 1280, 800);
    await gotoStory(page, DATA);
    const before = await line(page);
    expect(before).toEqual(['Edit', 'Duplicate', 'Export', '+1', 'Approve']);
    // A font of the repository, twice as wide, so that the installed ones do not matter.
    const manager = dirname(createRequire(join(process.cwd(), 'package.json')).resolve('storybook/package.json'));
    let send = () => {};
    const asked = new Promise<void>((resolve) => (send = resolve));
    await page.route('**/late.woff2', async (route) => {
      await asked;
      await route.fulfill({ path: join(manager, 'assets/browser/nunito-sans-regular.woff2'), contentType: 'font/woff2' });
    });
    await page.addStyleTag({
      content: `@font-face { font-family: Late; src: url('/late.woff2'); size-adjust: 200%; font-display: swap }
        [role='toolbar'] > button, [role='toolbar'] > button * { font-family: Late, sans-serif !important }`,
    });
    await frames(page);
    expect(await line(page)).toEqual(before);
    send();
    await expect.poll(() => line(page)).toEqual(['Edit', 'Duplicate', '+2', 'Approve']);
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
        // Under something else, at its middle.
        covered: [...slot.querySelectorAll('button')].filter((b, i) => {
          const { left, right, top, bottom } = buttons[i]!;
          return bottom < innerHeight && !b.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
        }).length,
        out: buttons.filter((b) => b.left < 0 || b.right > innerWidth || b.top < 0).length,
        // 4px of room on each side of the title, for its focus line.
        title: (title.width - 8) / rem,
        // The title on a line of its own, over the actions.
        own: title.top + rem < buttons[0]!.top,
        /** The most lines of text in an action. */
        lines: Math.max(...buttons.map((b) => Math.round((b.height - 16) / (1.25 * rem)))),
        // Past the edge of the row they are in, at its start too, where no scroll gets to.
        cut: buttons.filter((b) => b.left < slot.getBoundingClientRect().left - 0.5 || b.right > slot.getBoundingClientRect().right + 0.5).length,
        over: buttons.filter((b) => b.left < title.right - 4.5 && b.right > title.left + 4.5 && b.top < title.bottom - 4.5 && b.bottom > title.top + 4.5).length,
        broken,
        page: document.documentElement.scrollWidth - innerWidth,
      };
    });

  for (const [width, height] of [[320, 667], [375, 667], [412, 830], [667, 375]] as const) {
    for (const back of [false, true]) {
      test(`the one row at ${width}x${height}${back ? ', with the arrow' : ''}: the actions are whole no label wraps beside the title, which keeps 7.5rem @engines`, async ({ page }) => {
        await size(page, width, height);
        await gotoStory(page, DATA, `back:!${back}`);
        for (const labels of [['Approve and pay the bills!', 'Edit', 'Duplicate'], ['Request more information!', 'Put on hold', 'Print the summary sheet', 'Export', 'Delete~'], ['Approve!']]) {
          await setArgs(page, { labels });
          await condense(page);
          const seen = await row(page);
          expect(seen, labels.join()).toMatchObject({ sideways: 0, covered: 0, out: 0, over: 0, broken: false, page: 0 });
          expect(seen.title, labels.join()).toBeGreaterThanOrEqual(7.5);
          expect(seen.lines === 1 || seen.own, labels.join()).toBe(true);
          await scrollTo(page, 0);
          await expect(page.locator('.rop-op-header')).not.toHaveAttribute('data-object-page-condensed');
        }
      });
    }
  }

  test('no label wraps beside the title for a fraction of a pixel, at any width about the one where the title leaves the row @engines', async ({ page }) => {
    await size(page, 370, 667);
    await gotoStory(page, DATA, 'back:!true;title:Replacement of the cooling units in the north warehouse for the whole group');
    await setArgs(page, { labels: ['Edit', 'Duplicate', 'Export', 'Approve and pay!', 'Delete~'] });
    const forms = new Set<boolean>();
    for (let width = 370; width <= 380; width += 1) {
      await size(page, width, 667);
      await condense(page);
      const seen = await row(page);
      expect(seen.lines, `${width}px`).toBe(1);
      // On a line of its own the title has all of it, but the arrow.
      if (seen.own) expect(seen.title, `${width}px`).toBeGreaterThan((width - 32) / 16 - 2.5);
      forms.add(seen.own);
    }
    expect(forms.size, 'precondition: both forms').toBe(2);
  });

  test('the one row gives the actions more than half of it before a label wraps @engines', async ({ page }) => {
    await size(page, 412, 830);
    await gotoStory(page, DATA);
    await setArgs(page, { labels: ['Request more information!', 'Put on hold', 'Export'] });
    await condense(page);
    const box = (await button(page, 'Request more information').boundingBox())!;
    expect(box.height).toBe(36);
    expect((await more(page).boundingBox())!.width + box.width, 'precondition').toBeGreaterThan((412 - 32) / 2);
  });

  for (const width of [320, 375]) {
    for (const back of [false, true]) {
      test(`text at 200% at ${width}px${back ? ', with the arrow' : ''}: no broken word, and the title has a line of its own @engines`, async ({ page }) => {
        await size(page, width, 667);
        await gotoStory(page, DATA, `back:!${back}`);
        await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
        await frames(page);
        expect(await line(page)).toEqual(['+4', 'Approve']);
        expect(await row(page)).toMatchObject({ sideways: 0, covered: 0, out: 0, broken: false, page: 0 });
        await condense(page);
        const seen = await row(page);
        expect(seen).toMatchObject({ sideways: 0, covered: 0, out: 0, over: 0, broken: false, page: 0, own: true });
        // The whole line, but the arrow.
        expect(seen.title).toBeGreaterThanOrEqual((width - 64) / 32 - (back ? 2 : 0) - 0.05);
      });
    }
  }

  // A word of the main action longer than what the row has for it: "⋯" was cut at the start of the row, or out of the screen.
  const WORDS = ['Countersignature', 'Telecommunications', 'Acknowledge receipt', 'Request more information', 'Donaudampfschifffahrtskapitaen', 'Genehmigen und abschließen'];
  for (const back of [false, true]) {
    for (const dir of ['', 'rtl']) {
      for (const text of [100, 150, 175, 200]) {
        test(`"⋯" and a main action with a long word are whole${back ? ', with the arrow' : ''}${dir && ', right to left'}, text at ${text}%: the title gives up 1rem, then its place, and the word breaks last @engines`, async ({ page }) => {
          test.slow();
          await size(page, 320, 667);
          await gotoStory(page, DATA, `back:!${back}${dir && `;dir:${dir}`}`);
          await textSize(page, text);
          const rem = (16 * text) / 100;
          const forms = new Set<string>();
          for (const word of WORDS) {
            await setArgs(page, { labels: [`${word}!`, 'Edit', 'Duplicate', 'Delete~'] });
            // One word at every 6px too: the title between 8.5rem and 7.5 is a matter of 16px, which the four widths can miss.
            const every = text === 100 && word === 'Telecommunications' ? Array.from({ length: 21 }, (_, i) => 290 + 6 * i) : [];
            for (const width of [320, 360, 375, 412, ...every]) {
              await size(page, width, 667);
              const room = width - 2 * rem;
              // "⋯", the gap, and the longest word with its border, without its padding.
              const least = await button(page, word).evaluate((el) => {
                const copy = el.cloneNode(true) as HTMLElement;
                copy.style.cssText = 'position:absolute;padding-inline:0!important;min-width:0!important;width:min-content;overflow-wrap:normal;white-space:normal';
                el.ownerDocument.body.append(copy);
                const { width } = copy.getBoundingClientRect();
                copy.remove();
                return width;
              }) + 1.25 * rem + 16 + 0.5 * rem;
              // The same with the whole label on one line, and its padding.
              const line = await button(page, word).evaluate((el) => {
                const copy = el.cloneNode(true) as HTMLElement;
                copy.style.cssText = 'position:absolute;padding-inline:0.875rem!important;width:max-content;white-space:nowrap!important';
                el.ownerDocument.body.append(copy);
                const { width } = copy.getBoundingClientRect();
                copy.remove();
                return width;
              }) + 1.25 * rem + 16 + 0.5 * rem;
              for (const top of [0, 1_000_000]) {
                await scrollTo(page, top);
                const where = `${word}, ${width}px, scrolled to ${top}`;
                const seen = await row(page);
                expect(seen, where).toMatchObject({ sideways: 0, covered: 0, out: 0, cut: 0, over: 0, page: 0 });
                expect((await more(page).boundingBox())!.width, where).toBeCloseTo(1.25 * rem + 16, 1);
                // 4px at each side of the label, scaled with the text: the least of its padding.
                const over = least + 0.5 * rem - room;
                // At the very edge the parts of a pixel decide, and they differ per engine and font.
                if (Math.abs(over) > 1) expect(seen.broken, where).toBe(over > 0);
                if (!top) continue;
                await expect(page.locator('.rop-op-header')).toHaveAttribute('data-object-page-condensed', '');
                const title = (await page.locator('.rop-op-header h1').boundingBox())!;
                const actions = (await more(page).boundingBox())!;
                const own = title.y + rem < actions.y;
                // Whole over the actions (but the 4px of its focus line), never above the screen.
                if (own) {
                  expect(title.y, where).toBeGreaterThanOrEqual(0);
                  expect(title.y + title.height, where).toBeLessThanOrEqual(actions.y + 4.5);
                }
                // The title at 7.5rem, the gap, and the arrow.
                const beside = room - (line + 8.25 * rem + (back ? 2 * rem : 0));
                if (Math.abs(beside) > 1) expect(own, where).toBe(room < 16 * rem || beside < 0);
                // On a line of its own it has the whole line, but the arrow: 6rem of it at 320px with the text at 200%.
                expect(seen.title, where).toBeGreaterThanOrEqual(own ? Math.min(7.45, room / rem - (back ? 2 : 0) - 0.05) : 7.45);
                if (!own) expect(seen.lines, where).toBe(1);
                forms.add(own ? (seen.broken ? 'broken' : 'own row') : seen.title < 8.5 ? 'title of 7.5rem' : 'one row');
              }
            }
          }
          // Each step is there, or this proves nothing of it.
          if (text === 100) expect([...forms].sort()).toEqual(['one row', 'own row', 'title of 7.5rem']);
          if (text >= 175) expect([...forms].sort()).toEqual(['broken', 'own row']);
        });
      }
    }
  }

  test('only destructive actions: "⋯" is at the top, beside a long title, in both directions @engines', async ({ page }) => {
    for (const dir of ['', ';dir:rtl']) {
      await size(page, 375, 667);
      await gotoStory(page, DATA, `back:!true${dir}`);
      await setArgs(page, { labels: ['Delete~', 'Erase~'] });
      for (const [width, text] of [[320, 100], [375, 100], [412, 100], [639, 100], [639, 200]] as const) {
        await size(page, width, 667);
        await textSize(page, text);
        const where = `${width}px, text at ${text}%${dir}`;
        const [title, dots, header] = [(await page.locator('.rop-op-header h1').boundingBox())!, (await more(page).boundingBox())!, (await page.locator('.rop-op-header').boundingBox())!];
        expect(title.height, `precondition: a title on two lines or more, ${where}`).toBeGreaterThan((50 * text) / 100);
        const rem = (16 * text) / 100;
        expect(dots.y - header.y, where).toBeCloseTo(rem, 0);
        // At the other end of the row, clear of the title.
        expect(dir ? dots.x - header.x : header.x + header.width - dots.x - dots.width, where).toBeCloseTo(rem, 0);
        expect(dir ? title.x + 4.5 - dots.x - dots.width : dots.x - title.x - title.width + 4.5, where).toBeGreaterThan(0);
        expect(await row(page), where).toMatchObject({ sideways: 0, covered: 0, out: 0, over: 0, page: 0 });
      }
    }
  });

  for (const dir of ['', ';dir:rtl']) {
    test(`on a phone the subtitle has the whole width of the header, under the actions beside a short title${dir && ', right to left'} @engines`, async ({ page }) => {
      await size(page, 412, 830);
      await gotoStory(page, DATA, `back:!true;title:REC-0042${dir}`);
      await setArgs(page, { labels: ['Edit', 'Approve!', 'Delete~'] });
      const subtitle = page.locator('[data-object-page-subtitle]');
      let beside = 0;
      const passes = new Set<boolean>();
      for (const [width, height] of [[320, 667], [360, 740], [375, 667], [412, 830], [639, 800]] as const) {
        await size(page, width, height);
        const [text, actions, title] = [(await subtitle.boundingBox())!, (await bar(page).boundingBox())!, (await page.locator('.rop-op-header h1').boundingBox())!];
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
        if (actions.y > title.y + title.height) continue;
        beside += 1;
        expect(text.y, `${width}px`).toBeGreaterThanOrEqual(actions.y + actions.height - 0.5);
        // One line: the date is whole. 4px of air over it when it reaches the actions, none when nothing is over it.
        const under = dir ? text.x < actions.x + actions.width : text.x + text.width > actions.x;
        expect(text.height, `${width}px`).toBe(under ? 24 : 20);
        passes.add(under);
      }
      expect(beside, 'precondition: actions beside the title').toBeGreaterThanOrEqual(3);
      expect(passes.size, 'precondition: under the actions, and short of them').toBe(2);
      // The actions on a row of their own, after the subtitle: no air, though the subtitle is as long.
      await size(page, 320, 667);
      await setArgs(page, { title: 'Riverside warehouse extension', labels: ['Request more information!'] });
      expect((await bar(page).boundingBox())!.y).toBeGreaterThan((await subtitle.boundingBox())!.y);
      expect((await subtitle.boundingBox())!.height).toBe(20);
    });
  }

  const whole = (page: Page) => page.locator('.rop-op-header h1').evaluate((el) => el.scrollWidth <= el.clientWidth);
  for (const [name, width, height, text, label] of [
    ['text at 150%', 412, 830, 150, 'Restore!'],
    ['text at 150%', 375, 667, 150, 'Restore!'],
    ['a long label', 360, 740, 100, 'Request more information!'],
  ] as const) {
    test(`a short title that is whole beside the actions stays in their row, whatever the status: ${name}, ${width}px @engines`, async ({ page }) => {
      await size(page, width, height);
      for (const status of [false, true]) {
        await gotoStory(page, DATA, `back:!true;title:REC-0042;status:!${status}`);
        await textSize(page, text);
        await setArgs(page, { labels: [label] });
        // One that is in one row from the start has no other form.
        await scrollTo(page, 1_000_000);
        await expect(page.locator('.rop-op-header')).toHaveAttribute('data-object-page-pinned', '');
        const seen = await row(page);
        expect(seen).toMatchObject({ sideways: 0, covered: 0, out: 0, over: 0, broken: false, page: 0, own: false, lines: 1 });
        const condensed = await page.locator('.rop-op-header').evaluate((el) => el.hasAttribute('data-object-page-condensed'));
        if (status) expect(condensed, 'precondition: the other form').toBe(true);
        if (condensed) expect(seen.title, 'precondition: less than what a longer title keeps').toBeLessThan(7.5);
        expect(await whole(page)).toBe(true);
      }
      // The status comes into sight with the focus: the actions stay where they are.
      await page.locator('.rop-op-header-status').evaluate((el: HTMLElement) => {
        el.tabIndex = -1;
        el.focus({ preventScroll: true });
      });
      await frames(page);
      expect((await page.locator('.rop-op-header-status').boundingBox())!.width).toBeGreaterThan(20);
      expect(await row(page)).toMatchObject({ sideways: 0, covered: 0, out: 0, own: false });
    });
  }

  test('text at 200%: a second row only where the Anchor Bar stays pinned under it, at every height of the window @engines', async ({ page }) => {
    await size(page, 375, 900);
    await gotoStory(page, DATA, 'back:!true;title:Record REC-0042');
    await textSize(page, 200);
    await setArgs(page, { labels: ['Restore!'] });
    const forms = new Set<boolean>();
    for (let height = 460; height <= 900; height += 40) {
      await size(page, 375, height);
      await condense(page);
      const where = `${height}px`;
      const { own } = await row(page);
      const header = page.locator('.rop-op-header');
      await expect(header, where).toHaveAttribute('data-object-page-pinned', '');
      await expect(page.locator('.rop-op-header + *'), where).toHaveAttribute('data-object-page-pinned', '');
      // It fits where it is taken, and where it is not it would not: 64px more.
      const pinned = await page.locator('[data-object-page-scroller]').evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue('--rop-object-page-sticky-offset')));
      expect(own ? pinned : pinned + 64, where)[own ? 'toBeLessThanOrEqual' : 'toBeGreaterThan'](height * 0.4);
      // It does not take turns.
      await frames(page);
      expect((await row(page)).own, where).toBe(own);
      forms.add(own);
    }
    expect(forms.size, 'precondition: both forms').toBe(2);
  });

  // Two rows there are more than the 40% that can be pinned: nothing would be, the arrow with the rest.
  for (const text of [150, 200]) {
    test(`a phone on its side, text at ${text}%: one row, pinned, where a label wraps before the title leaves it @engines`, async ({ page }) => {
      await size(page, 667, 375);
      await gotoStory(page, DATA, 'back:!true');
      await textSize(page, text);
      await setArgs(page, { labels: ['Request more information!', 'Delete~'] });
      await condense(page);
      await expect(page.locator('.rop-op-header')).toHaveAttribute('data-object-page-pinned');
      const seen = await row(page);
      expect(seen).toMatchObject({ sideways: 0, covered: 0, out: 0, over: 0, broken: false, page: 0, own: false });
      // The arrow, 4rem for the title and its status.
      expect((await page.locator('.rop-op-header-identity').boundingBox())!.width / (0.16 * text)).toBeGreaterThanOrEqual(6);
      if (text === 200) expect(seen.lines, 'precondition: no room for the label on one line').toBe(2);
    });
  }

  test('in a header narrower than 16rem "⋯" alone goes under a long title, as any action @engines', async ({ page }) => {
    // 11rem of room: 8 of the title and "⋯" would fit in it.
    await size(page, 412, 667);
    await gotoStory(page, DATA, 'back:!true');
    await setArgs(page, { labels: ['Delete~', 'Erase~'] });
    await textSize(page, 200);
    const [title, dots] = [(await page.locator('.rop-op-header h1').boundingBox())!, (await more(page).boundingBox())!];
    // 0.25rem on each side of the title, for its focus line.
    expect(title.width - 16).toBeCloseTo(412 - 64, 0);
    expect(dots.y).toBeGreaterThan(title.y + title.height - 8);
  });

  test('the subtitle goes behind the actions too while the page starts to scroll @engines', async ({ page }) => {
    await size(page, 412, 830);
    await gotoStory(page, DATA, 'back:!true;title:REC-0042');
    await setArgs(page, { labels: ['Edit', 'Approve!', 'Delete~'] });
    const subtitle = page.locator('[data-object-page-subtitle]');
    // As long as the row, so that its end is under the actions.
    await subtitle.evaluate((el) => (el.textContent = 'Owner: Jurgen Wagner, the northern office, due 2026-01-18'));
    let hidden = 0;
    for (let top = 0; top <= 40; top += 4) {
      await scrollTo(page, top);
      if (await page.locator('.rop-op-header').evaluate((el) => el.hasAttribute('data-object-page-condensed'))) break;
      const seen = await page.evaluate(() => {
        const text = document.querySelector('[data-object-page-subtitle]')!.getBoundingClientRect();
        const actions = document.querySelector('[role="toolbar"]')!.getBoundingClientRect();
        const buttons = [...document.querySelectorAll('[role="toolbar"] > button')].map((el) => el.getBoundingClientRect());
        const y = text.top + 2;
        const under = y < actions.bottom && y > 0;
        // Between the two buttons only the layer of the title row, which has a background, hides the text: it is over it.
        const stack = document.elementsFromPoint((buttons[0]!.right + buttons[1]!.left) / 2, y);
        const layer = stack.indexOf(document.querySelector('.rop-op-header-row')!);
        const at = stack.indexOf(document.querySelector('[data-object-page-subtitle]')!);
        return { under, text: under && at >= 0 && (layer < 0 || layer > at), button: document.elementFromPoint(buttons[1]!.left + 8, actions.top + 8)?.closest('button')?.textContent };
      });
      expect(seen.text, `scrolled by ${top}`).toBe(false);
      expect(seen.button, `scrolled by ${top}`).toBe('Approve');
      if (seen.under) hidden += 1;
    }
    expect(hidden, 'precondition: the subtitle was behind the actions').toBeGreaterThan(0);
  });

  test('right to left: the primary at the end, "⋯" before it, in both forms @engines', async ({ page }) => {
    await size(page, 375, 667);
    await gotoStory(page, DATA, 'dir:rtl;back:!true');
    const order = async () => (await more(page).boundingBox())!.x - (await button(page, 'Approve').boundingBox())!.x;
    expect(await order()).toBeGreaterThan(0);
    await condense(page);
    expect(await order()).toBeGreaterThan(0);
    expect(await row(page)).toMatchObject({ sideways: 0, covered: 0, out: 0, over: 0 });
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
    await expect(archive).toBeVisible();
    // Where the focus starts is up to the menu; a key reaches it.
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[role="menu"]'))).toBe(true);
    await page.keyboard.press('Home');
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

  for (const [from, to, condensed, back, main] of [
    [[375, 667], [667, 375], false, false, 'Approve'],
    [[667, 375], [375, 667], false, false, 'Approve'],
    // The one row, with more actions than a phone held upright would have there: each of these had a broken word.
    [[844, 390], [390, 844], true, false, 'Approve'],
    [[896, 414], [414, 896], true, true, 'Approve'],
    [[740, 360], [360, 740], true, true, 'Save changes'],
  ] as [[number, number], [number, number], boolean, boolean, string][]) {
    test(`the phone turned from ${from.join('x')}${condensed ? ', scrolled,' : ''} with the menu open: no word broken, same form, same item, the primary in view, the focus back on "⋯" @engines`, async ({ page }) => {
      await size(page, ...from);
      await gotoStory(page, DATA, `back:!${back}`);
      await setArgs(page, { labels: ['Edit', 'Duplicate', 'Export', `${main}!`, 'Delete~'] });
      if (condensed) await condense(page);
      const before = await line(page);
      await more(page).focus();
      await page.keyboard.press('Enter');
      const items = page.getByRole('menuitem');
      await expect(items.first()).toBeFocused();
      await page.keyboard.press('ArrowDown');
      // The menu moves the focus in a later task: read the item only once it has arrived.
      await expect(items.nth(1)).toBeFocused();
      const form = await page.getByRole('menu').getAttribute('data-presentation');
      const item = await page.locator(':focus').textContent();
      await size(page, ...to);
      expect(await page.getByRole('menu').getAttribute('data-presentation')).toBe(form);
      await expect(page.locator(':focus')).toHaveText(item!);
      expect(await line(page)).toEqual(before);
      expect(await row(page)).toMatchObject({ broken: false, cut: 0, out: 0, over: 0, sideways: 0, page: 0 });
      const primary = (await page.locator('[role="toolbar"] > button').last().boundingBox())!;
      expect(primary.x).toBeGreaterThanOrEqual(0);
      expect(primary.x + primary.width).toBeLessThanOrEqual(to[0]);
      await page.keyboard.press('Escape');
      await expect(more(page)).toBeFocused();
      await expect(button(page, main)).toBeInViewport({ ratio: 1 });
    });
  }

  test('the phone turned with the menu open: labels of one word or more are whole in both forms, at every text size @engines', async ({ page }) => {
    test.slow();
    await size(page, 844, 390);
    await gotoStory(page, DATA);
    for (const text of [100, 150]) {
      await textSize(page, text);
      for (const labels of [['Edit', 'Share', 'Approve!', 'Delete~'], ['Edit', 'Put on hold', 'Request more information!', 'Delete~'], ['Edit', 'Copy', 'Telecommunications!', 'Delete~']]) {
        await setArgs(page, { labels });
        for (const [long, short] of [[740, 360], [844, 390]] as const) {
          for (const top of [0, 1_000_000]) {
            await size(page, long, short);
            await scrollTo(page, top);
            await more(page).focus();
            await page.keyboard.press('Enter');
            await expect(page.getByRole('menuitem').first()).toBeFocused();
            await size(page, short, long);
            expect(await row(page), `${labels.join()}, ${long} to ${short}, text at ${text}%, scrolled to ${top}`).toMatchObject({ broken: false, cut: 0, out: 0, over: 0, sideways: 0, page: 0 });
            await page.keyboard.press('Escape');
            await expect(more(page)).toBeFocused();
          }
        }
      }
    }
  });

  test('a window made as narrow as a phone with the menu open: the actions go on two rows, whole, and back on one when it closes @engines', async ({ page }) => {
    await size(page, 1280, 800);
    await gotoStory(page, DATA);
    await setArgs(page, { labels: ['Edit', 'Duplicate', 'Export', 'Print', 'Approve!', 'Delete~'] });
    const before = await line(page);
    expect(before.length, 'precondition').toBeGreaterThan(5);
    await more(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem').first()).toBeFocused();
    const rows = () => page.locator('[role="toolbar"] > button').evaluateAll((els) => new Set(els.map((el) => Math.round(el.getBoundingClientRect().top))).size);
    expect(await rows()).toBe(1);
    await size(page, 320, 800);
    const whole = { broken: false, cut: 0, out: 0, over: 0, sideways: 0, page: 0 };
    for (const top of [0, 1_000_000]) {
      await scrollTo(page, top);
      expect(await line(page)).toEqual(before);
      expect(await row(page), `scrolled to ${top}`).toMatchObject(whole);
      expect(await rows()).toBe(2);
    }
    await page.keyboard.press('Escape');
    await expect.poll(() => line(page)).toEqual(['+5', 'Approve']);
    expect(await rows()).toBe(1);
    expect(await row(page)).toMatchObject(whole);
  });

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
      test.slow();
      let gap = Infinity;
      // On a slow machine the second click can come after the 400ms the bar waits: that is not a double click. Only then, again.
      for (let i = 0; i < 6 && gap > 390; i += 1) {
        await size(page, from, 800);
        await gotoStory(page, DATA);
        expect(await line(page)).toEqual(before);
        await page.evaluate(() => {
          const w = window as unknown as { ran: string[]; at: number[] };
          w.ran = [];
          w.at = [];
          document.addEventListener('pointerdown', (event) => w.at.push(event.timeStamp), true);
          document.addEventListener('click', (event) => (w.at.push(event.timeStamp), w.ran.push((event.target as Element).closest('button')?.textContent || 'nothing')), true);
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
        // The second click of a double one: `click` with a count of 2 would be two more.
        await page.mouse.down({ clickCount: 2 });
        await page.mouse.up({ clickCount: 2 });
        const { ran, at } = await page.evaluate(() => {
          const w = window as unknown as { ran: string[]; at: number[] };
          return { ran: w.ran, at: w.at };
        });
        gap = at[2]! - at[1]!;
        if (gap <= 390) expect(ran).toEqual([pressed, pressed]);
      }
      expect(gap, 'precondition: a double click').toBeLessThanOrEqual(390);
      await expect.poll(() => line(page)).toEqual(after);
    });
  }

  test('"Edit" pressed with the menu open puts other actions in its place: all in view at once, and a double click runs none of them @engines', async ({ page }) => {
    await size(page, 640, 800);
    await gotoStory(page, DATA);
    await page.evaluate(() => {
      const w = window as unknown as {
        ran: string[];
        __STORYBOOK_ADDONS_CHANNEL__: { emit: (e: string, p: unknown) => void };
        __STORYBOOK_PREVIEW__: { currentRender: { id: string } };
      };
      w.ran = [];
      // What runs no action does not get here.
      document.addEventListener('click', (event) => {
        const label = (event.target as Element).closest('button')?.textContent;
        if (!label) return;
        w.ran.push(label);
        if (label === 'Edit') w.__STORYBOOK_ADDONS_CHANNEL__.emit('updateStoryArgs', { storyId: w.__STORYBOOK_PREVIEW__.currentRender.id, updatedArgs: { labels: ['Undo', 'Save!'] } });
      });
      // The second click of a double one, in the frame in which the new actions are there: on the one in the place of "Edit".
      new MutationObserver((_, observer) => {
        const save = [...document.querySelectorAll<HTMLElement>('[role="toolbar"] > button')].find((el) => el.textContent === 'Save');
        if (!save) return;
        observer.disconnect();
        save.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 2 }));
      }).observe(document.body, { childList: true, subtree: true });
    });
    await more(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    const box = (await page.locator('[role="toolbar"] > button', { hasText: 'Edit' }).boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(() => line(page)).toEqual(['Undo', 'Save']);
    expect(await page.evaluate(() => (window as unknown as { ran: string[] }).ran)).toEqual(['Edit']);
  });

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
          // 44px wide, not centred: the area of the primary, 8px away, starts 21px from the middle.
          all: [hit(-22.5, 0), hit(20.5, 0), hit(0, -21.5), hit(0, 21.5)],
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

  for (const [from, to, tapped] of [[1280, 640, 'Duplicate'], [640, 1280, 'Edit']] as const) {
    test(`the screen turned from ${from} to ${to}px with the menu open, then a tap on an action: it runs once and the focus is not lost`, async ({ page }) => {
      await size(page, from, 800);
      await gotoStory(page, DATA);
      await more(page).tap();
      await expect(page.getByRole('menu')).toBeVisible();
      await size(page, to, 800);
      const before = await line(page);
      const box = (await page.locator('[role="toolbar"] > button', { hasText: tapped }).boundingBox())!;
      await page.evaluate(() => {
        const w = window as unknown as { ran: string[] };
        w.ran = [];
        document.addEventListener('click', (event) => w.ran.push((event.target as Element).closest('button')?.textContent || 'nothing'), true);
      });
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await expect.poll(() => line(page)).not.toEqual(before);
      expect(await page.evaluate(() => (window as unknown as { ran: string[] }).ran)).toEqual([tapped]);
      expect(await page.evaluate(() => document.activeElement?.closest('[role="toolbar"]') !== null)).toBe(true);
    });
  }
});
