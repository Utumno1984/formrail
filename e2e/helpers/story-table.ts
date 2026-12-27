import { expect, type Locator } from '@playwright/test';

export interface TableMeasure {
  /** The headers on screen, in order (the selection column has none). */
  headers: string[];
  /** Width of the table and of the box it scrolls in. */
  table: number;
  container: number;
  /** How far the table scrolls sideways. */
  overflow: number;
  widest: number;
  /** The texts of the headers and of the body cells that are cut. */
  cut: string[];
}

/** What a reader sees of a List Report table in a story: its columns, its width and the texts that are cut. */
export const measureTable = (table: Locator): Promise<TableMeasure> =>
  table.evaluate((node) => {
    const box = node.parentElement!;
    const ths = [...node.querySelectorAll('thead th')];
    const isCut = (cell: Element) =>
      [cell, ...cell.querySelectorAll('*')].some((el) => el.scrollWidth > el.clientWidth && getComputedStyle(el).overflowX !== 'visible');
    return {
      headers: ths.map((th) => th.textContent!.trim()).filter(Boolean),
      table: node.getBoundingClientRect().width,
      container: box.clientWidth,
      overflow: box.scrollWidth - box.clientWidth,
      widest: Math.max(...ths.map((th) => th.getBoundingClientRect().width)),
      cut: [...ths, ...node.querySelectorAll('tbody tr:not([data-rop-filler]) td')].filter(isCut).map((cell) => cell.textContent!),
    };
  });

/** A preview of a Docs page mounts when it comes near the viewport: scrolls to it until its rows are there. */
export async function docsPreviewTable(preview: Locator, timeout = 25_000): Promise<Locator> {
  const table = preview.locator('table');
  await expect(async () => {
    await preview.evaluate((node) => node.scrollIntoView({ block: 'start' }));
    await expect(table.locator('tbody tr').first()).toBeVisible({ timeout: 500 });
  }).toPass({ timeout });
  return table;
}
