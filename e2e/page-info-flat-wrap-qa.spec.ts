import { expect, test, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// #1072: PageInfo flat as running text, cases e2e/page-info-flat-wrap.spec.ts leaves open: the icon on the middle of
// the capitals of its label's first line, not only somewhere inside that line, with every item a whole number of
// lines (an icon that moved off the cap middle, or grew the line box, changes both); and the dash of an absent value,
// right after its label, the word space between them, on the label's line.

const FLAT = 'data-pageinfo--flat';

interface IconGeometry {
  label: string;
  /** Icon centre minus the cap middle of the label's first line (baseline - 0.5cap), in px. */
  offCapMiddle: number;
  /** Item height divided by the line height of the row. */
  lines: number;
}

/** Each item with an icon: how far its icon centre is from the cap middle of the label's first line. */
async function readIcons(page: Page): Promise<IconGeometry[]> {
  return page.getByTestId('page-info').evaluate((el) => {
    const lineHeight = parseFloat(getComputedStyle(el.querySelector('li')!).lineHeight);
    return [...el.querySelectorAll('li')].map((li) => {
      const label = li.querySelector(':scope > span:not([aria-hidden]):not([data-rop-page-info-value])')!;
      // A zero-width box one cap tall on the baseline of the label's first line: its middle is the cap middle.
      const probe = document.createElement('span');
      probe.style.cssText = 'display:inline-block;width:0;height:1cap;vertical-align:baseline';
      label.prepend(probe);
      const cap = probe.getBoundingClientRect();
      probe.remove();
      const icon = li.querySelector('svg')!.getBoundingClientRect();
      return {
        label: label.textContent ?? '',
        offCapMiddle: (icon.top + icon.bottom) / 2 - (cap.top + cap.bottom) / 2,
        lines: li.getBoundingClientRect().height / lineHeight,
      };
    });
  });
}

test.describe('PageInfo: flat, the icon on the cap middle of its label line, every item whole lines (principle 1)', () => {
  for (const dir of ['ltr', 'rtl'] as const) {
    for (const width of [280, 375, 1280]) {
      test(`${dir} at ${width}px, long fixture`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await gotoStory(page, FLAT, 'values:long;itemCount:8');
        await expect(page.getByTestId('page-info').locator('li svg')).toHaveCount(8);
        await page.getByTestId('page-info').evaluate((el, d) => el.setAttribute('dir', d), dir);
        const items = await readIcons(page);
        expect(items).toHaveLength(8);
        for (const item of items) {
          expect(Math.abs(item.offCapMiddle), `"${item.label}": icon centre ${item.offCapMiddle}px from the cap middle`).toBeLessThanOrEqual(0.5);
          expect(Math.abs(item.lines - Math.round(item.lines)), `"${item.label}": ${item.lines} lines`).toBeLessThanOrEqual(0.02);
        }
        // Not vacuous: at 280px some items take more than one line.
        if (width === 280) expect(items.some((item) => Math.round(item.lines) > 1)).toBe(true);
      });
    }
  }
});

test.describe('PageInfo: flat, the dash of an absent value follows its label on the same line', () => {
  for (const dir of ['ltr', 'rtl'] as const) {
    test(`${dir} at 375px: the dash right after "Owner", the word space between them, one line`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 900 });
      await gotoStory(page, FLAT, 'values:loaded;itemCount:8');
      await expect(page.getByTestId('page-info').locator('li')).toHaveCount(8);
      await page.getByTestId('page-info').evaluate((el, d) => el.setAttribute('dir', d), dir);
      const geometry = await page.getByTestId('page-info').evaluate((el, isRtl) => {
        const labelOf = (item: Element) => item.querySelector(':scope > span:not([aria-hidden]):not([data-rop-page-info-value])')!;
        const li = [...el.querySelectorAll('li')].find((item) => labelOf(item).textContent === 'Owner')!;
        const label = labelOf(li);
        const dash = li.querySelector('[data-rop-page-info-value] > [aria-hidden="true"]')!.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(label);
        const end = [...range.getClientRects()].at(-1)!;
        const space = [...li.childNodes].find((n): n is Text => n.nodeType === Node.TEXT_NODE && (n as Text).data === ' ')!;
        const spaceRange = document.createRange();
        spaceRange.selectNodeContents(space);
        return {
          gap: isRtl ? end.left - dash.right : dash.left - end.right,
          space: spaceRange.getBoundingClientRect().width,
          sameTop: Math.abs(dash.top - end.top),
          height: li.getBoundingClientRect().height,
          lineHeight: parseFloat(getComputedStyle(li).lineHeight),
        };
      }, dir === 'rtl');
      expect(geometry.space).toBeGreaterThan(2);
      expect(Math.abs(geometry.gap - geometry.space), `gap ${geometry.gap}px, word space ${geometry.space}px`).toBeLessThanOrEqual(0.5);
      expect(geometry.sameTop).toBeLessThanOrEqual(2);
      expect(geometry.height).toBe(geometry.lineHeight);
    });
  }
});
