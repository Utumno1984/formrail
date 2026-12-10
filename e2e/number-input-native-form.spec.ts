import { expect, test, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// #1084: in a native form, a text the NumberInput did not accept blocks the submit (the hidden input would send an
// empty value). Limits 0 to 100. The click runs in the three engines: the order of commit and submit, the browser's
// message and its style of an invalid field are theirs. Enter does not run in Firefox: Playwright sends keydown and
// keypress from one script there, so React has not rendered yet when the form is submitted (a real key is two tasks).
const STORY = 'internal-numberinputformfixture--manual';

const field = (page: Page) => page.getByRole('spinbutton', { name: 'Quantity' });
const sent = (page: Page) => page.getByRole('status', { name: 'Sent' });
const message = (page: Page) => field(page).evaluate((el) => (el as HTMLInputElement).validationMessage);

/** Types over the text with real keys: Firefox closes its message, which lies over the button, on a real `input` event. */
async function retype(page: Page, text: string) {
  await field(page).selectText();
  if (text) await page.keyboard.type(text);
  else await page.keyboard.press('Delete');
}

/** The two ways a user submits: each leaves the field's text to be committed by the gesture itself. */
const SUBMIT: Record<string, (page: Page) => Promise<void>> = {
  'a click on the button': (page) => page.getByRole('button', { name: 'Send' }).click(),
  Enter: (page) => field(page).press('Enter'),
};

for (const [way, submit] of Object.entries(SUBMIT)) {
  test.describe(`native form, submitted with ${way}`, { tag: way === 'Enter' ? [] : '@engines' }, () => {
    test('150 is not sent: the focus goes to the field; 50 in its place is sent', async ({ page }) => {
      await gotoStory(page, STORY, 'required:!true');
      await field(page).fill('150');
      await submit(page);
      await expect(field(page)).toBeFocused();
      await expect(field(page)).toHaveValue('150');
      expect(await message(page)).toBe('Enter a number from 0 to 100.');
      await expect(sent(page)).toHaveText('');
      await retype(page, '50');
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
      await retype(page, '');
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

// The first click on Send finds the text still refused; leaving the field for the second one commits it. At the end of
// the button: in Firefox the browser's message lies over its start, and a click on the message only closes it.
test('a maximum raised after 150 was refused: the second click on the button sends it', { tag: '@engines' }, async ({ page }) => {
  await gotoStory(page, STORY);
  const send = () => page.getByRole('button', { name: 'Send' }).click({ position: { x: 300, y: 8 } });
  await field(page).fill('150');
  await page.getByRole('button', { name: 'Raise the maximum' }).click();
  await send();
  await expect(field(page)).toBeFocused();
  expect(await message(page)).toBe('Enter a number.');
  await expect(sent(page)).toHaveText('');
  await send();
  await expect(sent(page)).toHaveText('"150"');
});

test('the browser draws nothing on the blocked field: same border, line and shadow', { tag: '@engines' }, async ({ page }) => {
  await gotoStory(page, STORY);
  const look = () =>
    field(page).evaluate((el) => {
      const { borderColor, borderWidth, boxShadow, outlineColor, outlineWidth, backgroundColor } = getComputedStyle(el);
      return { borderColor, borderWidth, boxShadow, outlineColor, outlineWidth, backgroundColor };
    });
  const send = SUBMIT['a click on the button']!;
  await field(page).fill('50');
  await send(page);
  await expect(sent(page)).toHaveText('"50"');
  await field(page).focus();
  const accepted = await look();
  await field(page).fill('150');
  await send(page);
  await expect(field(page)).toBeFocused();
  expect(await message(page)).not.toBe('');
  expect(await look()).toEqual(accepted);
});
