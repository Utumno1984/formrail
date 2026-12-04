import { expect, test } from '@playwright/test';
import { gotoStory } from './helpers/story';

// #729: a Button label that wraps keeps its lines apart (line spacing at least 1.2 x the text size),
// while a one-line Button keeps its height (32 / 36 / 44px, pinned in button.spec.ts). The button
// itself keeps `line-height: 1`; the label span takes the 20px label line height back.

for (const width of [160, 200]) {
  test(`a long label in a ${width}px column wraps into legible lines`, async ({ page }) => {
    await gotoStory(page, 'primitives-button--overview');
    const button = page.getByTestId('long-label');
    await button.evaluate((el, w) => {
      (el.parentElement as HTMLElement).style.width = `${w}px`;
    }, width);
    const m = await button.evaluate((el) => {
      const span = el.querySelector(':scope > span') as HTMLElement;
      const range = document.createRange();
      range.selectNodeContents(span.firstChild!);
      // One rect per line box of the text (de-duplicated by top: a line can yield several fragments).
      const tops = [...new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top * 2) / 2))].sort((a, b) => a - b);
      const s = getComputedStyle(span);
      return {
        fontSize: parseFloat(s.fontSize),
        lineHeight: parseFloat(s.lineHeight),
        buttonLineHeight: getComputedStyle(el).lineHeight,
        tops,
        overflowX: el.scrollWidth - el.clientWidth,
        overflowY: el.scrollHeight - el.clientHeight,
      };
    });
    expect(m.buttonLineHeight).toBe('14px'); // the button keeps line-height 1 (Button.test.tsx)
    expect(m.lineHeight).toBeGreaterThanOrEqual(1.2 * m.fontSize);
    expect(m.tops.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < m.tops.length; i += 1) {
      expect(m.tops[i]! - m.tops[i - 1]!).toBeGreaterThanOrEqual(1.2 * m.fontSize);
    }
    expect(m.overflowX).toBeLessThanOrEqual(1);
    expect(m.overflowY).toBeLessThanOrEqual(1);
  });
}
