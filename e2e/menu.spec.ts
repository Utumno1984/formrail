import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { waitForOutsidePressArmed } from './helpers/overlay';
import { expectPlayToPass, gotoStory } from './helpers/story';

const STORY = (name: string) => `overlays-menu--${name}`;
const menuOf = (page: Page) => page.getByRole('menu');
// `includeHidden`: an open modal menu hides everything outside itself, the trigger included.
const trigger = (page: Page, name = 'More actions') => page.getByRole('button', { name, includeHidden: true });

async function bodyPointerEvents(page: Page): Promise<string> {
  return page.evaluate(() => document.body.style.pointerEvents);
}

test.describe('Overlays/Menu: stories play', () => {
  for (const name of [
    'playground',
    'loop-disabled',
    'open-with-groups',
    'near-right-edge',
    'opens-a-dialog',
    'inside-dialog',
    'inside-dialog-open',
    'inside-sheet',
    'external-state',
    'rtl',
    'menu-in-dialog-from-menu',
    'pointer-open-while-focus-elsewhere',
  ]) {
    test(`${name}: the play function passes`, async ({ page }) => {
      await expectPlayToPass(page, STORY(name));
    });
  }
});

test.describe('Menu: roles, keyboard, focus', () => {
  test('open menu has no axe violations and the right roles', async ({ page }) => {
    await gotoStory(page, STORY('playground'));
    await trigger(page).focus();
    await page.keyboard.press('ArrowDown');
    await expect(menuOf(page)).toBeVisible();
    await expect(menuOf(page)).toHaveAccessibleName('More actions');
    await expect(page.getByRole('group', { name: 'Edit' })).toBeVisible();
    await expect(page.getByRole('separator')).toHaveCount(1);
    await expectNoA11yViolations(page);
  });

  test('Tab closes the menu and moves on in the page; Shift+Tab goes back', async ({ page }) => {
    await gotoStory(page, STORY('external-state'));
    await trigger(page).focus();
    await page.keyboard.press('Enter');
    await expect(menuOf(page)).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(menuOf(page)).toHaveCount(0);
    // Nothing is tabbable after the trigger (the last control of the page): the focus leaves the
    // page, as it would have from the trigger itself; it is NOT bounced back to the trigger.
    await expect(trigger(page)).not.toBeFocused();
    await expect(page.locator('body')).toBeFocused();
    await trigger(page).focus();
    await page.keyboard.press('Enter');
    await expect(menuOf(page)).toBeVisible();
    await page.keyboard.press('Shift+Tab');
    await expect(menuOf(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Open from outside' })).toBeFocused();
  });

  test('loop: the arrows wrap by default and stop at the first / last item with loop off', async ({ page }) => {
    const item = (name: string) => page.getByRole('menuitem', { name });
    // The Playground's own play function runs first and leaves the menu closed (Rename is disabled
    // there, so the first enabled item is Duplicate).
    // Default (loop on): ArrowUp on the first item goes to the last one.
    await expectPlayToPass(page, STORY('playground'));
    await trigger(page).focus();
    await page.keyboard.press('ArrowDown');
    await expect(item('Duplicate')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(item('Delete…')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(item('Duplicate')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menuOf(page)).toHaveCount(0);
    // loop off (Controls: `loop`): the ends hold the focus.
    await expectPlayToPass(page, STORY('playground'), 'loop:!false');
    await trigger(page).focus();
    await page.keyboard.press('ArrowDown');
    await expect(item('Duplicate')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(item('Duplicate')).toBeFocused();
    await page.keyboard.press('End');
    await expect(item('Delete…')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(item('Delete…')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(item('Archive')).toBeFocused();
  });

  test('Escape from a click-opened menu returns the focus to the trigger', async ({ page }) => {
    await gotoStory(page, STORY('playground'));
    await trigger(page).click();
    await expect(menuOf(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menuOf(page)).toHaveCount(0);
    await expect(trigger(page)).toBeFocused();
  });

  test('click outside closes it, activates nothing underneath, focus back on the trigger', async ({ page }) => {
    await gotoStory(page, STORY('external-state'));
    await trigger(page).click();
    await expect(menuOf(page)).toBeVisible();
    // The same wait as for the tap on the trigger below (#714): the click outside is seen only once
    // Radix has armed its listener for it.
    await waitForOutsidePressArmed(page, menuOf(page));
    // Where "Open from outside" is: a click there must only close the menu, not reopen it.
    const box = (await page.getByRole('button', { name: 'Open from outside', includeHidden: true }).boundingBox())!;
    await page.mouse.click(box.x + 4, box.y + 4);
    await expect(menuOf(page)).toHaveCount(0);
    await page.waitForTimeout(150);
    await expect(menuOf(page)).toHaveCount(0);
    expect(await bodyPointerEvents(page)).not.toBe('none');
  });

  test('double click on the trigger: coherent final state, no pointer-events: none left', async ({ page }) => {
    await gotoStory(page, STORY('playground'));
    await trigger(page).dblclick();
    await page.waitForTimeout(300);
    // Whichever way it settled, the DOM agrees with itself: open <=> aria-expanded and inert page.
    const open = (await menuOf(page).count()) === 1;
    await expect(trigger(page)).toHaveAttribute('aria-expanded', String(open));
    if (open) await page.keyboard.press('Escape');
    await expect(menuOf(page)).toHaveCount(0);
    await expect.poll(() => bodyPointerEvents(page)).not.toBe('none');
    await trigger(page).click();
    await expect(menuOf(page)).toBeVisible();
  });

  test('a long menu scrolls inside; the item reached with the arrows stays visible', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 300 });
    await gotoStory(page, STORY('long-menu'));
    await trigger(page, 'Many actions').focus();
    await page.keyboard.press('ArrowDown');
    const menu = menuOf(page);
    await expect(menu).toBeVisible();
    const box = (await menu.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(300);
    expect(await menu.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    // The first item is focused when the menu opens; each press is awaited by its own result, so a
    // slow machine cannot outrun the focus (and a lost keypress is reported at the step it happened).
    await expect(page.getByRole('menuitem', { name: 'Action 1', exact: true })).toBeFocused();
    for (let i = 2; i <= 30; i++) {
      await page.keyboard.press('ArrowDown');
      await expect(page.getByRole('menuitem', { name: `Action ${i}`, exact: true })).toBeFocused();
    }
    const last = page.getByRole('menuitem', { name: 'Action 30' });
    await expect(last).toBeFocused();
    const m = (await menu.boundingBox())!;
    const l = (await last.boundingBox())!;
    expect(l.y).toBeGreaterThanOrEqual(m.y - 1);
    expect(l.y + l.height).toBeLessThanOrEqual(m.y + m.height + 1);
  });
});

// Ticket #463: a pointer press on the trigger does not move the focus to it (Radix prevents the
// press's default), so the element focused before the opening still has the focus when the menu
// opens. Closing must give the focus to the trigger anyway, never back to that element.
test.describe('Menu: focus return after a pointer opening while another control had the focus', () => {
  const save = (page: Page) => page.getByRole('button', { name: 'Save', includeHidden: true });
  // Each test waits for the story's own play function (it clicks the same controls) before driving the page.
  const STORY_ID = STORY('pointer-open-while-focus-elsewhere');

  for (const modal of [true, false]) {
    const args = modal ? undefined : 'modal:!false';
    test(`modal=${modal}: Escape returns the focus to the trigger, not to the control focused before`, async ({
      page,
    }) => {
      await expectPlayToPass(page, STORY_ID, args);
      await save(page).click();
      await expect(save(page)).toBeFocused();
      await trigger(page).click();
      await expect(menuOf(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(menuOf(page)).toHaveCount(0);
      await expect(trigger(page)).toBeFocused();
    });

    test(`modal=${modal}: an item chosen with the mouse returns the focus to the trigger`, async ({ page }) => {
      await expectPlayToPass(page, STORY_ID, args);
      await save(page).click();
      await expect(save(page)).toBeFocused();
      await trigger(page).click();
      await page.getByRole('menuitem', { name: 'Duplicate' }).click();
      await expect(menuOf(page)).toHaveCount(0);
      await expect(trigger(page)).toBeFocused();
    });

    test(`modal=${modal}: an item chosen with Enter returns the focus to the trigger`, async ({ page }) => {
      await expectPlayToPass(page, STORY_ID, args);
      await save(page).click();
      await expect(save(page)).toBeFocused();
      await trigger(page).click();
      await expect(menuOf(page)).toBeVisible();
      await page.keyboard.press('ArrowDown');
      await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(menuOf(page)).toHaveCount(0);
      await expect(trigger(page)).toBeFocused();
    });
  }

  test('Tab and Shift+Tab move on from the trigger, not from the control focused before', async ({ page }) => {
    await expectPlayToPass(page, STORY_ID);
    // Shift+Tab: the control before the trigger ("Save" itself here).
    await save(page).click();
    await trigger(page).click();
    await expect(menuOf(page)).toBeVisible();
    await page.keyboard.press('Shift+Tab');
    await expect(menuOf(page)).toHaveCount(0);
    await expect(save(page)).toBeFocused();
    // Tab: nothing tabbable after the trigger, the focus leaves the page (it is not returned anywhere).
    await trigger(page).click();
    await expect(menuOf(page)).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(menuOf(page)).toHaveCount(0);
    await expect(page.locator('body')).toBeFocused();
  });

  test('modal=false: a click on another control closes the menu and leaves the focus on that control', async ({
    page,
  }) => {
    await expectPlayToPass(page, STORY_ID, 'modal:!false');
    await trigger(page).click();
    await expect(menuOf(page)).toBeVisible();
    await save(page).click();
    await expect(menuOf(page)).toHaveCount(0);
    await page.waitForTimeout(150);
    await expect(save(page)).toBeFocused();
  });

  test('an item that opens a Dialog leaves the focus in the Dialog; closing it returns it to the trigger', async ({
    page,
  }) => {
    await expectPlayToPass(page, STORY('opens-a-dialog'));
    // A control outside the menu, focused before the pointer opening.
    await page.evaluate(() => {
      const button = document.createElement('button');
      button.textContent = 'Save';
      document.getElementById('storybook-root')!.prepend(button);
    });
    await save(page).click();
    await expect(save(page)).toBeFocused();
    await trigger(page).click();
    await page.getByRole('menuitem', { name: 'Delete…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Delete this record?' });
    await expect(dialog).toBeVisible();
    const focusInDialog = () => dialog.evaluate((el) => el.contains(document.activeElement));
    await expect.poll(focusInDialog).toBe(true);
    // Past the menu's own (deferred) return of the focus: still in the Dialog.
    await page.waitForTimeout(150);
    expect(await focusInDialog()).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(trigger(page)).toBeFocused();
  });
});

test.describe('Menu: Dialog and Sheet', () => {
  test('opens a Dialog: Dialog focused, closing returns the focus to the trigger, page clickable', async ({ page }) => {
    await expectPlayToPass(page, STORY('opens-a-dialog'));
    await expect(trigger(page)).toBeFocused();
    expect(await bodyPointerEvents(page)).not.toBe('none');
    // Again with the mouse, closing with the Cancel button.
    await trigger(page).click();
    await page.getByRole('menuitem', { name: 'Delete…' }).click();
    await expect(page.getByRole('dialog', { name: 'Delete this record?' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(trigger(page)).toBeFocused();
    expect(await bodyPointerEvents(page)).not.toBe('none');
    await trigger(page).click();
    await expect(menuOf(page)).toBeVisible();
  });

  test('an item that opens a Dialog with a returnFocusRef elsewhere: Escape returns the focus there, also with slow frames', async ({
    page,
  }) => {
    const story = STORY('opens-a-dialog-return-focus-elsewhere');
    const list = page.getByRole('button', { name: 'All records' });
    // Every focus move of the page, from its load: the trigger of the menu is named 'trigger'.
    await page.addInitScript(() => {
      const moves: string[] = [];
      (window as unknown as { focusMoves: string[] }).focusMoves = moves;
      document.addEventListener('focusin', (event) => {
        const el = event.target as HTMLElement;
        moves.push(
          el.getAttribute('aria-haspopup') === 'menu'
            ? 'trigger'
            : el.closest('[role="dialog"]')
              ? 'dialog'
              : (el.getAttribute('role') ?? el.textContent?.trim() ?? ''),
        );
      });
    });
    const focusMoves = () => page.evaluate(() => (window as unknown as { focusMoves: string[] }).focusMoves.slice());
    // Two more frames: every return of the focus requested before them has run.
    const settle = () =>
      page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    // The play function opens the menu with the pointer, chooses the item and presses Escape. With reduced motion the
    // Dialog unmounts at once, so its return and the menu's are pending together; with the exit animation the Dialog's
    // starts after the panel has gone.
    const playAndCheck = async () => {
      for (const reducedMotion of ['reduce', 'no-preference'] as const) {
        await page.emulateMedia({ reducedMotion });
        await expectPlayToPass(page, story);
        await settle();
        await expect(list).toBeFocused();
        const moves = await focusMoves();
        expect(moves, reducedMotion).not.toContain('trigger');
        expect(moves.at(-1), reducedMotion).toBe('All records');
      }
    };

    await playAndCheck();
    await expectNoA11yViolations(page);

    // Every animation frame 60 ms late, as on a loaded machine: both returns can run after Escape.
    await page.addInitScript(() => {
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => raf((t) => window.setTimeout(() => cb(t), 60));
    });
    await playAndCheck();

    // Again with the real pointer and keyboard of the browser, on the page the play function left.
    await trigger(page).click();
    await page.getByRole('menuitem', { name: 'Delete…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Delete this record?' });
    await expect.poll(() => dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await settle();
    await expect(list).toBeFocused();
    const moves = await focusMoves();
    expect(moves).not.toContain('trigger');
    expect(moves.at(-1)).toBe('All records');
  });

  for (const name of ['inside-dialog', 'inside-sheet']) {
    test(`${name}: the menu is above the panel, Escape closes only the menu`, async ({ page }) => {
      // The play function opens the panel and leaves it open with the menu closed.
      await expectPlayToPass(page, STORY(name));
      await trigger(page).click();
      const item = page.getByRole('menuitem', { name: 'Duplicate' });
      await expect(item).toBeVisible();
      const box = (await item.boundingBox())!;
      const onTop = await page.evaluate(
        ([x, y]) => document.elementFromPoint(x!, y!)?.closest('[role="menuitem"]')?.textContent,
        [box.x + box.width / 2, box.y + box.height / 2],
      );
      expect(onTop).toBe('Duplicate');
      await page.keyboard.press('Escape');
      await expect(menuOf(page)).toHaveCount(0);
      await expect(page.getByRole('dialog', { name: 'Record' })).toBeVisible();
      await expect(trigger(page)).toBeFocused();
      await expectNoA11yViolations(page);
    });
  }
});

test.describe('Menu: placement', () => {
  test('375px near the right edge: inside the viewport, no horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, STORY('near-right-edge'));
    const menu = menuOf(page);
    await expect(menu).toBeVisible();
    const box = (await menu.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    ).toBe(true);
  });

  test('RTL: the panel aligns to the start (right) edge of the trigger', async ({ page }) => {
    await expectPlayToPass(page, STORY('rtl')); // leaves the menu open
    await expect(menuOf(page)).toBeVisible();
    const t = (await trigger(page).boundingBox())!;
    const m = (await menuOf(page).boundingBox())!;
    expect(Math.abs(m.x + m.width - (t.x + t.width))).toBeLessThanOrEqual(2);
  });
});

test.describe('Menu: touch @touch', () => {
  test('tap opens, tap on an item activates once, tap outside closes without activating what is under', async ({
    page,
  }) => {
    await gotoStory(page, STORY('external-state'));
    const cdp = await page.context().newCDPSession(page);
    const tap = async (target: Locator) => {
      const b = (await target.boundingBox())!;
      const pt = { x: b.x + b.width / 2, y: b.y + b.height / 2, id: 1 };
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [pt],
      });
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });
    };
    await tap(trigger(page));
    await expect(menuOf(page)).toBeVisible();
    await tap(page.getByRole('menuitem', { name: 'Duplicate' }));
    await expect(menuOf(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    await tap(trigger(page));
    await expect(menuOf(page)).toBeVisible();
    // The "Open from outside" button is under the tap: it must only close the menu.
    await tap(
      page.getByRole('button', {
        name: 'Open from outside',
        includeHidden: true,
      }),
    );
    await expect(menuOf(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    await expect(menuOf(page)).toHaveCount(0);
  });

  test('a tap on an item is one click; a long press outside does not activate what is under it', async ({ page }) => {
    await gotoStory(page, STORY('external-state'));
    await page.evaluate(() => {
      const w = window as unknown as { __itemClicks: number };
      w.__itemClicks = 0;
      document.addEventListener(
        'click',
        (e) => {
          if ((e.target as HTMLElement).closest('[role="menuitem"]')) w.__itemClicks++;
        },
        true,
      );
    });
    const cdp = await page.context().newCDPSession(page);
    const press = async (target: Locator, ms: number) => {
      const b = (await target.boundingBox())!;
      const pt = { x: b.x + b.width / 2, y: b.y + b.height / 2, id: 1 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
      await page.waitForTimeout(ms);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await press(trigger(page), 0);
    await expect(menuOf(page)).toBeVisible();
    await press(page.getByRole('menuitem', { name: 'Duplicate' }), 0);
    await expect(menuOf(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { __itemClicks: number }).__itemClicks)).toBe(1);
    await press(trigger(page), 0);
    await expect(menuOf(page)).toBeVisible();
    await press(page.getByRole('button', { name: 'Open from outside', includeHidden: true }), 650);
    await expect(menuOf(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    await expect(menuOf(page)).toHaveCount(0);
  });
});

test.describe('Menu: touch toggle and nesting @touch', () => {
  const tapper = async (page: Page) => {
    const cdp = await page.context().newCDPSession(page);
    return async (target: Locator) => {
      const b = (await target.boundingBox())!;
      const pt = { x: b.x + b.width / 2, y: b.y + b.height / 2, id: 1 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
  };

  test('opened by a tap while another control has the focus: a tapped item returns the focus to the trigger', async ({
    page,
  }) => {
    await expectPlayToPass(page, STORY('pointer-open-while-focus-elsewhere'));
    const tap = await tapper(page);
    const save = page.getByRole('button', { name: 'Save', includeHidden: true });
    await tap(save);
    await expect(save).toBeFocused();
    await tap(trigger(page));
    await expect(menuOf(page)).toBeVisible();
    await tap(page.getByRole('menuitem', { name: 'Duplicate' }));
    await expect(menuOf(page)).toHaveCount(0);
    await expect(trigger(page)).toBeFocused();
  });

  test('a tap on the trigger of an open menu closes it, once, and it stays closed', async ({ page }) => {
    await gotoStory(page, STORY('playground'));
    const tap = await tapper(page);
    await tap(trigger(page));
    await expect(menuOf(page)).toBeVisible();
    // The page behind the open modal menu is `pointer-events: none`: the second tap lands on the root
    // element, never on the trigger, and Radix closes the menu as for any press outside it. Its listener
    // for that press is armed a timer tick after the menu has mounted (see the helper, #579): a tap a
    // few ms after `toBeVisible` on a busy CI runner reached nobody and the menu stayed open (#714).
    await waitForOutsidePressArmed(page, menuOf(page));
    await tap(trigger(page));
    await expect(menuOf(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    await expect(menuOf(page)).toHaveCount(0);
    expect(await bodyPointerEvents(page)).not.toBe('none');
    await tap(trigger(page));
    await expect(menuOf(page)).toBeVisible();
  });

  test('a menu in a Dialog opened from another menu: one outside tap closes only the inner menu', async ({ page }) => {
    // The play function goes through the outer menu's "Details…" and leaves the Dialog open.
    await expectPlayToPass(page, STORY('menu-in-dialog-from-menu'));
    const tap = await tapper(page);
    const dialog = page.getByRole('dialog', { name: 'Details' });
    await expect(dialog).toBeVisible();
    await tap(trigger(page, 'Inner actions'));
    await expect(menuOf(page)).toBeVisible();
    // The Dialog's title is under the tap: the menu closes, the Dialog stays, nothing else happens.
    // (a CSS locator: while the menu is open the Dialog is `aria-hidden`, so a role query skips it)
    await tap(page.locator('[role="dialog"]').getByText('Details', { exact: true }));
    await expect(menuOf(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    await expect(menuOf(page)).toHaveCount(0);
    await expect(dialog).toBeVisible();
    // And the inner menu still works afterwards.
    await tap(trigger(page, 'Inner actions'));
    await expect(menuOf(page)).toBeVisible();
    await tap(page.getByRole('menuitem', { name: 'Duplicate' }));
    await expect(menuOf(page)).toHaveCount(0);
    await expect(dialog).toBeVisible();
  });
});

test.describe('Menu: Tab order', () => {
  test('on a page: Tab goes to the next control, Shift+Tab to the previous one', async ({ page }) => {
    await expectPlayToPass(page, STORY('tab-order-page')); // leaves the focus on "After"
    for (const [key, expected] of [
      ['Tab', 'After'],
      ['Shift+Tab', 'Before'],
    ] as const) {
      await trigger(page).focus();
      await page.keyboard.press('Enter');
      await expect(menuOf(page)).toBeVisible();
      await page.keyboard.press(key);
      await expect(menuOf(page)).toHaveCount(0);
      await expect(page.getByRole('button', { name: expected })).toBeFocused();
    }
  });

  test('in a Dialog: Tab from the last control wraps to the first, Shift+Tab from the first to the last', async ({
    page,
  }) => {
    await expectPlayToPass(page, STORY('tab-order-dialog'));
    const dialog = page.getByRole('dialog', { name: 'Record' });
    const first = dialog.getByRole('button', { name: 'First menu' });
    const last = dialog.getByRole('button', { name: 'Last menu', includeHidden: true });
    for (const [from, key, to] of [
      [last, 'Tab', first],
      [first, 'Shift+Tab', last],
      [first, 'Tab', dialog.getByRole('button', { name: 'Middle' })],
    ] as const) {
      await from.focus();
      await page.keyboard.press('Enter');
      await expect(menuOf(page)).toBeVisible();
      await page.keyboard.press(key);
      await expect(menuOf(page)).toHaveCount(0);
      await expect(to).toBeFocused();
    }
  });
});

test.describe('Menu: Tab inside a modal panel', () => {
  for (const name of ['inside-dialog', 'inside-sheet']) {
    test(`${name}: Tab and Shift+Tab from the menu keep the focus inside the panel`, async ({ page }) => {
      await expectPlayToPass(page, STORY(name)); // panel open, menu closed, focus on the trigger
      const panel = page.getByRole('dialog', { name: 'Record' });
      const insidePanel = () => panel.evaluate((el) => el.contains(document.activeElement));
      for (const key of ['Shift+Tab', 'Tab']) {
        await trigger(page).focus();
        await page.keyboard.press('Enter');
        await expect(menuOf(page)).toBeVisible();
        await page.keyboard.press(key);
        await expect(menuOf(page)).toHaveCount(0);
        await expect.poll(insidePanel).toBe(true);
        // Behind the panel (inert, `aria-hidden`): never reached.
        const behind = page.getByRole('button', {
          name: name === 'inside-dialog' ? 'Open dialog' : 'Open sheet',
          includeHidden: true,
        });
        await expect(behind).not.toBeFocused();
      }
    });
  }
});
