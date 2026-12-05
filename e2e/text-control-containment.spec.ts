import { expect, test, type Page } from '@playwright/test';
import { expectFocusRingVisible } from './helpers/geometry';
import { expectPlayToPass } from './helpers/story';

// The border box of every text-like control stays inside its container (#909). The library ships no
// preflight (boxes are content-box), so `max-width: 100%` alone left a control wider than a narrow container
// by its padding and border. Geometry is measured in the browser, in both directions and at a phone and a
// desktop width; the story's own `play` asserts the same thing in LTR.
const STORY = 'forms-input--narrow-containers';
const WIDTHS = [120, 200, 320] as const;
const BOXES = 'input, textarea, button, [role="combobox"], [data-rop-multi-select]';

type Layout = 'grid' | 'block' | 'flex-start';

/** Boxes (name + physical edges) that cross the column edge by more than half a pixel. */
async function crossings(page: Page, width: number): Promise<string[]> {
  return page.evaluate(
    ({ width, boxes }) => {
      const column = document.querySelector(`[data-testid="column-${width}"]`)!;
      const edge = column.getBoundingClientRect();
      const out: string[] = [];
      for (const box of column.querySelectorAll<HTMLElement>(boxes)) {
        const r = box.getBoundingClientRect();
        if (r.right > edge.right + 0.5 || r.left < edge.left - 0.5) {
          const name = box.getAttribute('aria-label') ?? box.closest('label')?.textContent ?? box.tagName;
          out.push(`${name}: [${r.left.toFixed(1)}, ${r.right.toFixed(1)}] outside [${edge.left}, ${edge.right}]`);
        }
      }
      return out;
    },
    { width, boxes: BOXES },
  );
}

for (const viewport of [
  { width: 375, height: 800 },
  { width: 1280, height: 800 },
]) {
  for (const dir of ['ltr', 'rtl'] as const) {
    test.describe(`${viewport.width}px, ${dir}`, () => {
      test.use({ viewport, reducedMotion: 'reduce' });

      test.beforeEach(async ({ page }) => {
        await expectPlayToPass(page, STORY);
        await page.evaluate((d) => document.documentElement.setAttribute('dir', d), dir);
      });

      for (const width of WIDTHS) {
        for (const layout of ['grid', 'block', 'flex-start'] as const satisfies readonly Layout[]) {
          test(`no control crosses a ${width}px column (${layout} parent)`, async ({ page }) => {
            await page.evaluate(
              ({ width, layout }) => {
                const column = document.querySelector<HTMLElement>(`[data-testid="column-${width}"]`)!;
                if (layout === 'block') column.style.display = 'block';
                if (layout === 'flex-start') {
                  column.style.display = 'flex';
                  column.style.flexDirection = 'column';
                  column.style.alignItems = 'flex-start';
                }
              },
              { width, layout },
            );
            expect(await crossings(page, width)).toEqual([]);
          });
        }
      }

      test('a Textarea resized wider than its column is held inside it', async ({ page }) => {
        await page.evaluate(() => {
          const t = document.querySelector<HTMLElement>('[data-testid="column-120"] textarea')!;
          t.style.width = '600px';
        });
        expect(await crossings(page, 120)).toEqual([]);
      });
    });
  }
}

test.describe('geometry that must not move', () => {
  test.use({ reducedMotion: 'reduce' });

  test('heights stay 36 / 32 / 44 and a Field control keeps the width of its column', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await expectPlayToPass(page, STORY);
    const column = page.getByTestId('column-320');
    const heights = async (label: string) => (await column.getByLabel(label, { exact: true }).boundingBox())!.height;
    expect(await heights('Input')).toBe(36);
    expect(await heights('Input sm')).toBe(32);
    const field = (await column.getByRole('textbox', { name: 'Field Input' }).boundingBox())!;
    const box = (await column.boundingBox())!;
    expect(field.width).toBeCloseTo(box.width, 1);
    expect(field.height).toBe(36);
  });

  test('the focus ring stays visible in the narrowest column', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await expectPlayToPass(page, STORY);
    await expectFocusRingVisible(page.getByTestId('column-120').getByLabel('Input', { exact: true }));
  });
});
