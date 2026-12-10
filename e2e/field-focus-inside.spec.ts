import { expect, test, type Locator, type Page } from '@playwright/test';
import { colourOf } from './helpers/colour';
import { expectFocusRingInside, expectNoHorizontalOverflow, FOCUS_RING_CLEARANCE } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

// The keyboard focus of the text fields drawn on their border, inside the box (#1032, design principle 6): geometry
// and colour from the computed style, and `expectFocusRingInside` (inside the box, no contact, nothing moves). The 3:1
// pixel check of the same states is in e2e/visual/field-focus-contrast.spec.ts, under the same test names.

const FIELDS = [
  ['Input', 'forms-input--focus-state', 'textbox'],
  ['Textarea', 'forms-textarea--focus-state', 'textbox'],
] as const;
const LINE = { style: 'solid', width: '2px', offset: '-2px' };

const field = (page: Page, role: 'textbox' | 'spinbutton') => page.locator('#storybook-root').getByRole(role);
const ringOf = (el: Locator) =>
  el.evaluate((node) => {
    const s = getComputedStyle(node);
    return { style: s.outlineStyle, width: s.outlineWidth, offset: s.outlineOffset };
  });

/** Keyboard modality first (so `:focus-visible` matches), then the focus on the element. */
async function keyboardFocus(page: Page, target: Locator): Promise<void> {
  await page.keyboard.press('Shift');
  await target.focus();
  expect(await target.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
}

test.describe('Text fields: the focus line is the border', () => {
  test('text fields: the border becomes the focus line', async ({ page }) => {
    for (const [name, story, role] of FIELDS) {
      for (const args of name === 'Textarea' ? [undefined] : [undefined, 'size:sm']) {
        await expectPlayToPass(page, story, args);
        const control = field(page, role);
        await keyboardFocus(page, control);
        expect(await ringOf(control), `${name} ${args}`).toEqual(LINE);
        expect(await colourOf(control, 'outlineColor'), `${name} ${args}`).toEqual(await colourOf(page, '--color-rop-focus'));
        await expectFocusRingInside(control);
      }
    }
    // A Textarea resized by the user (an inline height, as the resize handle sets): the line follows its box.
    const textarea = field(page, 'textbox');
    await gotoStory(page, 'forms-textarea--focus-state');
    await textarea.evaluate((el) => ((el as HTMLElement).style.height = '160px'));
    await expectFocusRingInside(textarea);
    expect((await textarea.boundingBox())!.height).toBeGreaterThan(160);
  });

  test('invalid: red stays red, the line thickens', async ({ page }) => {
    for (const [name, story, role] of FIELDS) {
      await expectPlayToPass(page, story, 'invalid:!true');
      const control = field(page, role);
      const error = await colourOf(page, '--color-rop-error');
      await expect(control).toHaveAttribute('aria-invalid', 'true');
      // At rest the 1px border is red; on focus a 2px red line covers it and 1px inside it.
      expect(await colourOf(control, 'borderTopColor'), name).toEqual(error);
      await keyboardFocus(page, control);
      expect(await ringOf(control), name).toEqual(LINE);
      expect(await colourOf(control, 'outlineColor'), name).toEqual(error);
      await expectFocusRingInside(control);
    }
  });

  test('invalid to valid while focused: colour changes, nothing moves', async ({ page }) => {
    await gotoStory(page, 'forms-input--focus-state', 'invalid:!true');
    const input = field(page, 'textbox');
    const boxes = () =>
      page
        .locator('#storybook-root :is(label, input, [id$="-help"], [data-field-error-slot])')
        .evaluateAll((els) => els.map((el) => JSON.stringify(el.getBoundingClientRect())));
    await keyboardFocus(page, input);
    expect(await colourOf(input, 'outlineColor')).toEqual(await colourOf(page, '--color-rop-error'));
    const before = await boxes();
    await setArgs(page, { invalid: false });
    await expect(input).not.toHaveAttribute('aria-invalid', 'true');
    await expect(input).toBeFocused();
    expect(await input.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
    expect(await ringOf(input)).toEqual(LINE);
    expect(await colourOf(input, 'outlineColor')).toEqual(await colourOf(page, '--color-rop-focus'));
    expect(await boxes()).toEqual(before);
  });

  test('DatePicker: input and calendar button each draw their own line', async ({ page }) => {
    await expectPlayToPass(page, 'forms-datepicker--focus-state');
    const input = field(page, 'textbox');
    const button = page.getByRole('button', { name: /^Choose date/ });
    const row = input.locator('..');
    await keyboardFocus(page, input);
    expect(await ringOf(input)).toEqual(LINE);
    expect(await colourOf(input, 'outlineColor')).toEqual(await colourOf(page, '--color-rop-focus'));
    await expectFocusRingInside(input);
    expect((await ringOf(row)).style).toBe('none');
    // Tab: the button draws the Button line, in the colour of its icon.
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
    expect(await ringOf(button)).toEqual(LINE);
    expect(await colourOf(button, 'outlineColor')).toEqual(await colourOf(button, 'color'));
    await expectFocusRingInside(button);
    expect((await ringOf(row)).style).toBe('none');
    // A click focuses the button without a line (and opens the calendar, which takes the focus).
    await page.locator('body').click({ position: { x: 1, y: 1 } });
    const at = (await button.boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    await expect(button).toBeFocused();
    expect(await button.evaluate((el) => el.matches(':focus-visible'))).toBe(false);
    expect((await ringOf(button)).style).toBe('none');
    await page.mouse.up();
    await expect(page.getByRole('dialog', { name: 'Choose date' })).toBeVisible();
  });

  test('forced, locked and read-only: line shown, not editable', async ({ page }) => {
    const cases = [
      ['forms-input--forced-and-locked', 'Discount', undefined],
      ['forms-input--forced-and-locked', 'Customer code', undefined],
      ['forms-input--manual', 'Company name', 'readOnly:!true'],
    ] as const;
    for (const [story, name, args] of cases) {
      await gotoStory(page, story, args);
      const input = page.getByRole('textbox', { name });
      const value = await input.inputValue();
      await keyboardFocus(page, input);
      expect(await ringOf(input), name).toEqual(LINE);
      await expectFocusRingInside(input);
      await page.keyboard.type('typed');
      await page.keyboard.press('Backspace');
      await expect(input, name).toHaveValue(value);
    }
    // A disabled field is not a focus stop and draws no line (unchanged).
    await gotoStory(page, 'forms-input--looks');
    const disabled = page.getByRole('textbox', { name: 'Disabled' });
    await disabled.focus();
    await expect(disabled).not.toBeFocused();
    expect((await ringOf(disabled)).style).toBe('none');
  });

  test('click into a text field: line shown', async ({ page }) => {
    await gotoStory(page, 'forms-input--focus-state');
    const input = field(page, 'textbox');
    await page.locator('body').click({ position: { x: 1, y: 1 } });
    await input.click();
    await expect(input).toBeFocused();
    // Text fields match :focus-visible on a click too (browser behaviour): the line is shown.
    expect(await input.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
    expect(await ringOf(input)).toEqual(LINE);
  });

  test('inside a Dialog, a Sheet and a 320px column: the line is not clipped, nothing overflows', async ({ page }) => {
    // The scrim under a modal is a painted box around the field, which expectFocusRingInside reports as a contact (a
    // limit of the helper): it is made transparent. The clip edges of the modal's scroll body are still checked.
    const inModal = async (target: Locator) => {
      await page.evaluate(() => {
        for (const el of document.querySelectorAll<HTMLElement>('.fixed.inset-0')) if (!el.querySelector('[role="dialog"]')) el.style.background = 'none';
      });
      await expectFocusRingInside(target);
    };
    await expectPlayToPass(page, 'forms-datepicker--inside-sheet');
    await inModal(page.getByRole('dialog', { name: 'Edit invoice' }).getByRole('textbox', { name: 'Due date' }));
    await expectPlayToPass(page, 'forms-datepicker--inside-dialog');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Choose date' })).toHaveCount(0);
    await inModal(page.getByRole('dialog', { name: 'Edit invoice' }).getByRole('textbox').first());
    await expectPlayToPass(page, 'forms-input--narrow-containers');
    const column = page.getByTestId('column-320');
    await expectFocusRingInside(column.getByRole('textbox', { name: 'Field Input' }));
    await expectNoHorizontalOverflow(column);
  });
});

// @engines: Chromium's forced-colors emulation forces every outline to Highlight on its own, so Firefox and WebKit are
// the engines that prove the rules are there (see e2e/focus-ring.spec.ts).
/** A system colour as the engine computes it on a line (`Highlight`, `CanvasText`). */
const systemColour = (page: Page, name: string) =>
  page.evaluate((colour) => {
    const probe = document.createElement('span');
    probe.style.outline = `2px solid ${colour}`;
    document.body.append(probe);
    const value = getComputedStyle(probe).outlineColor;
    probe.remove();
    return value;
  }, name);

test('forced colours: Highlight, also when invalid @engines', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  const system = (name: string) => systemColour(page, name);
  for (const [name, story, role] of FIELDS) {
    for (const args of [undefined, 'invalid:!true']) {
      await gotoStory(page, story, args);
      const highlight = await system('Highlight');
      // Told apart from the text colour an engine forces on an outline without the rule.
      expect(highlight).not.toBe(await system('CanvasText'));
      const control = field(page, role);
      await keyboardFocus(page, control);
      expect(await control.evaluate((el) => getComputedStyle(el).outlineColor), `${name} ${args}`).toBe(highlight);
    }
  }
});

// NumberInput (#1047): the same line as Input, with the steppers inset 3px from the border box (the decision on the
// ticket): the line covers the outer 2px, so they keep 1px of room from it; 24px wide, 30px (md) and 26px (sm) tall.
const NUMBER = 'forms-numberinput--focus-state';
const STEPPER_INSET = 3;
const STEPPER_SIZE = { md: { width: 24, height: 30 }, sm: { width: 24, height: 26 } } as const;
const steppers = (page: Page) => [page.getByRole('button', { name: 'Decrease' }), page.getByRole('button', { name: 'Increase' })];

/** Where each stepper lies inside the input's border box: its distance from the top, bottom, left and right edges. */
const stepperInsets = (page: Page) =>
  field(page, 'spinbutton').evaluate((input) => {
    const box = input.getBoundingClientRect();
    return [...input.parentElement!.querySelectorAll('button')].map((button) => {
      const r = button.getBoundingClientRect();
      return { name: button.getAttribute('aria-label'), top: r.top - box.top, bottom: box.bottom - r.bottom, left: r.left - box.left, right: box.right - r.right };
    });
  });

test.describe('NumberInput: the focus line is the border, the steppers stay clear of it', () => {
  test('NumberInput: the border becomes the focus line', async ({ page }) => {
    for (const args of [undefined, 'size:sm']) {
      await expectPlayToPass(page, NUMBER, args);
      const input = field(page, 'spinbutton');
      await keyboardFocus(page, input);
      expect(await ringOf(input), `${args}`).toEqual(LINE);
      expect(await colourOf(input, 'outlineColor'), `${args}`).toEqual(await colourOf(page, '--color-rop-focus'));
      await expectFocusRingInside(input);
    }
  });

  test('NumberInput invalid: red stays red', async ({ page }) => {
    for (const args of ['invalid:!true', 'invalid:!true;size:sm']) {
      await expectPlayToPass(page, NUMBER, args);
      const input = field(page, 'spinbutton');
      const error = await colourOf(page, '--color-rop-error');
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      // At rest the 1px border is red; on focus a 2px red line covers it and 1px inside it.
      expect(await colourOf(input, 'borderTopColor'), args).toEqual(error);
      await keyboardFocus(page, input);
      expect(await ringOf(input), args).toEqual(LINE);
      expect(await colourOf(input, 'outlineColor'), args).toEqual(error);
      await expectFocusRingInside(input);
    }
  });

  test('NumberInput: steppers do not cover the line', async ({ page }) => {
    for (const args of [undefined, 'size:sm', 'invalid:!true']) {
      for (const dir of ['ltr', 'rtl'] as const) {
        const at = `${args} ${dir}`;
        await gotoStory(page, NUMBER, args);
        await page.evaluate((d) => document.documentElement.setAttribute('dir', d), dir);
        const input = field(page, 'spinbutton');
        await input.blur();
        const before = await stepperInsets(page);
        await keyboardFocus(page, input);
        // The depth of the line inside the border box, from the computed style: its inner edge.
        const depth = await input.evaluate((el) => -parseFloat(getComputedStyle(el).outlineOffset));
        expect(depth, at).toBe(2);
        const insets = await stepperInsets(page);
        // The steppers do not move on focus (design principle 1).
        expect(insets, at).toEqual(before);
        // Top and bottom of each stepper; at the inline end, the one nearest to it (Increase, the second).
        const end = Math.min(...insets.map((s) => (dir === 'ltr' ? s.right : s.left)));
        const gaps = [...insets.flatMap((s) => [[`${s.name} top`, s.top], [`${s.name} bottom`, s.bottom]] as const), ['end', end] as const];
        for (const [side, gap] of gaps) {
          expect(gap, `${side} ${at}`).toBeCloseTo(STEPPER_INSET, 1);
          expect(gap - depth, `${side} ${at}: room from the line`).toBeGreaterThanOrEqual(FOCUS_RING_CLEARANCE);
        }
        await expectFocusRingInside(input);
      }
    }
  });

  for (const [width, height] of [
    [375, 667],
    [1280, 720],
  ] as const) {
    test(`NumberInput: stepper hit area at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      for (const size of ['md', 'sm'] as const) {
        await expectPlayToPass(page, NUMBER, size === 'sm' ? 'size:sm' : undefined);
        const input = field(page, 'spinbutton');
        for (const button of steppers(page)) {
          const name = await button.getAttribute('aria-label');
          const box = (await button.boundingBox())!;
          expect({ width: box.width, height: box.height }, `${name} ${size}`).toEqual(STEPPER_SIZE[size]);
          // The icon stays centred in the shorter box (optical QA).
          const icon = (await button.locator('svg').boundingBox())!;
          expect(Math.abs(icon.y + icon.height / 2 - (box.y + box.height / 2)), `${name} ${size} icon centre`).toBeLessThanOrEqual(0.5);
          expect(Math.abs(icon.x + icon.width / 2 - (box.x + box.width / 2)), `${name} ${size} icon centre`).toBeLessThanOrEqual(0.5);
          // The box is the button's up to its edges: a press at the middle of each edge, 1px in, reaches it (the
          // corners are rounded; hit testing works on whole pixels).
          const edges = [
            [box.x + box.width / 2, box.y + 1],
            [box.x + box.width / 2, box.y + box.height - 1],
            [box.x + 1, box.y + box.height / 2],
            [box.x + box.width - 1, box.y + box.height / 2],
          ];
          for (const [x, y] of edges) {
            const hit = await page.evaluate(([px, py]) => document.elementFromPoint(px!, py!)?.closest('button')?.getAttribute('aria-label') ?? null, [x, y]);
            expect(hit, `${name} ${size} at (${x}, ${y})`).toBe(name);
          }
        }
        // A press 1px inside the top edge of Increase and the bottom edge of Decrease steps once; the focus stays.
        await input.focus();
        const [decrease, increase] = steppers(page);
        const inc = (await increase!.boundingBox())!;
        await page.mouse.click(inc.x + inc.width / 2, inc.y + 1);
        await expect(input).toHaveAttribute('aria-valuenow', '13');
        const dec = (await decrease!.boundingBox())!;
        await page.mouse.click(dec.x + dec.width / 2, dec.y + dec.height - 1);
        await expect(input).toHaveAttribute('aria-valuenow', '12');
        await expect(input).toBeFocused();
      }
    });
  }
});

// @touch (the chromium-touch project): a tap on a stepper, with the field already focused, steps once and leaves the
// focus and its line on the field, at 375 and 1280px; the tap lands 1px inside the edge nearest to the line, where the
// 3px inset made each stepper shorter (#1047, design principles 6 and 10).
test('NumberInput: a tap on a stepper of the focused field steps once and keeps the focus and the line @touch', async ({ page }) => {
  for (const [width, height] of [
    [375, 667],
    [1280, 720],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const args of [undefined, 'size:sm', 'invalid:!true']) {
      const at = `${width}px ${args}`;
      await expectPlayToPass(page, NUMBER, args);
      const input = field(page, 'spinbutton');
      const colour = await colourOf(page, args === 'invalid:!true' ? '--color-rop-error' : '--color-rop-focus');
      const [decrease, increase] = steppers(page);
      // Focused by a tap on the field itself, as a touch user does, then by the keyboard.
      for (const focusBy of ['tap', 'keyboard'] as const) {
        if (focusBy === 'tap') {
          const box = (await input.boundingBox())!;
          await page.touchscreen.tap(box.x + 12, box.y + box.height / 2);
        } else {
          await keyboardFocus(page, input);
        }
        await expect(input, `${at} ${focusBy}`).toBeFocused();
        const start = Number(await input.getAttribute('aria-valuenow'));
        const inc = (await increase!.boundingBox())!;
        await page.touchscreen.tap(inc.x + inc.width / 2, inc.y + 1);
        await expect(input, `${at} ${focusBy}: Increase`).toHaveAttribute('aria-valuenow', String(start + 1));
        await expect(input, `${at} ${focusBy}: Increase`).toBeFocused();
        const dec = (await decrease!.boundingBox())!;
        await page.touchscreen.tap(dec.x + dec.width / 2, dec.y + dec.height - 1);
        await expect(input, `${at} ${focusBy}: Decrease`).toHaveAttribute('aria-valuenow', String(start));
        await expect(input, `${at} ${focusBy}: Decrease`).toBeFocused();
        expect(await page.evaluate(() => document.activeElement?.tagName), `${at} ${focusBy}`).toBe('INPUT');
        // The line stays drawn on the field, in its colour.
        expect(await input.evaluate((el) => el.matches(':focus-visible')), `${at} ${focusBy}`).toBe(true);
        expect(await ringOf(input), `${at} ${focusBy}`).toEqual(LINE);
        expect(await colourOf(input, 'outlineColor'), `${at} ${focusBy}`).toEqual(colour);
        await input.blur();
      }
    }
  }
});

// @engines: as above, Firefox and WebKit prove the forced-colors rules are there.
test('NumberInput forced colours: Highlight, also when invalid @engines', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  for (const args of [undefined, 'invalid:!true']) {
    await gotoStory(page, NUMBER, args);
    const highlight = await systemColour(page, 'Highlight');
    expect(highlight).not.toBe(await systemColour(page, 'CanvasText'));
    const input = field(page, 'spinbutton');
    await keyboardFocus(page, input);
    expect(await input.evaluate((el) => getComputedStyle(el).outlineColor), `${args}`).toBe(highlight);
  }
});

/** Updates the args of the current story the way the Controls panel does (no remount). */
const setArgs = (page: Page, updatedArgs: Record<string, unknown>) =>
  page.evaluate((args) => {
    const w = window as unknown as {
      __STORYBOOK_ADDONS_CHANNEL__: { emit: (e: string, p: unknown) => void };
      __STORYBOOK_PREVIEW__: { currentRender: { id: string } };
    };
    w.__STORYBOOK_ADDONS_CHANNEL__.emit('updateStoryArgs', { storyId: w.__STORYBOOK_PREVIEW__.currentRender.id, updatedArgs: args });
  }, updatedArgs);
