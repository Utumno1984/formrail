import { expect, test, type Page } from '@playwright/test';
import { expectFocusRingVisible } from './helpers/geometry';
import { expectPlayToPass } from './helpers/story';
import { removeSupportsRules } from './helpers/supports';

// The border box of every text-like control stays inside its container (#909). The library ships no
// preflight (boxes are content-box), so `max-width: 100%` alone left a control wider than a narrow container
// by its padding and border. Geometry is measured in the browser, in both directions and at a phone and a
// desktop width; the story's own `play` asserts the same thing in LTR.
const STORY = 'forms-input--narrow-containers';
const WIDTHS = [120, 200, 320] as const;
const BOXES = 'input, textarea, button, a, [role="combobox"], [data-rop-multi-select]';
/** A host app's box-sizing reset, as Tailwind's preflight and most CSS resets write it. */
const HOST_RESET = '*, ::before, ::after { box-sizing: border-box; }';

type Layout = 'grid' | 'block' | 'flex-start';

/** Boxes (name + physical edges) that cross the column edge by more than half a pixel. */
/** Width of each control inside a `Field` of the column, against the column's own width. */
async function fieldWidths(page: Page, width: number): Promise<{ column: number; controls: Record<string, number> }> {
  return page.evaluate(
    ({ width, boxes }) => {
      const column = document.querySelector(`[data-testid="column-${width}"]`)!;
      const controls: Record<string, number> = {};
      for (const field of column.querySelectorAll<HTMLElement>('[data-narrow-field]')) {
        controls[field.querySelector('label')!.textContent!] = field.querySelector(boxes)!.getBoundingClientRect().width;
      }
      return { column: column.getBoundingClientRect().width, controls };
    },
    { width, boxes: BOXES },
  );
}

async function crossings(page: Page, width: number): Promise<string[]> {
  return page.evaluate(
    ({ width, boxes }) => {
      const column = document.querySelector(`[data-testid="column-${width}"]`)!;
      const edge = column.getBoundingClientRect();
      const out: string[] = [];
      for (const box of column.querySelectorAll<HTMLElement>(boxes)) {
        const r = box.getBoundingClientRect();
        if (r.right > edge.right + 0.5 || r.left < edge.left - 0.5) {
          const name = box.getAttribute('aria-label') ?? box.closest('label')?.textContent ?? (box.textContent?.trim() || box.tagName);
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

// A Button `asChild` link with `size="inline"`: its label cannot wrap, so only the cap keeps its box inside the column
// (with `max-width: 100%` it passed the 120 and 200px columns by its padding and border, 10px). A story of its own,
// not photographed: the label runs past the box there, the documented trade-off of `size="inline"`.
const INLINE_LINK_STORY = 'forms-input--narrow-containers-inline-link';
for (const viewport of [
  { width: 375, height: 800 },
  { width: 1280, height: 800 },
]) {
  for (const dir of ['ltr', 'rtl'] as const) {
    test(`${viewport.width}px, ${dir}: a no-wrap inline link stays inside every column`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await expectPlayToPass(page, INLINE_LINK_STORY);
      await page.evaluate((d) => document.documentElement.setAttribute('dir', d), dir);
      for (const width of WIDTHS) {
        expect(await page.getByTestId(`column-${width}`).getByRole('link').count()).toBe(1);
        expect(await crossings(page, width)).toEqual([]);
      }
    });
  }
}

// Inside a Field the control is a stretched flex item: the cap must never make it narrower than the column (a cap
// that subtracts the padding from 100% did, on every border-box control: the Select trigger and a search input).
for (const viewportWidth of [375, 768, 1280]) {
  test.describe(`inside a Field at ${viewportWidth}px`, () => {
    test.use({ viewport: { width: viewportWidth, height: 800 }, reducedMotion: 'reduce' });

    test('every control is exactly as wide as its column', async ({ page }) => {
      await expectPlayToPass(page, STORY);
      for (const width of WIDTHS) {
        const { column, controls } = await fieldWidths(page, width);
        expect(Object.keys(controls)).toHaveLength(7);
        for (const [label, w] of Object.entries(controls)) expect(Math.abs(w - column), `${label} in ${width}px`).toBeLessThanOrEqual(0.5);
      }
    });
  });
}

test.describe('the cap holds whatever the box-sizing and the padding', () => {
  test.use({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });

  test('under a host box-sizing reset no control crosses its column, and a Field control keeps the column width', async ({ page }) => {
    await expectPlayToPass(page, STORY);
    await page.addStyleTag({ content: HOST_RESET });
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="column-120"] input')!).boxSizing)).toBe('border-box');
    for (const width of WIDTHS) {
      expect(await crossings(page, width)).toEqual([]);
      const { column, controls } = await fieldWidths(page, width);
      for (const [label, w] of Object.entries(controls)) expect(Math.abs(w - column), `${label} in ${width}px`).toBeLessThanOrEqual(0.5);
    }
  });

  test('a wider end padding (a trailing button inside the field) stays inside the column', async ({ page }) => {
    await expectPlayToPass(page, STORY);
    await page.evaluate(() => {
      for (const input of document.querySelectorAll<HTMLElement>('[data-testid="column-120"] input[aria-label="Input"]')) {
        input.style.paddingInlineEnd = '36px';
      }
    });
    expect(await crossings(page, 120)).toEqual([]);
  });
});

// Progressive-enhancement rule (design-system-spec §1.13.6): an engine without `stretch` nor its prefixed names
// drops the `@supports (max-width: ...)` blocks, and the cap is the `100%` fallback, the value before #909. Every
// engine in CI has `stretch`, so the fallback is run here by removing those blocks from the live stylesheets. Six
// blocks: the three of the `supports-[...]` utilities, and the three of the `rop-btn` component class (#1112, part 6b),
// which holds the same fallbacks for Button.
test.describe('without stretch support (the fallback)', () => {
  for (const viewportWidth of [375, 1280]) {
    test(`at ${viewportWidth}px the cap is 100%, a Field control keeps the column width and the heights stay 36 / 32`, async ({ page }) => {
      await page.setViewportSize({ width: viewportWidth, height: 800 });
      await expectPlayToPass(page, STORY);
      expect(await removeSupportsRules(page, 'max-width'), 'the @supports (max-width: ...) rules were found and removed').toBe(6);
      const caps = await page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>('[class*="--rop-fill-max-w"]')).map((el) => getComputedStyle(el).maxWidth),
      );
      expect(caps.length).toBeGreaterThan(0);
      expect(new Set(caps)).toEqual(new Set(['100%']));
      for (const width of WIDTHS) {
        const { column, controls } = await fieldWidths(page, width);
        expect(Object.keys(controls)).toHaveLength(7);
        for (const [label, w] of Object.entries(controls)) expect(Math.abs(w - column), `${label} in ${width}px`).toBeLessThanOrEqual(0.5);
      }
      const column = page.getByTestId('column-320');
      const height = async (label: string) => (await column.getByLabel(label, { exact: true }).boundingBox())!.height;
      expect(await height('Input')).toBe(36);
      expect(await height('Input sm')).toBe(32);
      expect((await column.getByRole('textbox', { name: 'Field Input' }).boundingBox())!.height).toBe(36);
    });
  }
});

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
