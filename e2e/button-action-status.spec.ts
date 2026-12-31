import { expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectPlayToPass, gotoStory } from './helpers/story';

// `actionStatus` on Button: what only a browser can tell. How the slot is drawn decides the first two tests: the Object
// Page finds an icon-only button by its direct `svg` child, and a press is lost when its target leaves the page.

const STATUSES = ['idle', 'pending', 'success', 'error', 'partial'] as const;
const FIXTURES = 'internal-buttonactionstatusfixtures--';

const setStatus = (page: Page, status: (typeof STATUSES)[number]) =>
  page.evaluate(async (detail) => {
    window.dispatchEvent(new CustomEvent('rop-status', { detail }));
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  }, status);
const counts = (page: Page) => page.getByTestId('counts');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('one box in every state: an icon-only button in the header and the footer of an Object Page on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoStory(page, `${FIXTURES}page`);
  const boxes = () =>
    page.locator('#storybook-root button:visible').evaluateAll((all) =>
      all.map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return [x, y, width, height];
      }),
    );
  const rest = await boxes();
  expect(rest).toHaveLength(6);
  for (const where of ['header', 'footer']) expect((await button(page, `Delete, ${where}`).boundingBox())!.width).toBe(36);
  for (const status of STATUSES) {
    await setStatus(page, status);
    await expect(page.locator('button[aria-busy="true"]')).toHaveCount(status === 'pending' ? 2 : 0);
    for (const [i, box] of (await boxes()).entries())
      for (const [j, value] of box.entries()) expect(Math.abs(value - rest[i]![j]!), `${status}, button ${i}`).toBeLessThanOrEqual(0.5);
  }
});

for (const name of ['Archive', 'Delete']) {
  test(`a press that starts on the shape is a click, though the shape changes before the release: ${name} @engines`, async ({ page }) => {
    await gotoStory(page, `${FIXTURES}activation`);
    await setStatus(page, 'success');
    const shape = (await button(page, name).locator('svg').boundingBox())!;
    // On the stroke of the check, not only inside the box of the shape.
    await page.mouse.move(shape.x + (shape.width * 11) / 24, shape.y + (shape.height * 15.5) / 24);
    await page.mouse.down();
    await setStatus(page, 'idle');
    await page.mouse.up();
    await expect(counts(page)).toHaveText('runs 1, card 0');
  });
}

test('pending ignores every activation, and what contains the button does not get the click @engines', async ({ page }) => {
  await gotoStory(page, `${FIXTURES}activation`);
  const archive = button(page, 'Archive');
  await archive.focus();
  await setStatus(page, 'pending');
  await expect(archive).toBeFocused();
  await expect(archive).toHaveAttribute('aria-disabled', 'true');
  // `force`: Playwright counts `aria-disabled` as not enabled. The mouse events are real.
  await archive.click({ force: true });
  await archive.dblclick({ force: true });
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await expect(archive).toBeFocused();
  await expect(counts(page)).toHaveText('runs 0, card 0');
  await expectNoA11yViolations(page);
  await setStatus(page, 'error');
  await page.keyboard.press('Space');
  await expect(counts(page)).toHaveText('runs 1, card 0');
});

test('pending ignores a tap, which opens no hint @touch', async ({ page }) => {
  await gotoStory(page, `${FIXTURES}activation`);
  await setStatus(page, 'pending');
  await button(page, 'Archive').tap({ force: true });
  await expect(counts(page)).toHaveText('runs 0, card 0');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await setStatus(page, 'success');
  await button(page, 'Archive').tap();
  await expect(counts(page)).toHaveText('runs 1, card 0');
});

test('a held Enter runs once; a new press runs again @engines', async ({ page }) => {
  await gotoStory(page, `${FIXTURES}activation`);
  await button(page, 'Archive').focus();
  await page.keyboard.down('Enter');
  await expect(counts(page)).toHaveText('runs 1, card 0');
  for (const status of ['pending', 'success', 'error'] as const) {
    await setStatus(page, status);
    await page.keyboard.down('Enter'); // a repeat: the key is still down
  }
  await page.keyboard.up('Enter');
  await expect(counts(page)).toHaveText('runs 1, card 0');
  await page.keyboard.press('Enter');
  await expect(counts(page)).toHaveText('runs 2, card 0');
});

test('a container sees every key released that it saw pressed, and no other @engines', async ({ page }) => {
  await gotoStory(page, `${FIXTURES}keys`);
  const held = page.getByTestId('held');
  const events = page.getByTestId('events');
  await button(page, 'Archive').focus();
  // The click of this Enter sets `pending` before the release.
  await page.keyboard.press('Enter');
  await expect(button(page, 'Archive')).toHaveAttribute('aria-busy', 'true');
  await expect(events).toHaveText('down:Enter up:Enter');
  // Pressed and released while pending, then pressed while pending and released after the outcome.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await page.keyboard.down('Space');
  await setStatus(page, 'success');
  await page.keyboard.up('Space');
  await expect(events).toHaveText('down:Enter up:Enter');
  await expect(held).toHaveText('held:');
  // Pressed before `pending`, which comes from outside, and released after.
  await setStatus(page, 'idle');
  await page.keyboard.down('Space');
  await setStatus(page, 'pending');
  await page.keyboard.up('Space');
  await expect(events).toHaveText('down:Enter up:Enter down:Space up:Space');
  await expect(held).toHaveText('held:');
});

test('forms: a pending submit or reset button does nothing; another submit button still sends @engines', async ({ page }) => {
  await gotoStory(page, `${FIXTURES}forms`);
  const sent = page.getByTestId('sent');
  // The click that sets `pending` still sends the form, with the name and value of the button.
  await button(page, 'Save inside').click();
  await expect(sent).toHaveText('inside:save');
  await expect(button(page, 'Save inside')).toHaveAttribute('aria-busy', 'true');
  await button(page, 'Save inside').click({ force: true });
  await page.getByLabel('Name inside').fill('Ada');
  await page.getByLabel('Name inside').press('Enter');
  await button(page, 'Reset').click({ force: true });
  await expect(page.getByLabel('Name inside')).toHaveValue('Ada');
  await page.getByLabel('Name linked').press('Enter');
  await button(page, 'Save linked').click({ force: true });
  await expect(sent).toHaveText('inside:save');
  // Enter goes through the first submit button of the form, which is not the pending one.
  await page.getByLabel('Name second').press('Enter');
  await expect(sent).toHaveText('inside:save second:draft');
});

test('the play function of the Playground passes at rest and while pending', async ({ page }) => {
  await expectPlayToPass(page, 'primitives-button--playground', 'actionStatus:success');
  await expectPlayToPass(page, 'primitives-button--playground', 'actionStatus:pending');
});
