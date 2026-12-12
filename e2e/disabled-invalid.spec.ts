import { expect, test, type Locator } from '@playwright/test';
import { colourOf } from './helpers/colour';
import { gotoStory } from './helpers/story';

// A control that is both invalid and disabled keeps the grey border of the disabled look (#876): the error colour is for
// an enabled control, whatever the order of the CSS rules. The attributes are set on the rendered control, so the
// stylesheet that decides is the real one.

const toggle = (box: Locator, attrs: Record<string, string | null>) =>
  box.evaluate((el, a) => {
    for (const [name, value] of Object.entries(a)) {
      if (value === null) el.removeAttribute(name);
      else el.setAttribute(name, value);
    }
  }, attrs);

test.describe('invalid and disabled: the border', () => {
  test('Input: aria-invalid on a disabled input stays grey; enabled, it is the error colour', async ({ page }) => {
    await gotoStory(page, 'forms-input--playground', 'disabled:!true');
    const input = page.locator('#storybook-root input').first();
    await expect(input).toBeDisabled();
    await toggle(input, { 'aria-invalid': 'true' });
    const grey = await colourOf(page, '--color-rop-disabled-content');
    const error = await colourOf(page, '--color-rop-error');
    expect(grey).not.toEqual(error);
    expect(await colourOf(input, 'borderTopColor'), 'disabled and invalid').toEqual(grey);
    await toggle(input, { disabled: null });
    expect(await colourOf(input, 'borderTopColor'), 'enabled and invalid').toEqual(error);
  });

  test('MultiSelect: data-invalid on a disabled box stays grey; enabled, it is the error colour', async ({ page }) => {
    await gotoStory(page, 'forms-multiselect--playground');
    const box = page.locator('#storybook-root [data-rop-multi-select]').first();
    await toggle(box, { 'data-disabled': '', 'data-invalid': '' });
    const grey = await colourOf(page, '--color-rop-disabled-content');
    const error = await colourOf(page, '--color-rop-error');
    expect(await colourOf(box, 'borderTopColor'), 'disabled and invalid').toEqual(grey);
    await toggle(box, { 'data-disabled': null });
    expect(await colourOf(box, 'borderTopColor'), 'enabled and invalid').toEqual(error);
  });
});
