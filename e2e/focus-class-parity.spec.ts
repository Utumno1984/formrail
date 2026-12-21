import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// The focus line of Switch, Radio, the AppSwitcher trigger, a Menu trigger, the button that closes a Menu panel and the
// users of the INSET, DISABLED and FILL_LINK lines (light, unavailable and inline buttons, a text field, a disclosure
// trigger, a tab panel, a breadcrumb link), read as computed styles (#1112, part 6c). Their focus constants (internal/focus-ring.ts) moved to component classes, a
// few bytes per element instead of some 150 to 300 B of utilities; the look must not change by a pixel, and a consumer
// class must still win where it won. Every value of `focus-class-parity.json` was recorded on `main` (8836b526) BEFORE
// that change, with these same steps (`PARITY_RECORD=<file>` writes them again): every state that changes the line
// (at rest, disabled, invalid), focused from the keyboard and pressed by the pointer, with and without forced colours.
// Button and Checkbox are read by e2e/button-checkbox-style-parity.spec.ts, whose values were recorded before part 6b.

const STORY = 'internal-focus-class-parity--matrix';
const PANEL = 'internal-focus-class-parity--menu-panel';
const VALUES = new URL('./focus-class-parity.json', import.meta.url);

const PROPS = [
  'outlineStyle', 'outlineWidth', 'outlineColor', 'outlineOffset', 'borderTopLeftRadius', 'borderBottomRightRadius',
  'position', 'content', 'top', 'right', 'bottom', 'left', 'width', 'height', 'pointerEvents', 'backgroundColor', 'color',
  'borderTopColor', 'borderTopWidth', 'boxShadow',
] as const;

type Reading = Record<string, string>;

/** Every element of the fixture, its `::after`, its label and the label's `::after`, as `<id>/<part>` -> one line. */
async function read(page: Page): Promise<Reading> {
  return page.evaluate((props) => {
    const line = (el: Element | null, pseudo?: string) => {
      if (!el) return '-';
      const s = getComputedStyle(el, pseudo) as unknown as Record<string, string>;
      return props.map((p) => s[p] ?? '').join('|');
    };
    const out: Record<string, string> = {};
    for (const el of document.querySelectorAll('[data-p]')) {
      const id = el.getAttribute('data-p')!;
      const label = el.closest('label');
      out[id] = line(el);
      out[`${id}/after`] = line(el, '::after');
      out[`${id}/label`] = line(label);
      out[`${id}/label-after`] = line(label, '::after');
    }
    return out;
  }, PROPS as unknown as string[]);
}

const ids = (page: Page) => page.locator('[data-p]').evaluateAll((els) => els.map((el) => el.getAttribute('data-p')!));

const partsOf = (reading: Reading, id: string) => Object.fromEntries(Object.entries(reading).filter(([k]) => k === id || k.startsWith(`${id}/`)));

/** Waits until no CSS transition is running (at most 3 s): a value read midway depends on the machine, not the styles. */
const settle = (page: Page) =>
  page.evaluate(async () => {
    const deadline = performance.now() + 3000;
    for (;;) {
      const running = document.getAnimations().filter((a) => a instanceof CSSTransition && a.playState !== 'finished');
      if (running.length === 0) return;
      if (performance.now() > deadline) throw new Error(`${running.length} transitions still running after 3 s`);
      await Promise.race([
        Promise.all(running.map((a) => a.finished.catch(() => undefined))),
        new Promise((resolve) => setTimeout(resolve, deadline - performance.now())),
      ]);
    }
  });

async function readStates(page: Page): Promise<Record<string, Reading>> {
  await gotoStory(page, STORY);
  const all = await ids(page);
  await settle(page);
  const out: Record<string, Reading> = { rest: await read(page), pointer: {}, focus: {} };
  for (const id of all) {
    const el = page.locator(`[data-p="${id}"]`);
    const box = (await el.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await settle(page);
    Object.assign(out.pointer!, partsOf(await read(page), id));
    // Released away from the element: no click, so nothing toggles or opens.
    await page.mouse.move(1, 1);
    await page.mouse.up();
    await page.keyboard.press('Shift');
    await el.focus();
    await settle(page);
    const focused = await el.evaluate((node) => node.matches(':focus-visible'));
    Object.assign(out.focus!, focused ? partsOf(await read(page), id) : { [id]: 'not focusable' });
    await el.evaluate((node) => (node as HTMLElement).blur());
  }
  // The close button of an open Menu panel, focused from the keyboard (the panel moves the focus to an item).
  await gotoStory(page, PANEL);
  const close = page.locator('[data-rop-menu-close]');
  await close.evaluate((node) => node.setAttribute('data-p', 'm-close'));
  await settle(page);
  Object.assign(out.rest!, partsOf(await read(page), 'm-close'));
  await page.keyboard.press('Shift');
  await close.focus();
  await settle(page);
  expect(await close.evaluate((node) => node.matches(':focus-visible'))).toBe(true);
  Object.assign(out.focus!, partsOf(await read(page), 'm-close'));
  out.list = await readList(page);
  return out;
}

/**
 * The state classes of the List Report cells: the background of a selectable row at rest, under the pointer, pressed,
 * selected and selected under the pointer, and of a sort button at rest, under the pointer and pressed.
 */
async function readList(page: Page): Promise<Reading> {
  await page.goto('/iframe.html?id=internal-perf-fixtures--list-full&viewMode=story&args=rows:3');
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  const rows = page.locator('#storybook-root table tbody tr');
  await rows.nth(2).waitFor({ state: 'attached' });
  const bg = (el: ReturnType<Page['locator']>) => el.evaluate((node) => getComputedStyle(node).backgroundColor);
  const out: Reading = {};
  const at = async (el: ReturnType<Page['locator']>) => {
    const box = (await el.boundingBox())!;
    return { x: box.x + 4, y: box.y + box.height / 2 };
  };
  const row = rows.nth(1);
  // The pointer on the first data cell (never on a control): no click lands anywhere.
  const cell = row.locator('td').nth(1);
  out['row/rest'] = await bg(row);
  const point = await at(cell);
  await page.mouse.move(point.x, point.y);
  await settle(page);
  out['row/hover'] = await bg(row);
  await page.mouse.down();
  await settle(page);
  out['row/active'] = await bg(row);
  await page.mouse.move(1, 1);
  await page.mouse.up();
  await row.getByRole('checkbox').check();
  await page.mouse.move(1, 1);
  await settle(page);
  out['row/selected'] = await bg(row);
  await page.mouse.move(point.x, point.y);
  await settle(page);
  out['row/selected-hover'] = await bg(row);
  await page.mouse.down();
  await settle(page);
  out['row/selected-active'] = await bg(row);
  await page.mouse.move(1, 1);
  await page.mouse.up();
  const sort = page.locator('#storybook-root thead button').first();
  if ((await sort.count()) === 0) return out;
  out['sort/rest'] = await bg(sort);
  const sortPoint = await at(sort);
  await page.mouse.move(sortPoint.x, sortPoint.y);
  await settle(page);
  out['sort/hover'] = await bg(sort);
  await page.mouse.down();
  await settle(page);
  out['sort/active'] = await bg(sort);
  await page.mouse.move(1, 1);
  await page.mouse.up();
  return out;
}

for (const forced of [false, true]) {
  test(`the focus line of Switch, Radio, AppSwitcher and Menu keeps its computed styles${forced ? ', forced colours' : ''}`, async ({ page }) => {
    test.setTimeout(240_000);
    if (forced) await page.emulateMedia({ forcedColors: 'active' });
    const states = await readStates(page);
    const key = forced ? 'forced' : 'normal';
    if (process.env.PARITY_RECORD) {
      let recorded: Record<string, unknown> = {};
      try {
        recorded = JSON.parse(readFileSync(process.env.PARITY_RECORD, 'utf8')) as Record<string, unknown>;
      } catch {
        recorded = { props: PROPS };
      }
      recorded[key] = states;
      writeFileSync(process.env.PARITY_RECORD, `${JSON.stringify(recorded, null, 1)}\n`);
      return;
    }
    const expected = JSON.parse(readFileSync(VALUES, 'utf8')) as { props: string[] } & Record<string, Record<string, Reading>>;
    expect(expected.props).toEqual(PROPS);
    for (const state of ['rest', 'pointer', 'focus', 'list']) {
      const want = expected[key]![state]!;
      const got = states[state]!;
      expect(Object.keys(got).sort(), state).toEqual(Object.keys(want).sort());
      for (const [id, value] of Object.entries(want)) expect.soft(got[id], `${state} ${id}`).toBe(value);
    }
  });
}

test('a consumer focus class wins over the focus line where it won, and the default line is there without it', async ({ page }) => {
  await gotoStory(page, STORY);
  const focusStyle = async (id: string) => {
    const el = page.locator(`[data-p="${id}"]`);
    await page.keyboard.press('Shift');
    await el.focus();
    const value = await el.evaluate((node) => {
      const s = getComputedStyle(node);
      return { style: s.outlineStyle, offset: s.outlineOffset, width: s.outlineWidth };
    });
    await el.evaluate((node) => (node as HTMLElement).blur());
    return value;
  };
  // With the override: its value. Without it (the plain fixtures): the line of the component, 2px wide.
  expect(await focusStyle('o-button-primary-offset')).toEqual({ style: 'solid', offset: '-2px', width: '2px' });
  expect((await focusStyle('o-button-ghost-none')).style).toBe('none');
  // -3px, unlike the -2px of an icon button's own line (b-icon-reason): the override, not the default.
  expect((await focusStyle('o-button-icon-offset')).offset).toBe('-3px');
  expect((await focusStyle('o-checkbox-offset')).offset).toBe('-2px');
  expect((await focusStyle('o-switch-offset')).offset).toBe('-2px');
  expect((await focusStyle('o-switch-none')).style).toBe('none');
  expect((await focusStyle('o-radio-offset')).offset).toBe('-2px');
  expect(await focusStyle('s-bare-rest')).toEqual({ style: 'solid', offset: '2px', width: '2px' });
  expect(await focusStyle('r-bare-rest')).toEqual({ style: 'solid', offset: '2px', width: '2px' });
  expect(await focusStyle('m-trigger')).toEqual({ style: 'solid', offset: '-2px', width: '2px' });
  // The INSET line (part 6c, a component class too): a light Button and a text field, with and without the override.
  expect((await focusStyle('o-button-secondary-none')).style).toBe('none');
  expect((await focusStyle('o-input-none')).style).toBe('none');
  expect(await focusStyle('o-input-offset')).toEqual({ style: 'solid', offset: '-3px', width: '2px' });
  expect(await focusStyle('b-secondary')).toEqual({ style: 'solid', offset: '-2px', width: '2px' });
  expect((await focusStyle('b-icon-reason')).offset).toBe('-2px');
  expect(await focusStyle('i-rest')).toEqual({ style: 'solid', offset: '-2px', width: '2px' });
});
