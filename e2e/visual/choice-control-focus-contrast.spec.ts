import { test } from '@playwright/test';
import { expectFocusContrastChange } from '../helpers/focus-contrast';
import { setArgs } from '../helpers/field-focus';
import { expectPlayToPass } from '../helpers/story';

// The 3:1 pixel check of the focus line of the choice controls (#1035, WCAG 1.4.11), in the pinned image of the `visual`
// job; the geometry and colour of the same states are in e2e/choice-control-focus.spec.ts.

for (const [name, id, role] of [
  ['Checkbox', 'checkbox', 'checkbox'],
  ['Radio', 'radiogroup', 'radio'],
  ['Switch', 'switch', 'switch'],
] as const) {
  test(`${name}: contrast of the focus line, labelled and unlabelled, checked and unchecked`, async ({ page }) => {
    await expectPlayToPass(page, `forms-${id}--focus-state`);
    const controls = page.locator('#storybook-root').getByRole(role);
    for (const label of ['Include archived records', '']) {
      await setArgs(page, { label });
      for (const checked of [true, false]) {
        const control = controls.nth(role === 'radio' && !checked ? 1 : 0);
        if (role !== 'radio') await control.setChecked(checked);
        const row = control.locator('xpath=ancestor::label');
        await (label ? expectFocusContrastChange(control, { owner: row }) : expectFocusContrastChange(control));
      }
    }
  });
}
