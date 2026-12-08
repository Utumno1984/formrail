import { expect, test, type Locator, type Page } from '@playwright/test';
import { colourOf } from './helpers/colour';
import { expectFocusRingInside, expectNoHorizontalOverflow } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

// The keyboard focus of the text fields drawn on their border, inside the box (#1032, design principle 6): geometry
// and colour from the computed style, and `expectFocusRingInside` (inside the box, no contact, nothing moves). The 3:1
// pixel check of the same states is in e2e/visual/field-focus-contrast.spec.ts, under the same test names.

const FIELDS = [
  ['Input', 'forms-input--focus-state', 'textbox'],
  ['Textarea', 'forms-textarea--focus-state', 'textbox'],
  ['NumberInput', 'forms-numberinput--focus-state', 'spinbutton'],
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

  test('NumberInput: steppers do not cover the line', async ({ page }) => {
    for (const args of [undefined, 'size:sm', 'invalid:!true']) {
      await gotoStory(page, 'forms-numberinput--focus-state', args);
      const input = field(page, 'spinbutton');
      // Measured from the inner edge of the line: a stepper 1px into it, or touching it, fails here.
      await expectFocusRingInside(input);
      const box = (await input.boundingBox())!;
      for (const name of ['Increase', 'Decrease']) {
        const stepper = (await page.getByRole('button', { name }).boundingBox())!;
        expect(stepper.y - box.y, `${args} ${name} top`).toBeGreaterThanOrEqual(3);
        expect(box.y + box.height - (stepper.y + stepper.height), `${args} ${name} bottom`).toBeGreaterThanOrEqual(3);
        expect(box.x + box.width - (stepper.x + stepper.width), `${args} ${name} end`).toBeGreaterThanOrEqual(3);
        expect(Math.min(stepper.width, stepper.height), `${args} ${name}: touch target`).toBeGreaterThanOrEqual(24);
      }
    }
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
    // NumberInput forced and locked, invalid too.
    await gotoStory(page, 'forms-numberinput--states');
    for (const id of ['state-md-forced', 'state-md-locked-invalid']) {
      const input = page.getByTestId(id).getByRole('spinbutton');
      await keyboardFocus(page, input);
      expect(await ringOf(input), id).toEqual(LINE);
      await expectFocusRingInside(input);
      await page.keyboard.press('ArrowUp');
      await expect(input, id).toHaveValue('12.5');
    }
    // A disabled field is not a focus stop and draws no line (unchanged).
    const disabled = page.getByTestId('state-md-disabled').getByRole('spinbutton');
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
test('forced colours: Highlight, also when invalid @engines', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  const system = (name: string) =>
    page.evaluate((colour) => {
      const probe = document.createElement('span');
      probe.style.outline = `2px solid ${colour}`;
      document.body.append(probe);
      const value = getComputedStyle(probe).outlineColor;
      probe.remove();
      return value;
    }, name);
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

/** Updates the args of the current story the way the Controls panel does (no remount). */
const setArgs = (page: Page, updatedArgs: Record<string, unknown>) =>
  page.evaluate((args) => {
    const w = window as unknown as {
      __STORYBOOK_ADDONS_CHANNEL__: { emit: (e: string, p: unknown) => void };
      __STORYBOOK_PREVIEW__: { currentRender: { id: string } };
    };
    w.__STORYBOOK_ADDONS_CHANNEL__.emit('updateStoryArgs', { storyId: w.__STORYBOOK_PREVIEW__.currentRender.id, updatedArgs: args });
  }, updatedArgs);
