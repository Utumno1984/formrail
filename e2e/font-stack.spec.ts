import { expect, test } from '@playwright/test';
import { expectPlayToPass } from './helpers/story';

// The sans stack names platform UI fonts and never `system-ui`, which is a CJK face on some systems
// (and in the visual container), where the ellipsis is centred and set tight against the letter.
test('Menu: the ellipsis of "Delete…" sits on the baseline, in a Latin face', async ({ page }) => {
  await expectPlayToPass(page, 'overlays-menu--open-with-groups');
  const item = page.getByRole('menuitem', { name: /^Delete/ });
  await expect(item).toBeVisible();

  const m = await item.evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node: Text | null = null;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if ((n.textContent ?? '').includes('…')) node = n as Text;
    }
    if (!node) throw new Error('no text node with an ellipsis');
    const at = (node.textContent ?? '').indexOf('…');
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + 1);
    const rect = range.getBoundingClientRect();
    const cs = getComputedStyle(node.parentElement as Element);
    const ctx = document
      .createElement('canvas')
      .getContext('2d') as CanvasRenderingContext2D;
    const face = (family: string) =>
      `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${family}`;
    const widthIn = (family: string) => {
      ctx.font = face(family);
      return ctx.measureText('Delete Archive 0123456789').width;
    };
    ctx.font = face(cs.fontFamily);
    const dots = ctx.measureText('…');
    // Content-area top + font ascent = the text baseline; the ink bottom is `descent` below it.
    const baseline = rect.top + dots.fontBoundingBoxAscent;
    const inkBottom = baseline + dots.actualBoundingBoxDescent;
    return {
      rectWidth: rect.width,
      gap: Math.abs(inkBottom - baseline),
      stackWidth: widthIn(cs.fontFamily),
      liberationWidth: widthIn("'Liberation Sans'"),
      cjkWidth: widthIn("'WenQuanYi Zen Hei'"),
    };
  });

  expect(m.rectWidth).toBeGreaterThan(0);
  expect(m.gap).toBeLessThanOrEqual(2);
  // The text resolves to Liberation Sans (metric-compatible with Arial), not to the CJK fallback.
  expect(m.stackWidth).toBeCloseTo(m.liberationWidth, 1);
  expect(m.stackWidth).not.toBeCloseTo(m.cjkWidth, 1);
});
