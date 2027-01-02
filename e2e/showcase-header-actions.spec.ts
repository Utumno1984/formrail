import { expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations, settleMotion } from './helpers/a11y';

// #1185, part 3: the record pages of the showcase give their header actions as data.
const PRO = 'pro-showcase-record-editing-integrity--sales-order-manual';
const FREE = 'showcase-record-editing--sales-order-crud-manual';
const CUSTOMER = 'showcase-record-editing--customer-record-page-manual';
const FAST = 'listLoadDelayMs:0;recordLoadDelayMs:0;saveDelayMs:0';
const NUMBER = 'SO-2026-147000001';

const actions = (page: Page) => page.getByRole('toolbar', { name: 'Page actions' });
const more = (page: Page) => page.getByRole('button', { name: 'More actions, 1' });
const dialog = (page: Page) => page.getByRole('dialog', { name: `Delete sales order ${NUMBER}?` });
const names = (page: Page) => actions(page).getByRole('button').evaluateAll((all) => all.map((el) => el.getAttribute('aria-label') ?? el.textContent));

async function openOrder(page: Page, story: string, width: number, height: number, args = FAST) {
  await page.setViewportSize({ width, height });
  await page.goto(`/iframe.html?id=${story}&viewMode=story&args=${encodeURIComponent(args)}`);
  await page.getByRole('link', { name: NUMBER }).click();
  await expect(page.getByRole('heading', { level: 1, name: NUMBER })).toBeVisible();
}

for (const [width, height] of [[320, 667], [375, 667], [667, 375], [768, 1024], [1280, 800]] as const) {
  test(`two actions: Delete is behind "⋯", asks first, and Cancel gives the focus back to "⋯" (${width}x${height}) @engines`, async ({ page }) => {
    await openOrder(page, PRO, width, height);
    expect(await names(page)).toEqual(['More actions, 1', 'Simulate server update']);
    // The way back is not one of them.
    await expect(page.getByRole('button', { name: 'Back to list' })).toBeVisible();
    await more(page).click();
    await settleMotion(page);
    await expectNoA11yViolations(page);
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await expect(dialog(page)).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(more(page)).toBeFocused();
  });
}

test('Delete from "⋯" deletes the order and goes back to the list @engines', async ({ page }) => {
  await openOrder(page, PRO, 375, 667);
  await more(page).click();
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  await dialog(page).getByRole('button', { name: 'Delete sales order', exact: true }).click();
  await expect(page.getByText(`Sales order ${NUMBER} deleted`)).toBeVisible();
  await expect(page.getByRole('link', { name: NUMBER })).toHaveCount(0);
});

test('a single action is a plain button, with no menu, and has the focus back after Cancel @engines', async ({ page }) => {
  await openOrder(page, FREE, 375, 667);
  expect(await names(page)).toEqual(['Delete']);
  const remove = actions(page).getByRole('button', { name: 'Delete' });
  // Not the filled one of a destructive action: it would be the most prominent thing of every record.
  const fill = (locator: typeof remove) => locator.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await fill(remove)).toBe(await page.locator('.rop-op-header').evaluate((el) => getComputedStyle(el).backgroundColor));
  await remove.click();
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(remove).toBeFocused();
});

test('while a save runs Delete says why it does nothing, and keeps the focus @engines', async ({ page }) => {
  await openOrder(page, FREE, 1280, 800, 'listLoadDelayMs:0;recordLoadDelayMs:0;saveDelayMs:3600000');
  await page.getByRole('textbox', { name: 'Notes', exact: true }).fill('edited');
  await page.getByRole('region', { name: 'Save actions' }).getByRole('button', { name: 'Save' }).click();
  const remove = actions(page).getByRole('button', { name: 'Delete' });
  await expect(remove).toHaveAttribute('aria-disabled', 'true');
  await expect(remove).toHaveAccessibleDescription('Wait for the save to finish.');
  await remove.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(remove).toBeFocused();
});

// At 320px the longer label sends it under the title.
for (const width of [375, 412]) {
  test(`an archived customer on a phone: Restore stays beside the title while it runs (${width}px) @engines`, async ({ page }) => {
    await page.setViewportSize({ width, height: 667 });
    await page.goto(`/iframe.html?id=${CUSTOMER}&viewMode=story&args=${encodeURIComponent('recordId:cus-11;loadDelayMs:0;saveDelayMs:3600000')}`);
    const header = page.locator('.rop-op-header');
    const top = async (name: string) => (await actions(page).getByRole('button', { name }).boundingBox())!.y - (await header.boundingBox())!.y;
    await expect(actions(page)).toBeVisible();
    const [rest, height] = [await top('Restore'), (await header.boundingBox())!.height];
    await actions(page).getByRole('button', { name: 'Restore' }).click();
    expect(await top('Restoring…')).toBe(rest);
    // At 412px the longer label brings the subtitle under it: the 4px of air come with it.
    expect((await header.boundingBox())!.height).toBe(height + (width === 412 ? 4 : 0));
  });
}

test('a Restore that fails says so beside the button, and the header is no taller for it (768px) @engines', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 800 });
  await page.goto(`/iframe.html?id=${CUSTOMER}&viewMode=story&args=${encodeURIComponent('recordId:cus-11;loadDelayMs:0;saveDelayMs:0;saveOutcome:error')}`);
  const header = page.locator('.rop-op-header');
  const restore = actions(page).getByRole('button', { name: 'Restore' });
  await expect(restore).toBeVisible();
  const { height } = (await header.boundingBox())!;
  await restore.click();
  const message = page.getByText('Could not restore the customer. Try again.');
  await expect(message).toBeVisible();
  const [text, button] = [(await message.boundingBox())!, (await restore.boundingBox())!];
  expect(text.x).toBeGreaterThanOrEqual(button.x + button.width);
  expect(Math.abs(text.y + text.height / 2 - button.y - button.height / 2)).toBeLessThanOrEqual(1);
  expect((await header.boundingBox())!.height).toBe(height);
});

for (const [width, height, text, pinned] of [[412, 830, 150, 70], [375, 667, 150, 70], [375, 667, 200, 88]] as const) {
  test(`an archived customer, text at ${text}%: the pinned header is one row, with the tabs under it (${width}x${height}) @engines`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(`/iframe.html?id=${CUSTOMER}&viewMode=story&args=${encodeURIComponent('recordId:cus-11;loadDelayMs:0')}`);
    await expect(actions(page)).toBeVisible();
    await page.evaluate((percent) => (document.documentElement.style.fontSize = `${percent}%`), text);
    const scroller = page.locator('[data-object-page-scroller]');
    await expect.poll(() => scroller.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      return getComputedStyle(el).getPropertyValue('--rop-object-page-header-height');
    })).toBe(`${pinned}px`);
    await expect(page.locator('.rop-op-header')).toHaveAttribute('data-object-page-condensed', '');
    await expect(page.locator('.rop-op-header + *')).toHaveAttribute('data-object-page-pinned', '');
    await expect(actions(page).getByRole('button', { name: 'Restore' })).toBeInViewport({ ratio: 1 });
  });
}
