import { expect, test, type Locator, type Page } from '@playwright/test';
import { makeRecords } from '../packages/core/src/internal/demo-data';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectPlayToPass, gotoStory } from './helpers/story';

const STORY = 'floorplans-list-report--row-actions-no-play';
const PLAY_STORY = 'floorplans-list-report--row-actions';
const SELECTED_STORY = 'floorplans-list-report--row-actions-selected-scrolled';

// The rows of the story (20 neutral records); "Delete…" is disabled for the archived ones.
const ROWS = makeRecords(20);
const THIRD = ROWS[2]!;
const ARCHIVED = ROWS.find((r) => r.status === 'archived')!;
const PENDING = ROWS.find((r) => r.status === 'pending')!;

const table = (page: Page): Locator => page.getByRole('table', { name: 'Records', includeHidden: true });
const scroller = (page: Page): Locator => table(page).locator('..');
// `includeHidden`: an open modal menu hides the rest of the page (trigger included) with aria-hidden.
const trigger = (page: Page, number: string): Locator =>
  page.getByRole('button', { name: `Actions for ${number}`, exact: true, includeHidden: true });
const menu = (page: Page): Locator => page.getByRole('menu');
const item = (page: Page, name: string): Locator => page.getByRole('menuitem', { name, exact: true });

const isFocused = (l: Locator): Promise<boolean> => l.evaluate((el) => el === document.activeElement);

async function tabTo(page: Page, target: Locator, max = 60): Promise<void> {
  for (let i = 0; i < max; i += 1) {
    await page.keyboard.press('Tab');
    if (await isFocused(target)) return;
  }
  throw new Error(`tabTo: not reached in ${max} presses`);
}

test.describe('List Report row actions', () => {
  test('the play function of the story passes', async ({ page }) => {
    await expectPlayToPass(page, PLAY_STORY);
  });

  test('one trailing column named "Actions", one distinctly named trigger per row', async ({ page }) => {
    await gotoStory(page, STORY);
    await expect(table(page).getByRole('columnheader').last()).toHaveAccessibleName('Actions');
    await expect(page.getByRole('button', { name: /^Actions for / })).toHaveCount(ROWS.length);
    // The trigger is in the last cell of its row.
    const lastCell = table(page).getByRole('row').nth(3).getByRole('cell').last();
    await expect(lastCell.getByRole('button')).toHaveAccessibleName(`Actions for ${THIRD.code}`);
  });

  test('mouse: click the trigger, then an item: the menu closes and the focus is back on the trigger', async ({ page }) => {
    await gotoStory(page, STORY);
    await trigger(page, THIRD.code).click();
    await expect(menu(page)).toBeVisible();
    await item(page, 'Duplicate').click();
    await expect(menu(page)).toHaveCount(0);
    await expect(trigger(page, THIRD.code)).toBeFocused();
  });

  test('not modal: with a menu open, a click on another row trigger closes it and opens that row menu (one menu at a time)', async ({ page }) => {
    await gotoStory(page, STORY);
    await trigger(page, THIRD.code).click();
    await expect(menu(page)).toHaveCount(1);
    await trigger(page, ROWS[0]!.code).click();
    await expect(menu(page)).toHaveCount(1);
    await expect(trigger(page, ROWS[0]!.code)).toHaveAttribute('aria-expanded', 'true');
    await expect(trigger(page, THIRD.code)).toHaveAttribute('aria-expanded', 'false');
    // The rest of the page is not hidden from assistive technology while the menu is open.
    await expect(page.locator('[aria-hidden="true"] input[type="search"]')).toHaveCount(0);
  });

  for (const key of ['Enter', 'Space', 'ArrowDown'] as const) {
    test(`keyboard: Tab reaches the trigger, ${key} opens on the first enabled item, Escape returns to the trigger`, async ({ page }) => {
      await gotoStory(page, STORY);
      await tabTo(page, trigger(page, ROWS[0]!.code));
      await page.keyboard.press(key);
      await expect(item(page, 'Duplicate')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(menu(page)).toHaveCount(0);
      await expect(trigger(page, ROWS[0]!.code)).toBeFocused();
    });
  }

  test('keyboard: Enter on an item selects it and returns the focus to the trigger', async ({ page }) => {
    await gotoStory(page, STORY);
    await trigger(page, THIRD.code).focus();
    await page.keyboard.press('Enter');
    await expect(item(page, 'Duplicate')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(menu(page)).toHaveCount(0);
    await expect(trigger(page, THIRD.code)).toBeFocused();
  });

  test('a disabled action (archived record): aria-disabled, skipped by the arrows, never selected by mouse or keyboard', async ({ page }) => {
    await gotoStory(page, STORY);
    await trigger(page, ARCHIVED.code).focus();
    await page.keyboard.press('Enter');
    const remove = item(page, 'Delete…');
    await expect(remove).toHaveAttribute('aria-disabled', 'true');
    await expect(item(page, 'Duplicate')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(item(page, 'Duplicate')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(item(page, 'Duplicate')).toBeFocused();
    // A click on it does nothing: no confirmation, the menu stays open.
    await remove.click({ force: true });
    await expect(menu(page)).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('an action that opens a confirmation with returnFocusRef: the focus enters it (Cancel), and after Cancel comes back to the row trigger', async ({ page }) => {
    await gotoStory(page, STORY);
    await trigger(page, PENDING.code).click();
    await item(page, 'Delete…').click();
    const dialog = page.getByRole('dialog', { name: `Delete record ${PENDING.code}?` });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(trigger(page, PENDING.code)).toBeFocused();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  });

  test('confirming deletes the row: the focus goes to the table container, never body (code review of #370)', async ({ page }) => {
    await gotoStory(page, STORY);
    await trigger(page, PENDING.code).click();
    await item(page, 'Delete…').click();
    const dialog = page.getByRole('dialog', { name: `Delete record ${PENDING.code}?` });
    await dialog.getByRole('button', { name: 'Delete record' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(trigger(page, PENDING.code)).toHaveCount(0);
    await expect(page.locator('#storybook-root tbody tr')).toHaveCount(ROWS.length - 1);
    // The return happens after the exit animation of the dialog.
    await expect(scroller(page)).toBeFocused();
    await page.waitForTimeout(500);
    await expect(scroller(page)).toBeFocused();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  });

  test('the same from the keyboard, with Escape on the confirmation', async ({ page }) => {
    await gotoStory(page, STORY);
    await trigger(page, PENDING.code).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    await expect(item(page, 'Delete…')).toBeFocused();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger(page, PENDING.code)).toBeFocused();
  });

  test('no axe violation with the menu closed and open', async ({ page }) => {
    await gotoStory(page, STORY);
    await expectNoA11yViolations(page);
    await trigger(page, THIRD.code).click();
    await expect(menu(page)).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test('a long action label wraps inside the menu, which stays within the viewport (mobile)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    // No comma: Storybook drops a URL arg with characters outside its safe set.
    const long = 'Duplicate this record together with every attachment and note and review step it currently has';
    const longWord = 'Duplicate-with-attachments-notes-and-review-steps-of-the-original-record';
    for (const label of [long, longWord]) {
      await gotoStory(page, STORY, `duplicateLabel:${label.replaceAll(' ', '+')}`);
      await trigger(page, THIRD.code).click();
      const panel = menu(page);
      await expect(panel).toBeVisible();
      const entry = item(page, label);
      await expect(entry).toBeVisible();
      const box = (await panel.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375);
      // It wraps (more than one line tall) and is not clipped sideways.
      const itemBox = (await entry.boundingBox())!;
      expect(itemBox.height).toBeGreaterThan(40);
      expect(await entry.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await page.keyboard.press('Escape');
    }
  });
});

test.describe('List Report row actions: sticky column (375px)', () => {
  test.use({ viewport: { width: 375, height: 667 } });

  async function expectTriggerReachable(page: Page, number: string): Promise<void> {
    const t = trigger(page, number);
    const tb = (await t.boundingBox())!;
    const sb = (await scroller(page).boundingBox())!;
    // Inside the visible part of the scroller, horizontally.
    expect(tb.x).toBeGreaterThanOrEqual(sb.x);
    expect(tb.x + tb.width).toBeLessThanOrEqual(sb.x + sb.width);
    // Nothing of the row is painted over it: the topmost element at its centre is the trigger itself.
    const hit = await page.evaluate(
      ([x, y]) => {
        const el = document.elementFromPoint(x!, y!);
        return el?.closest('button')?.getAttribute('aria-label') ?? null;
      },
      [tb.x + tb.width / 2, tb.y + tb.height / 2],
    );
    expect(hit).toBe(`Actions for ${number}`);
  }

  test('the trigger is visible and clickable without scrolling sideways, at scroll 0, halfway and at the end', async ({ page }) => {
    await gotoStory(page, STORY);
    const el = scroller(page);
    const max = await el.evaluate((s) => s.scrollWidth - s.clientWidth);
    expect(max, 'the table must be wider than the 375px container').toBeGreaterThan(100);
    for (const left of [0, Math.round(max / 2), max]) {
      await el.evaluate((s, l) => {
        s.scrollLeft = l;
      }, left);
      await expectTriggerReachable(page, THIRD.code);
    }
    // At scroll 0 a click opens its menu, and the table did not scroll to reach it.
    await el.evaluate((s) => {
      s.scrollLeft = 0;
    });
    await trigger(page, THIRD.code).click();
    await expect(menu(page)).toBeVisible();
    expect(await el.evaluate((s) => s.scrollLeft)).toBe(0);
  });

  test('a selected row: the sticky cell has the same background as the row', async ({ page }) => {
    await gotoStory(page, SELECTED_STORY);
    const row = table(page).locator('tbody tr[data-selected]');
    await expect(row).toHaveCount(1);
    const [rowBg, cellBg, otherCellBg] = await row.evaluate((tr) => [
      getComputedStyle(tr).backgroundColor,
      getComputedStyle(tr.lastElementChild!).backgroundColor,
      getComputedStyle(tr.children[1]!).backgroundColor,
    ]);
    expect(cellBg).toBe(rowBg);
    // Opaque: the content scrolled under it does not show through.
    expect(cellBg).not.toBe('rgba(0, 0, 0, 0)');
    expect(otherCellBg).toBe('rgba(0, 0, 0, 0)');
    // A row that is not selected: opaque too, and different from the selected tint.
    const plainBg = await table(page)
      .locator('tbody tr:not([data-selected])')
      .first()
      .evaluate((tr) => getComputedStyle(tr.lastElementChild!).backgroundColor);
    expect(plainBg).not.toBe('rgba(0, 0, 0, 0)');
    expect(plainBg).not.toBe(cellBg);
  });

  test('the header cell of the column stays above the body cells on a vertical scroll', async ({ page }) => {
    await gotoStory(page, STORY);
    const el = scroller(page);
    await el.evaluate((s) => {
      s.scrollTop = 200;
      s.scrollLeft = 100;
    });
    const th = table(page).getByRole('columnheader').last();
    const b = (await th.boundingBox())!;
    const hitIsHeader = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x!, y!)?.closest('th') !== null,
      [b.x + b.width / 2, b.y + b.height / 2],
    );
    expect(hitIsHeader).toBe(true);
  });
});

// The menu machinery of a row mounts when the row is first used (#1112, part 3). Until then the trigger is a plain
// button; the `id` that names the menu is written on it when the menu mounts, so a trigger without one is untouched.
const untouched = (l: Locator): Promise<boolean> => l.evaluate((el) => !el.hasAttribute('id'));

test.describe('List Report row actions: the menu mounted when the row is first used', () => {
  test('trigger and row keep their box when the menu mounts', async ({ page }) => {
    await gotoStory(page, STORY);
    const target = trigger(page, THIRD.code);
    const row = table(page).getByRole('row').filter({ has: target });
    expect(await untouched(target)).toBe(true);
    await target.evaluate((el) => {
      (window as unknown as { __trigger: Element }).__trigger = el;
    });
    const triggerBox = await target.boundingBox();
    const rowBox = await row.boundingBox();
    // The pointer crossing the row's text mounts nothing (opening the record from the row costs no menu)...
    const cell = (await row.getByRole('cell').first().boundingBox())!;
    await page.mouse.move(cell.x + 4, cell.y + cell.height / 2);
    await page.waitForTimeout(100);
    expect(await untouched(target)).toBe(true);
    // ...the pointer entering the actions cell, at its edge, mounts the menu.
    const actionsCell = (await row.getByRole('cell').last().boundingBox())!;
    await page.mouse.move(actionsCell.x + 1, actionsCell.y + 1, { steps: 4 });
    await expect.poll(() => untouched(target)).toBe(false);
    expect(await target.evaluate((el) => el === (window as unknown as { __trigger: Element }).__trigger)).toBe(true);
    expect(await target.boundingBox()).toEqual(triggerBox);
    expect(await row.boundingBox()).toEqual(rowBox);
    await expect(target).toHaveAttribute('aria-haspopup', 'menu');
    await expect(target).toHaveAttribute('aria-expanded', 'false');
    // And it opens at the first click, still the same node and box.
    await target.click();
    await expect(menu(page)).toBeVisible();
    expect(await target.evaluate((el) => el === (window as unknown as { __trigger: Element }).__trigger)).toBe(true);
    expect(await target.boundingBox()).toEqual(triggerBox);
  });

  for (const key of ['Enter', 'Space', 'ArrowDown'] as const) {
    test(`Tab then Enter, Space or ArrowDown opens an untouched row's menu at the first press (${key})`, async ({ page }) => {
      await gotoStory(page, STORY);
      const target = trigger(page, THIRD.code);
      expect(await untouched(target)).toBe(true);
      await tabTo(page, target);
      await page.keyboard.press(key);
      await expect(item(page, 'Duplicate')).toBeFocused();
      await expect(target).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Escape');
      await expect(menu(page)).toHaveCount(0);
      await expect(target).toBeFocused();
    });
  }

  test('a click on an untouched trigger, the pointer arriving on it directly, opens the menu at the first click', async ({ page }) => {
    await gotoStory(page, STORY);
    const target = trigger(page, ROWS[5]!.code);
    expect(await untouched(target)).toBe(true);
    const box = (await target.boundingBox())!;
    // One move from outside the table straight onto the trigger, then the press: no hover of the row before it.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.up();
    await expect(menu(page)).toBeVisible();
    await expect(page.getByRole('menu')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(target).toBeFocused();
  });

  test('a press on an untouched trigger released on another row opens its menu, which stays usable', async ({ page }) => {
    await gotoStory(page, STORY);
    const target = trigger(page, ROWS[1]!.code);
    expect(await untouched(target)).toBe(true);
    const box = (await target.boundingBox())!;
    const other = (await trigger(page, ROWS[4]!.code).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(other.x + other.width / 2, other.y + other.height / 2, { steps: 3 });
    await page.mouse.up();
    // As with a mounted menu: it opens on the press, and a release outside it does not close it.
    await expect(menu(page)).toHaveCount(1);
    await expect(target).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
    await trigger(page, ROWS[4]!.code).click();
    await expect(trigger(page, ROWS[4]!.code)).toHaveAttribute('aria-expanded', 'true');
  });

  test('a focus moved by a script to an untouched trigger (as returnFocusRef does): Enter opens the menu', async ({ page }) => {
    await gotoStory(page, STORY);
    const target = trigger(page, ROWS[6]!.code);
    expect(await untouched(target)).toBe(true);
    await target.evaluate((el) => (el as HTMLElement).focus());
    await page.keyboard.press('Enter');
    await expect(item(page, 'Duplicate')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(target).toBeFocused();
  });
});

test.describe('List Report row actions: the menu mounted when the row is first used, touch @touch', () => {
  test("a tap opens an untouched row's menu", async ({ page }) => {
    await gotoStory(page, STORY);
    const target = trigger(page, THIRD.code);
    expect(await untouched(target)).toBe(true);
    await target.tap();
    await expect(menu(page)).toBeVisible();
    await expect(target).toHaveAttribute('aria-expanded', 'true');
    await item(page, 'Duplicate').tap();
    await expect(menu(page)).toHaveCount(0);
    // Another untouched row: the first tap again.
    const next = trigger(page, ROWS[7]!.code);
    expect(await untouched(next)).toBe(true);
    await next.tap();
    await expect(menu(page)).toBeVisible();
    await expect(next).toHaveAttribute('aria-expanded', 'true');
  });
});
