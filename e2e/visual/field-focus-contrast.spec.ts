import { test } from '@playwright/test';
import { expectFocusContrastChange } from '../helpers/focus-contrast';
import { gotoStory } from '../helpers/story';

// The 3:1 pixel check of the focus line of the fields (#1032, #1034, WCAG 1.4.11), normal and invalid. It lives in
// e2e/visual/ because the pixel helper runs only in the pinned image of the `visual` job (see focus-contrast.spec.ts);
// the geometry and colour of the same states are in e2e/field-focus-inside.spec.ts, under the same test names.

const FIELDS = [
  ['forms-input--focus-state', 'textbox'],
  ['forms-textarea--focus-state', 'textbox'],
] as const;

test.describe('Text fields: contrast of the focus line', () => {
  for (const [name, args] of [
    ['text fields: the border becomes the focus line', undefined],
    ['invalid: red stays red, the line thickens', 'invalid:!true'],
  ] as const) {
    test(name, async ({ page }) => {
      for (const [story, role] of FIELDS) {
        await gotoStory(page, story, args);
        await expectFocusContrastChange(page.locator('#storybook-root').getByRole(role));
      }
    });
  }

  // NumberInput (#1047): its steppers sit inside the box, 1px clear of the line.
  for (const [name, args] of [
    ['NumberInput: the border becomes the focus line', undefined],
    ['NumberInput invalid: red stays red', 'invalid:!true'],
  ] as const) {
    test(name, async ({ page }) => {
      await gotoStory(page, 'forms-numberinput--focus-state', args);
      await expectFocusContrastChange(page.locator('#storybook-root').getByRole('spinbutton'));
    });
  }

  // Select, Combobox and MultiSelect (#1034); their geometry and colour are in e2e/select-field-focus-inside.spec.ts.
  for (const [name, args] of [
    ['Select and Combobox: the border becomes the focus line', undefined],
    ['Select and Combobox invalid: red stays red', 'invalid:!true'],
  ] as const) {
    test(name, async ({ page }) => {
      for (const story of ['forms-select--focus-state', 'forms-combobox--focus-state']) {
        await gotoStory(page, story, args);
        await expectFocusContrastChange(page.locator('#storybook-root').getByRole('combobox'));
      }
    });
  }

  for (const [name, args] of [
    ['MultiSelect: the wrapper owns the line', undefined],
    ['MultiSelect invalid: red stays red', 'invalid:!true'],
  ] as const) {
    test(name, async ({ page }) => {
      await gotoStory(page, 'forms-multiselect--focus-state', args);
      const root = page.locator('#storybook-root');
      await expectFocusContrastChange(root.getByRole('combobox'), { owner: root.locator('[data-rop-multi-select]') });
    });
  }

  test('DatePicker: input and calendar button each draw their own line', async ({ page }) => {
    await gotoStory(page, 'forms-datepicker--focus-state');
    await expectFocusContrastChange(page.locator('#storybook-root').getByRole('textbox'));
    await expectFocusContrastChange(page.getByRole('button', { name: /^Choose date/ }));
  });
});
