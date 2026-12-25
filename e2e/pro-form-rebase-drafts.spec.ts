import { expect, test, type Page } from '@playwright/test';
import { expectPlayToPass, gotoStory } from './helpers/story';

// `Pro/Patterns/Form rebase` › "Typing during an update" (#1092): drafts of a NumberInput and a DatePicker reported to
// `useFormRebase`, a server update that arrives while the user types. The update and the save are timers: `page.clock`
// drives them. The server update raises the quantity by 10. In the default mode a test starts where the play function
// ends (Quantity and the server at 20, nothing to resolve), so the update brings 30; with `slowTransition` the play does
// nothing, and the update brings 20 over the saved 10.
const STORY = 'pro-patterns-form-rebase--typing-during-an-update';

const quantity = (page: Page) => page.getByRole('spinbutton', { name: 'Quantity' });
const serverValueButton = (page: Page) => page.getByRole('button', { name: 'Use server value for Quantity' });
const conflictItems = (page: Page) => page.getByRole('list', { name: 'Conflicts' }).getByRole('listitem');

/** After the play: a frozen clock, `42` typed in Quantity, the update scheduled (it arrives 2 s after the press). */
async function typeAndScheduleUpdate(page: Page, { args, start = '20' }: { args?: string; start?: string } = {}) {
  await gotoStory(page, STORY, args);
  await expect(quantity(page)).toHaveValue(start);
  await expect(serverValueButton(page)).toHaveCount(0);
  // Frozen: time moves only with `runFor`, however long the typing takes.
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await quantity(page).click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('42');
  // The press does not take the focus from the field.
  await page.getByRole('group', { name: 'Demo' }).getByRole('button', { name: 'Server update in 2 s' }).click();
  await expect(quantity(page)).toBeFocused();
}

test.describe('Pro/Patterns/Form rebase: Typing during an update', () => {
  test('the play function passes (type 42, the update arrives, Tab: a conflict, then the server value)', async ({ page }) => {
    await expectPlayToPass(page, STORY);
  });

  test('typing during an update: a conflict on leaving the field', async ({ page }) => {
    await typeAndScheduleUpdate(page);
    await page.clock.runFor(1999);
    await expect(page.getByText('Quantity was updated.', { exact: true })).toHaveCount(0);
    await page.clock.runFor(1);

    // The update is applied under the text being typed: the notice says so, the text and the focus stay.
    await expect(page.getByText('Quantity was updated.', { exact: true })).toBeVisible();
    await expect(quantity(page)).toHaveValue('42');
    await expect(quantity(page)).toBeFocused();
    await expect(serverValueButton(page)).toHaveCount(0);

    // Leaving the field with 42 over the server's 30: a conflict, not a silent overwrite.
    await page.keyboard.press('Tab');
    await expect(serverValueButton(page)).toBeVisible();
    await expect(conflictItems(page)).toHaveCount(1);
    await expect(conflictItems(page)).toContainText('42');
    await expect(conflictItems(page)).toContainText('30');
    await expect(quantity(page)).toHaveValue('42');

    await serverValueButton(page).click();
    await expect(quantity(page)).toHaveValue('30');
    await expect(serverValueButton(page)).toHaveCount(0);
  });

  test('Save pressed with the pointer while typing: the conflict shows during the save, which keeps the typed value', async ({ page }) => {
    await typeAndScheduleUpdate(page);
    await page.clock.runFor(2000);
    await expect(page.getByText('Quantity was updated.', { exact: true })).toBeVisible();
    await expect(quantity(page)).toHaveValue('42');

    // The press blurs the field (the commit opens the conflict), then the click saves.
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    await expect(serverValueButton(page)).toBeVisible();
    await expect(conflictItems(page)).toHaveCount(1);
    await expect(quantity(page)).toHaveValue('42');

    // The save (1 s) succeeds with the user's value and closes the conflict.
    await page.clock.runFor(1000);
    await expect(page.getByRole('button', { name: 'Save' })).toBeEnabled();
    await expect(serverValueButton(page)).toHaveCount(0);
    await expect(quantity(page)).toHaveValue('42');
  });

  test('a value still in its transition when the update arrives: kept, and a conflict', async ({ page }) => {
    await typeAndScheduleUpdate(page, { args: 'slowTransition:!true', start: '10' });
    await page.clock.runFor(1500);
    // Leaving the field commits 42 in a transition that React renders 1 s later, after the update (at 2 s).
    await page.keyboard.press('Tab');
    await expect(page.getByText('Applying the change…')).toBeVisible();
    await page.clock.runFor(500);

    // The update arrived with 42 still in the transition: kept as the user's value, a conflict.
    await expect(page.getByText('Applying the change…')).toBeVisible();
    await expect(serverValueButton(page)).toBeVisible();
    await expect(conflictItems(page)).toHaveCount(1);
    await expect(conflictItems(page)).toContainText('42');
    await expect(conflictItems(page)).toContainText('20');
    await expect(quantity(page)).toHaveValue('42');

    // The transition lands: nothing changes.
    await page.clock.runFor(500);
    await expect(page.getByText('Applying the change…')).toHaveCount(0);
    await expect(quantity(page)).toHaveValue('42');
    await expect(conflictItems(page)).toHaveCount(1);
  });
});

// The internal story `HiddenPanelFixture`: a panel hidden by `<Activity>` from the keyboard, with the focus in the field.
// The browser fires `blur` after the hiding, so the field commits its text then, when its draft may have been reported as
// ended already. The order of the reports depends on the engine: these run in the three of them.
test.describe('A draft in a panel hidden with the focus in the field', { tag: '@engines' }, () => {
  const FIXTURE = 'pro-patterns-form-rebase--hidden-panel-fixture';
  const CONTROLS = [
    { control: 'NumberInput', role: 'spinbutton', label: 'Quantity', typed: '42', theirs: '20', mine: '42', server: '20', savedAs: '"qty":42,"due"' },
    { control: 'DatePicker', role: 'textbox', label: 'Due date', typed: '03/15/2026', theirs: '02/20/2026', mine: '2026-03-15', server: '2026-02-20', savedAs: '"due":"2026-03-15"' },
    // In a row the update also moves.
    // The last field of the panel: with the panel hidden and the rows moved, no other field or conflict follows it.
    { control: 'NumberInput in a row', role: 'spinbutton', label: 'Quantity of row a', typed: '42', theirs: '5', mine: '42', server: '5', savedAs: '{"id":"a","qty":42}', last: true },
  ] as const;

  for (const { control, role, label, typed, theirs, mine, server, savedAs, ...rest } of CONTROLS) {
    const field = (page: Page) => page.getByRole(role, { name: label, exact: true });
    const type = async (page: Page, story = FIXTURE) => {
      await gotoStory(page, story);
      await field(page).click();
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.type(typed);
    };
    /** The panel shown again: the typed text, and once the field is left for good one conflict, with the server's value. */
    const expectConflict = async (page: Page) => {
      await page.keyboard.press('F8');
      await expect(field(page)).toHaveValue(typed);
      await field(page).focus();
      await page.keyboard.press('Tab');
      // The field is left for good: a Tab that does not move the focus fails here, not on the missing conflict.
      await expect(field(page)).not.toBeFocused();
      await expect(conflictItems(page)).toHaveCount(1);
      await page.getByRole('button', { name: /^Use server value for / }).click();
      await expect(field(page)).toHaveValue(theirs);
      await expect(conflictItems(page)).toHaveCount(0);
    };

    test(`${control}: typed, updated, then hidden: a conflict`, async ({ page }) => {
      await type(page);
      await page.keyboard.press('F9');
      // The update is applied (row b now comes first), the text stays.
      await expect(page.getByRole('spinbutton', { name: /^Quantity of row/ }).first()).toHaveAccessibleName('Quantity of row b');
      await expect(field(page)).toHaveValue(typed);
      // (Back in the field, if the move of its row took the focus from it.)
      await field(page).focus();
      await page.keyboard.press('F8');
      await expect(field(page)).toBeHidden();
      // At once, with the panel still hidden.
      await expect(conflictItems(page)).toHaveCount(1);
      await expectConflict(page);
    });

    test(`${control}: hidden in the same moment as the update: a conflict`, async ({ page }) => {
      await type(page);
      await page.keyboard.press('F10');
      await expect(field(page)).toBeHidden();
      // The panel is shown again only once the focus has left the hidden field, as the name of the case says: the browser
      // takes it in a later frame, with a `blur`, or React moves the row first and it goes with no `blur`. This wait does
      // not tell the two orders apart: the conflict may be open here, or open when the panel is shown.
      await page.waitForFunction(() => document.activeElement === document.body);
      // (In the row, Chromium may keep the draft: it can take the focus from a row that moves with no event.)
      await expectConflict(page);
    });

    /** The rare order of the case above, forced: the hidden field gets no `blur`, so nothing is committed while hidden. */
    const hideWithNoBlur = async (page: Page) => {
      await field(page).evaluate((input) => {
        const discard = (event: Event) => {
          if (event.target === input && input.getClientRects().length === 0) event.stopImmediatePropagation();
        };
        window.addEventListener('blur', discard, true);
        window.addEventListener('focusout', discard, true);
      });
      await page.keyboard.press('F10');
      await expect(field(page)).toBeHidden();
      await page.waitForFunction(() => document.activeElement === document.body);
      // The order is forced: no commit, so no conflict yet.
      await expect(conflictItems(page)).toHaveCount(0);
    };

    test(`${control}: hidden with no blur, then shown: the text is committed without going back in the field, a conflict`, async ({ page }) => {
      await type(page);
      await hideWithNoBlur(page);
      await page.keyboard.press('F8');
      await expect(field(page)).toHaveValue(typed);
      await expect(field(page)).not.toBeFocused();
      await expect(conflictItems(page)).toHaveCount(1);
      await expect(conflictItems(page)).toContainText(mine);
      await expect(conflictItems(page)).toContainText(server);
      // Something else is used: still one conflict, and the field and the form agree on the user's value.
      await page.getByRole('button', { name: 'After the form' }).click();
      await expect(conflictItems(page)).toHaveCount(1);
      await expect(field(page)).toHaveValue(typed);
      await page.getByRole('button', { name: /^Use server value for / }).click();
      await expect(field(page)).toHaveValue(theirs);
      await expect(conflictItems(page)).toHaveCount(0);
    });

    test(`${control}: hidden with no blur, then shown and saved with the Object Page: the value on screen`, async ({ page }) => {
      await type(page, 'pro-patterns-form-rebase--hidden-panel-save-fixture');
      await hideWithNoBlur(page);
      await page.keyboard.press('F8');
      await expect(field(page)).toHaveValue(typed);
      // The text alone makes the form dirty, so the save bar is there.
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByRole('status', { name: 'Saved record' })).toContainText(savedAs);
      await expect(field(page)).toHaveValue(typed);
    });

    // Nothing is forced here. The panel changes places in the update that hides it, so its fields leave the document with
    // the focus: no engine gives the field a `blur` it hears. Without the commit the save bar never shows.
    for (const focus of ['nowhere', 'on another element'] as const) {
      test(`${control}: the panel moved as it is hidden, shown with the focus ${focus}, saved: the value on screen`, async ({ page }) => {
        await type(page, 'pro-patterns-form-rebase--hidden-panel-save-fixture');
        await page.keyboard.press('F7');
        await expect(field(page)).toBeHidden();
        await page.waitForFunction(() => document.activeElement === document.body);
        const after = page.getByRole('button', { name: 'After the form' });
        if (focus === 'on another element') await after.focus();
        await page.keyboard.press('F8');
        await expect(field(page)).toHaveValue(typed);
        if (focus === 'on another element') await expect(after).toBeFocused();
        else await expect(field(page)).not.toBeFocused();
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(page.getByRole('status', { name: 'Saved record' })).toContainText(savedAs);
        await expect(field(page)).toHaveValue(typed);
        await expect(conflictItems(page)).toHaveCount(0);
      });
    }

    if ('last' in rest) {
      // As above, then in the field again and out of it with the Tab of `expectConflict`, which needs a next stop after it:
      // the text committed when the panel was shown is not committed twice.
      test(`${control}: hidden with no blur, then shown and left with Tab: a conflict`, async ({ page }) => {
        await type(page);
        await hideWithNoBlur(page);
        await expectConflict(page);
      });
    }
  }
});
