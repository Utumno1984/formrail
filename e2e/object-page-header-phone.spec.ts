import { expect, test, type Locator, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// #1185, part 2a: below 640px the title is smaller, and the actions sit at the end of its row or fill the row under it.
const STORY = 'internal-objectpageheaderfixtures--phone';
const SCROLLER = '[data-object-page-scroller]';
const CONDENSED = 'data-object-page-condensed';
const END = 1_000_000;
/** A title of about this many lines of a phone. */
const words = (count: number) => Array.from({ length: count }, () => 'Record+name').join('+');

const header = (page: Page): Locator => page.locator(`${SCROLLER} > :first-child`);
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

  for (const [width, actions, expected] of [
    [375, 'one', 'beside'],
    [320, 'one', 'under'],
    [375, 'two', 'under'],
    [500, 'two', 'beside'],
    [320, 'icon', 'beside'],
    [375, 'many', 'under'],
  ] as const) {
    test(`actions "${actions}" at ${width}px are ${expected} the title, whatever its length @engines`, async ({ page }) => {
      const seen: number[] = [];
      await open(page, width, 800, `actions:${actions}`);
      for (const count of [1, 3, 5, 7, 9, 12]) {
        // Another text in the same element, as React writes it.
        await page.locator(`${SCROLLER} h1`).evaluate((el, text) => ((el.firstChild as Text).data = text), words(count).replaceAll('+', ' '));
        await twoFrames(page);
        const s = await look(page);
        seen.push(s.lines);
        expect(place(s), `${s.lines} lines`).toBe(expected);
        const [first, last] = [s.buttons[0]!, s.buttons.at(-1)!];
        // The page has 16px on each side.
        if (expected === 'beside') {
          near(last.right, width - 16);
          near(s.identity.left, 16);
          near(first.left - s.identity.right, 12);
          near((first.top + first.bottom) / 2, s.firstLine);
        } else {
          near(first.left, 16);
          near(s.identity.right, width - 16);
          // Every line of actions is filled, but for the square of an icon.
          if (actions !== 'many') near(last.right, width - 16);
        }
        expect(s.broken).toBe(0);
      }
      expect(Math.min(...seen)).toBe(1);
      expect(Math.max(...seen)).toBeGreaterThanOrEqual(4);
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

  test('an icon-only action alone under the title stays square @engines', async ({ page }) => {
    await open(page, 320, 800, 'actions:icon');
    // Text at 200%: the title keeps 12rem of it, and the actions go under it.
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    await twoFrames(page);
    const s = await look(page);
    expect(place(s)).toBe('under');
    near(s.buttons[0]!.width, s.buttons[0]!.height);
  });

  test('right to left: the action is at the other end of the title row @engines', async ({ page }) => {
    await open(page, 375, 800, '');
    await page.evaluate(() => (document.documentElement.dir = 'rtl'));
    await twoFrames(page);
    const s = await look(page);
    near(s.buttons[0]!.left, 16);
    near(s.identity.right, 375 - 16);
    near((s.buttons[0]!.top + s.buttons[0]!.bottom) / 2, s.firstLine);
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
