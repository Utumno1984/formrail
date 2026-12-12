import { expect, test, type Locator, type Page } from '@playwright/test';
import { colourOf } from './helpers/colour';
import {
  CONTROL_INK_CASES,
  STORY_CELLS,
  expectOneInkAndStroke,
  inkOf,
  showCase,
  type ControlInkCase,
  type InkState,
} from './helpers/control-ink';
import { gotoStory } from './helpers/story';

// One ink and one stroke for a light bordered control (#932, design principle 8): border, label and icons of a secondary
// Button, and of every control built on it, are one colour token (`--color-rop-control-ink`, `--color-rop-disabled-content`
// when disabled) in every state, and the border is as wide as the stroke of the label. The cases are `CONTROL_INK_CASES`.
const STORY = 'internal-controlink--matrix';
const ALL: readonly InkState[] = ['rest', 'hover', 'pressed', 'focus'];
const DISABLED_CELLS = ['md', 'reason', 'icon-md', 'as-child', 'file-upload'] as const;

// Transitions off: every colour is read in its final state.
test.use({ reducedMotion: 'reduce' });

async function readIn(page: Page, control: Locator, state: InkState): Promise<void> {
  if (state === 'hover') {
    // The precondition of the `rop-hover` variant: without it no hover colour applies and the state proves nothing.
    expect(await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)).toBe(true);
    await control.hover();
  } else if (state === 'pressed') {
    await control.hover();
    await page.mouse.down();
  } else if (state === 'focus') {
    // A key press first: the focus that follows is a keyboard focus (`:focus-visible`), as after Tab.
    await page.keyboard.press('Shift');
    await control.focus();
    expect(await control.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
  }
}

/** Ends a pressed state without a click: the pointer leaves the control before it is released. */
async function release(page: Page, state: InkState): Promise<void> {
  if (state !== 'pressed') return;
  await page.mouse.move(0, 0);
  await page.mouse.up();
}

test.describe('one ink and one stroke (CONTROL_INK_CASES)', () => {
  for (const c of CONTROL_INK_CASES) {
    for (const state of c.states ?? ALL) {
      test(`${c.name}: ${state}`, async ({ page }) => {
        const control = await showCase(page, c);
        const ink = await inkOf(control, 'text-rop-control-ink');
        const background = state === 'rest' ? null : await colourOf(control, 'backgroundColor');
        await readIn(page, control, state);
        try {
          if (state === 'pressed' && c.plate) {
            // A plate of the ink: background, border and box one colour, the icon in the surface colour.
            expect(await colourOf(control, 'color'), 'the ink').toEqual(ink);
            expect(await colourOf(control, 'backgroundColor'), 'the plate').toEqual(ink);
            for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
              expect(await colourOf(control, `border${side}Color`), `the ${side} border`).toEqual(ink);
            }
            const surface = await inkOf(control, 'text-rop-surface');
            for (const icon of await control.locator('svg').all()) expect(await colourOf(icon, 'color'), 'the icon').toEqual(surface);
            return;
          }
          // Focused, an inline button takes the fill of a link: the text colour changes, and the border follows it.
          await expectOneInkAndStroke(control, { label: `${c.name} (${state})`, ink: state === 'focus' && c.focusFill ? undefined : ink });
          // Hover and pressed change the background, and only the background.
          if ((state === 'hover' || state === 'pressed') && !c.fixedBackground) {
            expect(await colourOf(control, 'backgroundColor'), 'the background changes').not.toEqual(background);
          }
          if (c.fixedBackground) expect(await colourOf(control, 'backgroundColor'), 'a read-only background').toEqual(background ?? (await colourOf(control, 'backgroundColor')));
        } finally {
          await release(page, state);
        }
      });
    }
  }

  for (const c of CONTROL_INK_CASES.filter((x): x is ControlInkCase & Required<Pick<ControlInkCase, 'disabled'>> => !!x.disabled)) {
    test(`${c.name}: disabled, at rest and on hover`, async ({ page }) => {
      await showCase(page, c);
      const control = c.disabled(page);
      const ink = await inkOf(control, 'text-rop-disabled-content');
      await expectOneInkAndStroke(control, { label: `${c.name} (disabled)`, ink });
      await control.hover({ force: true });
      await expectOneInkAndStroke(control, { label: `${c.name} (disabled, hover)`, ink });
    });
  }

  test('a disabled secondary with a reason is a focus stop: the keyboard focus keeps its one grey ink', async ({ page }) => {
    await gotoStory(page, STORY);
    const control = page.getByTestId('ink-reason-disabled-surface');
    const ink = await inkOf(control, 'text-rop-disabled-content');
    await readIn(page, control, 'focus');
    await expectOneInkAndStroke(control, { label: 'secondary with a reason (focus)', ink });
  });

  for (const bg of ['surface', 'subtle', 'selected']) {
    test(`every cell of the story keeps one ink on ${bg}`, async ({ page }) => {
      await gotoStory(page, STORY);
      for (const id of STORY_CELLS) {
        const control = page.getByTestId(`ink-${id}-${bg}`);
        await expectOneInkAndStroke(control, { label: `${id} on ${bg}`, ink: await inkOf(control, 'text-rop-control-ink') });
      }
    });

    test(`every disabled cell of the story keeps one grey ink on ${bg}`, async ({ page }) => {
      await gotoStory(page, STORY);
      for (const id of DISABLED_CELLS) {
        const control = page.getByTestId(`ink-${id}-disabled-${bg}`);
        await expectOneInkAndStroke(control, { label: `${id} disabled on ${bg}`, ink: await inkOf(control, 'text-rop-disabled-content') });
      }
    });
  }

  test('the ink follows a wrapper that redefines the text and the surface (a scoped theme)', async ({ page }) => {
    await gotoStory(page, STORY);
    const control = page.getByTestId('ink-md-surface');
    const before = await colourOf(control, 'color');
    await control.evaluate((el) => {
      const wrapper = el.parentElement!;
      wrapper.style.setProperty('--color-rop-text', '#000000');
      wrapper.style.setProperty('--color-rop-surface', '#f0f0f0');
    });
    // 80% black + 20% #f0f0f0 = rgb(48, 48, 48).
    await expect.poll(() => colourOf(control, 'color')).toEqual([48, 48, 48]);
    expect(before).not.toEqual([48, 48, 48]);
    await expectOneInkAndStroke(control, { label: 'secondary in a scoped theme', ink: [48, 48, 48] });
  });
});

test.describe('forced colours', () => {
  test.use({ forcedColors: 'active' });

  test('border and label of a secondary are one system colour: ButtonText, GrayText when disabled', async ({ page }) => {
    await gotoStory(page, STORY);
    for (const id of ['md', 'icon-md', 'inline', 'menu-trigger', 'file-upload']) {
      const control = page.getByTestId(`ink-${id}-surface`);
      await expectOneInkAndStroke(control, { label: `${id} (forced colours)`, ink: await inkOf(control, 'ButtonText') });
    }
    for (const id of DISABLED_CELLS) {
      const control = page.getByTestId(`ink-${id}-disabled-surface`);
      await expectOneInkAndStroke(control, { label: `${id} disabled (forced colours)`, ink: await inkOf(control, 'GrayText') });
    }
  });
});

// The check itself: a control that breaks the rule fails it, with a message that names the part and both values.
test.describe('expectOneInkAndStroke fails on a control that breaks the rule', () => {
  const CASES: readonly { name: string; style: string; html?: string; message: RegExp }[] = [
    { name: 'the old secondary: a grey-blue border around a dark label', style: 'border:1px solid #7b8fa5;color:#4a5765;font-weight:400', message: /mismatch: its top border is rgb\(123, 143, 165\), its content rgb\(74, 87, 101\)/ },
    { name: 'a border wider than the stroke of its label', style: 'border:2px solid currentColor;color:#4a5765;font-weight:400', message: /mismatch: its top border is 2px wide, the stroke of a 400 label is 1px/ },
    { name: 'a label weight with no stroke', style: 'border:1px solid currentColor;color:#4a5765;font-weight:500', message: /mismatch: its label weight 500 has no border width in STROKE_BY_WEIGHT/ },
    { name: 'a label of another colour', style: 'border:1px solid currentColor;color:#4a5765;font-weight:400', html: '<span style="color:#1d2d3e">Save</span>', message: /mismatch: its label 1 \("Save"\) is rgb\(29, 45, 62\), the control rgb\(74, 87, 101\)/ },
    { name: 'an icon of another colour', style: 'border:1px solid currentColor;color:#4a5765;font-weight:400', html: 'Save <svg style="color:#0a6ed1" width="8" height="8"></svg>', message: /mismatch: its icon 1 is rgb\(10, 110, 209\), the control rgb\(74, 87, 101\)/ },
    { name: 'one side of another colour', style: 'border:1px solid currentColor;border-bottom-color:#7b8fa5;color:#4a5765;font-weight:400', message: /mismatch: its bottom border is rgb\(123, 143, 165\)/ },
    { name: 'no border at all', style: 'border:0;color:#4a5765;font-weight:400', message: /mismatch: no visible border: remove it from the list/ },
    { name: 'a transparent border', style: 'border:1px solid transparent;color:#4a5765;font-weight:400', message: /mismatch: no visible border: remove it from the list/ },
    { name: 'the right colours, but not the expected ink', style: 'border:1px solid currentColor;color:#1d2d3e;font-weight:400', message: /mismatch: its content is rgb\(29, 45, 62\), not the ink rgb\(74, 87, 101\)/ },
  ];

  async function mount(page: Page, style: string, html = 'Save'): Promise<Locator> {
    await gotoStory(page, STORY);
    await page.evaluate(
      ({ style, html }) => {
        const button = document.createElement('button');
        button.setAttribute('data-testid', 'ink-fixture');
        button.setAttribute('style', `${style};background:#fff;padding:4px 8px;font-family:sans-serif`);
        button.innerHTML = html;
        document.body.prepend(button);
      },
      { style, html },
    );
    return page.getByTestId('ink-fixture');
  }

  for (const { name, style, html, message } of CASES) {
    test(`fails: ${name}`, async ({ page }) => {
      const control = await mount(page, style, html);
      await expect(expectOneInkAndStroke(control, { label: 'mismatch', ink: [74, 87, 101] })).rejects.toThrow(message);
    });
  }

  test('passes: one ink, a 1px border and a 400 label, with an icon in currentColor', async ({ page }) => {
    const control = await mount(page, 'border:1px solid currentColor;color:#4a5765;font-weight:400', 'Save <svg width="8" height="8"></svg>');
    await expectOneInkAndStroke(control, { label: 'match', ink: [74, 87, 101] });
  });
});
