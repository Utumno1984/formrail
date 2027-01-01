import { expect, test, type Locator, type Page } from '@playwright/test';
import { waitForOutsidePressArmed } from './helpers/overlay';
import { gotoStory } from './helpers/story';

// #1215: closed by a key or by the click of a mouse, an overlay gives the focus back in the task of that event. Where the
// test is about that task, every animation frame is held: the result does not depend on the machine.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

type Held = Window & { __held?: FrameRequestCallback[] | null };
const openFixture = async (page: Page) => {
  await page.addInitScript(() => {
    const w = window as Held;
    const original = w.requestAnimationFrame.bind(w);
    w.requestAnimationFrame = (run) => (w.__held ? w.__held.push(run) : original(run));
  });
  await gotoStory(page, 'internal-gesturefocusreturnfixture--manual');
};
const hold = (page: Page) => page.evaluate(() => void ((window as Held).__held = []));
/** Runs what was held; the frames are real again. */
const release = (page: Page) =>
  page.evaluate(() => {
    const held = (window as Held).__held ?? [];
    (window as Held).__held = null;
    held.forEach((run) => run(performance.now()));
  });
/** Two real frames: every return of the focus still pending has run. */
const frames = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
const item = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true });
const actions = (page: Page) => button(page, 'Actions');
const dateButton = (page: Page) => button(page, /Choose date/);
const dateField = (page: Page) => page.getByRole('textbox', { name: 'Due date' });
const day = (page: Page) => page.locator('[role="gridcell"]:focus');
const events = (page: Page) => page.getByRole('status', { name: 'Events', includeHidden: true });

const openWithKey = async (page: Page, opener: Locator, focused: Locator, key = 'Enter') => {
  await opener.focus();
  await page.keyboard.press(key);
  await expect(focused).toBeFocused();
};
const openActions = (page: Page) => openWithKey(page, actions(page), item(page, 'Copy'));
const openActionsWithMouse = async (page: Page) => {
  await actions(page).click();
  await waitForOutsidePressArmed(page, page.getByRole('menu'));
};

test.describe('the focus is back with every frame held', () => {
  const CASES = {
    Menu: { opener: actions, focused: (page: Page) => item(page, 'Copy'), key: 'Enter', layer: 'menu' },
    'DatePicker from its button': { opener: dateButton, focused: day, key: 'Enter', layer: 'dialog' },
    'DatePicker from its field': { opener: dateField, focused: day, key: 'Alt+ArrowDown', layer: 'dialog' },
    'Dialog without an exit animation': { opener: (page: Page) => button(page, 'Edit'), focused: (page: Page) => page.getByRole('textbox', { name: 'Name' }), key: 'Enter', layer: 'dialog' },
  } as const;
  for (const [name, { opener, focused, key, layer }] of Object.entries(CASES))
    for (const close of name.startsWith('Dialog') ? ['Escape'] : ['Escape', 'Enter', 'Space'])
      test(`${name}, ${close} @engines`, async ({ page }) => {
        await openFixture(page);
        for (let i = 0; i < 2; i += 1) {
          await openWithKey(page, opener(page), focused(page), key);
          const before = (await events(page).textContent())!;
          await hold(page);
          await page.keyboard.press(close);
          await expect(page.getByRole(layer)).toHaveCount(0);
          await expect(opener(page)).toBeFocused();
          await release(page);
          await frames(page);
          // The key did nothing else: no second press of the opener, no form sent, no text in the field.
          await expect(page.getByRole(layer)).toHaveCount(0);
          await expect(opener(page)).toBeFocused();
          await expect(events(page)).toHaveText(name === 'Menu' ? `${before} focus` : before);
          await expect(dateField(page)).toHaveValue('12/10/2026');
          if (name === 'Menu') await button(page, 'Before').focus();
        }
      });

  test('Menu and DatePicker, the click of a mouse on an item or on a day @engines', async ({ page }) => {
    await openFixture(page);
    for (let i = 0; i < 2; i += 1) {
      await openActionsWithMouse(page);
      await hold(page);
      await item(page, 'Copy').click();
      await expect(actions(page)).toBeFocused();
      await release(page);
      await openWithKey(page, dateButton(page), day(page));
      await hold(page);
      await day(page).click();
      await expect(dateButton(page)).toBeFocused();
      await release(page);
    }
  });

  for (const [tab, to] of [
    ['Tab', 'After'],
    ['Shift+Tab', 'Before'],
  ] as const)
    for (const how of ['key', 'mouse'] as const)
      test(`Menu opened by ${how}, ${tab}: on to the next control, never through the trigger @engines`, async ({ page }) => {
        await openFixture(page);
        for (let i = 0; i < 2; i += 1) {
          await (how === 'key' ? openActions(page) : openActionsWithMouse(page));
          const before = (await events(page).textContent())!;
          await hold(page);
          await page.keyboard.press(tab);
          await expect(button(page, to)).toBeFocused();
          await release(page);
          await frames(page);
          await expect(button(page, to)).toBeFocused();
          await expect(events(page)).toHaveText(before);
        }
      });
});

test('a key pressed at once after Escape reaches the trigger, twelve times in a row @engines', async ({ page }) => {
  await openFixture(page);
  await openActions(page);
  for (let i = 0; i < 12; i += 1) {
    await Promise.all([page.keyboard.press('Escape'), page.keyboard.press('ArrowDown')]);
    await expect(item(page, 'Copy'), `round ${i}`).toBeFocused();
  }
});

test('an Enter that closes a Dialog with its default still to run does not press the button again @engines', async ({ page }) => {
  await openFixture(page);
  const edit = button(page, 'Edit');
  for (let i = 0; i < 2; i += 1) {
    await openWithKey(page, edit, page.getByRole('textbox', { name: 'Name' }));
    await page.keyboard.press('Enter');
    await expect(edit).toBeFocused();
    await frames(page);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
});

for (const how of ['key', 'mouse'] as const)
  test(`a press outside a Menu opened by ${how}, also right after a key: one focus on the trigger and no blur @engines`, async ({ page }) => {
    await openFixture(page);
    for (const keyFirst of [false, true, false]) {
      await (how === 'key' ? openActions(page) : openActionsWithMouse(page));
      await waitForOutsidePressArmed(page, page.getByRole('menu'));
      const before = (await events(page).textContent())!;
      await page.mouse.move(700, 450);
      // Home does nothing on the trigger: sent together, Firefox can deliver the press first.
      await Promise.all([...(keyFirst ? [page.keyboard.press('Home')] : []), page.mouse.down()]);
      await page.mouse.up();
      await expect(page.getByRole('menu')).toHaveCount(0);
      await expect(actions(page)).toBeFocused();
      await frames(page);
      await expect(actions(page)).toBeFocused();
      await expect(events(page)).toHaveText(`${before} focus`);
      await button(page, 'Before').focus();
    }
  });

for (const how of ['key', 'mouse'] as const)
  for (const close of ['Escape', 'the mouse'] as const)
    test(`an item that opens a Dialog, by ${how}; closed by ${close}: the trigger takes the focus only at the end @engines`, async ({ page }) => {
      await openFixture(page);
      for (const [name, opening] of [
        ['Delete', ''],
        ['Delete', ''],
        // Opened in a timer, after the menu has given the focus back.
        ['Delete later', ' focus blur'],
      ] as const) {
        await (how === 'key' ? openActions(page) : openActionsWithMouse(page));
        const before = (await events(page).textContent())!;
        if (how === 'mouse') await item(page, name).click();
        else {
          await item(page, name).focus();
          await page.keyboard.press('Enter');
        }
        const keep = button(page, 'Keep');
        await expect(keep).toBeFocused();
        await frames(page);
        await expect(keep).toBeFocused();
        await expect(events(page)).toHaveText(before + opening);
        if (close === 'Escape') await page.keyboard.press('Escape');
        else await keep.click();
        await expect(actions(page)).toBeFocused();
        await frames(page);
        await expect(events(page)).toHaveText(`${before}${opening} focus`);
        await button(page, 'Before').focus();
      }
    });

for (const how of ['key', 'mouse'] as const)
  test(`the application moves the focus, by ${how}: from an effect the trigger has it back, from onCloseAutoFocus it stays @engines`, async ({ page }) => {
    await openFixture(page);
    for (let i = 0; i < 2; i += 1) {
      await (how === 'key' ? openActions(page) : openActionsWithMouse(page));
      if (how === 'mouse') await item(page, 'Go to the note').click();
      else {
        await item(page, 'Go to the note').focus();
        await page.keyboard.press('Enter');
      }
      await frames(page);
      await expect(actions(page)).toBeFocused();

      await openWithKey(page, button(page, 'More'), item(page, 'Print'));
      if (how === 'mouse') await item(page, 'Print').click();
      else await page.keyboard.press('Enter');
      await frames(page);
      await expect(button(page, 'Elsewhere')).toBeFocused();
    }
  });

// A finger. WebKit gives the `pointerdown` of a tap the type of a touch and its `click` the type of a mouse, so these run
// in the three engines; `hasTouch` is set here, not by a project.
test.describe('with a finger', () => {
  test.use({ hasTouch: true });

  test('a tap on a day gives the focus back in the frame, not inside the gesture @engines', async ({ page }) => {
    await openFixture(page);
    for (let i = 0; i < 2; i += 1) {
      await openWithKey(page, dateField(page), day(page), 'Alt+ArrowDown');
      await hold(page);
      await day(page).tap();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(dateField(page)).not.toBeFocused();
      await release(page);
      await expect(dateField(page)).toBeFocused();
    }
  });

  for (const [name, opener, focused, key, layer] of [
    ['Menu', actions, (page: Page) => item(page, 'Copy'), 'Enter', 'menu'],
    ['DatePicker', dateField, day, 'Alt+ArrowDown', 'dialog'],
  ] as const)
    test(`a tap outside a ${name} gives the focus back in the frame, not inside the gesture @engines`, async ({ page }) => {
      await openFixture(page);
      for (let i = 0; i < 2; i += 1) {
        await openWithKey(page, opener(page), focused(page), key);
        await waitForOutsidePressArmed(page, page.getByRole(layer));
        await hold(page);
        await page.touchscreen.tap(700, 450);
        await expect(page.getByRole(layer)).toHaveCount(0);
        await expect(opener(page)).not.toBeFocused();
        await release(page);
        await expect(opener(page)).toBeFocused();
      }
    });
});
