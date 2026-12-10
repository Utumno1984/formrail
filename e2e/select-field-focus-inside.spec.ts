import { expect, test, type Locator, type Page } from '@playwright/test';
import { colourOf } from './helpers/colour';
import { keyboardFocus, LINE, ringOf, setArgs, systemColour } from './helpers/field-focus';
import { expectFocusRingInside, FOCUS_RING_CLEARANCE } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

// The keyboard focus of the selection fields drawn on their border, inside the box (#1034, design principle 6), as
// e2e/field-focus-inside.spec.ts does for the text fields. The 3:1 pixel check of the same states is in
// e2e/visual/field-focus-contrast.spec.ts, under the same test names.

const SELECT = 'forms-select--focus-state';
const COMBOBOX = 'forms-combobox--focus-state';
const MULTI = 'forms-multiselect--focus-state';

const control = (page: Page, name?: string) => page.locator('#storybook-root').getByRole('combobox', name ? { name, exact: true } : {});
const itself = (target: Locator) => target;
/** The box of a MultiSelect, around its chips and its text input. */
const boxOf = (input: Locator) => input.locator('xpath=ancestor::*[@data-rop-multi-select]');
/** Each field, and who draws its line: the control itself, or the box around the text input of a MultiSelect. */
const FIELDS = [
  ['Select', SELECT, itself],
  ['Combobox', COMBOBOX, itself],
  ['MultiSelect', MULTI, boxOf],
] as const;

async function expectLine(page: Page, owner: Locator, token: '--color-rop-focus' | '--color-rop-error', what: string): Promise<void> {
  expect(await ringOf(owner), what).toEqual(LINE);
  expect(await colourOf(owner, 'outlineColor'), what).toEqual(await colourOf(page, token));
}

test.describe('Selection fields: the focus line is the border', () => {
  test('Select and Combobox: the border becomes the focus line', async ({ page }) => {
    for (const [name, story] of FIELDS.slice(0, 2)) {
      for (const args of [undefined, 'size:sm']) {
        await expectPlayToPass(page, story, args);
        await keyboardFocus(page, control(page));
        await expectLine(page, control(page), '--color-rop-focus', `${name} ${args}`);
        await expectFocusRingInside(control(page));
      }
    }
    // The list of a Combobox opens under the input, which keeps the focus and the line, clear of the list.
    await page.keyboard.press('ArrowDown');
    const list = page.getByRole('listbox');
    await expect(list).toBeVisible();
    await expect(control(page)).toBeFocused();
    await expectLine(page, control(page), '--color-rop-focus', 'Combobox, list open');
    const popover = page.locator('[role="presentation"]').filter({ has: list });
    const input = (await control(page).boundingBox())!;
    expect((await popover.boundingBox())!.y - (input.y + input.height)).toBeGreaterThanOrEqual(FOCUS_RING_CLEARANCE);
    // The list of a Select takes the focus: no line on the trigger, until it closes and the focus comes back.
    await gotoStory(page, SELECT);
    await keyboardFocus(page, control(page));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('option', { name: 'In review' })).toBeFocused();
    expect((await ringOf(page.locator('#storybook-root button[role="combobox"]'))).style).toBe('none');
    await page.keyboard.press('Escape');
    await expect(control(page)).toBeFocused();
    await expectLine(page, control(page), '--color-rop-focus', 'Select, list closed');
  });

  test('MultiSelect: the wrapper owns the line', async ({ page }) => {
    for (const args of [undefined, 'size:sm']) {
      await expectPlayToPass(page, MULTI, args);
      const input = control(page);
      await keyboardFocus(page, input);
      await expectLine(page, boxOf(input), '--color-rop-focus', `${args}`);
      expect((await ringOf(input)).style).toBe('none');
      await expectFocusRingInside(input, { owner: boxOf(input) });
    }
    // Open: the focus stays on the input, so the line stays on the box.
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('listbox')).toBeVisible();
    await expectLine(page, boxOf(control(page)), '--color-rop-focus', 'list open');
    // Not focused: no line.
    await control(page).blur();
    expect((await ringOf(boxOf(control(page)))).style).toBe('none');
  });

  test('MultiSelect with two rows of chips', async ({ page }) => {
    for (const [width, size] of [
      [375, 'md'],
      [375, 'sm'],
      [1280, 'md'],
    ] as const) {
      await page.setViewportSize({ width, height: 800 });
      await gotoStory(page, MULTI, `size:${size}`);
      const at = `${width}px ${size}`;
      const input = control(page);
      const box = boxOf(input);
      const chips = box.locator('> span');
      await expectFocusRingInside(input, { owner: box });
      const edges = (el: Element) => {
        const { left, top, right, bottom } = el.getBoundingClientRect();
        return { left, top, right, bottom };
      };
      const outer = await box.evaluate(edges);
      const inside = await Promise.all((await box.locator('> span, > span button').all()).map((el) => el.evaluate(edges)));
      const count = await chips.count();
      expect(inside, `${at}: every chip and its remove button`).toHaveLength(2 * count);
      expect(new Set(inside.filter((r) => r.bottom - r.top > 18).map((r) => Math.round(r.top))).size, `${at}: rows of chips`).toBe(2);
      // From the inner edge of the 2px line to every chip and every remove button.
      for (const r of inside) {
        const gap = Math.min(r.left - outer.left, r.top - outer.top, outer.right - r.right, outer.bottom - r.bottom) - 2;
        expect(gap, `${at}: ${JSON.stringify(r)} in ${JSON.stringify(outer)}`).toBeGreaterThanOrEqual(FOCUS_RING_CLEARANCE);
      }
      // A remove button never takes the focus, so it never adds a line of its own to the one of the box.
      const last = chips.last().getByRole('button');
      await expect(last).toHaveAttribute('tabindex', '-1');
      await last.click();
      await expect(chips).toHaveCount(count - 1);
      await expect(input).toBeFocused();
      await expectLine(page, box, '--color-rop-focus', at);
      for (const button of await box.getByRole('button').all()) expect((await ringOf(button)).style, at).toBe('none');
    }
  });

  test('invalid: red stays red', async ({ page }) => {
    for (const [name, story, ownerOf] of FIELDS) {
      await expectPlayToPass(page, story, 'invalid:!true');
      const target = control(page);
      const owner = ownerOf(target);
      await expect(target).toHaveAttribute('aria-invalid', 'true');
      // At rest the 1px border is red; on focus a 2px red line covers it and 1px inside it.
      expect(await colourOf(owner, 'borderTopColor'), name).toEqual(await colourOf(page, '--color-rop-error'));
      await keyboardFocus(page, target);
      await expectLine(page, owner, '--color-rop-error', name);
      await expectFocusRingInside(target, { owner });
      // Valid while focused: the line turns to the focus colour and nothing moves.
      const boxes = () =>
        page
          .locator('#storybook-root :is(label, [role="combobox"], [data-rop-multi-select], [id$="-help"], [data-field-error-slot])')
          .evaluateAll((els) => els.map((el) => JSON.stringify(el.getBoundingClientRect())));
      const before = await boxes();
      await setArgs(page, { invalid: false });
      await expect(target).not.toHaveAttribute('aria-invalid', 'true');
      await expect(target).toBeFocused();
      expect(await target.evaluate((el) => el.matches(':focus-visible')), name).toBe(true);
      await expectLine(page, owner, '--color-rop-focus', `${name}, valid`);
      expect(await boxes(), name).toEqual(before);
    }
  });

  test('pointer focus', async ({ page }) => {
    // Select: a click opens the list, which takes the focus; the trigger draws no line.
    await gotoStory(page, 'forms-select--manual');
    const trigger = page.locator('#storybook-root button[role="combobox"]');
    await trigger.click();
    await expect(page.getByRole('listbox')).toBeVisible();
    expect((await ringOf(trigger)).style).toBe('none');
    // On close the focus comes back: a line only if the browser matches :focus-visible on that focus.
    await page.getByRole('option', { name: 'France' }).click();
    await expect(trigger).toBeFocused();
    const focusVisible = await trigger.evaluate((el) => el.matches(':focus-visible'));
    expect((await ringOf(trigger)).style).toBe(focusVisible ? 'solid' : 'none');
    // A forced one takes no focus from a click.
    await gotoStory(page, 'forms-select--manual', 'state:forced');
    await trigger.click();
    await expect(trigger).not.toBeFocused();
    expect((await ringOf(trigger)).style).toBe('none');
    // Combobox, and the box of a MultiSelect (which gives the focus to its text input): a text input matches
    // :focus-visible on a click too (browser behaviour), so the line is shown, as on the text fields.
    await gotoStory(page, 'forms-combobox--manual');
    await control(page).click();
    await expect(control(page)).toBeFocused();
    await expectLine(page, control(page), '--color-rop-focus', 'Combobox, click');
    await gotoStory(page, 'forms-multiselect--manual');
    await boxOf(control(page)).click({ position: { x: 4, y: 4 } });
    await expect(control(page)).toBeFocused();
    expect(await control(page).evaluate((el) => el.matches(':focus-visible'))).toBe(true);
    await expectLine(page, boxOf(control(page)), '--color-rop-focus', 'MultiSelect, click on the box');
  });

  test('forced, locked and read-only: line shown, not editable', async ({ page }) => {
    const cases = [
      [itself, 'forms-select--forced', undefined],
      [itself, 'forms-select--manual', 'state:locked'],
      [itself, 'forms-combobox--forced', undefined],
      [itself, 'forms-combobox--manual', 'state:locked'],
      [boxOf, 'forms-multiselect--locked', undefined],
      [boxOf, 'forms-multiselect--manual', 'fieldState:forced'],
    ] as const;
    for (const [ownerOf, story, args] of cases) {
      const at = `${story} ${args}`;
      await gotoStory(page, story, args);
      const target = control(page);
      const owner = ownerOf(target);
      await expect(target, at).toHaveAttribute('aria-readonly', 'true');
      const shown = () => owner.evaluate((el) => `${el.textContent}|${(el.querySelector('input') ?? (el as HTMLInputElement)).value}`);
      const before = await shown();
      await keyboardFocus(page, target);
      await expectLine(page, owner, '--color-rop-focus', at);
      await expectFocusRingInside(target, { owner });
      for (const key of ['ArrowDown', 'Enter', 'Space', 'f', 'Backspace']) await page.keyboard.press(key);
      await expect(page.getByRole('listbox'), at).toHaveCount(0);
      expect(await shown(), at).toBe(before);
    }
    // A disabled field is not a focus stop and draws no line (a MultiSelect with chips included).
    for (const [ownerOf, story, name] of [
      [itself, 'forms-select--disabled', 'Country'],
      [itself, 'forms-combobox--disabled', 'City'],
      [boxOf, 'forms-multiselect--states', 'md / disabled'],
    ] as const) {
      await gotoStory(page, story);
      const target = control(page, name);
      await target.focus();
      await expect(target, story).not.toBeFocused();
      expect((await ringOf(ownerOf(target))).style, story).toBe('none');
    }
  });
});

// @engines: Chromium's forced-colors emulation forces every outline to Highlight on its own, so Firefox and WebKit are
// the engines that prove the rules are there (see e2e/focus-ring.spec.ts).
test('forced colours: Highlight, also when invalid @engines', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  for (const [name, story, ownerOf] of FIELDS) {
    for (const args of [undefined, 'invalid:!true']) {
      await gotoStory(page, story, args);
      const highlight = await systemColour(page, 'Highlight');
      // Told apart from the text colour an engine forces on an outline without the rule.
      expect(highlight).not.toBe(await systemColour(page, 'CanvasText'));
      const target = control(page);
      await keyboardFocus(page, target);
      const owner = ownerOf(target);
      expect((await ringOf(owner)).style, `${name} ${args}`).toBe('solid');
      expect(await owner.evaluate((el) => getComputedStyle(el).outlineColor), `${name} ${args}`).toBe(highlight);
    }
  }
});
