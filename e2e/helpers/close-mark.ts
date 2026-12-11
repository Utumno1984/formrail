import { expect, type Locator } from '@playwright/test';

/** How far the drawing inside an icon is from the end edge of `panel`: not its box, which is larger. */
export async function markFromEnd(icon: Locator, panel: Locator): Promise<number> {
  const edge = await panel.elementHandle();
  return icon.locator('path').evaluate((path, box) => {
    const [mark, outer] = [path.getBoundingClientRect(), (box as Element).getBoundingClientRect()];
    return getComputedStyle(box as Element).direction === 'rtl' ? mark.left - outer.left : outer.right - mark.right;
  }, edge);
}

/** The mark of the close button ends at the margin of the panel, where its texts and its buttons do. */
export async function expectMarkAtMargin(close: Locator, panel: Locator, margin: number): Promise<void> {
  const distance = await markFromEnd(close, panel);
  expect(Math.abs(distance - margin), `the mark is ${distance}px from the edge, the margin is ${margin}px`).toBeLessThanOrEqual(1.1);
}
