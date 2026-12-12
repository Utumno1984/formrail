import { expect, test, type Page } from '@playwright/test';
import { expectFocusRingInside, expectNoHorizontalOverflow } from './helpers/geometry';
import { gotoStory } from './helpers/story';

// #1099: where a consumer's `className` and `style` go on the components whose `className` reaches an inner element.
// The fixture `Internal/ClassNamePlacement` renders every row once per variant (no class, `m-2`, `ms-4 mt-2`, `md:m-2`,
// `hover:m-2`, `-mt-1`, `[margin:4px]`, `m-2!`, `style={{ margin: 8 }}`, a class of the app), between "Before" and "After", with the consumer's CSS. Each case is
// compared with the case with no class of the same row: the margin is the room between the host and its neighbours,
// and every part of the control keeps its size and its offset from the host.
//
// A component joins with one entry in ROWS (and its row in the fixture): the host and the parts, as selectors.

const STORY = 'internal-classnameplacement--matrix';

const NONE = { start: 0, end: 0, top: 0, bottom: 0 };
const M2 = { start: 8, end: 8, top: 8, bottom: 8 };

/**
 * The room a variant leaves around the host, in logical sides: the variants of the fixture. `hover`: the room at rest,
 * then with the pointer on the host.
 */
const VARIANTS: { id: string; utility: boolean; gaps: typeof NONE; hover?: typeof NONE }[] = [
  { id: 'm-2', utility: true, gaps: M2 },
  { id: 'ms-4-mt-2', utility: true, gaps: { start: 16, end: 0, top: 8, bottom: 0 } },
  // Variants (the viewport is wider than `md`), a negative margin, an arbitrary property, the important form.
  { id: 'md-m-2', utility: true, gaps: M2 },
  { id: 'hover-m-2', utility: true, gaps: NONE, hover: M2 },
  { id: '-mt-1', utility: true, gaps: { start: 0, end: 0, top: -4, bottom: 0 } },
  { id: 'arbitrary', utility: true, gaps: { start: 4, end: 4, top: 4, bottom: 4 } },
  { id: 'important', utility: true, gaps: M2 },
  // A margin set in another way has no effect.
  { id: 'style', utility: false, gaps: NONE },
  { id: 'app-class', utility: false, gaps: NONE },
];

/** The fixture's case: a 1px border and a 4px padding around Before, the control and After. */
const CASE_INSET = 1 + 4;

interface RowSpec {
  /** The fixture's row. */
  row: string;
  /** The host, inside the case: the element the margin goes on. */
  host: string;
  /** The parts of the control, inside the host. A part not rendered (a mark of a state the row is not in) measures null. */
  parts: Record<string, string>;
}

const CHECKBOX_PARTS = { box: 'input', check: 'input + svg', dash: 'input + svg + svg' };
const RADIO_PARTS = { radio: 'input', dot: 'input + span' };
const TEXT = { text: ':scope > :nth-child(2)' };

const ROWS: RowSpec[] = [
  { row: 'checkbox-bare', host: 'label', parts: CHECKBOX_PARTS },
  { row: 'checkbox-labelled', host: 'label', parts: { ...CHECKBOX_PARTS, ...TEXT } },
  { row: 'checkbox-checked', host: 'label', parts: { ...CHECKBOX_PARTS, ...TEXT } },
  { row: 'checkbox-indeterminate', host: 'label', parts: { ...CHECKBOX_PARTS, ...TEXT } },
  { row: 'radio-bare', host: 'label', parts: RADIO_PARTS },
  { row: 'radio-labelled', host: 'label', parts: { ...RADIO_PARTS, ...TEXT } },
  { row: 'radio-checked', host: 'label', parts: { ...RADIO_PARTS, ...TEXT } },
  // part C
  ...['progress-labelled', 'progress-indeterminate'].map((row) => ({
    row,
    host: 'div:has(> [role="progressbar"])',
    parts: { label: ':scope > span', bar: '[role="progressbar"]', fill: '[data-rop-progress-fill]' },
  })),
  { row: 'tabs-horizontal', host: '[data-rop-tabs-scroll]', parts: { list: '[role="tablist"]', tab: '[role="tab"]' } },
];

const open = async (page: Page, dir: 'ltr' | 'rtl') => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // no transition: every part is at rest when measured
  await gotoStory(page, STORY);
  await page.evaluate((d) => (document.documentElement.dir = d), dir);
};

type Rect = [start: number, top: number, width: number, height: number];

/** Of one case: the room between the host and its neighbours, and its parts as [start, top, width, height] in the host. */
const measure = (page: Page, id: string, spec: RowSpec) =>
  page.locator(`[data-case="${id}"]`).evaluate(
    (el, { host: hostSelector, parts, inset }) => {
      const rtl = getComputedStyle(el).direction === 'rtl';
      const rect = (node: Element) => {
        const { left, right, top, bottom, width, height } = node.getBoundingClientRect();
        return { start: rtl ? -right : left, end: rtl ? -left : right, top, bottom, width, height };
      };
      const host = el.querySelector(hostSelector);
      if (!host) throw new Error(`no ${hostSelector} in ${el.getAttribute('data-case')}`);
      const own = rect(host);
      const before = rect(el.querySelector('[data-before]')!);
      const after = rect(el.querySelector('[data-after]')!);
      // The case's content box, inside its border and padding.
      const box = rect(el);
      const measured: Record<string, [number, number, number, number] | null> = {};
      for (const [name, selector] of Object.entries(parts)) {
        const node = host.querySelector(selector);
        if (!node || node.getClientRects().length === 0) {
          measured[name] = null;
          continue;
        }
        const r = rect(node);
        measured[name] = [r.start - own.start, r.top - own.top, r.width, r.height];
      }
      return {
        gaps: { start: own.start - before.end, end: after.start - own.end, top: own.top - (box.top + inset), bottom: box.bottom - inset - own.bottom },
        parts: measured,
      };
    },
    { host: spec.host, parts: spec.parts, inset: CASE_INSET },
  );

/** Within 0.5px, side by side, so a failure shows the whole case. */
const expectClose = (actual: Record<string, number>, expected: Record<string, number>, what: string) => {
  for (const key of Object.keys(expected)) {
    expect(Math.abs(actual[key]! - expected[key]!), `${what}: ${key} is ${actual[key]}, expected ${expected[key]}`).toBeLessThanOrEqual(0.5);
  }
};

const expectSameParts = (actual: Record<string, Rect | null>, plain: Record<string, Rect | null>, what: string) => {
  expect(Object.keys(actual), what).toEqual(Object.keys(plain));
  for (const [name, rect] of Object.entries(plain)) {
    const now = actual[name];
    expect(now === null, `${what}: ${name} rendered as without a class`).toBe(rect === null);
    if (!rect || !now) continue;
    for (const [i, side] of ['start', 'top', 'width', 'height'].entries()) {
      expect(Math.abs(now[i]! - rect[i]!), `${what}: ${name} ${side} is ${now[i]}, without a class ${rect[i]}`).toBeLessThanOrEqual(0.5);
    }
  }
};

for (const dir of ['ltr', 'rtl'] as const) {
  test.describe(`${dir}`, () => {
    test('margin classes go around the whole control', async ({ page }) => {
      await open(page, dir);
      for (const spec of ROWS) {
        const plain = await measure(page, `${spec.row}/none`, spec);
        expectClose(plain.gaps, { start: 0, end: 0, top: 0, bottom: 0 }, `${spec.row}, without a class`);
        for (const variant of VARIANTS.filter((v) => v.utility)) {
          const id = `${spec.row}/${variant.id}`;
          const now = await measure(page, id, spec);
          expectClose(now.gaps, variant.gaps, id);
          expectSameParts(now.parts, plain.parts, id);
          if (!variant.hover) continue;
          // The pointer on the middle of the host, which the margin moves by less than half its size: it stays on it.
          await page.locator(`[data-case="${id}"] ${spec.host}`).hover();
          const hovered = await measure(page, id, spec);
          expectClose(hovered.gaps, variant.hover, `${id}, hovered`);
          expectSameParts(hovered.parts, plain.parts, `${id}, hovered`);
          await page.mouse.move(0, 0);
        }
      }
    });

    test('a margin set in another way has no effect', async ({ page }) => {
      await open(page, dir);
      for (const spec of ROWS) {
        const plain = await measure(page, `${spec.row}/none`, spec);
        for (const variant of VARIANTS.filter((v) => !v.utility)) {
          const now = await measure(page, `${spec.row}/${variant.id}`, spec);
          expectClose(now.gaps, variant.gaps, `${spec.row}/${variant.id}`);
          expectSameParts(now.parts, plain.parts, `${spec.row}/${variant.id}`);
        }
      }
    });

    test('with a margin a long label still wraps inside a narrow column', async ({ page }) => {
      await open(page, dir);
      for (const row of ['checkbox-narrow', 'radio-narrow']) {
        const narrow = page.locator(`[data-case="${row}/m-2"]`);
        await expectNoHorizontalOverflow(narrow);
        const label = (await narrow.locator('label').boundingBox())!;
        expect(label.height, `${row}: the label wraps`).toBeGreaterThan(24 * 2);
        const plain = (await page.locator(`[data-case="${row}/none"] label`).boundingBox())!;
        // The column is as wide, the margin takes 16px of it: the label is 16px narrower, so it wraps more, never wider.
        expect(Math.abs(label.width - (plain.width - 16)), `${row}: label width ${label.width}, without a class ${plain.width}`).toBeLessThanOrEqual(0.5);
      }
    });
  });
}

test.describe('in a Field', () => {
  // The help and the error keep their distance from the control: the margin is added to it, at the bottom only.
  test('the messages keep their distance from the control', async ({ page }) => {
    await open(page, 'ltr');
    const distances = (variant: string) =>
      page.locator(`[data-case="checkbox-field/${variant}"]`).evaluate((el) => {
        const host = el.querySelector('label:has(input)')!.getBoundingClientRect();
        const help = Array.from(el.querySelectorAll('*')).find((n) => n.children.length === 0 && n.textContent === 'Applied at once.')!;
        const error = Array.from(el.querySelectorAll('*')).find((n) => n.children.length === 0 && n.textContent === 'Choose at least one.')!;
        return { help: help.getBoundingClientRect().top - host.bottom, error: error.getBoundingClientRect().top - host.bottom };
      });
    const plain = await distances('none');
    for (const [variant, bottom] of [['m-2', 8], ['ms-4-mt-2', 0], ['style', 0], ['app-class', 0]] as const) {
      const now = await distances(variant);
      expectClose(now, { help: plain.help + bottom, error: plain.error + bottom }, `checkbox-field/${variant}`);
    }
  });
});

// One test per row: each check reads the whole page around the line, so a row is a test of its own.
test.describe('the focus line follows the control', () => {
  for (const dir of ['ltr', 'rtl'] as const) {
    for (const variant of ['m-2', 'ms-4-mt-2']) {
      for (const row of ['checkbox-labelled', 'checkbox-checked', 'checkbox-indeterminate', 'radio-labelled', 'radio-checked']) {
        test(`${dir}, ${variant}, ${row}: around box and label`, async ({ page }) => {
          await open(page, dir);
          const input = page.locator(`[data-case="${row}/${variant}"] input`);
          await expectFocusRingInside(input, { owner: input.locator('xpath=ancestor::label'), allowOutset: 2 });
        });
      }
      for (const row of ['checkbox-bare', 'radio-bare']) {
        test(`${dir}, ${variant}, ${row}: around the box alone`, async ({ page }) => {
          await open(page, dir);
          await expectFocusRingInside(page.locator(`[data-case="${row}/${variant}"] input`), { allowOutset: 2 });
        });
      }
    }
  }
});

// part C: the rows of #1099 measured in the browser (story `Measured`), one test per row.
const MEASURED = 'internal-classnameplacement--measured';

const openMeasured = async (page: Page, dir: 'ltr' | 'rtl', reducedMotion: 'reduce' | 'no-preference' = 'reduce') => {
  await page.emulateMedia({ reducedMotion });
  await gotoStory(page, MEASURED);
  await page.evaluate((d) => (document.documentElement.dir = d), dir);
};

/** Of a measured case: the logical box of each selector, relative to the case's content box (inside border and padding). */
const boxes = (page: Page, id: string, selectors: Record<string, string>) =>
  page.locator(`[data-measure="${id}"]`).evaluate(
    (el, { selectors, inset }) => {
      const rtl = getComputedStyle(el).direction === 'rtl';
      const box = el.getBoundingClientRect();
      const origin = { start: rtl ? box.right - inset : box.left + inset, top: box.top + inset };
      const out: Record<string, { start: number; end: number; top: number; bottom: number; width: number; height: number }> = {};
      for (const [name, selector] of Object.entries(selectors)) {
        const node = el.querySelector(selector);
        if (!node) throw new Error(`no ${selector} in ${id}`);
        const r = node.getBoundingClientRect();
        const start = rtl ? origin.start - r.right : r.left - origin.start;
        out[name] = { start, end: start + r.width, top: r.top - origin.top, bottom: r.bottom - origin.top, width: r.width, height: r.height };
      }
      return out;
    },
    { selectors, inset: CASE_INSET },
  );

for (const dir of ['ltr', 'rtl'] as const) {
  test.describe(`${dir}, measured rows`, () => {
    // TabsList, horizontal: the scroll box holds the list and the two edge indicators. The margin goes on the box, so
    // the indicators lie over the list only, never over the margin.
    test('TabsList: the edge indicators stay on the list', async ({ page }) => {
      await openMeasured(page, dir);
      for (const [variant, gap] of [
        ['none', { start: 0, top: 0 }],
        ['m-2', { start: 8, top: 8 }],
        ['ms-4-mt-2', { start: 16, top: 8 }],
      ] as const) {
        const id = `tabs-overflow/${variant}`;
        const list = page.locator(`[data-measure="${id}"] [role="tablist"]`);
        // Halfway along: tabs are hidden on both sides, so both indicators show.
        await list.evaluate((el) => {
          const rtl = getComputedStyle(el).direction === 'rtl';
          el.scrollLeft = ((rtl ? -1 : 1) * (el.scrollWidth - el.clientWidth)) / 2;
        });
        await expect(page.locator(`[data-measure="${id}"] [data-rop-tabs-edge]`)).toHaveCount(2);
        const b = await boxes(page, id, {
          before: '[data-before]',
          tabs: '[role="tablist"]',
          start: '[data-rop-tabs-edge="start"]',
          end: '[data-rop-tabs-edge="end"]',
        });
        expectClose({ start: b.tabs!.start, top: b.tabs!.top - b.before!.bottom }, gap, `${id}: the list`);
        for (const side of ['start', 'end'] as const) {
          const edge = b[side]!;
          // The indicator stops 1px above the bottom, on the list's own border.
          expectClose({ top: edge.top, bottom: edge.bottom }, { top: b.tabs!.top, bottom: b.tabs!.bottom - 1 }, `${id}: ${side} indicator`);
        }
        expectClose({ start: b.start!.start, end: b.end!.end }, { start: b.tabs!.start, end: b.tabs!.end }, `${id}: indicators on the list's edges`);
      }
    });

    // TabsList, vertical: the scroll box is `contents`, so the list is the box: the margin is around it, nothing to split.
    test('TabsList, vertical: the margin is around the list', async ({ page }) => {
      await openMeasured(page, dir);
      const parts = { before: '[data-before]', tabs: '[role="tablist"]', tab: '[role="tab"]' };
      const plain = await boxes(page, 'tabs-vertical/none', parts);
      for (const [variant, gap] of [
        ['m-2', { start: 8, top: 8 }],
        ['ms-4-mt-2', { start: 16, top: 8 }],
      ] as const) {
        const id = `tabs-vertical/${variant}`;
        const b = await boxes(page, id, parts);
        expectClose({ start: b.tabs!.start, top: b.tabs!.top - b.before!.bottom }, gap, `${id}: the list`);
        expectClose(
          { start: b.tab!.start - b.tabs!.start, top: b.tab!.top - b.tabs!.top, width: b.tab!.width, height: b.tab!.height },
          { start: plain.tab!.start - plain.tabs!.start, top: plain.tab!.top - plain.tabs!.top, width: plain.tab!.width, height: plain.tab!.height },
          `${id}: the first tab`,
        );
      }
    });

    // AppShellNavLink: the `li` holds the link only, so the margin is the room between the `li` and the link.
    test('AppShellNavLink: the margin is around the link, inside its item', async ({ page }) => {
      await openMeasured(page, dir);
      const parts = { item: 'li:has(> [data-rop-app-shell-nav-link][aria-current])', link: '[data-rop-app-shell-nav-link][aria-current]' };
      const plain = await boxes(page, 'nav-link/none', parts);
      for (const [variant, m] of [
        ['m-2', { start: 8, end: 8, top: 8, bottom: 8 }],
        ['ms-4-mt-2', { start: 16, end: 0, top: 8, bottom: 0 }],
      ] as const) {
        const id = `nav-link/${variant}`;
        const b = await boxes(page, id, parts);
        expectClose(
          { start: b.link!.start - b.item!.start, end: b.item!.end - b.link!.end, top: b.link!.top - b.item!.top, bottom: b.item!.bottom - b.link!.bottom },
          m,
          `${id}: link in its item`,
        );
        expectClose({ height: b.link!.height, itemWidth: b.item!.width }, { height: plain.link!.height, itemWidth: plain.item!.width }, `${id}: sizes`);
        await expectNoHorizontalOverflow(page.locator(`[data-measure="${id}"] nav`));
      }
    });

    // AccordionTrigger: the heading holds the trigger only, so the margin is the room between the heading and the
    // trigger. (Its `w-full` with a horizontal margin is wider than the heading: out of scope, recorded in #963.)
    test('AccordionTrigger: the margin is around the trigger, inside its heading', async ({ page }) => {
      await openMeasured(page, dir);
      const parts = { heading: 'h3', trigger: 'h3 > button' };
      const plain = await boxes(page, 'accordion-trigger/none', parts);
      for (const [variant, m] of [
        ['ms-4', { start: 16, top: 0, bottom: 0 }],
        ['m-2', { start: 8, top: 8, bottom: 8 }],
      ] as const) {
        const id = `accordion-trigger/${variant}`;
        const b = await boxes(page, id, parts);
        expectClose(
          { start: b.trigger!.start - b.heading!.start, top: b.trigger!.top - b.heading!.top, bottom: b.heading!.bottom - b.trigger!.bottom },
          m,
          `${id}: trigger in its heading`,
        );
        expectClose({ height: b.trigger!.height }, { height: plain.trigger!.height }, `${id}: the trigger's height`);
      }
    });
  });
}

// Textarea with `autoResize`: the component sets the inline height, so a height of the consumer's has no effect there
// (documented in the JSDoc of `autoResize`); without `autoResize` it does.
test('Textarea: with autoResize, a height of style or a class has no effect', async ({ page }) => {
  await openMeasured(page, 'ltr');
  const height = (variant: string) => page.locator(`[data-measure="textarea/${variant}"] textarea`).evaluate((el) => el.getBoundingClientRect().height);
  const auto = await height('auto');
  expect(auto, 'the auto height of one line is less than the consumer height').toBeLessThan(150);
  for (const variant of ['auto-style-height', 'auto-h-40']) {
    expect(Math.abs((await height(variant)) - auto), `textarea/${variant}`).toBeLessThanOrEqual(0.5);
  }
  expect(await height('style-height'), 'without autoResize the style height applies').toBeGreaterThanOrEqual(160);
});

// CollapsibleContent and AccordionContent: the content element is a host, so the margin is around it while it is open,
// and a closed content leaves no room (it is hidden at the end of the closing animation, its margin with it).
for (const kind of ['collapsible', 'accordion'] as const) {
  test(`${kind} content: the margin is around the open content, and gone once closed`, async ({ page }) => {
    await openMeasured(page, 'ltr');
    const parts = { trigger: 'button', body: '[data-body]', after: '[data-after]' };
    const open = { none: await boxes(page, `${kind}-content/none`, parts), mt2: await boxes(page, `${kind}-content/mt-2`, parts) };
    expectClose(
      { top: open.mt2.body!.top - open.mt2.trigger!.bottom, after: open.mt2.after!.top - open.mt2.trigger!.bottom },
      { top: open.none.body!.top - open.none.trigger!.bottom + 8, after: open.none.after!.top - open.none.trigger!.bottom + 8 },
      `${kind}-content/mt-2, open`,
    );
    for (const variant of ['none', 'mt-2']) {
      await page.locator(`[data-measure="${kind}-content/${variant}"] button`).click();
    }
    const closed = async (variant: string) =>
      page.locator(`[data-measure="${kind}-content/${variant}"]`).evaluate((el) => {
        const trigger = el.querySelector('button')!.getBoundingClientRect();
        return el.querySelector('[data-after]')!.getBoundingClientRect().top - trigger.bottom;
      });
    await expect(page.locator(`[data-measure="${kind}-content/mt-2"] button`)).toHaveAttribute('aria-expanded', 'false');
    expect(Math.abs((await closed('mt-2')) - (await closed('none'))), `${kind}-content/mt-2, closed`).toBeLessThanOrEqual(0.5);
  });
}
