import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations, settleMotion } from './helpers/a11y';
import { expectNoHorizontalOverflow } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

// #1201: the decisions on a record are in the footer, the other actions in the header; while the record is edited the
// footer holds "Cancel" and "Save" in the same room.
const LAYOUT = (name: string) => `floorplans-object-page-layout--${name}`;
// Without the play: each test starts from the page as it loads.
const STORY = LAYOUT('edit-or-approve-no-play');
const SCROLLER = '[data-object-page-scroller]';
const SIZES = [
  [375, 667],
  [768, 1024],
  [1280, 800],
] as const;

const header = (page: Page): Locator => page.locator(`${SCROLLER} > :has(h1)`);
const footer = (page: Page): Locator => page.locator('[data-object-page-footer]');
const button = (page: Page, name: string): Locator => footer(page).getByRole('button', { name, exact: true });
const edit = (page: Page): Locator => header(page).getByRole('button', { name: 'Edit' });
const question = (page: Page): Locator => page.getByRole('dialog', { name: /this record\?$/ });
/** By name: a button that is not available holds the text of its reason too. */
const expectSet = async (page: Page, names: string[]) => {
  const buttons = footer(page).getByRole('button');
  for (const [i, name] of names.entries()) await expect(buttons.nth(i)).toHaveAccessibleName(name);
  await expect(buttons).toHaveCount(names.length);
};

/** The calls of `onApprove`, `onReject` and `onSave` from now on, as the Actions panel gets them. */
async function recordCalls(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const w = window as unknown as {
      __calls: string[];
      __STORYBOOK_ADDONS_CHANNEL__: { on: (event: string, cb: (payload: { data: { name: string } }) => void) => void };
    };
    w.__calls = [];
    w.__STORYBOOK_ADDONS_CHANNEL__.on('storybook/actions/action-event', ({ data }) => w.__calls.push(data.name));
  });
  return () => page.evaluate(() => (window as unknown as { __calls: string[] }).__calls);
}

/** Every time the focus rests on nothing (the body), seen after each change of the page. */
async function watchFocus(page: Page): Promise<() => Promise<number>> {
  await page.evaluate(() => {
    const w = window as unknown as { __lost: number };
    w.__lost = 0;
    new MutationObserver(() => {
      if (document.activeElement === document.body) w.__lost += 1;
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  return () => page.evaluate(() => (window as unknown as { __lost: number }).__lost);
}

/**
 * Holds the answer of the saves: the story waits `HELD` milliseconds (its `saveDelay`), and that wait ends only when
 * `release` is called. `pending`: how many saves have not had their answer.
 */
const HELD = 2900;
async function holdSaves(page: Page) {
  await page.evaluate((held) => {
    const w = window as unknown as { __saves: (() => void)[]; setTimeout: (cb: () => void, ms?: number, ...rest: unknown[]) => unknown };
    const original = w.setTimeout.bind(window);
    w.__saves = [];
    w.setTimeout = (cb, ms, ...rest) => (ms === held ? w.__saves.push(cb) : original(cb, ms, ...rest));
  }, HELD);
  return {
    pending: () => page.evaluate(() => (window as unknown as { __saves: unknown[] }).__saves.length),
    release: () => page.evaluate(() => (window as unknown as { __saves: (() => void)[] }).__saves.splice(0).forEach((answer) => answer())),
  };
}

/** What must not change between the two sets: the bar, the scroller, and every section in the scrolled content. */
const placement = async (page: Page) => {
  await settleMotion(page);
  return page.evaluate((selector) => {
    const scroller = document.querySelector(selector)!;
    const box = (el: Element) => {
      const { top, bottom, left, right } = el.getBoundingClientRect();
      return [top, bottom, left, right];
    };
    return {
      bar: box(document.querySelector('[data-object-page-footer]')!),
      scroller: box(scroller),
      sections: [...scroller.querySelectorAll('section')].map((el) => el.getBoundingClientRect().top + scroller.scrollTop),
      header: box(scroller.querySelector(':scope > :has(h1)')!).slice(1, 2),
      scrollHeight: scroller.scrollHeight,
    };
  }, SCROLLER);
};

/**
 * Keeps the question on its way out until `release` is called: its exit animation does not move. It needs motion, so
 * the preference is set too.
 */
async function holdExit(page: Page) {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const style = await page.addStyleTag({ content: '[data-state="closed"] { animation-play-state: paused !important; }' });
  return { release: () => style.evaluate((el) => (el as Element).remove()) };
}

const ready = async (page: Page, args?: string) => {
  await expectPlayToPass(page, STORY, args);
  await expectSet(page, ['Reject', 'Approve']);
  await expect(question(page)).toHaveCount(0);
};

test.describe('Object Page: decisions in the footer (#1201)', () => {
  for (const [story, others] of [
    ['example', ['Edit']],
    ['overview', []],
    ['playground', ['Edit']],
    ['edit-or-approve-no-play', ['Edit']],
    ['many-actions', ['Request more information', 'Put on hold', 'Duplicate', 'Print the summary sheet']],
  ] as const) {
    for (const dir of ['ltr', 'rtl'] as const) {
      test(`${story}, ${dir}: the decisions are in the footer, the primary at the inline end, in the order of Tab @engines`, async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await gotoStory(page, LAYOUT(story));
        await page.evaluate((value) => (document.documentElement.dir = value), dir);
        await expect(page.getByRole('region', { name: 'Decision actions' })).toBeVisible();
        await expect(header(page).getByRole('button')).toHaveText([...others]);
        const buttons = footer(page).getByRole('button');
        await expect(buttons).toHaveText(['Reject', /^Approve/]);
        const actions = page.locator(`${SCROLLER} > :has(h1) button, [data-object-page-footer] button`);
        const filled = await actions.evaluateAll((all) => all.filter((el) => el.classList.contains('bg-rop-primary')).map((el) => el.textContent));
        expect(filled).toEqual([expect.stringMatching(/^Approve/)]);
        const [reject, approve, bar] = [(await buttons.nth(0).boundingBox())!, (await buttons.nth(1).boundingBox())!, (await footer(page).boundingBox())!];
        expect(reject.y).toBe(approve.y);
        if (dir === 'ltr') {
          expect(reject.x + reject.width).toBeLessThanOrEqual(approve.x);
          expect(bar.x + bar.width - approve.x - approve.width).toBeLessThanOrEqual(24);
        } else {
          expect(approve.x + approve.width).toBeLessThanOrEqual(reject.x);
          expect(approve.x - bar.x).toBeLessThanOrEqual(24);
        }
        await buttons.nth(0).focus();
        await page.keyboard.press('Tab');
        await expect(buttons.nth(1)).toBeFocused();
      });
    }
  }

  for (const [width, height] of SIZES) {
    for (const scrolled of [false, true]) {
      test(`the two sets change place and nothing moves, ${width}px${scrolled ? ', scrolled' : ''} @engines`, async ({ page }) => {
        await page.setViewportSize({ width, height: scrolled ? 400 : height });
        await ready(page);
        const toEdge = () => page.locator(SCROLLER).evaluate((el, end) => void (el.scrollTop = end ? el.scrollHeight : 0), scrolled);
        await toEdge();
        const before = await placement(page);
        await edit(page).click();
        await expectSet(page, ['Cancel', 'Save']);
        await expect(page.getByRole('region', { name: 'Save actions' })).toBeVisible();
        // The focus goes to the first field, which may scroll the page back.
        await toEdge();
        expect(await placement(page)).toEqual(before);
        await button(page, 'Cancel').click();
        await expectSet(page, ['Reject', 'Approve']);
        await toEdge();
        expect(await placement(page)).toEqual(before);
        await expectNoHorizontalOverflow(page.locator(SCROLLER));
      });
    }
  }

  test('with the keyboard: the focus goes to the first field, then back to "Edit" after "Cancel" and after "Save" @engines', async ({ page }) => {
    await ready(page);
    const lost = await watchFocus(page);
    const calls = await recordCalls(page);
    const name = page.getByRole('textbox', { name: 'Name' });
    for (const [end, saved] of [
      ['Cancel', false],
      ['Save', true],
    ] as const) {
      await edit(page).focus();
      await page.keyboard.press('Enter');
      await expect(name).toBeFocused();
      await expect(name).toBeEditable();
      const before = await name.inputValue();
      await page.keyboard.press('End');
      await page.keyboard.type(' 2');
      await expect(edit(page)).toHaveAttribute('aria-disabled', 'true');
      await button(page, end).focus();
      await page.keyboard.press('Enter');
      await expectSet(page, ['Reject', 'Approve']);
      await expect(edit(page)).toBeFocused();
      await expect(edit(page)).not.toHaveAttribute('aria-disabled');
      await expect(name).toHaveValue(saved ? `${before} 2` : before);
      await expect(name).not.toBeEditable();
    }
    await expect.poll(calls).toEqual(['onSave']);
    expect(await lost()).toBe(0);
  });

  test('a save that fails: the bar stays with its message and the focus; "Cancel" brings the decisions back without it @engines', async ({ page }) => {
    await ready(page, 'saveOutcome:error');
    await edit(page).click();
    const name = page.getByRole('textbox', { name: 'Name' });
    const saved = await name.inputValue();
    await name.fill('Another name');
    const lost = await watchFocus(page);
    await button(page, 'Save').focus();
    await page.keyboard.press('Enter');
    const message = footer(page).getByRole('status');
    // The tone, in words and in the colour of the icon.
    await expect(message).toHaveText(/^Error: The changes could not be saved\. Try again\./);
    await expect(message.locator('svg').first().locator('xpath=ancestor-or-self::*[contains(@class, "text-rop-error")]')).not.toHaveCount(0);
    await expectSet(page, ['Cancel', 'Save']);
    await expect(button(page, 'Save')).toBeFocused();
    await expect(button(page, 'Save')).not.toHaveAttribute('aria-disabled');
    await expect(name).toHaveValue('Another name');
    await expect(name).toBeEditable();
    await button(page, 'Cancel').focus();
    await page.keyboard.press('Enter');
    await expectSet(page, ['Reject', 'Approve']);
    await expect(footer(page)).not.toContainText('could not be saved');
    await expect(name).toHaveValue(saved);
    await expect(edit(page)).toBeFocused();
    // With nothing changed too: a save that failed does not end the edit.
    await page.keyboard.press('Enter');
    await expect(name).toBeFocused();
    await button(page, 'Save').focus();
    await page.keyboard.press('Enter');
    await expect(message).toHaveText(/^Error: The changes could not be saved\. Try again\./);
    await expectSet(page, ['Cancel', 'Save']);
    await expect(name).toBeEditable();
    await expect(button(page, 'Save')).toBeFocused();
    expect(await lost()).toBe(0);
  });

  test('while a save is in flight "Cancel" and "Save" are unavailable: "Cancel" drops nothing and a second "Save" sends nothing @engines', async ({ page }) => {
    await ready(page, `saveDelay:${HELD}`);
    const calls = await recordCalls(page);
    const saves = await holdSaves(page);
    await edit(page).click();
    const name = page.getByRole('textbox', { name: 'Name' });
    await name.fill('Another name');
    await button(page, 'Save').click();
    await expect.poll(saves.pending).toBe(1);
    for (const action of ['Cancel', 'Save']) {
      await expect(button(page, action)).toHaveAttribute('aria-disabled', 'true');
      await button(page, action).click({ force: true });
      await button(page, action).focus();
      await page.keyboard.press('Enter');
      await expectSet(page, ['Cancel', 'Save']);
      await expect(name).toHaveValue('Another name');
      await expect(name).toBeEditable();
      expect(await saves.pending()).toBe(1);
    }
    await saves.release();
    await expectSet(page, ['Reject', 'Approve']);
    await expect(name).toHaveValue('Another name');
    await expect(edit(page)).toBeFocused();
    await expect.poll(calls).toEqual(['onSave']);
  });

  for (const end of ['Save', 'Cancel'] as const) {
    test(`a text typed while a save is in flight is not saved, so the edit goes on until "${end}" @engines`, async ({ page }) => {
      await ready(page, `saveDelay:${HELD}`);
      const calls = await recordCalls(page);
      const saves = await holdSaves(page);
      await edit(page).click();
      const name = page.getByRole('textbox', { name: 'Name' });
      const before = await name.inputValue();
      await page.keyboard.press('End');
      await page.keyboard.type(' v2');
      await button(page, 'Save').click();
      await expect.poll(saves.pending).toBe(1);
      await name.click();
      await page.keyboard.press('End');
      await page.keyboard.type(' late');
      await saves.release();
      // The save has ended: the header has what was saved, the field what was typed, still editable and with the focus.
      await expect(header(page).getByText(`${before} v2`, { exact: true })).toBeVisible();
      await expect(button(page, 'Save')).not.toHaveAttribute('aria-disabled');
      await expectSet(page, ['Cancel', 'Save']);
      await expect(name).toHaveValue(`${before} v2 late`);
      await expect(name).toBeEditable();
      await expect(name).toBeFocused();
      await button(page, end).click();
      if (end === 'Save') {
        await expect.poll(saves.pending).toBe(1);
        await saves.release();
      }
      await expectSet(page, ['Reject', 'Approve']);
      const last = end === 'Save' ? `${before} v2 late` : `${before} v2`;
      await expect(name).toHaveValue(last);
      await expect(name).not.toBeEditable();
      await expect(header(page).getByText(last, { exact: true })).toBeVisible();
      await expect(edit(page)).toBeFocused();
      await expect.poll(calls).toEqual(end === 'Save' ? ['onSave', 'onSave'] : ['onSave']);
    });
  }

  test('when a save ends the focus stays on the field the user has moved to, and goes to "Edit" when it is on nothing @engines', async ({ page }) => {
    await ready(page, `saveDelay:${HELD}`);
    const saves = await holdSaves(page);
    const notes = page.getByRole('textbox', { name: 'Notes' });
    for (const moved of [true, false]) {
      await edit(page).click();
      await page.keyboard.type('New ');
      await button(page, 'Save').click();
      await expect.poll(saves.pending).toBe(1);
      await notes.focus();
      if (!moved) await notes.blur();
      await saves.release();
      await expectSet(page, ['Reject', 'Approve']);
      await expect(notes).not.toBeEditable();
      await expect(moved ? notes : edit(page)).toBeFocused();
    }
  });

  test('a new value in the Controls does not drop the edit', async ({ page }) => {
    await ready(page);
    await edit(page).click();
    const name = page.getByRole('textbox', { name: 'Name' });
    await name.fill('Another name');
    await page.evaluate((storyId) => {
      const { __STORYBOOK_ADDONS_CHANNEL__: channel } = window as unknown as { __STORYBOOK_ADDONS_CHANNEL__: { emit: (event: string, payload: unknown) => void } };
      channel.emit('updateStoryArgs', { storyId, updatedArgs: { title: 'Another title' } });
    }, STORY);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Another title');
    await expectSet(page, ['Cancel', 'Save']);
    await expect(name).toHaveValue('Another name');
    await expect(name).toBeEditable();
  });

  test('a decision that is not available stays focusable, says why and asks nothing @engines', async ({ page }) => {
    await ready(page, 'approvalBlocked:!true');
    const calls = await recordCalls(page);
    const approve = button(page, 'Approve');
    await button(page, 'Reject').focus();
    await page.keyboard.press('Tab');
    await expect(approve).toBeFocused();
    await expect(approve).toHaveAttribute('aria-disabled', 'true');
    await expect(approve).toHaveAccessibleDescription('Only the owner of the record can approve it.');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await approve.click({ force: true });
    await expect(question(page)).toHaveCount(0);
    // The other decision still asks.
    await button(page, 'Reject').click();
    await expect(question(page)).toBeVisible();
    expect(await calls()).toEqual([]);
  });

  for (const [name, confirmLabel] of [
    ['Approve', 'Approve record'],
    ['Reject', 'Reject record'],
  ] as const) {
    test(`"${name}" asks first: leaving the question decides nothing and the focus comes back @engines`, async ({ page }) => {
      await ready(page);
      const calls = await recordCalls(page);
      const decision = button(page, name);
      const status = header(page).getByRole('status');
      for (const leave of ['Escape', 'Enter'] as const) {
        await decision.click();
        await expect(question(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
        await page.keyboard.press(leave);
        await expect(question(page)).toHaveCount(0);
        await expect(decision).toBeFocused();
      }
      // A key pressed twice on the button: the second press leaves the question.
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await expect(question(page)).toHaveCount(0);
      await expect(decision).toBeFocused();
      expect(await calls()).toEqual([]);
      await expect(status).toHaveText('Pending');
      await expect(edit(page)).not.toHaveAttribute('aria-disabled');
      await decision.click();
      await expect(question(page).getByRole('button', { name: confirmLabel })).toBeVisible();
      await expectNoA11yViolations(page);
    });
  }

  for (const [width, height] of [
    [375, 667],
    [1280, 800],
  ] as const) {
    for (const [name, confirmLabel, call, outcome, tone] of [
      ['Approve', 'Approve record', 'onApprove', 'Approved', 'success'],
      ['Reject', 'Reject record', 'onReject', 'Rejected', 'error'],
    ] as const) {
      for (const by of ['pointer', 'keyboard'] as const) {
        test(`"${name}" confirmed by ${by}, ${width}px: the status, no decision left, "Edit" unavailable, the focus on the title @engines`, async ({ page }) => {
          await page.setViewportSize({ width, height });
          await ready(page);
          const calls = await recordCalls(page);
          const status = header(page).getByRole('status');
          await expect(status).toHaveText('Pending');
          const announcer = (await status.elementHandle())!;
          const before = await placement(page);
          const editBox = await edit(page).boundingBox();
          const decision = button(page, name);
          if (by === 'pointer') {
            // The second press of the double click finds the question closing, or gone.
            await decision.click();
            await question(page).getByRole('button', { name: confirmLabel }).dblclick();
          } else {
            await decision.focus();
            await page.keyboard.press('Enter');
            // "Approve" is confirmed by the button with the first focus on "Cancel": Tab to it.
            const confirmButton = question(page).getByRole('button', { name: confirmLabel });
            await expect(question(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
            await page.keyboard.press('Tab');
            await expect(confirmButton).toBeFocused();
            await page.keyboard.press('Enter');
            await page.keyboard.press('Enter');
          }
          await expect(status).toHaveText(outcome);
          // The same region as before, so the change is announced.
          expect(await announcer.evaluate((el) => el.isConnected)).toBe(true);
          await expect(status.locator(':scope > span')).toHaveClass(new RegExp(`outline-rop-${tone}`));
          await expect(question(page)).toHaveCount(0);
          await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
          await expect(page.locator('[data-object-page-footer]')).toBeHidden();
          await expect(page.getByRole('button', { name: /^(Approve|Reject)/ })).toHaveCount(0);
          await expect(edit(page)).toHaveAttribute('aria-disabled', 'true');
          await expect(edit(page)).toHaveAccessibleDescription(`The record has been ${outcome.toLowerCase()}: it can no longer be edited.`);
          // Nothing moves: the hidden bar keeps its room.
          expect(await placement(page)).toEqual(before);
          expect(await edit(page).boundingBox()).toEqual(editBox);
          await expectNoHorizontalOverflow(page.locator(SCROLLER));
          await edit(page).click({ force: true });
          const fields = page.getByRole('textbox');
          await expect(fields).toHaveCount(5);
          for (const field of await fields.all()) await expect(field).not.toBeEditable();
          await expect.poll(calls).toEqual([call]);
          await expectNoA11yViolations(page);
        });
      }
    }
  }

  // Safari does not focus a button on click: `click()` on the element does not either. The question then has no opener to
  // give the focus back to, and the title takes it.
  test('a press that does not focus the decision: the focus ends on the title, never on the page body @engines', async ({ page }) => {
    await ready(page);
    const press = () => button(page, 'Approve').evaluate((el) => (el as HTMLButtonElement).click());
    const title = page.getByRole('heading', { level: 1 });
    await press();
    await question(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(question(page)).toHaveCount(0);
    await expect(title).toBeFocused();
    await expect(header(page).getByRole('status')).toHaveText('Pending');
    await press();
    await question(page).getByRole('button', { name: 'Approve record' }).click();
    await expect(header(page).getByRole('status')).toHaveText('Approved');
    await expect(title).toBeFocused();
  });

  // Safari gives the focus to the nearest ancestor that takes it, the bar, and not to the pressed button: the bar is then
  // the opener. It is `inert` once the decision is taken.
  test('a press that focuses the bar: the focus comes back to it after "Cancel", and goes to the title once decided @engines', async ({ page }) => {
    await ready(page);
    const press = async () => {
      await footer(page).focus();
      await button(page, 'Approve').evaluate((el) => (el as HTMLButtonElement).click());
      await expect(question(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
    };
    await press();
    await question(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(question(page)).toHaveCount(0);
    await expect(footer(page)).toBeFocused();
    await press();
    await question(page).getByRole('button', { name: 'Approve record' }).click();
    await expect(header(page).getByRole('status')).toHaveText('Approved');
    await expect(footer(page)).toHaveAttribute('inert', '');
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  });

  test('a second press where the decision was, while the question closes, asks nothing more @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await ready(page);
    const calls = await recordCalls(page);
    const at = (await button(page, 'Approve').boundingBox())!;
    const exit = await holdExit(page);
    await button(page, 'Approve').click();
    await question(page).getByRole('button', { name: 'Approve record' }).click();
    // The decisions are gone already, the panel still on its way out.
    const panel = page.locator('[role="dialog"]');
    await expect(footer(page).locator('button')).toHaveCount(0);
    await expect(panel).toHaveCount(1);
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
    await expect(panel).toHaveCount(1);
    await exit.release();
    await expect(panel).toHaveCount(0);
    await expect(header(page).getByRole('status')).toHaveText('Approved');
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await expect.poll(calls).toEqual(['onApprove']);
  });

  // A screen reader does not announce a change under `aria-hidden` or `inert`, and the question hides the page around it
  // until it has left.
  test('the outcome is announced: when the status changes nothing above it is hidden from screen readers @engines', async ({ page }) => {
    await ready(page);
    const exit = await holdExit(page);
    const status = header(page).getByRole('status');
    await status.evaluate((region) => {
      const w = window as unknown as { __changes: { text: string | null; hidden: string[]; leaving: boolean }[] };
      w.__changes = [];
      new MutationObserver(() => {
        const hidden: string[] = [];
        for (let el: Element | null = region; el; el = el.parentElement)
          if (el.getAttribute('aria-hidden') === 'true' || el.hasAttribute('inert')) hidden.push(el.tagName);
        w.__changes.push({ text: region.textContent, hidden, leaving: !!document.querySelector('[role="dialog"]') });
      }).observe(region, { subtree: true, childList: true, characterData: true });
    });
    await button(page, 'Approve').click();
    await question(page).getByRole('button', { name: 'Approve record' }).click();
    await expect(footer(page).locator('button')).toHaveCount(0);
    const changes = await page.evaluate(() => (window as unknown as { __changes: { text: string | null }[] }).__changes);
    expect(changes.at(-1)?.text).toBe('Approved');
    expect(changes).toEqual(changes.map(({ text }) => ({ text, hidden: [], leaving: true })));
    await exit.release();
    await expect(page.locator('[role="dialog"]')).toHaveCount(0);
  });

  // The page offers the decisions to whoever opens the story; with every value of its Controls its play, and the one of
  // the decided story, pass.
  for (const args of [undefined, 'approvalBlocked:!true', 'saveOutcome:error']) {
    const [decision, confirmLabel, outcome] =
      args === 'approvalBlocked:!true' ? ['Reject', 'Reject record', 'Rejected'] : ['Approve', 'Approve record', 'Approved'];
    test(`the story ends with the decisions open and the decided one with the record ${outcome.toLowerCase()}, ${args ?? 'default arguments'} @engines`, async ({ page }) => {
      await expectPlayToPass(page, LAYOUT('edit-or-approve'), args);
      await expectSet(page, ['Reject', 'Approve']);
      await expect(header(page).getByRole('status')).toHaveText('Pending');
      await expect(question(page)).toHaveCount(0);
      await button(page, decision).click();
      await question(page).getByRole('button', { name: confirmLabel }).click();
      await expect(header(page).getByRole('status')).toHaveText(outcome);
      await expectPlayToPass(page, LAYOUT('edit-or-approve-decided'), args);
      await expect(header(page).getByRole('status')).toHaveText(outcome);
      await expect(footer(page)).toBeHidden();
    });
  }

  for (const [width, height] of SIZES) {
    // `saveDelay:0`: the decisions are back before the second press, the worst case.
    for (const [first, then, calls] of [
      ['Cancel', 'Reject', []],
      ['Save', 'Approve', ['onSave']],
    ] as const) {
      test(`a double click on "${first}" decides nothing, though "${then}" takes its place, ${width}px @engines`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await ready(page, 'saveDelay:0');
        const recorded = await recordCalls(page);
        await edit(page).click();
        await page.getByRole('textbox', { name: 'Name' }).fill('Another name');
        const at = (await button(page, first).boundingBox())!;
        const spot = [at.x + at.width / 2, at.y + at.height / 2] as const;
        const under = () => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.textContent, spot);
        expect(await under()).toBe(first);
        await page.mouse.move(...spot);
        await page.mouse.down();
        await page.mouse.up();
        await expectSet(page, ['Reject', 'Approve']);
        expect(await under(), 'the decision is under the pointer').toBe(then);
        await page.mouse.down({ clickCount: 2 });
        await page.mouse.up({ clickCount: 2 });
        // The second press opens the question, which waits: nothing under the pointer or the focus confirms it.
        await expect(question(page)).toBeVisible();
        await expect(question(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
        await settleMotion(page);
        expect(await under()).toBeUndefined();
        expect(await recorded()).toEqual(calls);
        await page.keyboard.press('Escape');
        await expect(question(page)).toHaveCount(0);
        await expect(button(page, then)).toBeFocused();
        await expectSet(page, ['Reject', 'Approve']);
        expect(await recorded()).toEqual(calls);
      });
    }
  }

  test('a double click as the browser sends it, on "Cancel" and on "Save", decides nothing @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await ready(page, 'saveDelay:0');
    const recorded = await recordCalls(page);
    for (const [name, calls] of [
      ['Cancel', []],
      ['Save', ['onSave']],
    ] as const) {
      await edit(page).click();
      await button(page, name).dblclick();
      // Not by role: with the question open the bar is out of the accessibility tree.
      await expect(footer(page).locator('button')).toHaveText(['Reject', 'Approve']);
      // No question where the second click came before the change of the buttons; otherwise it is left here.
      if (await question(page).count()) await page.keyboard.press('Escape');
      await expect(question(page)).toHaveCount(0);
      await expectSet(page, ['Reject', 'Approve']);
      expect(await recorded()).toEqual(calls);
      await expect(page.locator('body')).not.toBeFocused();
    }
  });

  // The keyboard is a stand-in for the visual viewport, as in e2e/object-page-keyboard-footer.spec.ts: chromium only.
  test('with the on-screen keyboard open the last field is above it and above the bar', async ({ page }) => {
    await page.addInitScript(() => {
      let keyboard = 0;
      const viewport = Object.defineProperties(new EventTarget(), {
        ...Object.fromEntries(['offsetTop', 'offsetLeft', 'pageTop', 'pageLeft'].map((name) => [name, { value: 0 }])),
        scale: { value: 1 },
        height: { get: () => window.innerHeight - keyboard },
        width: { get: () => window.innerWidth },
      });
      Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
      Object.assign(window, {
        __setKeyboard: (px: number) => {
          keyboard = px;
          viewport.dispatchEvent(new Event('resize'));
        },
      });
    });
    await page.setViewportSize({ width: 375, height: 667 });
    await ready(page);
    await edit(page).click();
    const notes = page.getByRole('textbox', { name: 'Notes' });
    await notes.focus();
    const bottom = () => notes.evaluate((el) => el.getBoundingClientRect().bottom);
    const bar = (await footer(page).boundingBox())!;
    expect(await bottom()).toBeLessThanOrEqual(bar.y);
    const keyboard = 300;
    expect(await bottom(), 'the keyboard would cover it').toBeGreaterThan(667 - keyboard);
    await page.evaluate((px) => (window as unknown as { __setKeyboard: (px: number) => void }).__setKeyboard(px), keyboard);
    await expect.poll(bottom).toBeLessThanOrEqual(667 - keyboard);
    expect(await notes.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThan(0);
    await expect(notes).toBeFocused();
    await expectSet(page, ['Cancel', 'Save']);
  });

  test('at the end of the page the last content is above the footer @engines', async ({ page }) => {
    for (const [width, height] of [[320, 568], [412, 830], [1280, 800]] as const) {
      await page.setViewportSize({ width, height });
      await gotoStory(page, LAYOUT('overview'));
      await page.locator(SCROLLER).evaluate((el) => void (el.scrollTop = el.scrollHeight));
      await settleMotion(page);
      const last = (await page.getByText('Visible to the team only.').boundingBox())!;
      const bar = (await footer(page).boundingBox())!;
      expect(last.y + last.height).toBeLessThanOrEqual(bar.y);
      expect(bar.y + bar.height).toBeLessThanOrEqual(height);
    }
  });
});
