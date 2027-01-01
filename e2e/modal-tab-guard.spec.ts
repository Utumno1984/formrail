import { expect, test, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// #1215: Tab stays in a Dialog and in a Sheet while Radix's focus trap is paused. Radix resumes it in a timer of 0 ms after
// a layer above has closed: the tests hold that timer, so "the focus is back, the trap is not" does not depend on the machine.
type Held = Window & { __held?: (() => void)[] | null };

const PANELS = ['Dialog', 'Sheet'] as const;
const POSITIONS = { last: ['Tab'], first: ['Shift+Tab'], only: ['Tab', 'Shift+Tab'] };

const open = async (page: Page, panel: string, control: string, position: string) => {
  await page.addInitScript(() => {
    const w = window as Held;
    const original = w.setTimeout.bind(w) as (cb: () => void, ms?: number) => number;
    w.setTimeout = ((cb: () => void, ms?: number) => (w.__held && !ms ? w.__held.push(cb) : original(cb, ms))) as typeof w.setTimeout;
  });
  await gotoStory(page, 'internal-modaltabguardfixture--manual', `panel:${panel};control:${control};position:${position}`);
  await expect(page.getByRole('dialog')).toBeVisible();
};
const hold = (page: Page) => page.evaluate(() => void ((window as Held).__held = []));
/** Runs what was held and says how many timers it was. */
const release = (page: Page) =>
  page.evaluate(() => {
    const held = (window as Held).__held!;
    (window as Held).__held = null;
    held.forEach((run) => run());
    return held.length;
  });

const name = (page: Page) => page.getByRole('textbox', { name: 'Name' });
/** Where the focus is: in the panel, or the name of what has it outside. */
const place = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement!;
    return el.closest('[aria-modal="true"]') ? 'panel' : `outside: ${el.tagName} ${el.textContent!.slice(0, 20)}`;
  });

const CONTROLS = {
  select: { opener: (page: Page) => page.getByRole('combobox'), key: 'ArrowDown', layer: '[role="option"]:focus' },
  menu: { opener: (page: Page) => page.getByRole('button', { name: 'Actions' }), key: 'Enter', layer: '[role="menuitem"]:focus' },
  // From its field, the first of the two stops of a DatePicker, or from its button, the last one.
  date: { opener: (page: Page) => page.getByRole('button', { name: /Choose date/ }), key: 'Enter', layer: '[role="gridcell"]:focus, [role="gridcell"] :focus' },
};

for (const panel of PANELS)
  for (const [control, { opener, key, layer }] of Object.entries(CONTROLS))
    for (const [position, tabs] of Object.entries(POSITIONS))
      test(`${panel}, ${control} as the ${position} stop: Tab before the trap resumes stays in the panel @engines`, async ({ page }) => {
        await open(page, panel, control, position);
        for (const tab of tabs)
          for (const close of ['Escape', 'Enter', 'Escape']) {
            const step = `${close} then ${tab}`;
            const fromField = control === 'date' && tab === 'Shift+Tab';
            const from = fromField ? page.getByRole('textbox', { name: 'Due date' }) : opener(page);
            await from.focus();
            await page.keyboard.press(fromField ? 'Alt+ArrowDown' : key);
            await expect(page.locator(layer), step).toHaveCount(1);
            await hold(page);
            await page.keyboard.press(close);
            await expect(from, step).toBeFocused();
            await page.keyboard.press(tab);
            expect(await place(page), step).toBe('panel');
            if (position !== 'only') await expect(name(page), step).toBeFocused();
            expect(await release(page), `${step}: the trap was still paused`).toBeGreaterThan(0);
            await page.keyboard.press(tab);
            expect(await place(page), `${step}, once more`).toBe('panel');
          }
      });

for (const panel of PANELS)
  for (const position of ['last', 'first'] as const)
    test(`${panel}, Select as the ${position} stop: Escape or Enter and Tab with no pause @engines`, async ({ page }) => {
      await open(page, panel, 'select', position);
      for (const close of ['Escape', 'Enter', 'Escape', 'Enter']) {
        await page.getByRole('combobox').focus();
        await page.keyboard.press('ArrowDown');
        await expect(page.locator('[role="option"]:focus')).toHaveCount(1);
        await Promise.all([page.keyboard.press(close), page.keyboard.press(POSITIONS[position][0]!)]);
        await expect(page.getByRole('listbox')).toHaveCount(0);
        expect(await place(page), close).toBe('panel');
      }
    });

// Closed by a key or by a click, Menu and DatePicker give the focus back before the next key is handled.
for (const panel of PANELS)
  for (const control of ['menu', 'date'] as const)
    for (const position of ['last', 'first'] as const)
      test(`${panel}, ${control} as the ${position} stop: Escape, Enter or a click and Tab with no pause @engines`, async ({ page }) => {
        // Tall enough for the whole calendar: in a lower window Tab scrolls its popover, and when the browser handles Tab
        // before the release of the button, the release falls on another row.
        await page.setViewportSize({ width: 1280, height: 900 });
        await open(page, panel, control, position);
        const { opener, key, layer } = CONTROLS[control];
        const fromField = control === 'date' && position === 'first';
        for (const close of ['Escape', 'Enter', 'click', 'Escape', 'Enter', 'click']) {
          await (fromField ? page.getByRole('textbox', { name: 'Due date' }) : opener(page)).focus();
          await page.keyboard.press(fromField ? 'Alt+ArrowDown' : key);
          await expect(page.locator(layer)).toHaveCount(1);
          const tab = POSITIONS[position][0]!;
          if (close === 'click') {
            const box = (await page.locator(layer).boundingBox())!;
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await page.mouse.down();
            await Promise.all([page.mouse.up(), page.keyboard.press(tab)]);
          } else await Promise.all([page.keyboard.press(close), page.keyboard.press(tab)]);
          await expect(page.locator('[role="menu"], [role="grid"]')).toHaveCount(0);
          expect(await place(page), close).toBe('panel');
        }
      });

test('with a popover open from the panel, Tab from the last stop goes into it @engines', async ({ page }) => {
  await open(page, 'Dialog', 'popover', 'last');
  const details = page.getByRole('button', { name: 'Details' });
  await details.focus();
  await page.keyboard.press('Enter');
  const inside = page.getByRole('button', { name: 'In the popover' });
  await expect(inside).toBeFocused();
  await details.focus();
  await page.keyboard.press('Tab');
  await expect(inside).toBeFocused();
  // Backwards from the first stop there is only the page: the focus stays in the panel.
  await name(page).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(details).toBeFocused();
});

// Both pause the trap of the panel for as long as they are open: Tab from the last stop is the way in.
for (const [control, trigger, content] of [
  ['popover', 'Details', 'In the popover'],
  ['layer', 'Help', 'In the layer'],
] as const)
  for (const notice of [false, true])
    test(`with a ${control} open from the panel${notice ? ' after a notice of the page' : ''}, Tab goes into it, and stays in the panel once it is closed @engines`, async ({ page }) => {
      await open(page, 'Dialog', control, 'last');
      if (notice)
        await page.evaluate(() => {
          const button = document.createElement('button');
          button.textContent = 'Notice';
          document.body.append(button);
        });
      const opener = page.getByRole('button', { name: trigger });
      await opener.focus();
      await page.keyboard.press('Enter');
      const inside = page.getByRole('button', { name: content });
      await expect(inside).toBeFocused();
      // Closed: Tab stays in the panel.
      await page.keyboard.press('Escape');
      await expect(inside).toHaveCount(0);
      await expect(opener).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(name(page)).toBeFocused();
      // Open, with the focus back in the panel: Tab goes in.
      await opener.focus();
      await page.keyboard.press('Enter');
      await expect(inside).toBeFocused();
      await opener.focus();
      await page.keyboard.press('Tab');
      await expect(inside).toBeFocused();
    });

for (const panel of PANELS)
  test(`${panel}, a toast after the panel is not a layer: Tab before the trap resumes goes to the first stop @engines`, async ({ page }) => {
    await open(page, panel, 'toast', 'last');
    const action = page.getByRole('button', { name: 'Undo' });
    await expect(action).toBeVisible();
    const toastFollows = await action.evaluate(
      (el) => !!(document.querySelector('[aria-modal="true"]')!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING),
    );
    expect(toastFollows).toBe(true);
    const select = page.getByRole('combobox');
    await select.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('[role="option"]:focus')).toHaveCount(1);
    await hold(page);
    await page.keyboard.press('Escape');
    await expect(select).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(name(page)).toBeFocused();
    expect(await release(page), 'the trap was still paused').toBeGreaterThan(0);
  });

test('with an active trap a frame is still a stop of the panel @engines', async ({ page }) => {
  await open(page, 'Sheet', 'frame', 'first');
  await name(page).focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('iframe')).toBeFocused();
  await name(page).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('iframe')).toBeFocused();
});
