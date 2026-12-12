// #775: `disabledReason` in a real browser, on every control that takes it: Button, MenuItem, the List Report row
// actions, Tab and AccordionItem. Each one is `aria-disabled`, does nothing when activated, is described by its
// reason and shows it on hover (fine pointer), keyboard focus and tap; nothing is open at mount.
import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { makeRecords } from '../packages/core/src/internal/demo-data';
import { expectNoA11yViolations, settleMotion } from './helpers/a11y';
import { colourOf } from './helpers/colour';
import { expectPlayToPass, gotoStory } from './helpers/story';
import { VIEWPORTS } from './helpers/viewports';

const BUTTON = 'primitives-button--disabled-reason';
const MENU = 'overlays-menu--disabled-with-reason';
const MENU_OPEN = 'overlays-menu--open-with-groups';
const MENU_LINKS_OPEN = 'overlays-menu--navigation-items-open';
const TABS = 'navigation-tabs--disabled-tab-with-reason';
const ACCORDION = 'navigation-accordion--disabled-item-with-reason';
const ROW_ACTIONS = 'floorplans-list-report--row-actions';
const ROW_ACTIONS_REASON = 'floorplans-list-report--row-actions-disabled-reason';
const FIXTURE_MENU_TRIGGER = 'internal-disabledreasonfixtures--menu-trigger-button';
const FIXTURE_DIALOG = 'internal-disabledreasonfixtures--in-modal-dialog';

const BUTTON_REASON = 'Select at least one record';
const ARCHIVE_REASON = 'Only completed items can be archived';
const TAB_REASON = 'Available once the record is saved';
const SHIPPING_REASON = 'Available once a delivery address is set';
const ROW_REASON = 'Archived records cannot be deleted';
const RECORDS = makeRecords(20);
const ARCHIVED = RECORDS.find((r) => r.status === 'archived')!;
/** The records of the rows right above and below the first archived one. */
const ABOVE = RECORDS[RECORDS.indexOf(ARCHIVED) - 1]!;
const BELOW = RECORDS[RECORDS.indexOf(ARCHIVED) + 1]!;

const tooltip = (page: Page): Locator => page.getByRole('tooltip');
/** How far the page scrolls sideways (0: not at all). */
const pageOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** The scroll container of the List Report table (the table itself may be wider and scroll inside it). */
const tableScroller = (page: Page): Locator => page.locator('#storybook-root table').locator('..');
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
  // One test per story (each one opens a story, runs its play and axe): within the default timeout of a single test.
  for (const id of [BUTTON, MENU, TABS, ACCORDION, ROW_ACTIONS, ROW_ACTIONS_REASON]) {
    test(`the play function passes and axe is clean: ${id}`, async ({ page }) => {
      await expectPlayToPass(page, id);
      await settleMotion(page);
      await expectNoA11yViolations(page);
    });
  }
  for (const id of [MENU_OPEN, MENU_LINKS_OPEN]) {
    test(`the play function passes, axe is clean and no prop leaks: ${id}`, async ({ page }) => {
      await expectPlayToPass(page, id);
      await settleMotion(page);
      await expectNoA11yViolations(page);
      expect(await attributeNames(page)).not.toContain('disabledreason');
    });
  }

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
    await expect(tooltip(page)).toHaveText(`Delete: ${ROW_REASON}`);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // The reason story at desktop width: the inline button, its tooltip left open by the play function.
    await expectPlayToPass(page, ROW_ACTIONS_REASON);
    const disabledInline = page.getByRole('button', { name: `Delete… ${ARCHIVED.code}`, exact: true });
    await expect(disabledInline).toBeFocused();
    await expect(disabledInline).toHaveAccessibleDescription(ROW_REASON);
    await expect(tooltip(page)).toHaveText(`Delete: ${ROW_REASON}`);

    // On a phone the table is below the 40rem of the inline actions: the same story leaves the "…" menu open.
    await page.setViewportSize({ width: 375, height: 667 });
    await expectPlayToPass(page, ROW_ACTIONS_REASON);
    const item = page.getByRole('menuitem', { name: 'Delete…' });
    await expect(item).toHaveAccessibleDescription(ROW_REASON);
    await expect(item.getByText(ROW_REASON)).toBeVisible();
    await item.click({ force: true });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect((await read()).filter((name) => name === 'onDelete')).toEqual([]);
  });

  test('Button as the asChild trigger of a menu: a click, Enter, Space and the arrows open nothing; Tab reaches it, with its hint', async ({
    page,
  }) => {
    const read = await recordActions(page);
    await expectPlayToPass(page, FIXTURE_MENU_TRIGGER);
    const trigger = exportButton(page);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-disabled', 'true');
    await expect(trigger).toHaveAccessibleDescription(BUTTON_REASON);
    await expect(tooltip(page)).toHaveText(BUTTON_REASON);
    for (const key of ['Enter', 'Space', 'ArrowDown', 'ArrowUp']) await page.keyboard.press(key);
    // `force`: Playwright counts `aria-disabled` as "not enabled"; the real mouse events still reach the button.
    await trigger.click({ force: true });
    // A menu opens in the same task as the press: one frame later it would be there.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).toBeFocused();
    expect((await read()).filter((name) => name === 'onOpenChange' || name === 'onSelect')).toEqual([]);
  });

  test('Button in a modal Dialog: its hint takes the pointer (the page behind is pointer-events: none) and a press on it keeps the dialog', async ({
    page,
  }) => {
    const read = await recordActions(page);
    await expectPlayToPass(page, FIXTURE_DIALOG);
    const dialog = page.getByRole('dialog', { name: 'Export records' });
    const button = dialog.getByRole('button', { name: 'Export', exact: true });
    await button.hover({ force: true });
    const hint = tooltip(page);
    await expect(hint).toHaveText(BUTTON_REASON);
    expect(await page.evaluate(() => document.body.style.pointerEvents)).toBe('none');
    const box = (await hint.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    // The hint is what the pointer hits at its own centre, not the dialog or the backdrop under it.
    expect(await page.evaluate(([px, py]) => !!document.elementFromPoint(px!, py!)?.closest('[data-rop-reason-hint]'), [x, y])).toBe(true);
    // Hoverable (WCAG 1.4.13): from the button onto the hint, and it stays past the grace that would close it.
    await page.mouse.move(x, y, { steps: 5 });
    await page.waitForTimeout(400);
    await expect(hint).toHaveText(BUTTON_REASON);
    // A press on it is a press on the dialog's own content: the dialog stays open, nothing runs.
    await page.mouse.click(x, y);
    await expect(dialog).toBeVisible();
    await expect(hint).toHaveText(BUTTON_REASON);
    expect((await read()).filter((name) => name === 'onOpenChange' || name === 'onClick')).toEqual([]);
  });
});

test.describe('disabledReason: the row-actions stories as captured (#775)', () => {
  /** The table's first body row below the sticky header: where it starts, relative to the header's bottom edge. */
  const firstRowOffset = (page: Page) =>
    page.evaluate(() => {
      const table = document.querySelector('#storybook-root table') as HTMLTableElement;
      // A header cell: the cells are the sticky part (the `thead` box itself scrolls away with the rows).
      const header = table.querySelector('thead th')!.getBoundingClientRect().bottom;
      const rows = [...table.querySelectorAll('tbody tr')].map((row) => row.getBoundingClientRect());
      const first = rows.find((row) => row.bottom > header + 1)!;
      return first.top - header;
    });

  for (const [name, width, height] of VIEWPORTS) {
    test(`${name}: the reason story is captured at the whole width, with the right branch and no row cut under the header`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await expectPlayToPass(page, ROW_ACTIONS_REASON);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      // The table takes the whole frame of the page (16px on each side).
      const table = (await tableScroller(page).boundingBox())!;
      expect(table.x + table.width).toBeGreaterThanOrEqual(width - 16 - 1);
      // The branch follows the width the table really has.
      if (table.width >= 640) {
        expect(name).not.toBe('mobile');
        const inline = page.getByRole('button', { name: `Delete… ${ARCHIVED.code}`, exact: true });
        await expect(inline).toBeFocused();
        await expect(tooltip(page)).toHaveText(`Delete: ${ROW_REASON}`);
        await expect(tooltip(page)).toBeInViewport({ ratio: 1 });
      } else {
        expect(name).toBe('mobile');
        const item = page.getByRole('menuitem', { name: 'Delete…' });
        await expect(item).toBeFocused();
        await expect(item.getByText(ROW_REASON)).toBeVisible();
        await expect(page.getByRole('menu')).toBeInViewport({ ratio: 1 });
      }
      expect(Math.abs(await firstRowOffset(page))).toBeLessThanOrEqual(1);
    });
  }
});

test.describe('disabledReason: the row-action hint beside the row, one tooltip at a time (#775)', () => {
  type Box = { x: number; y: number; width: number; height: number };
  const intersects = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  const row = (page: Page, code: string): Locator => page.locator('#storybook-root tbody tr').filter({ hasText: code });
  /** The boxes of every control of a row (laid out ones only: the hidden form of the actions cell has none). */
  const controlBoxes = (page: Page, code: string) =>
    row(page, code).evaluate((tr) =>
      [...tr.querySelectorAll('button, a[href], input, select, textarea, [tabindex]')]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0)
        .map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height })),
    );
  const inlineDelete = (page: Page, code: string): Locator => page.getByRole('button', { name: `Delete… ${code}`, exact: true });
  /** Shift+Tab and Tab back onto the archived row's inline "Delete…": its hint opens from the keyboard. */
  async function openArchivedHint(page: Page) {
    const inline = inlineDelete(page, ARCHIVED.code);
    await inline.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(inline).toBeFocused();
    await expect(tooltip(page)).toHaveText(`Delete: ${ROW_REASON}`);
  }

  test.beforeEach(async ({ page }) => {
    expect(ABOVE.status).not.toBe('archived');
    expect(BELOW.status).not.toBe('archived');
    await page.setViewportSize({ width: 1280, height: 720 });
  });

  test('at 1280 px the hint lies beside the actions cell, on its inline-start side, over no control of the rows around it', async ({ page }) => {
    await expectPlayToPass(page, ROW_ACTIONS_REASON);
    await openArchivedHint(page);
    const hint = (await tooltip(page).boundingBox())!;
    const cell = (await inlineDelete(page, ARCHIVED.code).locator('xpath=ancestor::td[1]').boundingBox())!;
    const control = (await inlineDelete(page, ARCHIVED.code).boundingBox())!;
    // Beside the cell, at the gap, on the left; centred on the control's line.
    expect(cell.x - (hint.x + hint.width)).toBeGreaterThanOrEqual(0);
    expect(cell.x - (hint.x + hint.width)).toBeLessThanOrEqual(8);
    expect(Math.abs(hint.y + hint.height / 2 - (control.y + control.height / 2))).toBeLessThanOrEqual(1);
    await expect(tooltip(page)).toBeInViewport({ ratio: 1 });
    for (const code of [ABOVE.code, BELOW.code]) {
      const boxes = await controlBoxes(page, code);
      expect(boxes.length, `controls of ${code}`).toBeGreaterThan(0);
      for (const box of boxes) expect(intersects(hint, box), `${code}: ${JSON.stringify(box)}`).toBe(false);
    }
  });

  test('with the hint open, the trash of the row above is reachable: the pointer lands on it and its tooltip replaces the hint', async ({ page }) => {
    await expectPlayToPass(page, ROW_ACTIONS_REASON);
    await openArchivedHint(page);
    const above = inlineDelete(page, ABOVE.code);
    // What is under the centre of the trash of the row above: the trash itself, not the hint.
    const hit = await above.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
    expect(hit).toBe(true);
    const box = (await above.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
    // Its label's tooltip opens and the hint closes: one at a time (the skipped delay is unit-tested).
    await expect(tooltip(page)).toHaveText('Delete…');
    await expect(tooltip(page)).toHaveCount(1);
    // The focus stays where the keyboard left it.
    await expect(inlineDelete(page, ARCHIVED.code)).toBeFocused();
  });

  test('RTL: the hint lies beside the actions cell on its right (the inline start), over no control of the rows around it', async ({ page }) => {
    await expectPlayToPass(page, ROW_ACTIONS_REASON);
    await page.evaluate(() => document.documentElement.setAttribute('dir', 'rtl'));
    await page.mouse.click(5, 5);
    await openArchivedHint(page);
    const hint = (await tooltip(page).boundingBox())!;
    const cell = (await inlineDelete(page, ARCHIVED.code).locator('xpath=ancestor::td[1]').boundingBox())!;
    expect(hint.x - (cell.x + cell.width)).toBeGreaterThanOrEqual(0);
    expect(hint.x - (cell.x + cell.width)).toBeLessThanOrEqual(8);
    await expect(tooltip(page)).toBeInViewport({ ratio: 1 });
    for (const code of [ABOVE.code, BELOW.code]) {
      for (const box of await controlBoxes(page, code)) expect(intersects(hint, box), `${code}: ${JSON.stringify(box)}`).toBe(false);
    }
  });
});

test.describe('disabledReason: the hint closes when a scroll moves its control, as the Tooltip does (#775)', () => {
  const row = (page: Page, code: string): Locator => page.locator('#storybook-root tbody tr').filter({ hasText: code });

  test('List Report: the wheel on the table scrolls the focused row action away: its hint closes, the focus stays', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await expectPlayToPass(page, ROW_ACTIONS_REASON);
    const inline = page.getByRole('button', { name: `Delete… ${ARCHIVED.code}`, exact: true });
    await expect(inline).toBeFocused();
    await expect(tooltip(page)).toHaveText(`Delete: ${ROW_REASON}`);
    // The pointer onto the table body, on the code cell of the archived row (no tooltip of its own there): nothing closes.
    const scroller = tableScroller(page);
    const code = row(page, ARCHIVED.code).getByText(ARCHIVED.code, { exact: true });
    const cell = (await code.boundingBox())!;
    await page.mouse.move(cell.x + cell.width / 2, cell.y + cell.height / 2, { steps: 3 });
    await page.waitForTimeout(700);
    await expect(tooltip(page)).toHaveText(`Delete: ${ROW_REASON}`);
    const before = await scroller.evaluate((el) => el.scrollTop);
    await page.mouse.wheel(0, 300);
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(before);
    await expect(tooltip(page)).toHaveCount(0);
    await expect(inline).toBeFocused();
  });

  test('Tabs: the focus scrolling the list to the tab keeps its hint; the list scrolled sideways closes it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    // Twelve tabs in the 560 px demo: the list scrolls sideways. "History" (tab-4, an option of the story's Control)
    // is unavailable with the reason; the story's play is written for tab-2 and does nothing here.
    await gotoStory(page, TABS, 'tabCount:12;disabledTab:tab-4');
    const list = page.getByRole('tablist');
    const history = page.getByRole('tab', { name: 'History' });
    await expect(history).toHaveAccessibleDescription(TAB_REASON);
    const scrollLeft = () => list.evaluate((el) => el.scrollLeft);
    expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(100);
    // The list scrolled to its end, then "Approvals" (tab-5) focused: it comes into view at the start, "History" stays
    // (at least partly) out of it.
    await list.evaluate((el) => el.scrollTo({ left: el.scrollWidth, behavior: 'instant' }));
    await page.getByRole('tab', { name: 'Approvals' }).focus();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(tooltip(page)).toHaveCount(0);
    const before = await scrollLeft();
    // ArrowLeft: the focus goes to "History", which the list scrolls into view; its hint shows and stays.
    await page.keyboard.press('ArrowLeft');
    await expect(history).toBeFocused();
    await expect.poll(scrollLeft).toBeLessThan(before);
    await expect(tooltip(page)).toHaveText(TAB_REASON);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.waitForTimeout(300);
    await expect(tooltip(page)).toHaveText(TAB_REASON);
    await expect(tooltip(page)).toBeInViewport({ ratio: 1 });
    // The wheel scrolls the list towards its end: the tab moves away, its hint closes, the focus stays.
    const box = (await list.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const shown = await scrollLeft();
    await page.mouse.wheel(300, 0);
    await expect.poll(scrollLeft).toBeGreaterThan(shown);
    await expect(tooltip(page)).toHaveCount(0);
    await expect(history).toBeFocused();
  });
});

test.describe('disabledReason: the hint follows its control when the layout moves it with no scroll (#775)', () => {
  type Box = { x: number; y: number; width: number; height: number };
  /** The empty space between the hint and the control, on the side the hint is on. */
  const gapBetween = (hint: Box, control: Box) => {
    if (hint.x + hint.width <= control.x) return control.x - (hint.x + hint.width);
    if (hint.x >= control.x + control.width) return hint.x - (control.x + control.width);
    if (hint.y + hint.height <= control.y) return control.y - (hint.y + hint.height);
    return hint.y - (control.y + control.height);
  };
  /** A box `height` px high prepended to the story root: everything in the story moves down, and nothing scrolls. */
  const insertAbove = (page: Page, height = 80) =>
    page.evaluate((px) => {
      const banner = document.createElement('div');
      banner.dataset.testInserted = '';
      banner.style.height = `${px}px`;
      banner.textContent = 'Inserted above';
      document.querySelector('#storybook-root')!.prepend(banner);
    }, height);
  const removeInserted = (page: Page) => page.evaluate(() => document.querySelector('[data-test-inserted]')?.remove());
  const pageScroll = (page: Page) => page.evaluate(() => [window.scrollX, window.scrollY]);

  async function expectFollowed(page: Page, control: Locator, text: string, gap: (hint: Box, control: Box) => number, by = 80) {
    const hint = tooltip(page);
    await expect(hint).toHaveText(text);
    const [hintBefore, controlBefore] = [(await hint.boundingBox())!, (await control.boundingBox())!];
    // Still inside the viewport once moved.
    expect(controlBefore.y + controlBefore.height + by).toBeLessThan(page.viewportSize()!.height);
    const scroll = await pageScroll(page);
    await insertAbove(page, by);
    // The control went down by the inserted box, with no scroll.
    await expect.poll(async () => (await control.boundingBox())!.y - controlBefore.y).toBeCloseTo(by, 0);
    expect(await pageScroll(page)).toEqual(scroll);
    // The hint followed it: the same spot beside the control, still open, the focus where it was.
    await expect.poll(async () => (await hint.boundingBox())!.y - hintBefore.y).toBeCloseTo(by, 0);
    const [hintAfter, controlAfter] = [(await hint.boundingBox())!, (await control.boundingBox())!];
    expect(Math.abs(hintAfter.x - hintBefore.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(gap(hintAfter, controlAfter) - gap(hintBefore, controlBefore))).toBeLessThanOrEqual(1);
    await expect(hint).toHaveText(text);
    await expect(control).toBeFocused();
    return { hint: hintAfter, control: controlAfter };
  }

  /**
   * 800 px inserted above: the control leaves the viewport (no scroll), the hint closes instead of staying pinned to the
   * viewport's edge; the focus stays. The box removed, the next keyboard gesture shows the hint again.
   */
  async function expectClosedOutOfView(page: Page, control: Locator, text: string) {
    await expect(tooltip(page)).toHaveText(text);
    const scroll = await pageScroll(page);
    await insertAbove(page, 800);
    await expect.poll(async () => (await control.boundingBox())!.y).toBeGreaterThan(page.viewportSize()!.height);
    expect(await pageScroll(page)).toEqual(scroll);
    await expect(tooltip(page)).toHaveCount(0);
    await expect(control).toBeFocused();
    await removeInserted(page);
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(control).toBeFocused();
    await expect(tooltip(page)).toHaveText(text);
  }

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
  });

  test('Button: 300 px inserted above it keeps the hint at the gap; 800 px, out of the viewport, closes it', async ({ page }) => {
    await gotoStory(page, BUTTON);
    const control = exportButton(page);
    await control.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    const after = await expectFollowed(page, control, BUTTON_REASON, gapBetween, 300);
    expect(Math.abs(gapBetween(after.hint, after.control) - 6)).toBeLessThanOrEqual(1);
    await removeInserted(page);
    await expectClosedOutOfView(page, control, BUTTON_REASON);
  });

  test('Button: a resize of the window that keeps the control in view keeps the hint at the gap; one that leaves it out closes it', async ({ page }) => {
    await gotoStory(page, BUTTON);
    const control = exportButton(page);
    await control.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    // 600 px above: the control near the bottom of the 720 px window, its hint following it.
    await expectFollowed(page, control, BUTTON_REASON, gapBetween, 600);
    // Narrower: the control stays in view, the hint with it.
    await page.setViewportSize({ width: 1000, height: 720 });
    await expect
      .poll(async () => Math.abs(gapBetween((await tooltip(page).boundingBox())!, (await control.boundingBox())!) - 6))
      .toBeLessThanOrEqual(1);
    // Shorter than the control's top: it is below the window (no scroll), the hint closes, the focus stays.
    const top = (await control.boundingBox())!.y;
    await page.setViewportSize({ width: 1000, height: Math.floor(top) - 20 });
    await expect(tooltip(page)).toHaveCount(0);
    await expect(control).toBeFocused();
  });

  test('List Report row action: 300 px inserted above keeps the hint beside its row; 800 px, out of the viewport, closes it', async ({ page }) => {
    await expectPlayToPass(page, ROW_ACTIONS_REASON);
    const control = page.getByRole('button', { name: `Delete… ${ARCHIVED.code}`, exact: true });
    await control.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    const after = await expectFollowed(page, control, `Delete: ${ROW_REASON}`, gapBetween, 300);
    expect(Math.abs(gapBetween(after.hint, after.control) - 21)).toBeLessThanOrEqual(1);
    await removeInserted(page);
    await expectClosedOutOfView(page, control, `Delete: ${ROW_REASON}`);
  });

  test('Button: content inserted above it while its hint is open keeps the hint at the gap from it', async ({ page }) => {
    await gotoStory(page, BUTTON);
    const control = exportButton(page);
    await control.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(control).toBeFocused();
    const after = await expectFollowed(page, control, BUTTON_REASON, gapBetween);
    // Above the control (or below it), at the gap of the hint: 6 px.
    expect(Math.abs(gapBetween(after.hint, after.control) - 6)).toBeLessThanOrEqual(1);
  });

  test('List Report row action: content inserted above the table keeps the hint beside its own row', async ({ page }) => {
    await expectPlayToPass(page, ROW_ACTIONS_REASON);
    const control = page.getByRole('button', { name: `Delete… ${ARCHIVED.code}`, exact: true });
    await control.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(control).toBeFocused();
    const after = await expectFollowed(page, control, `Delete: ${ROW_REASON}`, gapBetween);
    // Beside the actions cell at the gap (6 px), 21 px from the button in it (the line of the column, 14 px of room), on the button's line.
    const cell = (await control.locator('xpath=ancestor::td[1]').boundingBox())!;
    expect(Math.abs(cell.x - (after.hint.x + after.hint.width) - 6)).toBeLessThanOrEqual(1);
    expect(Math.abs(gapBetween(after.hint, after.control) - 21)).toBeLessThanOrEqual(1);
    expect(Math.abs(after.hint.y + after.hint.height / 2 - (after.control.y + after.control.height / 2))).toBeLessThanOrEqual(1);
  });

  test('Accordion: content inserted above the trigger keeps its hint at the gap from it', async ({ page }) => {
    await expectPlayToPass(page, ACCORDION);
    const control = page.getByRole('button', { name: 'Shipping' });
    await page.mouse.click(600, 600);
    await page.getByRole('button', { name: 'Invoice details' }).focus();
    await page.keyboard.press('ArrowDown');
    await expect(control).toBeFocused();
    const after = await expectFollowed(page, control, SHIPPING_REASON, gapBetween);
    expect(Math.abs(gapBetween(after.hint, after.control) - 6)).toBeLessThanOrEqual(1);
  });
});

/** WCAG contrast ratio of two `rgb` colours. */
/** WCAG relative luminance of an `rgb` colour (0: black, 1: white). */
const luminance = (c: [number, number, number]) =>
  c
    .map((v) => v / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);

function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

/**
 * How a node is painted on white: its text colour (or its `::before` background), with its alpha and the opacity of the
 * node and of every ancestor (opacity multiplies down the tree and fades whatever the node paints, its outline
 * included); plus its computed outline (or the one of its `ring` pseudo-element) and its own effective opacity.
 */
const painted = (locator: Locator, what: 'color' | 'before' = 'color', ring?: '::after') =>
  locator.evaluate((el, [which, ring]) => {
    let opacity = 1;
    for (let n: Element | null = el; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
    const style = getComputedStyle(el, which === 'before' ? '::before' : null);
    const source = which === 'before' ? style.backgroundColor : style.color;
    const [r = 0, g = 0, b = 0, a = 1] = (source.match(/[\d.]+/g) ?? []).map(Number);
    const own = which === 'before' ? opacity * Number(style.opacity) : opacity;
    const mix = (v: number) => Math.round(v * a * own + 255 * (1 - a * own));
    const outer = getComputedStyle(el, ring);
    return {
      rgb: [mix(r), mix(g), mix(b)] as [number, number, number],
      opacity,
      outlineColor: outer.outlineColor,
      outlineWidth: outer.outlineWidth,
      outlineStyle: outer.outlineStyle,
    };
  }, [what, ring] as const);

const WHITE: [number, number, number] = [255, 255, 255];

test.describe('disabledReason: a focus stop at full strength (#775), in the disabled grey (#876)', () => {
  test('the focus line of an unavailable Button, Tab and Accordion trigger has the geometry of an available one, in the disabled grey, never an opacity', async ({
    page,
  }) => {
    // A tab draws its ring on its `::after`.
    const cases: { story: string; ring?: '::after'; unavailable: (p: Page) => Locator; available: (p: Page) => Locator; reach: (p: Page) => Promise<void> }[] = [
      {
        story: BUTTON,
        unavailable: exportButton,
        available: (p) => p.getByRole('button', { name: 'Select all' }),
        reach: async (p) => p.keyboard.press('Tab'),
      },
      {
        story: TABS,
        ring: '::after',
        unavailable: (p) => p.getByRole('tab', { name: 'Details' }),
        available: (p) => p.getByRole('tab', { name: 'Overview' }),
        reach: async (p) => p.keyboard.press('ArrowRight'),
      },
      {
        story: ACCORDION,
        unavailable: (p) => p.getByRole('button', { name: 'Shipping' }),
        available: (p) => p.getByRole('button', { name: 'Invoice details' }),
        reach: async (p) => p.keyboard.press('ArrowDown'),
      },
    ];
    for (const { story, ring: part, unavailable, available, reach } of cases) {
      await gotoStory(page, story);
      await page.mouse.click(700, 600);
      // The available control, reached from the keyboard (Tab from the page): the reference ring.
      await page.keyboard.press('Tab');
      await expect(available(page)).toBeFocused();
      const reference = await painted(available(page), 'color', part);
      await reach(page);
      await expect(unavailable(page)).toBeFocused();
      const ring = await painted(unavailable(page), 'color', part);
      expect(ring.opacity, story).toBe(1);
      expect(ring.outlineStyle, story).toBe('solid');
      expect(ring.outlineWidth, story).toBe(reference.outlineWidth);
      // Design principle 6, the scoped rule of a disabled control that stays focusable: the line is the colour of its
      // content, `--color-rop-disabled-content` (an inactive control is exempt from the 3:1 of WCAG 1.4.11), not the
      // focus colour of an available control, which would make it look available.
      expect(await colourOf(unavailable(page), 'outlineColor', { pseudo: part }), story).toEqual(await colourOf(page, '--color-rop-disabled-content'));
      expect(ring.outlineColor, story).not.toBe(reference.outlineColor);
    }
  });

  test('the label of an unavailable control is the disabled grey and differs from an available one; its reason stays readable', async ({ page }) => {
    const grey = async () => colourOf(page, '--color-rop-disabled-content');
    const label = async (locator: Locator) => (await painted(locator)).rgb;
    await gotoStory(page, BUTTON);
    expect(await label(exportButton(page))).toEqual(await grey());
    expect(await label(exportButton(page))).not.toEqual(await label(page.getByRole('button', { name: 'Select all' })));

    await gotoStory(page, TABS);
    const details = await label(page.getByRole('tab', { name: 'Details' }).locator('span').first());
    const attachments = await label(page.getByRole('tab', { name: 'Attachments' }).locator('span').first());
    expect(details).toEqual(await grey());
    expect(details).not.toEqual(attachments);

    await gotoStory(page, ACCORDION);
    const shipping = await label(page.getByRole('button', { name: 'Shipping' }).locator('span').first());
    const billing = await label(page.getByRole('button', { name: 'Billing' }).locator('span').first());
    expect(shipping).toEqual(await grey());
    expect(shipping).not.toEqual(billing);

    // Menu items, and the row action's menu item (a danger one): the name in the disabled grey (never red), the reason
    // under it the text the user must read, at 4.5:1 or more on white and darker than the name.
    const nameAndReason = async (item: Locator) => {
      const name = await label(item.locator('[data-rop-menu-item-content]'));
      const reason = await label(item.locator('[data-rop-menu-item-reason]'));
      expect(name).toEqual(await grey());
      expect(contrast(reason, WHITE)).toBeGreaterThanOrEqual(4.5);
      expect(luminance(reason)).toBeLessThan(luminance(name));
    };
    await gotoStory(page, MENU_LINKS_OPEN);
    await nameAndReason(page.getByRole('menuitem', { name: 'Billing' }));
    await gotoStory(page, MENU_OPEN);
    await nameAndReason(page.getByRole('menuitem', { name: 'Archive' }));
    // The "…" menu of the reason story on a phone (a table below the inline actions), held open with "Delete…" focused.
    await page.setViewportSize({ width: 375, height: 667 });
    await expectPlayToPass(page, ROW_ACTIONS_REASON);
    await nameAndReason(page.getByRole('menuitem', { name: 'Delete…' }));
  });

  test('an unavailable danger item highlighted from the keyboard: its bar is the disabled grey, never red', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await expectPlayToPass(page, ROW_ACTIONS_REASON);
    const item = page.getByRole('menuitem', { name: 'Delete…' });
    await expect(item).toBeFocused();
    expect(await item.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
    const bar = await colourOf(item, 'backgroundColor', { pseudo: '::after' });
    expect(bar).toEqual(await colourOf(page, '--color-rop-disabled-content'));
    expect(bar).not.toEqual(await colourOf(page, '--color-rop-error'));
  });

  test('a wide Accordion trigger: the hint starts at the label, not in the middle of the trigger', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoStory(page, ACCORDION);
    const shipping = page.getByRole('button', { name: 'Shipping' });
    await expect(tooltip(page)).toHaveText(SHIPPING_REASON);
    const [hint, trigger, labelBox] = [
      (await tooltip(page).boundingBox())!,
      (await shipping.boundingBox())!,
      (await shipping.locator('span').first().boundingBox())!,
    ];
    expect(trigger.width).toBeGreaterThan(hint.width);
    expect(Math.abs(hint.x - labelBox.x)).toBeLessThanOrEqual(1);
  });

  test('a long reason in a menu wraps: the menu stays within 20rem and inside the viewport', async ({ page }) => {
    // Letters and spaces only: Storybook drops an arg from the URL that holds other characters.
    const long = 'Only orders that have been fully paid and delivered and then checked by the warehouse team can be archived from this list';
    expect(long.length).toBeGreaterThanOrEqual(110);
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 720 });
      await gotoStory(page, MENU, `disabledReason:${long}`);
      await page.getByRole('button', { name: 'More actions' }).click();
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      const reason = page.getByRole('menuitem', { name: 'Archive' }).getByText(long);
      const [menuBox, reasonBox] = [(await menu.boundingBox())!, (await reason.boundingBox())!];
      expect(menuBox.width).toBeLessThanOrEqual(320 + 1);
      await expect(menu).toBeInViewport({ ratio: 1 });
      const lineHeight = await reason.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
      expect(reasonBox.height).toBeGreaterThan(lineHeight * 1.5);
    }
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
    await expect(tooltip(page)).toHaveText(`Delete: ${ROW_REASON}`);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});
