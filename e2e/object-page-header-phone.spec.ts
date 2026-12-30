import { expect, test, type Locator, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// #1185, part 2a: below 640px the title is smaller, and the actions sit beside it only when it fits
// on one line there, under it otherwise.
const STORY = 'internal-objectpageheaderfixtures--phone';
const SCROLLER = '[data-object-page-scroller]';
const CONDENSED = 'data-object-page-condensed';
const END = 1_000_000;
/** A title of about this many lines of a phone. */
const words = (count: number) => Array.from({ length: count }, () => 'Record+name').join('+');

const header = (page: Page): Locator => page.locator(`${SCROLLER} > :first-child`);
/** The width of the page inside a window of 639px: the same breakpoint, any width. */
const pageWidth = async (page: Page, width: number) => {
  await page.locator(SCROLLER).evaluate((el, w) => {
    const frame = el.closest<HTMLElement>('[style*="100dvh"]')!;
    frame.style.width = `${w}px`;
  }, width);
  await twoFrames(page);
};
/** Updates the args of the story the way the Controls panel does (no remount). */
const setArgs = (page: Page, updatedArgs: Record<string, unknown>) =>
  page.evaluate((args) => {
    const w = window as unknown as {
      __STORYBOOK_ADDONS_CHANNEL__: { emit: (e: string, p: unknown) => void };
      __STORYBOOK_PREVIEW__: { currentRender: { id: string } };
    };
    w.__STORYBOOK_ADDONS_CHANNEL__.emit('updateStoryArgs', { storyId: w.__STORYBOOK_PREVIEW__.currentRender.id, updatedArgs: args });
  }, updatedArgs);
const twoFrames = (page: Page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const scrollTo = async (page: Page, top: number) => {
  await page.locator(SCROLLER).evaluate((el, y) => (el.scrollTop = y), top);
  await twoFrames(page);
};
const open = async (page: Page, width: number, height: number, args: string) => {
  await page.setViewportSize({ width, height });
  await gotoStory(page, STORY, args);
};
/** Condensed at the end of the page: without this, a test of that form would pass on the natural one. */
const condense = async (page: Page) => {
  await scrollTo(page, END);
  await expect(header(page)).toHaveAttribute(CONDENSED, '');
};

const look = (page: Page) =>
  header(page).evaluate((el) => {
    const box = (target: Element) => {
      const { left, right, top, bottom, width, height } = target.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    const title = el.querySelector<HTMLElement>('h1, h2, h3, h4')!;
    const group = el.children[1];
    const buttons = [...(group?.children ?? [])].map(box);
    const line = parseFloat(getComputedStyle(title).lineHeight);
    return {
      title: box(title),
      size: getComputedStyle(title).fontSize,
      lines: Math.round((title.getBoundingClientRect().height - 8) / line),
      // The middle of its first line (4px of room above it).
      firstLine: title.getBoundingClientRect().top + 4 + line / 2,
      cut: title.scrollWidth > title.clientWidth,
      identity: box(el.children[0]!),
      row: box(title.parentElement!),
      buttons,
      // Broken inside a word: a label narrower than its longest word.
      broken: [...(group?.children ?? [])].filter((button) => {
        const range = document.createRange();
        const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const text = walker.currentNode as Text;
          for (const word of text.data.matchAll(/\S+/g)) {
            range.setStart(text, word.index);
            range.setEnd(text, word.index + word[0].length);
            if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) return true;
          }
        }
        return false;
      }).length,
      page: document.documentElement.scrollWidth - innerWidth,
      scroller: el.parentElement!.scrollWidth - el.parentElement!.clientWidth,
    };
  });
type Look = Awaited<ReturnType<typeof look>>;

/** Where the actions are; anything in between is neither, and fails. */
const place = (s: Look) => {
  const first = s.buttons[0]!;
  if (first.left >= s.identity.right) return 'beside';
  return first.top >= s.identity.bottom ? 'under' : 'over';
};
const near = (a: number, b: number, by = 1) => expect(Math.abs(a - b), `${a} and ${b}`).toBeLessThanOrEqual(by);

test.describe('Object Page: the header of a phone (#1185)', () => {
  for (const [level, phone, wide] of [
    [1, '20px', '24px'],
    [2, '20px', '20px'],
    [3, '16px', '16px'],
    [4, '16px', '16px'],
  ] as const) {
    test(`a level ${level} title is ${phone} on a phone, 16px condensed and ${wide} from 640px @engines`, async ({ page }) => {
      await open(page, 375, 300, `headingLevel:${level};title:${words(12)}`);
      expect((await look(page)).size).toBe(phone);
      await condense(page);
      expect((await look(page)).size).toBe('16px');
      await scrollTo(page, 0);
      await expect(header(page)).not.toHaveAttribute(CONDENSED);
      expect((await look(page)).size).toBe(phone);
      await page.setViewportSize({ width: 639, height: 300 });
      expect((await look(page)).size).toBe(phone);
      await page.setViewportSize({ width: 640, height: 300 });
      await twoFrames(page);
      expect((await look(page)).size).toBe(wide);
      // Condensed too: from 640px nothing is smaller.
      await condense(page);
      expect((await look(page)).size).toBe(wide);
    });
  }

  // Measured on the layout before #1185 (title of 24px, actions always below): the header is never taller than it was.
  const LONG = 'title:Record+with+a+name+that+takes+a+few+lines+of+a+phone';
  for (const [story, args, before] of [
    ['floorplans-object-page-layout--overview', '', 312],
    ['floorplans-object-page-layout--many-actions', '', 356],
    ['floorplans-object-page-layout--long-form', '', 128],
    // The same headers with their actions in them, which the stories above no longer have (#1201).
    ['internal-objectpageheaderfixtures--two-actions', '', 312],
    ['internal-objectpageheaderfixtures--many-actions', '', 356],
    ['internal-objectpageheaderfixtures--changing-header', '', 128],
    ['internal-objectpageheaderfixtures--changing-header', 'showStatus:!false', 128],
    ['internal-objectpageheaderfixtures--changing-header', LONG, 184],
    ['internal-objectpageheaderfixtures--changing-header', `${LONG};showStatus:!false`, 160],
    ['showcase-record-editing--customer-record-open', '', 128],
    ['showcase-record-editing--sales-order-record-open', '', 128],
    ['floorplans-list-report--server-side-pagination-record-page', '', 128],
    ['floorplans-object-page-layout--use-case-erp-purchase-order-no-play', '', 184],
    ['floorplans-object-page-layout--use-case-hr-employee-no-play', '', 128],
    ['floorplans-object-page-layout--use-case-elearning-course-no-play', '', 128],
    ['floorplans-object-page-layout--playground', '', 128],
    ['floorplans-object-page-layout--playground', 'showStatus:!false', 128],
    ['floorplans-object-page-layout--playground', 'showActions:!false', 80],
    ['floorplans-object-page-layout--playground', LONG, 184],
    ['floorplans-object-page-layout--playground', `${LONG};showStatus:!false`, 160],
    ['floorplans-object-page-layout--playground', `${LONG};showActions:!false`, 136],
    ['floorplans-object-page-layout--playground', `${LONG};showActions:!false;showStatus:!false`, 112],
  ] as const) {
    test(`never taller than ${before}px, its height before the smaller title: ${story.replace(/^internal-.*--/, 'fixture ').replace(/.*--/, '')} ${args} @engines`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 667 });
      await gotoStory(page, story, args || undefined);
      for (const [width, height] of [[375, 667], [412, 830], [412, 915]] as const) {
        await page.setViewportSize({ width, height });
        // The play of the Playground can leave a field focused, and a Field brings itself back into view when the
        // viewport is resized: that can arrive after the first scroll to the top.
        await expect(async () => {
          await scrollTo(page, 0);
          expect(await page.locator(SCROLLER).evaluate((el) => el.scrollTop)).toBe(0);
        }).toPass();
        const pinned = page.locator(`${SCROLLER} > :has(h1)`);
        await expect(pinned).not.toHaveAttribute(CONDENSED);
        expect(await pinned.evaluate((el) => el.getBoundingClientRect().height), `${width}x${height}`).toBeLessThanOrEqual(before + 0.5);
      }
    });
  }

  for (const [width, actions, title, status, expected] of [
    [375, 'one', 'SO-2026-14207', false, 'beside'],
    // The status counts: with it on the same line the action does not fit.
    [375, 'one', 'SO-2026-14207', true, 'under'],
    [500, 'one', 'SO-2026-14207', true, 'beside'],
    [320, 'one', 'SO-2026-14207', false, 'under'],
    [375, 'one', words(3), false, 'under'],
    [375, 'one', words(9), false, 'under'],
    [375, 'two', 'SO-2026-14207', false, 'under'],
    [500, 'two', 'SO-2026-14207', false, 'beside'],
    [500, 'two', words(4), false, 'under'],
    [320, 'icon', 'SO-2026-14207', false, 'beside'],
    [320, 'icon', words(5), false, 'under'],
    [375, 'many', 'SO-2026-14207', false, 'under'],
  ] as const) {
    test(`at ${width}px, actions "${actions}", title "${title.replaceAll('+', ' ')}"${status ? ' and a status' : ''}: ${expected} @engines`, async ({ page }) => {
      await open(page, width, 800, `actions:${actions};title:${title};status:!${status}`);
      const s = await look(page);
      expect(place(s)).toBe(expected);
      expect(s.broken).toBe(0);
      const [first, last] = [s.buttons[0]!, s.buttons.at(-1)!];
      // The page has 16px on each side.
      near(s.identity.left, 16);
      if (expected === 'beside') {
        expect(s.lines).toBe(1);
        near(last.right, width - 16);
        near(first.left - s.identity.right, 12);
        near((first.top + first.bottom) / 2, s.firstLine);
      } else {
        near(s.identity.right, width - 16);
        near(first.left, 16);
        near(first.top - s.identity.bottom, 12);
        // They fill the row, one or more, but for the square of an icon.
        if (actions === 'one' || actions === 'two') near(last.right, width - 16);
        if (actions === 'icon') near(first.width, 36);
      }
    });
  }

  // Any single action, secondary or primary: its own width beside a short title, the whole row under a long one.
  for (const [actions, name] of [['edit', 'Edit'], ['approve', 'Approve']] as const) {
    test(`"${name}" alone: at its own width beside a short title, as wide as the row under a long one @engines`, async ({ page }) => {
      await open(page, 412, 830, `actions:${actions}`);
      const button = page.getByRole('button', { name, exact: true });
      const own = await button.evaluate((el) => {
        const copy = document.body.appendChild(el.cloneNode(true) as HTMLElement);
        copy.style.cssText = 'position: absolute; width: max-content';
        const { width } = copy.getBoundingClientRect();
        copy.remove();
        return width;
      });
      const short = await look(page);
      expect(place(short)).toBe('beside');
      expect(short.lines).toBe(1);
      near(short.buttons[0]!.width, own);
      near(short.buttons[0]!.right, 412 - 16);
      near((short.buttons[0]!.top + short.buttons[0]!.bottom) / 2, short.firstLine);
      await open(page, 412, 830, `actions:${actions};title:${words(8)}`);
      const long = await look(page);
      expect(place(long)).toBe('under');
      near(long.buttons[0]!.left, 16);
      near(long.buttons[0]!.right, 412 - 16);
      near(long.buttons[0]!.height, short.buttons[0]!.height);
    });
  }

  for (const [level, gap] of [[1, 12], [2, 8], [3, 8], [4, 8]] as const) {
    test(`under a level ${level} title the actions are ${gap}px below the subtitle @engines`, async ({ page }) => {
      await open(page, 375, 800, `headingLevel:${level};title:${words(8)}`);
      const s = await look(page);
      expect(place(s)).toBe('under');
      near(s.buttons[0]!.top - s.identity.bottom, gap, 0.5);
    });
  }

  for (const [actions, status] of [['one', false], ['one', true], ['two', false], ['two', true], ['icon', true]] as const) {
    test(`from 300 to 639px the actions "${actions}"${status ? ' with a status' : ''} go from under to beside once, and beside only a title on one line @engines`, async ({ page }) => {
      await open(page, 639, 800, `actions:${actions};status:!${status}`);
      const run = await page.locator(SCROLLER).evaluate((el) => {
        const frame = el.closest<HTMLElement>('[style*="100dvh"]')!;
        const [identity, group] = [...el.children[0]!.children] as HTMLElement[];
        const [title, badge] = [...identity!.children[0]!.children] as HTMLElement[];
        const places: string[] = [];
        const wrong: number[] = [];
        for (let width = 300; width <= 639; width += 1) {
          frame.style.width = `${width}px`;
          const [t, b, i, g] = [title!, badge, identity!, group!].map((part) => part?.getBoundingClientRect());
          const at = g!.left >= i!.right ? 'beside' : 'under';
          if (places.at(-1) !== at) places.push(at);
          if (at === 'beside' && (t!.height > 40 || (b && b.top >= t!.bottom))) wrong.push(width);
        }
        return { places, wrong };
      });
      expect(run).toEqual({ places: ['under', 'beside'], wrong: [] });
    });
  }

  test('a long subtitle wraps beside the action: it does not send it under @engines', async ({ page }) => {
    await open(page, 375, 800, '');
    const subtitle = page.locator('[data-object-page-subtitle]');
    await subtitle.evaluate((el) => (el.textContent = 'Riverside warehouse, second delivery of the framework agreement signed in March'));
    await twoFrames(page);
    const s = await look(page);
    expect(place(s)).toBe('beside');
    expect(await subtitle.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThan(30);
  });

  // The height the header has with the actions under the title is the one it had before #1185, with a title on one line.
  const TEXT =
    'Riverside warehouse, second delivery of the framework agreement signed in March with the northern suppliers group, to be checked by the quality office before the goods leave the harbour of Trieste on Friday';

  test('a subtitle of 56 characters is beside the action as a text, and sends it under with an inline element in it @engines', async ({ page }) => {
    await open(page, 375, 800, 'title:Order+14207');
    const text = TEXT.slice(0, 56);
    for (const [html, expected] of [
      [text, 'beside'],
      [`<a href="#x">${text}</a>`, 'under'],
      [`<time>${text}</time>`, 'under'],
      [`<svg width="0" height="0"></svg>${text}`, 'under'],
      [text, 'beside'],
    ] as const) {
      await page.locator('[data-object-page-subtitle]').evaluate((el, content) => (el.innerHTML = content), html);
      await twoFrames(page);
      expect(place(await look(page)), html).toBe(expected);
    }
  });

  for (const [width, actions] of [
    [375, 'one'],
    [430, 'two'],
    [480, 'three'],
    [560, 'three'],
    [560, 'four'],
    [600, 'four'],
  ] as const) {
    test(`a subtitle from 0 to 200 characters at ${width}px, actions "${actions}": never taller than with the actions under it, beside while it is short @engines`, async ({ page }) => {
      await open(page, 639, 800, `actions:${actions};title:Order+14207`);
      await pageWidth(page, width);
      const run = await page.locator(SCROLLER).evaluate((el, text) => {
        const head = el.children[0]!;
        const [identity, group] = [...head.children] as HTMLElement[];
        const subtitle = identity!.children[1]!;
        const places: string[] = [];
        const taller: string[] = [];
        let lines = 0;
        for (let length = 1; length <= 200; length += 3) {
          subtitle.textContent = text.slice(0, length);
          const at = group!.getBoundingClientRect().left >= identity!.getBoundingClientRect().right ? 'beside' : 'under';
          if (places.at(-1) !== at) places.push(at);
          const { height } = head.getBoundingClientRect();
          if (at === 'beside') lines = Math.max(lines, Math.round(subtitle.getBoundingClientRect().height / 20));
          identity!.style.flexBasis = '100%';
          const under = head.getBoundingClientRect().height;
          identity!.style.flexBasis = '';
          if (height > under + 0.5) taller.push(`${length}: ${height}, ${under}`);
        }
        return { places, taller, lines, sideways: el.scrollWidth - el.clientWidth };
      }, TEXT);
      expect(run).toMatchObject({ places: ['beside', 'under'], taller: [], sideways: 0 });
      // It wraps beside them before it sends them down, but it is not a tall narrow column.
      expect(run.lines).toBeGreaterThanOrEqual(2);
      expect(run.lines).toBeLessThanOrEqual(4);
    });
  }

  // Lines of the application's own: the natural width of the subtitle is the one of the longest.
  const ADDRESS = ['Northgate Logistics Ltd, Harbour Road 12', '34121 Trieste, Italy, Building C, dock 4', 'Contact: Maria Rossi, +39 040 555 0142', 'Contract: framework agreement of 2026'];
  const SHORT = ['Northgate Ltd', 'Harbour Road 12', '34121 Trieste', 'Italy'];
  const each = (lines: string[], open: string) => lines.map((line) => `${open}${line}</span>`).join('');
  const LINES: Record<string, (lines: string[]) => string> = {
    'line breaks': (lines) => lines.join('<br>'),
    blocks: (lines) => each(lines, '<span style="display:block">'),
    'a column': (lines) => `<span style="display:flex;flex-direction:column">${each(lines, '<span>')}</span>`,
    'an element with `pre-line`': (lines) => `<span style="white-space:pre-line">${lines.join('\n')}</span>`,
  };
  for (const [name, html] of Object.entries(LINES)) {
    test(`a subtitle of two to four lines made by ${name}: never taller than with the actions under it, beside when no line wraps @engines`, async ({ page }) => {
      for (const actions of ['one', 'two']) {
        await open(page, 639, 800, `actions:${actions};title:Order+14207`);
        const run = await page.locator(SCROLLER).evaluate(
          (el, { long, short }) => {
            const frame = el.closest<HTMLElement>('[style*="100dvh"]')!;
            const head = el.children[0]!;
            const [identity, group] = [...head.children] as HTMLElement[];
            const subtitle = identity!.children[1]!;
            const beside = () => group!.getBoundingClientRect().left >= identity!.getBoundingClientRect().right;
            const taller: string[] = [];
            const under: string[] = [];
            let wide = 0;
            for (const width of [320, 360, 375, 412, 430, 560, 639]) {
              frame.style.width = `${width}px`;
              for (const content of [...long, ...short]) {
                subtitle.innerHTML = content;
                const { height } = head.getBoundingClientRect();
                const at = beside();
                if (at && long.includes(content)) wide += 1;
                if (!at && short.includes(content) && width >= 430) under.push(`${width}: ${content}`);
                identity!.style.flexBasis = '100%';
                const below = head.getBoundingClientRect().height;
                identity!.style.flexBasis = '';
                if (height > below + 0.5) taller.push(`${width}: ${height}, ${below}, ${content}`);
              }
            }
            return { taller, under, beside: wide > 0, sideways: el.scrollWidth - el.clientWidth };
          },
          { long: [2, 3, 4].map((n) => html(ADDRESS.slice(0, n))), short: [2, 3, 4].map((n) => html(SHORT.slice(0, n))) },
        );
        expect(run, actions).toEqual({ taller: [], under: [], beside: true, sideways: 0 });
      }
    });
  }

  for (const subtitle of ['Batch', '<span>Batch</span>']) test(`beside the actions the subtitle "${subtitle}" has 12rem at least @engines`, async ({ page }) => {
    await open(page, 639, 800, 'actions:three;title:A1;subtitle:Batch');
    await page.locator('[data-object-page-subtitle]').evaluate((el, html) => (el.innerHTML = html), subtitle);
    const run = await page.locator(SCROLLER).evaluate((el) => {
      const frame = el.closest<HTMLElement>('[style*="100dvh"]')!;
      const [identity, group] = [...el.children[0]!.children] as HTMLElement[];
      const widths: number[] = [];
      for (let width = 639; width >= 320; width -= 1) {
        frame.style.width = `${width}px`;
        if (group!.getBoundingClientRect().left >= identity!.getBoundingClientRect().right) widths.push(identity!.getBoundingClientRect().width);
      }
      return Math.min(...widths);
    });
    near(run, 192);
  });

  test('a long subtitle in the condensed row: out of view, and the page does not scroll sideways @engines', async ({ page }) => {
    await open(page, 375, 667, `title:${words(6)}`);
    await page.locator('[data-object-page-subtitle]').evaluate((el, text) => (el.textContent = text), TEXT);
    await twoFrames(page);
    expect((await look(page)).scroller).toBe(0);
    await condense(page);
    const s = await look(page);
    expect([s.page, s.scroller]).toEqual([0, 0]);
    // As wide as the page without its padding.
    expect(await page.locator('[data-object-page-subtitle]').evaluate((el) => el.getBoundingClientRect().width)).toBeLessThanOrEqual(375 - 32);
  });

  // The room under the subtitle is measured from the actions: as tall as the header, they would make it grow for ever.
  // The class name as the application gives it, then the rules such classes have, written after the library's.
  const CLASSES: readonly (readonly [name: string, header: string, children?: string])[] = [
    ['items-end', 'align-items: flex-end'],
    ['items-stretch', 'align-items: stretch'],
    ['items-center', 'align-items: center'],
    ['content-stretch items-stretch', 'align-content: stretch; align-items: stretch'],
    ['h-full items-stretch', 'height: 100%; align-items: stretch'],
    ['p-12 items-stretch', 'padding: 3rem; align-items: stretch'],
    ['flex-nowrap items-stretch', 'flex-wrap: nowrap; align-items: stretch'],
    ['flex-col items-stretch', 'flex-direction: column; align-items: stretch'],
    ['grid grid-cols-2', 'display: grid; grid-template-columns: 1fr auto; align-items: stretch'],
    ['*:self-stretch', '', 'align-self: stretch'],
    ['*:h-full', '', 'height: 100%'],
    ['*:min-h-full', '', 'min-height: 100%'],
    ['grid *:h-full', 'display: grid; grid-template-columns: 1fr auto', 'height: 100%'],
    ['grid *:min-h-full', 'display: grid; grid-template-columns: 1fr auto', 'min-height: 100%'],
  ];
  for (const [width, actions] of [[375, 'one'], [600, 'three'], [1280, 'one'], [1280, 'three']] as const) {
    test(`at ${width}px, actions "${actions}": no class of the application makes the header grow without end @engines`, async ({ page }) => {
      await open(page, width, 800, `actions:${actions}`);
      const run = () =>
        header(page).evaluate(async (el) => {
          const heights: number[] = [];
          for (let i = 0; i < 8; i += 1) {
            await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
            heights.push(Math.round(el.getBoundingClientRect().height));
          }
          const group = el.children[1]!.getBoundingClientRect();
          return { heights: [...new Set(heights.slice(3))], group: Math.round(group.height), top: Math.round(group.top - el.getBoundingClientRect().top) };
        });
      const plain = await run();
      for (const [name, own, children] of CLASSES) {
        for (const written of [false, true]) {
          await setArgs(page, { className: name });
          await expect(header(page)).toHaveClass(new RegExp(`(^| )${name.split(' ').at(-1)!.replace('*', '\\*')}( |$)`));
          const style = written
            ? await page.addStyleTag({ content: `@layer utilities { .added { ${own} } :is(.added > *) { ${children ?? ''} } }` })
            : undefined;
          if (style) await setArgs(page, { className: `${name} added` });
          await twoFrames(page);
          const now = await run();
          const which = `${name}${written ? ', with its rules' : ''}`;
          expect(now.heights, which).toHaveLength(1);
          expect(now.group, which).toBe(plain.group);
          // An alignment never moves the actions.
          if (/^(items-|\*)/.test(name)) expect(now, which).toEqual(plain);
          await style?.evaluate((el) => (el as Element).remove());
        }
        await setArgs(page, { className: '' });
      }
    });
  }

  test('a separator between the actions keeps its width where they fill the row @engines', async ({ page }) => {
    await open(page, 375, 800, `actions:divided;title:${words(6)}`);
    const { buttons } = await look(page);
    expect(buttons).toHaveLength(5);
    near(buttons[1]!.width, 1, 0.5);
    near(buttons[2]!.width, 1, 0.5);
    // The horizontal one (an `hr`) has a width of 24px given by the application.
    near(buttons[3]!.width, 24, 0.5);
    near(buttons[0]!.left, 16);
    near(buttons[4]!.right, 375 - 16);
    expect(buttons[0]!.width).toBeGreaterThan(100);
  });

  test('an icon-only action with an image stays square @engines', async ({ page }) => {
    await open(page, 320, 800, `actions:image;title:${words(5)}`);
    const s = await look(page);
    expect(place(s)).toBe('under');
    near(s.buttons[0]!.width, 36);
  });

  for (const actions of ['icon', 'many'] as const) {
    test(`an icon-only action, actions "${actions}": the reason it is unavailable for, coming and going, changes no width @engines`, async ({ page }) => {
      await open(page, 320, 800, `actions:${actions};title:${words(5)}`);
      const icon = page.getByRole('button', { name: 'More actions' });
      const boxes = async () => (await look(page)).buttons.map((b) => [b.left, b.top, b.width, b.height].map(Math.round));
      const before = await boxes();
      expect(before.at(-1)!.slice(2)).toEqual([36, 36]);
      await setArgs(page, { reason: 'The order is locked' });
      await expect(icon).toHaveAttribute('aria-disabled', 'true');
      await expect(icon.locator('[data-rop-disabled-reason]')).toHaveCount(1);
      expect(await boxes()).toEqual(before);
      await setArgs(page, { reason: '' });
      await expect(icon).not.toHaveAttribute('aria-disabled', 'true');
      expect(await boxes()).toEqual(before);
    });
  }

  test('an icon-only action named by `aria-labelledby` stays square; one with no name of that kind is widened @engines', async ({ page }) => {
    await open(page, 375, 800, `actions:many;title:${words(4)}`);
    const icon = page.getByRole('button', { name: 'More actions' });
    const width = () => header(page).locator('button').last().evaluate((el) => el.getBoundingClientRect().width);
    await icon.evaluate((el) => {
      el.setAttribute('aria-labelledby', 'general');
      el.removeAttribute('aria-label');
    });
    near(await width(), 36);
    // With a text of its own it is an action like the others.
    await header(page).locator('button').last().evaluate((el) => el.insertAdjacentHTML('beforeend', '<span>More</span>'));
    expect(await width()).toBeGreaterThan(100);
  });

  test('from 640px the actions under the title keep their own width @engines', async ({ page }) => {
    await open(page, 639, 800, `actions:many;title:${words(20)}`);
    const right = async () => (await look(page)).buttons.filter((b, _i, all) => b.top === all[0]!.top).at(-1)!.right;
    near(await right(), 639 - 16);
    await page.setViewportSize({ width: 640, height: 800 });
    await twoFrames(page);
    const s = await look(page);
    expect(place(s)).toBe('under');
    const own = await header(page).locator('> :nth-child(2) button').evaluateAll((all) =>
      all.map((el) => {
        const copy = document.body.appendChild(el.cloneNode(true) as HTMLElement);
        copy.style.cssText = 'position: absolute; width: max-content';
        const { width } = copy.getBoundingClientRect();
        copy.remove();
        return width;
      }),
    );
    // The last one is the square of an icon.
    s.buttons.forEach((b, i) => near(b.width, i === own.length - 1 ? 36 : own[i]!));
  });

  test('without actions the title is at the top of the header, with no room for a button @engines', async ({ page }) => {
    await open(page, 375, 667, 'actions:none');
    const s = await look(page);
    near(s.title.top + 4, 16, 0.5);
    near(s.row.height, 28, 0.5);
  });

  test('the condensed row without actions is 28px, the line of the natural title @engines', async ({ page }) => {
    await open(page, 375, 667, `actions:none;title:${words(5)}`);
    await condense(page);
    const s = await look(page);
    near(s.row.height, 28, 0.5);
  });

  for (const [level, phone] of [[1, '16px'], [2, '16px']] as const) {
    test(`page title of level ${level}: the section titles are smaller than it, ${phone}, below 640px @engines`, async ({ page }) => {
      await open(page, 639, 800, `headingLevel:${level}`);
      const section = page.locator(`${SCROLLER} > section h${level + 1}`).first();
      await expect(section).toHaveCSS('font-size', phone);
      expect((await look(page)).size).toBe('20px');
      await page.setViewportSize({ width: 640, height: 800 });
      await expect(section).toHaveCSS('font-size', level === 1 ? '20px' : '16px');
    });
  }

  test('a `flex-col` of the application is a column on a phone only, and never a header as tall as its basis @engines', async ({ page }) => {
    await open(page, 1024, 800, '');
    const height = () => header(page).evaluate((el) => el.getBoundingClientRect().height);
    for (const [width, by] of [[1024, 0], [375, 60]] as const) {
      await page.setViewportSize({ width, height: 800 });
      await header(page).evaluate((el) => el.classList.remove('flex-col'));
      await twoFrames(page);
      const before = await height();
      await header(page).evaluate((el) => el.classList.add('flex-col'));
      await twoFrames(page);
      // On a phone: the action below, with its 36px and the gap.
      expect((await height()) - before).toBeGreaterThanOrEqual(0);
      expect((await height()) - before).toBeLessThanOrEqual(by);
    }
  });

  // The last one is short enough for its natural width, less 20rem, to be narrower than the page.
  for (const [width, actions, length] of [[375, 'one', 200], [480, 'three', 200], [375, 'two', 70]] as const) {
    test(`a \`flex-col\` of the application at ${width}px: a subtitle of ${length} characters has the whole width, as with the actions under it @engines`, async ({ page }) => {
      await open(page, 639, 800, `actions:${actions}`);
      await pageWidth(page, width);
      await page.locator('[data-object-page-subtitle]').evaluate((el, text) => (el.textContent = text), TEXT.slice(0, length));
      await twoFrames(page);
      const before = await look(page);
      expect(place(before)).toBe('under');
      await setArgs(page, { className: 'flex-col' });
      await expect(header(page)).toHaveCSS('flex-direction', 'column');
      await page.locator('[data-object-page-subtitle]').evaluate((el, text) => (el.textContent = text), TEXT.slice(0, length));
      await twoFrames(page);
      const now = await look(page);
      expect(place(now)).toBe('under');
      near(now.identity.width, before.identity.width);
      near(now.identity.height, before.identity.height);
    });
  }

  for (const [width, actions, title] of [
    [375, 'one', 'SO-2026-14207'],
    [320, 'one', 'SO-2026-14207'],
    [375, 'one', words(6)],
    [412, 'two', words(6)],
    [320, 'icon', words(6)],
    [412, 'many', words(6)],
  ] as const) {
    test(`scrolled down and back at ${width}px, actions "${actions}", title "${title.replaceAll('+', ' ')}": the content follows the scroll, one change of form each way @engines`, async ({ page }) => {
      await open(page, 639, 830, `actions:${actions};title:${title}`);
      await pageWidth(page, width);
      const run = await page.locator(SCROLLER).evaluate(async (el, attribute) => {
        const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
        const [head, section] = [el.children[0]!, el.querySelector('section')!];
        const at = () => section.getBoundingClientRect().top + el.scrollTop;
        const [start, height] = [at(), el.scrollHeight];
        let moved = 0;
        const forms = { down: 0, up: 0 };
        let last = head.hasAttribute(attribute);
        const natural = [!last];
        for (const way of ['down', 'up'] as const) {
          for (let i = 0; i <= 40; i += 1) {
            el.scrollTop = way === 'down' ? i * 8 : 320 - i * 8;
            await frame();
            const now = head.hasAttribute(attribute);
            if (now !== last) forms[way] += 1;
            last = now;
            moved = Math.max(moved, Math.abs(at() - start), Math.abs(el.scrollHeight - height));
          }
        }
        natural.push(!last);
        // At rest nothing is written on the header.
        el.scrollTop = 160;
        for (let i = 0; i < 4; i += 1) await frame();
        let writes = 0;
        const observer = new MutationObserver((records) => (writes += records.length));
        observer.observe(head, { attributes: true });
        for (let i = 0; i < 10; i += 1) await frame();
        observer.disconnect();
        return { moved, forms, natural, writes };
      }, CONDENSED);
      expect(run.moved).toBeLessThanOrEqual(1);
      // A title with its action beside is as short as the row, and never changes.
      const changes = width === 375 && title === 'SO-2026-14207' ? 0 : 1;
      expect(run).toMatchObject({ forms: { down: changes, up: changes }, natural: [true, true], writes: 0 });
    });
  }

  for (const width of [320, 375]) {
    test(`many actions at ${width}px: every line is filled, no label is broken in a word, the page does not scroll sideways @engines`, async ({ page }) => {
      await open(page, width, 800, `actions:many;title:${words(4)}`);
      const s = await look(page);
      expect(place(s)).toBe('under');
      expect([s.page, s.scroller, s.broken]).toEqual([0, 0, 0]);
      const middle = (b: Look['title']) => Math.round((b.top + b.bottom) / 2);
      const lines = [...new Set(s.buttons.map(middle))].map((at) => s.buttons.filter((b) => middle(b) === at));
      expect(lines.length).toBeGreaterThan(2);
      // The square of the icon, alone in a line, is the only one that leaves room.
      for (const line of lines.filter((l) => l.length > 1 || l[0]!.width > 40)) {
        near(line[0]!.left, 16);
        near(line.at(-1)!.right, width - 16);
      }
      const icon = s.buttons.at(-1)!;
      near(icon.width, icon.height);
      near(icon.width, 36, 2);
    });
  }

  test('text at 200%: an icon-only action alone under the title stays square, and the page does not scroll sideways @engines', async ({ page }) => {
    await open(page, 320, 800, `actions:icon;title:${words(3)}`);
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    await twoFrames(page);
    const s = await look(page);
    expect(place(s)).toBe('under');
    near(s.buttons[0]!.width, s.buttons[0]!.height);
    expect([s.page, s.scroller]).toEqual([0, 0]);
  });

  test('right to left: the action is at the other end of the title row @engines', async ({ page }) => {
    await open(page, 375, 800, '');
    await page.evaluate(() => (document.documentElement.dir = 'rtl'));
    await twoFrames(page);
    const s = await look(page);
    near(s.buttons[0]!.left, 16);
    near(s.identity.right, 375 - 16);
    near((s.buttons[0]!.top + s.buttons[0]!.bottom) / 2, s.firstLine);
    // Under it, it fills the row.
    await page.setViewportSize({ width: 320, height: 800 });
    await twoFrames(page);
    const under = await look(page);
    expect(place(under)).toBe('under');
    near(under.buttons[0]!.right, 320 - 16);
    near(under.buttons[0]!.left, 16);
  });

  for (const actions of ['one', 'two', 'none'] as const) {
    test(`the same layout and the same condensed height with a global border-box, actions "${actions}" @engines`, async ({ page }) => {
      const run = async (css: string) => {
        await open(page, 375, 300, `actions:${actions};title:${words(12)}`);
        await page.addStyleTag({ content: css });
        await page.setViewportSize({ width: 374, height: 300 });
        await twoFrames(page);
        const natural = await look(page);
        await condense(page);
        const row = await look(page);
        const offset = await page.locator(SCROLLER).evaluate((el) => parseFloat(el.style.getPropertyValue('--rop-object-page-sticky-offset')));
        return { place: actions === 'none' ? 'none' : place(natural), title: natural.title, buttons: natural.buttons, row: row.row.height, condensed: row.title, offset };
      };
      const content = await run('#storybook-root *:not(button) { box-sizing: content-box; }');
      const border = await run('#storybook-root * { box-sizing: border-box; }');
      expect(border.place).toBe(content.place);
      for (const [a, b] of [
        [border.title, content.title],
        [border.condensed, content.condensed],
        ...border.buttons.map((button, i) => [button, content.buttons[i]!] as const),
      ] as const) {
        near(a.left, b.left);
        near(a.right, b.right);
        near(a.top, b.top);
        near(a.bottom, b.bottom);
      }
      near(border.row, content.row, 0.5);
      near(border.offset, content.offset, 0.5);
    });
  }

  test('an action beside a shorter title: scrolled, the subtitle is wholly behind the title and nothing jumps @engines', async ({ page }) => {
    await open(page, 375, 667, 'title:SO-2026-14207');
    expect(place(await look(page))).toBe('beside');
    const run = await page.locator(SCROLLER).evaluate(async (el) => {
      const head = el.firstElementChild!;
      const [title, subtitle, action] = [head.querySelector('h1')!, head.querySelector('[data-object-page-subtitle]')!, head.children[1]!.children[0]!];
      const { top } = el.getBoundingClientRect();
      const tops: number[][] = [];
      for (let y = 0; y <= 200; y += 4) {
        el.scrollTop = y;
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
        if (y >= 8) tops.push([title, action].map((part) => part.getBoundingClientRect().top - top));
      }
      const s = subtitle.getBoundingClientRect();
      const visible: number[] = [];
      for (let y = Math.max(top, s.top) + 0.5; y < s.bottom; y += 1) if (subtitle.contains(document.elementFromPoint(s.left + 4, y))) visible.push(Math.round(y - s.top));
      // What covers it is the opaque layer of the title row; a pointer hits the row itself, which is transparent.
      const row = title.parentElement!;
      const layer = getComputedStyle(row, '::before');
      const strip = Math.max(0, s.bottom - (row.getBoundingClientRect().bottom - parseFloat(layer.bottom)));
      return { strip: Math.round(strip), opaque: layer.backgroundColor === getComputedStyle(head).backgroundColor, visible, moved: tops.filter((at) => at.some((value, i) => Math.abs(value - tops[0]![i]!) > 1)).length, pinned: head.hasAttribute('data-object-page-pinned'), below: head.getBoundingClientRect().bottom - s.bottom };
    });
    expect(run).toMatchObject({ strip: 0, opaque: true, visible: [], moved: 0, pinned: true });
    // Behind the title row, not only above the edge of the page.
    expect(run.below).toBeGreaterThan(0);
  });

  test('an action lower than the title is level with it in the condensed row @engines', async ({ page }) => {
    await open(page, 375, 667, `title:${words(6)}`);
    await header(page).locator('> :nth-child(2) button').evaluate((el) => (el.style.cssText = 'height: 16px; min-height: 0; padding-block: 0; font-size: 10px; line-height: 1'));
    await twoFrames(page);
    await condense(page);
    const s = await look(page);
    expect(s.buttons[0]!.height).toBeLessThan(20);
    near((s.title.top + s.title.bottom) / 2, (s.buttons[0]!.top + s.buttons[0]!.bottom) / 2);
  });

  test('SO-2026-14207 is whole in the condensed row beside a two-word action @engines', async ({ page }) => {
    // A status that goes under the title makes the natural header taller than the row, too tall for this window.
    await open(page, 375, 290, 'title:SO-2026-14207;status:!true');
    await condense(page);
    const s = await look(page);
    expect(s.cut).toBe(false);
    expect(s.title.right).toBeLessThanOrEqual(s.buttons[0]!.left);
    near((s.title.top + s.title.bottom) / 2, (s.buttons[0]!.top + s.buttons[0]!.bottom) / 2);
    await expect(page.getByRole('heading', { level: 1, name: 'SO-2026-14207' })).toHaveCount(1);
  });
});
