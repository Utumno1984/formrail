import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalOverflow } from './helpers/geometry';
import { expectPlayToPass, gotoStory, waitForPlayEnd } from './helpers/story';

// Where the NumberInput's steppers are (#1076): `className` and `style` go to the input, so a consumer can make it
// narrower (or wider) than the box around it. The steppers follow the input, 3px from its edges, and are never under
// 24x24 CSS px, whatever the root font size.
const STORY = 'forms-numberinput--focus-state';
const INSET = 3;
const MIN_TARGET = 24;
const VIEWPORTS = [
  { width: 375, height: 667 },
  { width: 1280, height: 720 },
];
const DIRS = ['ltr', 'rtl'] as const;
const SIZES = ['md', 'sm'] as const;
type Dir = (typeof DIRS)[number];
/** Height of the input at the default root font size, as before #1076. */
const HEIGHT = { md: 36, sm: 32 } as const;

const spin = (page: Page) => page.getByRole('spinbutton');
const stepper = (page: Page, name: 'Decrease' | 'Increase') => page.getByRole('button', { name });
const setDir = (page: Page, dir: Dir) => page.evaluate((d) => document.documentElement.setAttribute('dir', d), dir);
const setRootFont = (page: Page, size: string) => page.evaluate((s) => document.documentElement.style.setProperty('font-size', s), size);

interface Layout {
  width: number;
  height: number;
  /** Width of the box the component is in. */
  cell: number;
  paddingEnd: number;
  steppers: { name: string; top: number; bottom: number; left: number; right: number; width: number; height: number }[];
}

/** The input's border box and where each stepper lies in it (distances from its physical edges). */
const layout = (page: Page): Promise<Layout> =>
  spin(page).evaluate((input) => {
    const box = input.getBoundingClientRect();
    const root = input.parentElement!;
    return {
      width: box.width,
      height: box.height,
      cell: root.parentElement!.getBoundingClientRect().width,
      paddingEnd: parseFloat(getComputedStyle(input).paddingInlineEnd),
      steppers: [...root.querySelectorAll('button')].map((button) => {
        const r = button.getBoundingClientRect();
        return {
          name: button.getAttribute('aria-label')!,
          top: r.top - box.top,
          bottom: box.bottom - r.bottom,
          left: r.left - box.left,
          right: box.right - r.right,
          width: r.width,
          height: r.height,
        };
      }),
    };
  });

/** Both steppers inside the input's border box: 3px from its top, bottom and inline-end edges, Increase last. */
function expectInside(l: Layout, dir: Dir, at: string): void {
  expect(l.steppers.map((s) => s.name), at).toEqual(['Decrease', 'Increase']);
  for (const s of l.steppers) {
    expect(s.top, `${s.name} top, ${at}`).toBeCloseTo(INSET, 1);
    expect(s.bottom, `${s.name} bottom, ${at}`).toBeCloseTo(INSET, 1);
    expect(Math.min(s.left, s.right), `${s.name} inside, ${at}`).toBeGreaterThanOrEqual(INSET - 0.05);
  }
  const [decrease, increase] = l.steppers;
  const end = (s: Layout['steppers'][number]) => (dir === 'ltr' ? s.right : s.left);
  expect(end(increase!), `Increase inline end, ${at}`).toBeCloseTo(INSET, 1);
  // Side by side, the Decrease before the Increase.
  expect(end(decrease!), `Decrease inline end, ${at}`).toBeCloseTo(INSET + increase!.width, 1);
  // The text is clipped before the steppers.
  expect(l.paddingEnd, `end padding, ${at}`).toBeGreaterThanOrEqual(decrease!.width + increase!.width + INSET);
}

/**
 * Styles the input (inline, or through a class of the host page) and puts the component in a box of its own, 400px
 * wide. Called again, it starts over.
 */
async function arrange(page: Page, { input = {}, cell = {}, className }: Pick<Case, 'input' | 'cell' | 'className'>): Promise<void> {
  await spin(page).evaluate(
    (el, { input, cell, className }) => {
      el.removeAttribute('style');
      Object.assign(el.style, input);
      el.classList.remove('host-width');
      if (className) el.classList.add(className);
      const root = el.parentElement!;
      let box = root.closest<HTMLElement>('[data-e2e-box]');
      if (!box) {
        const sheet = document.createElement('style');
        sheet.textContent = '.host-width { width: 16rem; }';
        document.head.append(sheet);
        box = document.createElement('div');
        box.dataset.e2eBox = '';
        root.replaceWith(box);
        box.append(root);
      }
      box.removeAttribute('style');
      Object.assign(box.style, { width: '400px', maxWidth: 'calc(100vw - 32px)', ...cell });
    },
    { input, cell, className },
  );
}

interface Case {
  name: string;
  input?: Partial<CSSStyleDeclaration>;
  cell?: Partial<CSSStyleDeclaration>;
  className?: string;
  /** How the input compares with the box around it. */
  expected: 'narrower' | 'wider';
}
const CASES: Case[] = [
  { name: 'style width 256px', input: { width: '256px' }, expected: 'narrower' },
  { name: 'a width class', className: 'host-width', expected: 'narrower' },
  { name: 'a percentage width', input: { width: '50%' }, expected: 'narrower' },
  { name: 'a max-width', input: { maxWidth: '200px' }, expected: 'narrower' },
  { name: 'a min-width over the container', input: { minWidth: '240px' }, cell: { width: '200px' }, expected: 'wider' },
  { name: 'a block container', input: { width: '160px' }, cell: { display: 'block' }, expected: 'narrower' },
  { name: 'a flex container', input: { width: '160px' }, cell: { display: 'flex', flexDirection: 'row' }, expected: 'narrower' },
  { name: 'a grid container', input: { width: '160px' }, cell: { display: 'grid' }, expected: 'narrower' },
  // The component's box is stretched to the row's height, the input is not.
  { name: 'a taller flex row', input: { width: '160px' }, cell: { display: 'flex', flexDirection: 'row', height: '100px' }, expected: 'narrower' },
];

/** The measurement of every case on the open story, at the current viewport and direction. */
async function measureCases(page: Page, dir: Dir, size: (typeof SIZES)[number] = 'md'): Promise<void> {
  for (const c of CASES) {
    await arrange(page, c);
    const l = await layout(page);
    const at = `${c.name}, ${dir}`;
    // The case is the one reported: the input and the box around it do not end together.
    if (c.expected === 'narrower') expect(l.cell - l.width, at).toBeGreaterThan(8);
    else expect(l.width - l.cell, at).toBeGreaterThan(8);
    expect(l.height, at).toBe(HEIGHT[size]);
    expectInside(l, dir, at);
  }
}

for (const viewport of VIEWPORTS) {
  for (const dir of DIRS) {
    test.describe(`NumberInput steppers at ${viewport.width}px, ${dir}`, () => {
      test.use({ viewport });

      for (const size of SIZES) {
        test(`an input with its own width keeps its steppers inside its border (${size})`, async ({ page }) => {
          await expectPlayToPass(page, STORY, `size:${size}`);
          await setDir(page, dir);
          await measureCases(page, dir, size);
        });

        test(`by default the input fills its container, its steppers inside its border (${size})`, async ({ page }) => {
          await expectPlayToPass(page, STORY, `size:${size}`);
          await setDir(page, dir);
          const l = await layout(page);
          expect(Math.abs(l.cell - l.width)).toBeLessThanOrEqual(0.5);
          expect(l.height).toBe(HEIGHT[size]);
          expectInside(l, dir, size);
        });
      }

      test('a click on the steppers of a 256px input and the arrow keys step the value; the focus stays on the input', async ({ page }) => {
        await expectPlayToPass(page, STORY);
        await setDir(page, dir);
        await arrange(page, { input: { width: '256px' } });
        const input = spin(page);
        await input.focus();
        await expect(input).toHaveAttribute('aria-valuenow', '12');
        await stepper(page, 'Increase').click();
        await expect(input).toHaveAttribute('aria-valuenow', '13');
        await stepper(page, 'Decrease').click();
        await stepper(page, 'Decrease').click();
        await expect(input).toHaveAttribute('aria-valuenow', '11');
        await expect(input).toBeFocused();
        await page.keyboard.press('ArrowUp');
        await expect(input).toHaveAttribute('aria-valuenow', '12');
        // The steppers do not move between rest and focus.
        const focused = await layout(page);
        await input.blur();
        expect(await layout(page)).toEqual(focused);
      });

      // `html { font-size: 62.5% }` is a common reset of host apps: the rem sizes shrink to 10/16.
      for (const font of ['62.5%', '100%', '200%']) {
        for (const size of SIZES) {
          test(`each stepper is at least 24x24px at a ${font} root font size, inside the field (${size})`, async ({ page }) => {
            await expectPlayToPass(page, STORY, `size:${size}`);
            await setDir(page, dir);
            await setRootFont(page, font);
            const check = async (at: string) => {
              const l = await layout(page);
              for (const s of l.steppers) {
                expect(s.width, `${s.name} width, ${at}`).toBeGreaterThanOrEqual(MIN_TARGET);
                expect(s.height, `${s.name} height, ${at}`).toBeGreaterThanOrEqual(MIN_TARGET);
              }
              expectInside(l, dir, at);
              await expectNoHorizontalOverflow(page.locator('#storybook-root'));
            };
            await check(font);
            // Also in a column of 160px, and where the host app makes every box a border-box.
            await arrange(page, { cell: { width: '160px' } });
            await check(`${font}, 160px column`);
            await page.addStyleTag({ content: '*, ::before, ::after { box-sizing: border-box; }' });
            await check(`${font}, 160px column, border-box`);
          });
        }
      }
    });
  }
}

// The width the input takes on its own is not a percentage, which a browser may shrink to nothing: in a column as
// narrow as its content it keeps its intrinsic width, as it did when the column flex stretched it.
test('in a min-content column the input keeps its intrinsic width', async ({ page }) => {
  await expectPlayToPass(page, STORY);
  await arrange(page, { cell: { display: 'grid', gridTemplateColumns: 'min-content', justifyItems: 'stretch' } });
  const l = await layout(page);
  // Its padding and border alone are 74px.
  expect(l.width).toBeGreaterThan(150);
  expectInside(l, 'ltr', 'min-content column');
});

// @engines: the default width is the container's stretch size, which has a different name in Firefox and WebKit.
for (const dir of DIRS) {
  test(`the steppers follow the input, ${dir} @engines`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await gotoStory(page, STORY);
    await waitForPlayEnd(page);
    await setDir(page, dir);
    const l = await layout(page);
    expect(Math.abs(l.cell - l.width)).toBeLessThanOrEqual(0.5);
    expectInside(l, dir, 'default');
    await measureCases(page, dir);
  });
}
