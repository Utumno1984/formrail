import { expect, test, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// #1077: PageInfo flat, a label that renders a block element (`<div>`, `<p>`). The block is laid out as inline text, so
// the row is the same, to the pixel, as with the same text and no block element: every item, icon, line of label and
// value is compared with that row. What the inline row itself guarantees (the value after the end of the label or under
// it, the separator never at the start of a line) is in page-info-flat-wrap.spec.ts; the outcome is also measured here.

const FLAT = 'data-pageinfo--flat';
const CARDS = 'data-pageinfo--cards';

/** The block contents of a label (story arg `labelContent`), each with the same content without the block element. */
const BLOCKS = [
  { content: 'div', element: 'li > span > div', inline: 'text' },
  { content: 'div-strong', element: 'li > span > div > strong', inline: 'strong' },
  { content: 'p', element: 'li > span > p', inline: 'text' },
  { content: 'span-div', element: 'li > span > span > div', inline: 'text' },
] as const;

interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface Item {
  box: Rect;
  icon: Rect | null;
  label: Rect[];
  value: Rect[];
  /** Null on the first item, which has no separator. */
  separatorShown: boolean | null;
  startsLine: boolean;
}

const LABEL = ':scope > span:not([aria-hidden]):not([data-rop-page-info-value])';

/** Every item of the row: its box, its icon, and the lines of the text of its label and of its value. */
async function readRow(page: Page): Promise<Item[]> {
  return page.getByTestId('page-info').evaluate((el, labelSelector) => {
    const rect = (r: DOMRect) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    // The text only (not the boxes of the elements around it), one rect per line.
    const lines = (node: Element) => {
      const out: { left: number; right: number; top: number; bottom: number }[] = [];
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        if (text.parentElement?.classList.contains('sr-only')) continue;
        const range = document.createRange();
        range.selectNodeContents(text);
        for (const r of [...range.getClientRects()].filter((q) => q.width > 0)) {
          const line = out.find((l) => Math.abs(l.top - r.top) <= 2);
          if (line) {
            line.left = Math.min(line.left, r.left);
            line.right = Math.max(line.right, r.right);
          } else out.push(rect(r));
        }
      }
      return out.sort((a, b) => a.top - b.top);
    };
    const list = el.querySelector('ul')!.getBoundingClientRect();
    const rtl = getComputedStyle(el).direction === 'rtl';
    return [...el.querySelectorAll('li')].map((li, index) => {
      const box = li.getBoundingClientRect();
      const svg = li.querySelector('svg');
      let separatorShown: boolean | null = null;
      if (index > 0) {
        const sep = li.querySelector(':scope > [aria-hidden="true"]')!;
        const r = sep.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        separatorShown = hit === sep && r.left >= list.left - 0.5 && r.right <= list.right + 0.5;
      }
      return {
        box: rect(box),
        icon: svg ? rect(svg.getBoundingClientRect()) : null,
        label: lines(li.querySelector(labelSelector)!),
        value: lines(li.querySelector('[data-rop-page-info-value]')!),
        separatorShown,
        startsLine: rtl ? Math.abs(box.right - list.right) < 1 : Math.abs(box.left - list.left) < 1,
      };
    });
  }, LABEL);
}

/** Opens the long fixture; the label contents are then changed in the running story (`setLabels`), with no reload. */
async function openRow(page: Page, dir: 'ltr' | 'rtl', withIcons: boolean): Promise<void> {
  await gotoStory(page, FLAT, `values:long;itemCount:8;withIcons:!${withIcons}`);
  await expect(page.getByTestId('page-info').locator('li')).toHaveCount(8);
  await page.getByTestId('page-info').evaluate((el, d) => {
    el.setAttribute('dir', d);
    // The status sentence twice: a value wider than the row at 1280px too, so one that moves under its label.
    const status = el.querySelectorAll('[data-rop-page-info-value]')[6]!;
    status.textContent = `${status.textContent} ${status.textContent}`;
  }, dir);
}

/** Every label renders `content`: waits for `element`, the one only that content has, in all eight. */
async function setLabels(page: Page, content: string, element: string): Promise<Item[]> {
  await page.evaluate(
    ([id, labelContent]) =>
      (window as unknown as { __STORYBOOK_ADDONS_CHANNEL__: { emit: (e: string, p: unknown) => void } }).__STORYBOOK_ADDONS_CHANNEL__.emit(
        'updateStoryArgs',
        { storyId: id, updatedArgs: { labelContent } },
      ),
    [FLAT, content] as const,
  );
  await expect(page.getByTestId('page-info').locator(element)).toHaveCount(8);
  return readRow(page);
}

const rounded = (items: Item[]) =>
  JSON.parse(JSON.stringify(items), (_key, v: unknown) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v)) as Item[];

test.describe('PageInfo: flat, a label that renders a block element reads as one with inline text (principles 1, 3)', () => {
  for (const dir of ['ltr', 'rtl'] as const) {
    for (const width of [280, 1280]) {
      for (const withIcons of [true, false]) {
        test(`${dir} at ${width}px, ${withIcons ? 'with' : 'without'} icons: the row of a label with a block element is the row of the same label without it @engines`, async ({ page }) => {
          await page.setViewportSize({ width, height: 900 });
          await openRow(page, dir, withIcons);
          const inline = { text: await readRow(page), strong: await setLabels(page, 'strong', 'li > span > strong') };
          for (const { content, element, inline: same } of BLOCKS) {
            const items = await setLabels(page, content, element);
            expect(rounded(items), content).toEqual(rounded(inline[same]));
            let beside = 0;
            let under = 0;
            items.forEach((item, i) => {
              const name = `${content}, item ${i}`;
              const first = item.label[0]!;
              const last = item.label.at(-1)!;
              const value = item.value[0]!;
              expect(item.icon !== null, name).toBe(withIcons);
              if (item.icon) {
                // The icon is on the first line of its label, 0.25rem before it, never alone on a line.
                const middle = (item.icon.top + item.icon.bottom) / 2;
                expect(middle, name).toBeGreaterThanOrEqual(first.top);
                expect(middle, name).toBeLessThanOrEqual(first.bottom);
                const gap = dir === 'rtl' ? item.icon.left - first.right : first.left - item.icon.right;
                expect(Math.abs(gap - 4), `${name}: icon to label ${gap}px`).toBeLessThanOrEqual(0.5);
              }
              if (Math.abs(value.top - last.top) <= 2) {
                // Beside the label: after the end of its last line, by the word space of the row.
                const gap = dir === 'rtl' ? last.left - value.right : value.left - last.right;
                expect(gap, `${name}: label to value`).toBeGreaterThan(2);
                expect(gap, `${name}: label to value`).toBeLessThanOrEqual(4.5);
                expect(item.value.length, name).toBe(1);
                beside += 1;
              } else {
                expect(value.top, name).toBeGreaterThanOrEqual(last.bottom - 1);
                under += 1;
              }
              expect(item.separatorShown, name).toBe(i === 0 ? null : !item.startsLine);
            });
            expect(beside, `${content}: values beside their label`).toBeGreaterThan(0);
            expect(under, `${content}: values under their label`).toBeGreaterThan(0);
          }
        });
      }
    }
  }

  test('what is laid out inline: one `div` or `p` around the whole label; never an element the page or the browser displays otherwise', async ({ page }) => {
    await gotoStory(page, FLAT);
    // In the library's own layer, where the specificity of the two rules decides.
    await page.addStyleTag({ content: '@layer rop.utilities { .probe-flex { display: inline-flex; } }' });
    const display = (html: string) =>
      page.getByTestId('page-info').evaluate(
        (el, [labelSelector, content]) => {
          const label = el.querySelector('li')!.querySelector(labelSelector!)!;
          label.innerHTML = content!;
          return getComputedStyle(label.querySelector('[data-probe]')!).display;
        },
        [LABEL, html],
      );
    const cases: [html: string, display: string][] = [
      ['<div data-probe>Status</div>', 'inline'],
      ['<p data-probe>Status</p>', 'inline'],
      ['<span><div data-probe>Status</div></span>', 'inline'],
      ['<div><div data-probe>Status</div></div>', 'inline'],
      ['<div data-probe>Status <b>open</b></div>', 'inline'],
      // An element with a class or a style of its own keeps its display (as on any other element).
      ['<div data-probe class="probe-flex">Status</div>', 'inline-flex'],
      ['<div data-probe class="plain">Status</div>', 'block'],
      ['<div data-probe style="width: 80px">Status</div>', 'block'],
      // Two blocks stay on two lines.
      ['<div data-probe>Status</div><div>Open</div>', 'block'],
      ['<div>Status</div><div data-probe>Open</div>', 'block'],
      // An empty element drawn by its box keeps it; what the browser hides stays hidden.
      ['<span><div data-probe style="width: 8px; height: 8px"></div></span>', 'block'],
      ['<div data-probe hidden>Status</div>', 'none'],
      ['<div data-probe popover>Status</div>', 'none'],
      // Any other block element keeps its display.
      ['<h3 data-probe>Status</h3>', 'block'],
    ];
    for (const [html, expected] of cases) expect(await display(html), html).toBe(expected);
  });

  test('a box with a size, a wrapper or a truncation of its own in a label is laid out as without the rule', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 900 });
    await gotoStory(page, FLAT);
    const svg = '<svg width="100" height="100" viewBox="0 0 10 10" style="width: 100%; height: 100%"><rect width="10" height="10"/></svg>';
    const cases = [
      `<div class="sized" style="width: 16px; height: 16px">${svg}</div> text`,
      `<span style="display: inline-block"><div class="sized" style="width: 16px; height: 16px">${svg}</div></span> text`,
      '<span style="display: inline-block"><div style="width: 80px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">A long label that is truncated</div></span>',
      '<span style="display: inline-block; width: 80px; overflow: hidden"><div style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">A long label that is truncated</div></span>',
      'text <div style="width: 60px; height: 4px; background: gray"><div style="width: 50%; height: 100%; background: black"></div></div>',
    ];
    for (const html of cases) {
      // Measure the row, then again with every `div` and `p` forced back to the display of the browser (no rule).
      const measure = (off: boolean) =>
        page.getByTestId('page-info').evaluate(
          (el, [labelSelector, content, forced]) => {
            const style = document.createElement('style');
            style.textContent = forced === 'true' ? 'li div, li p { display: block !important; }' : '';
            document.head.append(style);
            el.querySelector('li')!.querySelector(labelSelector!)!.innerHTML = content!;
            const boxes = [el.querySelector('li')!, ...el.querySelectorAll('li > span:not([aria-hidden]) *')].map((n) => {
              const r = n.getBoundingClientRect();
              return [n.tagName, Math.round(r.width), Math.round(r.height)];
            });
            const out = JSON.stringify(boxes);
            style.remove();
            return out;
          },
          [LABEL, html, String(off)] as const,
        );
      expect(await measure(false), html).toBe(await measure(true));
    }
  });

  test('cards: a block element in a label keeps its display', async ({ page }) => {
    await gotoStory(page, CARDS, 'labelContent:div');
    const blocks = page.getByTestId('page-info').locator('li div');
    await expect(blocks).toHaveCount(4);
    expect(await blocks.evaluateAll((els) => els.map((el) => getComputedStyle(el).display))).toEqual(['block', 'block', 'block', 'block']);
  });
});
