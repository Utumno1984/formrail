// #775: `disabledReason` in a real browser, on every control that takes it: Button, MenuItem, the List Report row
// actions, Tab and AccordionItem. Each one is `aria-disabled`, does nothing when activated, is described by its
// reason and shows it on hover (fine pointer), keyboard focus and tap; nothing is open at mount.
import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { makeRecords } from '../packages/core/src/internal/demo-data';
import { expectNoA11yViolations, settleMotion } from './helpers/a11y';
import { expectPlayToPass, gotoStory } from './helpers/story';

const BUTTON = 'primitives-button--disabled-reason';
const MENU = 'overlays-menu--disabled-with-reason';
const MENU_OPEN = 'overlays-menu--open-with-groups';
const MENU_LINKS_OPEN = 'overlays-menu--navigation-items-open';
const TABS = 'navigation-tabs--disabled-tab-with-reason';
const ACCORDION = 'navigation-accordion--disabled-item-with-reason';
const ROW_ACTIONS = 'floorplans-list-report--row-actions';
const ROW_ACTIONS_REASON = 'floorplans-list-report--row-actions-disabled-reason';

const BUTTON_REASON = 'Select at least one record';
const ARCHIVE_REASON = 'Only completed items can be archived';
const TAB_REASON = 'Available once the record is saved';
const SHIPPING_REASON = 'Available once a delivery address is set';
const ROW_REASON = 'Archived records cannot be deleted';
const ARCHIVED = makeRecords(20).find((r) => r.status === 'archived')!;

const tooltip = (page: Page): Locator => page.getByRole('tooltip');
const exportButton = (page: Page): Locator => page.getByRole('button', { name: 'Export', exact: true });

/** Records the calls of the story's `fn()` spies, which Storybook reports on its channel. Must run before the story opens. */
async function recordActions(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __STORYBOOK_ADDONS_CHANNEL__?: { on: (event: string, cb: (payload: { data: { name: string } }) => void) => void };
      __ropActions?: string[];
    };
    w.__ropActions = [];
    const timer = setInterval(() => {
      const channel = w.__STORYBOOK_ADDONS_CHANNEL__;
      if (!channel) return;
      clearInterval(timer);
      channel.on('storybook/actions/action-event', (payload) => w.__ropActions?.push(payload.data.name));
    }, 1);
  });
  return () => page.evaluate(() => (window as unknown as { __ropActions?: string[] }).__ropActions ?? []);
}

/** Every attribute name under the story root and in the portals: a prop spread onto the DOM would be one. */
const attributeNames = (page: Page) =>
  page.evaluate(() => [...document.body.querySelectorAll('*')].flatMap((n) => n.getAttributeNames().map((a) => a.toLowerCase())));

test.describe('disabledReason (#775)', () => {
  test('the play functions pass and axe is clean on every story', async ({ page }) => {
    for (const id of [BUTTON, MENU, TABS, ACCORDION, ROW_ACTIONS, ROW_ACTIONS_REASON]) {
      await expectPlayToPass(page, id);
      await settleMotion(page);
      await expectNoA11yViolations(page);
    }
    for (const id of [MENU_OPEN, MENU_LINKS_OPEN]) {
      await expectPlayToPass(page, id);
      await settleMotion(page);
      await expectNoA11yViolations(page);
      expect(await attributeNames(page)).not.toContain('disabledreason');
    }
  });

  test('Button: aria-disabled, in the Tab order, described; real Enter, Space and clicks call nothing', async ({ page }) => {
    const read = await recordActions(page);
    await gotoStory(page, BUTTON, 'disabledReason:Select at least one record');
    // The play focused it (its tooltip is open): a click elsewhere closes it, and it does not come back by itself.
    await page.mouse.click(600, 400);
    await expect(tooltip(page)).toHaveCount(0);
    await page.waitForTimeout(800);
    await expect(tooltip(page)).toHaveCount(0);
    const button = exportButton(page);
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await expect(button).not.toHaveAttribute('disabled');
    await expect(button).toHaveAccessibleName('Export');
    await expect(button).toHaveAccessibleDescription(BUTTON_REASON);
    expect(await attributeNames(page)).not.toContain('disabledreason');
    await page.getByRole('button', { name: 'Select all' }).focus();
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
    await expect(tooltip(page)).toHaveText(BUTTON_REASON);
    for (const key of ['Enter', 'Space']) await page.keyboard.press(key);
    // `force`: Playwright counts `aria-disabled` as "not enabled"; the real mouse events still reach the button.
    await button.click({ force: true });
    expect((await read()).filter((name) => name === 'onClick')).toEqual([]);
    expect(await page.locator('#storybook-root').ariaSnapshot()).toContain('button "Export" [disabled]');
  });

  test('Button: a fine pointer resting on it opens the tooltip; leaving closes it', async ({ page }) => {
    await gotoStory(page, BUTTON);
    await page.mouse.click(600, 400);
    await exportButton(page).hover({ force: true });
    await expect(tooltip(page)).toHaveText(BUTTON_REASON);
    await page.mouse.move(600, 400, { steps: 5 });
    await page.mouse.move(610, 410);
    await expect(tooltip(page)).toHaveCount(0);
  });

  test('Button: the Control emptied, it works again (no aria-disabled, no description)', async ({ page }) => {
    const read = await recordActions(page);
    await gotoStory(page, BUTTON, 'disabledReason:');
    const button = exportButton(page);
    await expect(button).not.toHaveAttribute('aria-disabled');
    await expect(button).not.toHaveAttribute('aria-describedby');
    await button.click();
    expect((await read()).filter((name) => name === 'onClick')).toHaveLength(1);
  });

  test('Button: forced colours keep the unavailable state apart from an enabled button', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await gotoStory(page, BUTTON);
    const color = (l: Locator) => l.evaluate((el) => getComputedStyle(el).color);
    expect(await color(exportButton(page))).not.toBe(await color(page.getByRole('button', { name: 'Select all' })));
  });

  test('Menu: the item with a reason is reachable with the arrows, shows the reason under its label, never runs', async ({ page }) => {
    const read = await recordActions(page);
    await expectPlayToPass(page, MENU);
    const trigger = page.getByRole('button', { name: 'More actions', includeHidden: true });
    await trigger.focus();
    await page.keyboard.press('ArrowDown');
    const rename = page.getByRole('menuitem', { name: 'Rename' });
    await expect(rename).toBeFocused();
    // The panel is mounted and at rest before the arrows: a key pressed while the opening still moves the focus
    // could land on the panel itself, where ArrowDown goes back to the first item. Home starts from "Rename" either way.
    await settleMotion(page);
    await page.keyboard.press('Home');
    await expect(rename).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    const archive = page.getByRole('menuitem', { name: 'Archive' });
    await expect(archive).toBeFocused();
    await expect(archive).toHaveAccessibleDescription(ARCHIVE_REASON);
    const reason = archive.getByText(ARCHIVE_REASON);
    await expect(reason).toBeVisible();
    // Under the label, at its start, inside the item.
    const [item, text] = [(await archive.boundingBox())!, (await reason.boundingBox())!];
    expect(text.y).toBeGreaterThan(item.y + 4);
    expect(text.y + text.height).toBeLessThanOrEqual(item.y + item.height + 0.5);
    await page.keyboard.press('Enter');
    await archive.click({ force: true });
    await expect(page.getByRole('menu')).toBeVisible();
    expect((await read()).filter((name) => name === 'onArchive')).toEqual([]);
  });

  test('Tabs: a stop of the arrow keys, never selected; the hint on keyboard focus and on hover', async ({ page }) => {
    const read = await recordActions(page);
    // "History" unavailable with the reason: the play does nothing for it, and nothing opens at mount, nor a moment later.
    await gotoStory(page, TABS, 'disabledTab:tab-3');
    await expect(page.getByRole('tab', { name: 'Attachments' })).toHaveAccessibleDescription(TAB_REASON);
    await page.waitForTimeout(800);
    await expect(tooltip(page)).toHaveCount(0);
    await gotoStory(page, TABS);
    const details = page.getByRole('tab', { name: 'Details' });
    const overview = page.getByRole('tab', { name: 'Overview' });
    // The play ends on "Details" with its hint open: from the start again, with the real keyboard.
    await page.mouse.click(600, 400);
    await expect(tooltip(page)).toHaveCount(0);
    await overview.focus();
    await page.keyboard.press('ArrowRight');
    await expect(details).toBeFocused();
    await expect(tooltip(page)).toHaveText(TAB_REASON);
    await expect(details).toHaveAccessibleDescription(TAB_REASON);
    await expect(details).toHaveAccessibleName('Details');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await expect(details).toHaveAttribute('aria-selected', 'false');
    await expect(overview).toHaveAttribute('aria-selected', 'true');
    // Escape hides only the hint: the focus stays on the tab.
    await page.keyboard.press('Escape');
    await expect(tooltip(page)).toHaveCount(0);
    await expect(details).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Attachments' })).toBeFocused();
    await expect(page.getByRole('tab', { name: 'Attachments' })).toHaveAttribute('aria-selected', 'true');
    await expect(tooltip(page)).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await expect(details).toBeFocused();
    await expect(tooltip(page)).toHaveText(TAB_REASON);
    const before = (await read()).filter((name) => name === 'onValueChange').length;
    await details.click({ force: true });
    await expect(details).toHaveAttribute('aria-selected', 'false');
    expect((await read()).filter((name) => name === 'onValueChange')).toHaveLength(before);
    await page.mouse.click(600, 400);
    await details.hover({ force: true });
    await expect(tooltip(page)).toHaveText(TAB_REASON);
  });

  test('Accordion: Tab and the arrow keys reach the item, its hint opens on keyboard focus; Enter toggles nothing', async ({ page }) => {
    await expectPlayToPass(page, ACCORDION);
    const shipping = page.getByRole('button', { name: 'Shipping' });
    await page.mouse.click(600, 600);
    await page.getByRole('button', { name: 'Invoice details' }).focus();
    await page.keyboard.press('ArrowDown');
    await expect(shipping).toBeFocused();
    await expect(tooltip(page)).toHaveText(SHIPPING_REASON);
    await expect(shipping).toHaveAccessibleDescription(SHIPPING_REASON);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await expect(shipping).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('button', { name: 'Billing' })).toBeFocused();
    await expect(tooltip(page)).toHaveCount(0);
    await page.keyboard.press('Shift+Tab');
    await expect(shipping).toBeFocused();
    await expect(tooltip(page)).toHaveText(SHIPPING_REASON);
  });

  test('the hint: in the top layer, inside the viewport, beside the control at the gap, never over it', async ({ page }) => {
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 720 });
      await gotoStory(page, BUTTON);
      const hint = tooltip(page);
      await expect(hint).toHaveText(BUTTON_REASON);
      expect(await hint.evaluate((el) => el.matches(':popover-open'))).toBe(true);
      await expect(hint).toBeInViewport({ ratio: 1 });
      const [box, control] = [(await hint.boundingBox())!, (await exportButton(page).boundingBox())!];
      // Above the control or, without room there, below it: at the gap, never over it (the flip is unit-tested).
      const gap = box.y >= control.y + control.height ? box.y - (control.y + control.height) : control.y - (box.y + box.height);
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThanOrEqual(8);
    }
  });

  test('List Report: the same reason in the inline tooltip ("<label>: <reason>") and in the "…" menu item', async ({ page }) => {
    const read = await recordActions(page);
    await expectPlayToPass(page, ROW_ACTIONS);
    const inline = page.getByRole('button', { name: `Delete… ${ARCHIVED.code}`, exact: true });
    await expect(inline).toHaveAccessibleDescription(ROW_REASON);
    // Reached from the keyboard: back to the previous control and Tab again.
    await inline.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(inline).toBeFocused();
    await expect(tooltip(page)).toHaveText(`Delete…: ${ROW_REASON}`);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await expectPlayToPass(page, ROW_ACTIONS_REASON);
    const item = page.getByRole('menuitem', { name: 'Delete…' });
    await expect(item).toHaveAccessibleDescription(ROW_REASON);
    await expect(item.getByText(ROW_REASON)).toBeVisible();
    await item.click({ force: true });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect((await read()).filter((name) => name === 'onDelete')).toEqual([]);
  });
});

test.describe('disabledReason on touch (#775)', () => {
  // A phone profile at 375 px: no hover, no keyboard focus. `defaultBrowserType` cannot be set in a describe.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { defaultBrowserType: _ignored, ...phone } = devices['Pixel 5'];
  test.use({ ...phone, viewport: { width: 375, height: 667 } });

  test('@touch Button: a tap opens the reason, never runs the action; a tap elsewhere closes it', async ({ page }) => {
    const read = await recordActions(page);
    await gotoStory(page, BUTTON);
    await page.touchscreen.tap(300, 600);
    await expect(tooltip(page)).toHaveCount(0);
    await exportButton(page).tap({ force: true });
    await expect(tooltip(page)).toHaveText(BUTTON_REASON);
    await expect(tooltip(page)).toBeInViewport({ ratio: 0.99 });
    expect((await read()).filter((name) => name === 'onClick')).toEqual([]);
    // A tap elsewhere closes it.
    await page.touchscreen.tap(300, 600);
    await expect(tooltip(page)).toHaveCount(0);
  });

  test('@touch Tabs and Accordion: a tap opens the reason and selects or toggles nothing', async ({ page }) => {
    await gotoStory(page, TABS);
    const details = page.getByRole('tab', { name: 'Details' });
    await details.tap({ force: true });
    await expect(tooltip(page)).toHaveText(TAB_REASON);
    await expect(details).toHaveAttribute('aria-selected', 'false');

    await gotoStory(page, ACCORDION);
    await page.touchscreen.tap(300, 600);
    const shipping = page.getByRole('button', { name: 'Shipping' });
    await shipping.tap({ force: true });
    await expect(tooltip(page)).toHaveText(SHIPPING_REASON);
    await expect(shipping).toHaveAttribute('aria-expanded', 'false');
  });

  test('@touch List Report: a tap on the inline button opens "<label>: <reason>" and no confirmation', async ({ page }) => {
    await gotoStory(page, ROW_ACTIONS, 'containerWidth:wide');
    const inline = page.getByRole('button', { name: `Delete… ${ARCHIVED.code}`, exact: true });
    // At 375 px the box is narrower than 40rem: the actions are in the "…" menu, whose item shows the reason.
    if (!(await inline.isVisible())) {
      await page.getByRole('button', { name: `Actions for ${ARCHIVED.code}`, exact: true }).tap();
      const item = page.getByRole('menuitem', { name: 'Delete…' });
      await expect(item.getByText(ROW_REASON)).toBeVisible();
      await item.tap({ force: true });
      await expect(page.getByRole('dialog')).toHaveCount(0);
      return;
    }
    await inline.tap({ force: true });
    await expect(tooltip(page)).toHaveText(`Delete…: ${ROW_REASON}`);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});
