import { expect, test, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// #1072: PageInfo flat, a label that wraps. The value follows the end of the last line of its label text (the word
// space written between them is the gap), or it moves under the label; it never stays at the far edge of a label box
// as wide as the row. Measured on the glyphs with `Range` rects, in LTR and in RTL, with the long fixture (8 items).
// The same pass keeps what the row already guaranteed: no label breaks inside a word that fits the row, a value with
// no break point moves under its label and breaks only as the last resort, the icon sits on the first line of its
// label, 0.25rem before it, nothing passes the list, and the separator never starts a line.

const FLAT = 'data-pageinfo--flat';

interface Line {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface ItemGeometry {
  label: Line[];
  value: Line[];
  /** The word space between label and value (its own `Range` rect). */
  space: number;
  item: Line;
  icon: Line | null;
  /** Label text, widest word and line breaks (characters on each side), for the label and for the value. */
  labelText: string;
  labelWidestWord: number;
  labelBreaks: [string, string][];
  valueWidestWord: number;
  valueBreaks: [string, string][];
  startsLine: boolean;
  separatorShown: boolean | null;
}

/** Every item of the flat row: the lines of its label and of its value (the rects of a line joined, bidi runs too). */
async function readRow(page: Page, rtl: boolean): Promise<{ list: Line; items: ItemGeometry[] }> {
  return page.getByTestId('page-info').evaluate((el, isRtl) => {
    const box = (r: DOMRect | { left: number; right: number; top: number; bottom: number }) => ({
      left: r.left,
      right: r.right,
      top: r.top,
      bottom: r.bottom,
    });
    const lines = (node: Element) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const out: { left: number; right: number; top: number; bottom: number }[] = [];
      for (const r of [...range.getClientRects()].filter((rect) => rect.width > 0).sort((a, b) => a.top - b.top)) {
        const line = out.find((l) => Math.abs(l.top - r.top) <= 2);
        if (line) {
          line.left = Math.min(line.left, r.left);
          line.right = Math.max(line.right, r.right);
          line.bottom = Math.max(line.bottom, r.bottom);
        } else out.push(box(r));
      }
      return out;
    };
    const words = (node: Element) => {
      let widest = 0;
      const breaks: [string, string][] = [];
      let lastTop: number | null = null;
      let prev = '';
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      for (let text = walker.nextNode() as Text | null; text; text = walker.nextNode() as Text | null) {
        // The visually hidden text of an absent value is not drawn: it never breaks a line.
        if (text.parentElement?.classList.contains('sr-only')) continue;
        for (const match of text.data.matchAll(/\S+/g)) {
          const word = document.createRange();
          word.setStart(text, match.index);
          word.setEnd(text, match.index + match[0].length);
          widest = Math.max(widest, [...word.getClientRects()].reduce((sum, r) => sum + r.width, 0));
        }
        for (let i = 0; i < text.data.length; i++) {
          const glyph = document.createRange();
          glyph.setStart(text, i);
          glyph.setEnd(text, i + 1);
          const rect = glyph.getClientRects()[0];
          if (rect && rect.width > 0) {
            if (lastTop !== null && rect.top > lastTop + 2) breaks.push([prev, text.data[i]!]);
            lastTop = rect.top;
          }
          prev = text.data[i]!;
        }
      }
      return { widest, breaks };
    };
    const list = el.querySelector('ul')!.getBoundingClientRect();
    const items = [...el.querySelectorAll('li')].map((li, index) => {
      const label = li.querySelector(':scope > span:not([aria-hidden]):not([data-rop-page-info-value])')!;
      const value = li.querySelector('[data-rop-page-info-value]')!;
      const spaceNode = [...li.childNodes].find((n): n is Text => n.nodeType === Node.TEXT_NODE && (n as Text).data === ' ');
      const spaceRange = document.createRange();
      if (spaceNode) spaceRange.selectNodeContents(spaceNode);
      const icon = li.querySelector('svg');
      const itemBox = li.getBoundingClientRect();
      const sep = index > 0 ? li.querySelector<HTMLElement>(':scope > [aria-hidden="true"]:not(:has(svg))') : null;
      let separatorShown: boolean | null = null;
      if (sep) {
        const r = sep.getBoundingClientRect();
        // Seen where it is drawn: the dot is the element under the middle of its own box (a clipped part is not).
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        separatorShown = hit === sep && r.left >= list.left - 0.5 && r.right <= list.right + 0.5;
      }
      const l = words(label);
      const v = words(value);
      return {
        label: lines(label),
        value: lines(value),
        space: spaceNode ? spaceRange.getBoundingClientRect().width : -1,
        item: box(itemBox),
        icon: icon ? box(icon.getBoundingClientRect()) : null,
        labelText: label.textContent ?? '',
        labelWidestWord: l.widest,
        labelBreaks: l.breaks,
        valueWidestWord: v.widest,
        valueBreaks: v.breaks,
        // The inline start of a line: the left edge of the list in LTR, its right edge in RTL.
        startsLine: isRtl ? Math.abs(itemBox.right - list.right) < 1 : Math.abs(itemBox.left - list.left) < 1,
        separatorShown,
      };
    });
    return { list: box(list), items };
  }, rtl);
}

test.describe('PageInfo: flat, a label that wraps: the value follows the end of its text, or moves under it (principles 1, 3)', () => {
  for (const dir of ['ltr', 'rtl'] as const) {
    for (const width of [280, 320, 375]) {
      test(`${dir} at ${width}px, long fixture: every value right after the last line of its label, or under the label; nothing else moves`, async ({ page }) => {
        const rtl = dir === 'rtl';
        await page.setViewportSize({ width, height: 900 });
        await gotoStory(page, FLAT, 'values:long;itemCount:8');
        await expect(page.getByTestId('page-info').locator('li')).toHaveCount(8);
        await page.getByTestId('page-info').evaluate((el, d) => el.setAttribute('dir', d), dir);
        const { list, items } = await readRow(page, rtl);
        expect(items).toHaveLength(8);
        let after = 0;
        let under = 0;
        let wrappedAfter = 0;
        items.forEach((item, i) => {
          const name = `item ${i} "${item.labelText}"`;
          const last = item.label.at(-1)!;
          const first = item.value[0]!;
          expect(item.label.length, name).toBeGreaterThan(0);
          expect(item.value.length, name).toBeGreaterThan(0);
          if (Math.abs(first.top - last.top) <= 2) {
            // Beside the label: right after the end of its last line, the word space between them, and whole on that
            // line (a value never starts on the label's line and goes on to the next one). The word space of the row's
            // text is about 0.25rem at the body size (it has no width where the line breaks, so only measured here).
            expect(item.space, name).toBeGreaterThan(2);
            expect(item.space, name).toBeLessThanOrEqual(4.5);
            const gap = rtl ? last.left - first.right : first.left - last.right;
            expect(Math.abs(gap - item.space), `${name}: gap ${gap}px, word space ${item.space}px`).toBeLessThanOrEqual(0.5);
            expect(item.value.length, `${name}: a value beside its label is on one line`).toBe(1);
            after += 1;
            if (item.label.length > 1) wrappedAfter += 1;
          } else {
            // Under the label: below its last line, from the inline start of the item.
            expect(first.top, name).toBeGreaterThanOrEqual(last.bottom - 1);
            const start = rtl ? item.item.right - first.right : first.left - item.item.left;
            expect(Math.abs(start), `${name}: the value starts the line`).toBeLessThanOrEqual(1);
            under += 1;
          }
          // Nothing is cut: every line of the label and of the value is inside the list, which clips sideways.
          for (const line of [...item.label, ...item.value]) {
            expect(line.left, name).toBeGreaterThanOrEqual(list.left - 0.5);
            expect(line.right, name).toBeLessThanOrEqual(list.right + 0.5);
          }
          // A break inside a word only for a word wider than the whole row: else a label and a value wrap at a space.
          const rowWidth = list.right - list.left;
          if (item.labelWidestWord <= rowWidth) for (const [before] of item.labelBreaks) expect(before, `${name}, label`).toBe(' ');
          if (item.valueWidestWord <= rowWidth) for (const [before] of item.valueBreaks) expect(before, `${name}, value`).toBe(' ');
          // The icon is on the first line of its label, 0.25rem before its text.
          const icon = item.icon!;
          const middle = (icon.top + icon.bottom) / 2;
          expect(middle, `${name}, icon`).toBeGreaterThanOrEqual(item.label[0]!.top);
          expect(middle, `${name}, icon`).toBeLessThanOrEqual(item.label[0]!.bottom);
          const iconGap = rtl ? icon.left - item.label[0]!.right : item.label[0]!.left - icon.right;
          expect(Math.abs(iconGap - 4), `${name}: icon to label ${iconGap}px`).toBeLessThanOrEqual(0.5);
          // The separator: drawn only between two items of the same line, never at the start of a line.
          if (i === 0) expect(item.separatorShown, name).toBeNull();
          else expect(item.separatorShown, `${name} (${item.startsLine ? 'starts a line' : 'within a line'})`).toBe(!item.startsLine);
        });
        // Not vacuous: values beside and under their labels, and at 280px a label that wraps with its value after the
        // end of its last line (the case of the ticket: the value used to sit at the far edge of the label box).
        expect(after, 'values beside their label').toBeGreaterThan(0);
        expect(under, 'values under their label').toBeGreaterThan(0);
        if (width === 280) expect(wrappedAfter, 'wrapped labels followed by their value').toBeGreaterThan(0);
        // The value with no break point: the 27-character IBAN never breaks inside while it fits the row.
        const iban = items[7]!;
        expect(iban.labelText).toBe('IBAN');
        if (iban.valueWidestWord <= list.right - list.left) expect(iban.valueBreaks).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      });
    }
  }
});
