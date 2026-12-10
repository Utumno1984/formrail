import { expect, test, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// #1084: in a native form, a text the NumberInput did not accept blocks the submit (the hidden input would send an
// empty value). Limits 0 to 100. In the three engines: the order of commit and submit, and the browser's own style
// of an invalid field, are theirs.
const STORY = 'internal-numberinputformfixture--manual';

const field = (page: Page) => page.getByRole('spinbutton', { name: 'Quantity' });
const sent = (page: Page) => page.getByRole('status', { name: 'Sent' });
const message = (page: Page) => field(page).evaluate((el) => (el as HTMLInputElement).validationMessage);

/** The two ways a user submits: each leaves the field's text to be committed by the gesture itself. */
const SUBMIT: Record<string, (page: Page) => Promise<void>> = {
  'a click on the button': (page) => page.getByRole('button', { name: 'Send' }).click(),
  Enter: (page) => field(page).press('Enter'),
};

for (const [way, submit] of Object.entries(SUBMIT)) {
  test.describe(`native form, submitted with ${way}`, { tag: '@engines' }, () => {
    test('150 is not sent: the focus goes to the field; 50 in its place is sent', async ({ page }) => {
      await gotoStory(page, STORY, 'required:!true');
      await field(page).fill('150');
      await submit(page);
      await expect(field(page)).toBeFocused();
      await expect(field(page)).toHaveValue('150');
      expect(await message(page)).toBe('Enter a number from 0 to 100.');
      await expect(sent(page)).toHaveText('');
      await field(page).fill('50');
      await submit(page);
      await expect(sent(page)).toHaveText('"50"');
    });

    test('optional: a text that is not a number is not sent; emptied, the field is sent empty', async ({ page }) => {
      await gotoStory(page, STORY);
      await field(page).fill('abc');
      await submit(page);
      await expect(field(page)).toBeFocused();
      expect(await message(page)).toBe('Enter a number.');
      await expect(sent(page)).toHaveText('');
      await field(page).fill('');
      await submit(page);
      await expect(sent(page)).toHaveText('""');
    });

    test('empty and required: blocked by the browser, with its own message', async ({ page }) => {
      await gotoStory(page, STORY, 'required:!true');
      await field(page).focus();
      await submit(page);
      await expect(field(page)).toBeFocused();
      expect(await field(page).evaluate((el) => (el as HTMLInputElement).validity.valueMissing)).toBe(true);
      expect(await field(page).evaluate((el) => (el as HTMLInputElement).validity.customError)).toBe(false);
      await expect(sent(page)).toHaveText('');
    });

    test('noValidate: the form that shows its own errors is submitted, with the empty value', async ({ page }) => {
      await gotoStory(page, STORY, 'noValidate:!true');
      await field(page).fill('150');
      await submit(page);
      await expect(sent(page)).toHaveText('""');
    });
  });
}

test('the browser draws nothing on the blocked field: same border, line and shadow', { tag: '@engines' }, async ({ page }) => {
  await gotoStory(page, STORY);
  const look = () =>
    field(page).evaluate((el) => {
      const { borderColor, borderWidth, boxShadow, outlineColor, outlineWidth, backgroundColor } = getComputedStyle(el);
      return { borderColor, borderWidth, boxShadow, outlineColor, outlineWidth, backgroundColor };
    });
  await field(page).fill('50');
  await field(page).press('Enter');
  const accepted = await look();
  await field(page).fill('150');
  await field(page).press('Enter');
  expect(await message(page)).not.toBe('');
  expect(await look()).toEqual(accepted);
  await field(page).blur();
  await field(page).focus();
  expect(await look()).toEqual(accepted);
});
