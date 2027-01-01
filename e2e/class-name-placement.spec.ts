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

// part B: the root of each text control, found by its children (the case holds nothing else that matches), and its parts.
const TEXT_HOSTS: Record<string, string> = {
  'number-input': 'div:has(> input[role="spinbutton"])',
  'date-picker': 'div:has(> input):has(> button)',
  combobox: 'div:has(> input[role="combobox"])',
  'multi-select': 'div:has(> [data-rop-multi-select])',
};
const TEXT_PARTS: Record<string, Record<string, string>> = {
  'number-input': { input: 'input[role="spinbutton"]', decrement: 'button', increment: 'button + button' },
  'date-picker': { input: 'input', button: 'button' },
  combobox: { input: 'input' },
  'multi-select': { box: '[data-rop-multi-select]', chip: '[data-rop-multi-select] > span', input: '[data-rop-multi-select] input' },
};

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
  // part B: the text controls, whose root is the popover anchor, the row with the calendar button or the steppers' row.
  ...Object.entries(TEXT_HOSTS).map(([row, host]) => ({ row, host, parts: TEXT_PARTS[row]! })),
];

// part C: the direction is set before the story mounts too, as `Tabs` reads the inherited direction once, on mount.
const rtlBeforeMount = (page: Page, dir: 'ltr' | 'rtl') =>
  dir === 'rtl'
    ? page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => document.documentElement.setAttribute('dir', 'rtl')))
    : Promise.resolve();

const open = async (page: Page, dir: 'ltr' | 'rtl', story = STORY) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // no transition: every part is at rest when measured
  await rtlBeforeMount(page, dir);
  await gotoStory(page, story);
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
    // One test per row: the whole matrix in one test outgrows the test timeout.
    for (const spec of ROWS) {
      test(`margin classes go around the whole control: ${spec.row}`, async ({ page }) => {
        await open(page, dir);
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
      });

      test(`a margin set in another way has no effect: ${spec.row}`, async ({ page }) => {
        await open(page, dir);
        const plain = await measure(page, `${spec.row}/none`, spec);
        for (const variant of VARIANTS.filter((v) => !v.utility)) {
          const now = await measure(page, `${spec.row}/${variant.id}`, spec);
          expectClose(now.gaps, variant.gaps, `${spec.row}/${variant.id}`);
          expectSameParts(now.parts, plain.parts, `${spec.row}/${variant.id}`);
        }
      });
    }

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
  await rtlBeforeMount(page, dir);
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
          // The indicator stops 2px above the bottom, on the line of the list (#1188).
          expectClose({ top: edge.top, bottom: edge.bottom }, { top: b.tabs!.top, bottom: b.tabs!.bottom - 2 }, `${id}: ${side} indicator`);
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

    // AccordionTrigger: the heading holds the trigger only, so the margin is the room around the trigger. Its top and
    // bottom margins collapse through the heading (no padding, no border), so they are read from the neighbours, Before
    // and After, against the case with no class. (Its `w-full` with a horizontal margin is wider than the heading: out
    // of scope, recorded in #963.)
    test('AccordionTrigger: the margin is around the trigger', async ({ page }) => {
      await openMeasured(page, dir);
      const parts = { before: '[data-before]', trigger: 'h3 > button', after: '[data-after]' };
      const gaps = (b: Awaited<ReturnType<typeof boxes>>) => ({
        start: b.trigger!.start,
        top: b.trigger!.top - b.before!.bottom,
        bottom: b.after!.top - b.trigger!.bottom,
        height: b.trigger!.height,
      });
      const plain = gaps(await boxes(page, 'accordion-trigger/none', parts));
      for (const [variant, m] of [
        ['ms-4', { start: 16, top: 0, bottom: 0 }],
        ['m-2', { start: 8, top: 8, bottom: 8 }],
      ] as const) {
        const id = `accordion-trigger/${variant}`;
        expectClose(
          gaps(await boxes(page, id, parts)),
          { start: plain.start + m.start, top: plain.top + m.top, bottom: plain.bottom + m.bottom, height: plain.height },
          `${id}: the trigger between its neighbours`,
        );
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
// part B: the text controls with a wrapper (NumberInput, DatePicker, Combobox, MultiSelect). Their margin rows are in
// ROWS above; here the Field, the narrow column, the anchored panels, and the width and placement classes.

/** A box in logical coordinates (`start`/`end` follow the direction), in px. */
interface Box {
  start: number;
  end: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

/** Of one element of the page: its box in logical coordinates. Run in the page. */
const BOX_SOURCE = `(node) => {
  const rtl = getComputedStyle(document.documentElement).direction === 'rtl';
  const { left, right, top, bottom, width, height } = node.getBoundingClientRect();
  return { start: rtl ? -right : left, end: rtl ? -left : right, top, bottom, width, height };
}`;

/** The visible field of a control: the box the user sees as the input (the bordered element). */
const FIELD: Record<string, string> = {
  'number-input': 'input[role="spinbutton"]',
  'date-picker': 'input',
  combobox: 'input',
  'multi-select': '[data-rop-multi-select]',
};

const expectNear = (actual: number, expected: number, what: string, within = 0.5) =>
  expect(Math.abs(actual - expected), `${what}: ${actual}, expected ${expected}`).toBeLessThanOrEqual(within);

test.describe('in a Field, text controls', () => {
  // The help and the error keep their distance from the control: the margin is added to it, at the bottom only.
  test('the messages keep their distance from the control', async ({ page }) => {
    await open(page, 'ltr');
    for (const [id, host] of Object.entries(TEXT_HOSTS)) {
      const distances = (variant: string) =>
        page.locator(`[data-case="${id}-field/${variant}"]`).evaluate((el, hostSelector) => {
          const own = el.querySelector(hostSelector)!.getBoundingClientRect();
          const text = (t: string) => Array.from(el.querySelectorAll('*')).find((n) => n.children.length === 0 && n.textContent === t)!;
          return {
            help: text('Applied at once.').getBoundingClientRect().top - own.bottom,
            error: text('Enter a value.').getBoundingClientRect().top - own.bottom,
          };
        }, host);
      const plain = await distances('none');
      for (const [variant, bottom] of [['m-2', 8], ['ms-4-mt-2', 0], ['style', 0], ['app-class', 0]] as const) {
        const now = await distances(variant);
        expectClose(now, { help: plain.help + bottom, error: plain.error + bottom }, `${id}-field/${variant}`);
      }
    }
  });
});

const PANEL = '[data-radix-popper-content-wrapper] > *';

/** Opens the panel of a case (the list, or the calendar from its button) and returns the panel and field boxes. */
const openPanel = async (page: Page, selector: string, id: string) => {
  const scope = page.locator(selector);
  await scope.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await (id === 'date-picker' ? scope.locator('button').last() : scope.locator('input').first()).click();
  await expect(page.locator(PANEL)).toBeVisible();
  const measured = await page.evaluate(
    ({ selector, field, host, panel, source }) => {
      const toBox = new Function(`return ${source}`)() as (n: Element) => unknown;
      const scopeEl = document.querySelector(selector)!;
      const panelEl = document.querySelector(panel)!;
      return {
        field: toBox(scopeEl.querySelector(field)!),
        host: toBox(scopeEl.querySelector(host)!),
        panel: toBox(panelEl),
        // The panel is content-box: its `min-width` is the anchor's width, its 1px border is outside.
        panelContentWidth: parseFloat(getComputedStyle(panelEl).width),
        viewport: { width: document.documentElement.clientWidth, height: window.innerHeight },
        rtl: getComputedStyle(document.documentElement).direction === 'rtl',
      };
    },
    { selector, field: FIELD[id]!, host: TEXT_HOSTS[id]!, panel: PANEL, source: BOX_SOURCE },
  );
  await page.keyboard.press('Escape');
  await expect(page.locator(PANEL)).toHaveCount(0);
  return measured as { field: Box; host: Box; panel: Box; panelContentWidth: number; viewport: { width: number; height: number }; rtl: boolean };
};

const PANEL_CONTROLS = ['combobox', 'multi-select', 'date-picker'];

for (const dir of ['ltr', 'rtl'] as const) {
  test.describe(`${dir}, text controls`, () => {
    test('with a margin a text control stays inside a narrow column', async ({ page }) => {
      await open(page, dir);
      for (const id of Object.keys(TEXT_HOSTS)) {
        const measureNarrow = (variant: string) =>
          page.locator(`[data-case="${id}-narrow/${variant}"] [data-column]`).evaluate(
            (column, { host, field, source }) => {
              const toBox = new Function(`return ${source}`)() as (n: Element) => Box;
              return { column: toBox(column), host: toBox(column.querySelector(host)!), field: toBox(column.querySelector(field)!) };
            },
            { host: TEXT_HOSTS[id]!, field: FIELD[id]!, source: BOX_SOURCE },
          );
        const plain = await measureNarrow('none');
        expectNear(plain.host.width, 160, `${id}-narrow/none: the control fills the column`);
        for (const [variant, start, end] of [['m-2', 8, 8], ['ms-4-mt-2', 16, 0]] as const) {
          const what = `${id}-narrow/${variant}`;
          await expectNoHorizontalOverflow(page.locator(`[data-case="${what}"] [data-column]`));
          const now = await measureNarrow(variant);
          // The control gives the margin its room: as wide as the column less the margin, never wider.
          expectNear(now.host.start - now.column.start, start, `${what}: start margin`);
          expectNear(now.column.end - now.host.end, end, `${what}: end margin`);
          expectNear(now.field.start, now.host.start, `${what}: the field starts with the control`);
        }
      }
    });

    // The panel is anchored to the root, which the field fills: with a margin it starts at the field's start and keeps
    // its distance below the field.
    test('an anchored panel stays on the field', async ({ page }) => {
      await open(page, dir);
      for (const id of PANEL_CONTROLS) {
        const plain = await openPanel(page, `[data-case="${id}/none"]`, id);
        expectNear(plain.panel.start, plain.field.start, `${id}/none: panel start`, 1);
        for (const variant of ['m-2', 'ms-4-mt-2']) {
          const what = `${id}/${variant}`;
          const now = await openPanel(page, `[data-case="${what}"]`, id);
          expectNear(now.panel.start, now.field.start, `${what}: panel start at the field's start`, 1);
          expectNear(now.panel.top - now.field.bottom, plain.panel.top - plain.field.bottom, `${what}: distance below the field`);
          expectNear(now.panel.width, plain.panel.width, `${what}: panel width`);
        }
      }
    });

    // Collision handling is the same with a margin: no room below, so the panel opens above the field at the same
    // distance, and it stays inside the viewport with the same 8px of room.
    test('near the viewport edge the panel still flips and stays inside', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await gotoStory(page, 'internal-classnameplacement--viewport-edge');
      await page.evaluate((d) => (document.documentElement.dir = d), dir);
      for (const id of PANEL_CONTROLS) {
        const plain = await openPanel(page, `[data-case="${id}/none"]`, id);
        const now = await openPanel(page, `[data-case="${id}/ms-4-mt-2"]`, id);
        for (const [what, m] of [[`${id}/none`, plain], [`${id}/ms-4-mt-2`, now]] as const) {
          expect(m.panel.bottom, `${what}: the panel opens above the field`).toBeLessThanOrEqual(m.field.top);
          const left = m.rtl ? -m.panel.end : m.panel.start;
          const right = m.rtl ? -m.panel.start : m.panel.end;
          expect(left, `${what}: room at the left edge`).toBeGreaterThanOrEqual(8 - 1);
          expect(right, `${what}: room at the right edge`).toBeLessThanOrEqual(m.viewport.width - 8 + 1);
          expect(m.panel.top, `${what}: room at the top edge`).toBeGreaterThanOrEqual(8 - 1);
          // The row shrinks its items, so the two fields are not as wide: each list is as wide as its own field.
          if (id !== 'date-picker') expectNear(m.panelContentWidth, m.host.width, `${what}: list width`, 1);
        }
        expectNear(now.field.top - now.panel.bottom, plain.field.top - plain.panel.bottom, `${id}/ms-4-mt-2: distance above the field`);
      }
    });

    test('width and placement classes go with the host', async ({ page }) => {
      await open(page, dir, WIDTH_STORY);
      for (const id of Object.keys(TEXT_HOSTS)) {
        for (const layout of ['flex', 'grid'] as const) {
          const plain = await measureWidthCase(page, `${id}/${layout}/none`, id);
          for (const name of WIDTH_CLASSES) {
            const what = `${id}/${layout}/${name}`;
            const m = name === 'none' ? plain : await measureWidthCase(page, what, id);
            // The field fills the control's root (NumberInput: unless a width class sizes the input).
            const sized = id === 'number-input' && WIDTH_FAMILY.includes(name);
            expectNear(m.field.start, m.host.start, `${what}: field start`);
            expectNear(m.field.top, m.host.top, `${what}: field top`);
            expectNear(m.field.bottom, m.host.bottom, `${what}: field bottom`);
            if (id === 'date-picker') {
              expectNear(m.button!.end, m.host.end, `${what}: the calendar button ends the control`);
              expectNear(m.button!.start - m.field.end, 8, `${what}: gap to the calendar button`);
            } else if (!sized) expectNear(m.field.end, m.host.end, `${what}: field end`);
            // NumberInput: the steppers on the input's end edge, 3px in, whatever its width.
            if (id === 'number-input') expectNear(m.button!.end, m.field.end - 3, `${what}: steppers on the input's end edge`);
            const span = layout === 'grid' ? 2 * 360 + 8 : null;
            switch (name) {
              case 'none':
                break;
              case 'w-64':
              case 'md:w-64':
                if (id === 'number-input') {
                  expectNear(m.inputWidth, 256, `${what}: the input's width`);
                  expectNear(m.host.start, plain.host.start, `${what}: the control stays in place`);
                } else expectNear(m.host.width, 256, `${what}: the control's width`);
                break;
              case 'max-w-xs':
                if (id === 'number-input') expect(m.inputMaxWidth, `${what}: the input's max width`).toBe('320px');
                else expectNear(m.host.width, layout === 'grid' ? 320 : plain.host.width, `${what}: the control's width`);
                break;
              case 'flex-1':
                if (layout === 'flex') {
                  expectNear(m.host.start, m.first.end + 8, `${what}: grows from First`);
                  expectNear(m.host.end, m.last.start - 8, `${what}: grows up to Last`);
                } else expectNear(m.host.width, plain.host.width, `${what}: no flex item in a grid`);
                break;
              case 'self-end':
                expectNear(m.host.bottom, m.first.bottom, `${what}: at the end of the cross axis`);
                expectNear(m.host.height, plain.host.height, `${what}: height`);
                break;
              case 'col-span-2':
                expectNear(m.host.width, span ?? plain.host.width, `${what}: the control's width`);
                break;
              // The grid shorthands (`grid-column`, `grid-row`): in the third column, or in the second row under First.
              case 'col-3':
                expectNear(m.host.start, layout === 'grid' ? m.first.start + 2 * (360 + 8) : plain.host.start, `${what}: start`);
                expectNear(m.host.top, m.first.top, `${what}: top, in the first row`);
                break;
              case 'row-2':
                expectNear(m.host.start, layout === 'grid' ? m.first.start : plain.host.start, `${what}: start`);
                expectNear(m.host.top, layout === 'grid' ? m.first.bottom + 8 : m.first.top, `${what}: top`);
                break;
              case 'order-2':
                expect(m.host.start, `${what}: after Last`).toBeGreaterThanOrEqual(m.last.end + 8 - 0.5);
                break;
            }
          }
        }
      }
    });

    test('width and placement classes go with the host: the open list is as wide as the host', async ({ page }) => {
      await open(page, dir, WIDTH_STORY);
      for (const id of ['combobox', 'multi-select']) {
        for (const name of ['flex/w-64', 'flex/flex-1', 'grid/col-span-2', 'grid/max-w-xs', 'grid/md:w-64']) {
          const what = `${id}/${name}`;
          const m = await openPanel(page, `[data-case="${what}"]`, id);
          expectNear(m.panelContentWidth, m.host.width, `${what}: list width`, 1);
          expectNear(m.panel.start, m.host.start, `${what}: list start`, 1);
        }
      }
    });
  });
}

const WIDTH_STORY = 'internal-classnameplacement--width-and-placement';
/** The fixture's classes, in its order: one of each family, one with a variant. */
const WIDTH_CLASSES = ['none', 'w-64', 'max-w-xs', 'flex-1', 'self-end', 'col-span-2', 'col-3', 'row-2', 'order-2', 'md:w-64'];
const WIDTH_FAMILY = ['w-64', 'max-w-xs', 'md:w-64'];

/** Of one case of the width story: the boxes of First, Last, the control's root, its field and its end button. */
const measureWidthCase = (page: Page, id: string, control: string) =>
  page.locator(`[data-case="${id}"]`).evaluate(
    (el, { host, field, button, source }) => {
      const toBox = new Function(`return ${source}`)() as (n: Element) => Box;
      const hostEl = el.querySelector(host)!;
      const fieldEl = hostEl.querySelector(field)!;
      const buttonEl = button ? Array.from(hostEl.querySelectorAll('button')).at(-1)! : null;
      return {
        first: toBox(el.querySelector('[data-first]')!),
        last: toBox(el.querySelector('[data-last]')!),
        host: toBox(hostEl),
        field: toBox(fieldEl),
        button: buttonEl ? toBox(buttonEl) : null,
        inputWidth: parseFloat(getComputedStyle(fieldEl).width),
        inputMaxWidth: getComputedStyle(fieldEl).maxWidth,
      };
    },
    { host: TEXT_HOSTS[control]!, field: FIELD[control]!, button: control === 'date-picker' || control === 'number-input', source: BOX_SOURCE },
  );
