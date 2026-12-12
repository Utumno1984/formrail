import { expect, type Locator, type Page } from '@playwright/test';
import { makeRecords } from '../../packages/core/src/internal/demo-data';
import { colourOf } from './colour';
import { expectFocusRingVisible } from './geometry';
import { expectPlayToPass } from './story';

// The disabled contract (#876): one row per disabled control, and the same checks for all of them
// (e2e/disabled-contract.spec.ts). A disabled control is a neutral grey from two tokens, by family, never the control at a
// reduced opacity: `--color-rop-disabled-content` (text, icons, borders, marks, the focus line of a focusable one) and
// `--color-rop-disabled-surface` (the fill of a filled control and of a field). Colours are compared with the tokens as the
// page resolves them, never with hand-copied values.

/**
 * What the disabled look paints, by family:
 * - `filled`: a primary or danger control, the selected day: fill `disabled-surface`, content `disabled-content`, no
 *   border colour of its own (transparent);
 * - `outlined`: a light control with a border (secondary): border and content `disabled-content`, fill `surface`;
 * - `field`: a text or list field: a solid border and the content `disabled-content`, fill `disabled-surface`;
 * - `transparent`: ghost, icon buttons, row actions, steppers, tabs, section triggers, days: content `disabled-content`,
 *   no fill;
 * - `choice`: Checkbox, Radio, Switch: the box border, its mark and the label `disabled-content`, the box fill
 *   `disabled-surface`, checked or not;
 * - `item`: an item of a list (menu, listbox, AppShell entries): content `disabled-content`, its fill left to the list.
 */
export type DisabledFamily = 'filled' | 'outlined' | 'field' | 'transparent' | 'choice' | 'item';

export interface DisabledRow {
  name: string;
  story: string;
  /** Storybook URL args, e.g. `focusableDisabled:!false`. */
  args?: string;
  /** Brings the target on the page (opens a menu, a list). */
  open?: (page: Page) => Promise<void>;
  /** The disabled control: for a `choice`, its input (the box); for a MultiSelect, the box around the chips. */
  target: (page: Page) => Locator;
  family: DisabledFamily;
  /** Disabled but a focus stop (`aria-disabled`, a reason): its focus line is grey, `Highlight` in forced colours. */
  focusable?: true;
  /**
   * How the keyboard reaches a focusable row: `Tab` (the default, a stop of the Tab order), or the arrow key that moves
   * to it inside its composite widget (a menu, from the item the menu opened on; a tab list, from `from`).
   */
  reach?: 'ArrowDown' | 'ArrowRight';
  /** The item an arrow starts from, when the focus is not already inside the widget (the selected tab). */
  from?: (page: Page) => Locator;
  /**
   * In a Sheet, over a scroll-locked `<body>`: the clip check of `expectFocusRingVisible` (e2e/helpers/geometry.ts) does
   * not follow a fixed box out of the overflow of the `<body>` and reports it clipped, so it is left out for this row; its
   * line is drawn inside the item (a negative offset), and is read below like every other.
   */
  inSheet?: true;
  /** The element that draws the focus line, when it is not the target (a tab draws it on its `::after`). */
  pseudo?: '::after';
  /** An item whose focus is the bar on its `::after` (the start bar of a menu item), not an outline. */
  bar?: true;
  /** The element whose text is the content, when it is not the target (a choice's label, a menu item's name). */
  content?: (page: Page) => Locator;
  /** More elements painted in the content grey (an icon beside the name). */
  also?: (page: Page) => Locator[];
  /** A field: the locked field beside it, whose border must never look the same. */
  locked?: (page: Page) => Locator;
  /** A day that cannot be picked: struck through as well. */
  struck?: true;
}

const DISABLED_STATES = 'foundations-disabled-states--families';
const NATIVE = 'focusableDisabled:!false';
const root = (page: Page) => page.locator('#storybook-root');
const button = (name: string) => (page: Page) => root(page).getByRole('button', { name, exact: true });
const role = (r: Parameters<Page['getByRole']>[0], name: string) => (page: Page) => page.getByRole(r, { name, exact: true });
const fieldOf = (r: 'textbox' | 'combobox' | 'spinbutton', name: string) => (page: Page) => root(page).getByRole(r, { name, exact: true });
/** The box of a MultiSelect: the wrapper of its chips and its text input. */
const multiBox = (name: string) => (page: Page) => fieldOf('combobox', name)(page).locator('xpath=ancestor::*[@data-rop-multi-select][1]');
/** The label row of a Checkbox, Switch or Radio: it carries the label colour. */
const labelOf = (control: (page: Page) => Locator) => (page: Page) => control(page).locator('xpath=ancestor::label[1]');
const day = (calendar: string, name: string) => (page: Page) => root(page).getByRole('group', { name: calendar }).getByRole('gridcell', { name });
const openMenu = async (page: Page) => {
  await root(page).getByRole('button', { name: 'Record actions' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menu')).toBeVisible();
};
const openList = (name: string) => async (page: Page) => {
  const control = root(page).getByRole('combobox', { name, exact: true });
  await control.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('listbox')).toBeVisible();
};
const menuItem = (name: string) => (page: Page) => page.getByRole('menuitem', { name, exact: true });
const option = (name: string) => (page: Page) => page.getByRole('option', { name, exact: true });

const ARCHIVED = makeRecords(20).find((r) => r.status === 'archived')!;

/** One row per pair of a field: the disabled one, checked against the locked one beside it. */
function field(name: string, kind: 'textbox' | 'combobox' | 'spinbutton', multi = false): DisabledRow {
  const of = multi ? multiBox : (n: string) => fieldOf(kind, n);
  return { name: `${name} field`, story: DISABLED_STATES, target: of(`${name} (disabled)`), family: 'field', locked: of(`${name} (locked)`) };
}

/** A Checkbox, Switch or Radio of the story, by its role and name. */
function choice(name: string, r: 'checkbox' | 'switch' | 'radio', label: string): DisabledRow {
  const target = role(r, label);
  return { name, story: DISABLED_STATES, target, family: 'choice', content: labelOf(target) };
}

export const DISABLED_ROWS: DisabledRow[] = [
  // Buttons: unavailable with a reason (a focus stop), and natively disabled.
  { name: 'Button primary, with a reason', story: DISABLED_STATES, target: button('Approve'), family: 'filled', focusable: true },
  { name: 'Button primary, disabled', story: DISABLED_STATES, args: NATIVE, target: button('Approve'), family: 'filled' },
  { name: 'Button secondary, with a reason', story: DISABLED_STATES, target: button('Export'), family: 'outlined', focusable: true },
  { name: 'Button secondary, disabled', story: DISABLED_STATES, args: NATIVE, target: button('Export'), family: 'outlined' },
  { name: 'Button ghost, with a reason', story: DISABLED_STATES, target: button('Reset'), family: 'transparent', focusable: true },
  { name: 'Button ghost, disabled', story: DISABLED_STATES, args: NATIVE, target: button('Reset'), family: 'transparent' },
  { name: 'Button danger, with a reason', story: DISABLED_STATES, target: button('Delete'), family: 'filled', focusable: true },
  { name: 'Button danger, disabled', story: DISABLED_STATES, args: NATIVE, target: button('Delete'), family: 'filled' },
  { name: 'Icon button ghost, with a reason', story: DISABLED_STATES, target: button('Remove line'), family: 'transparent', focusable: true },
  { name: 'Icon button ghost, disabled', story: DISABLED_STATES, args: NATIVE, target: button('Remove line'), family: 'transparent' },
  { name: 'Icon button danger, with a reason', story: DISABLED_STATES, target: button('Delete lines'), family: 'filled', focusable: true },
  { name: 'Button asChild link, aria-disabled', story: DISABLED_STATES, target: (page) => root(page).getByRole('link', { name: 'Archive link' }), family: 'outlined', focusable: true },
  {
    name: 'List Report row action, danger, with a reason',
    story: 'floorplans-list-report--row-actions',
    target: role('button', `Delete… ${ARCHIVED.code}`),
    family: 'transparent',
    focusable: true,
  },
  // Fields, each beside a locked one.
  field('Customer', 'textbox'),
  field('Notes', 'textbox'),
  field('Country', 'combobox'),
  field('Market', 'combobox'),
  field('Regions', 'combobox', true),
  field('Quantity', 'spinbutton'),
  field('Delivery', 'textbox'),
  {
    name: 'NumberInput stepper',
    story: DISABLED_STATES,
    target: (page) => fieldOf('spinbutton', 'Quantity (disabled)')(page).locator('xpath=ancestor::*[.//button][1]').locator('button').first(),
    family: 'transparent',
  },
  // Choice controls, checked and not.
  choice('Checkbox checked', 'checkbox', 'Shipped'),
  choice('Checkbox unchecked', 'checkbox', 'Returned'),
  choice('Switch on', 'switch', 'Alerts'),
  choice('Switch off', 'switch', 'Summary'),
  choice('Radio selected', 'radio', 'Express'),
  choice('Radio not selected', 'radio', 'Standard'),
  // Items.
  {
    name: 'Menu item, with a reason',
    story: DISABLED_STATES,
    open: openMenu,
    target: menuItem('Archive'),
    content: (page) => menuItem('Archive')(page).locator('[data-rop-menu-item-content]'),
    family: 'item',
    focusable: true,
    reach: 'ArrowDown',
    bar: true,
  },
  {
    name: 'Menu item danger, with a reason',
    story: DISABLED_STATES,
    open: openMenu,
    target: menuItem('Delete record'),
    content: (page) => menuItem('Delete record')(page).locator('[data-rop-menu-item-content]'),
    family: 'item',
    focusable: true,
    reach: 'ArrowDown',
    bar: true,
  },
  { name: 'Menu item, disabled', story: DISABLED_STATES, args: NATIVE, open: openMenu, target: menuItem('Archive'), family: 'item' },
  { name: 'Menu item danger, disabled', story: DISABLED_STATES, args: NATIVE, open: openMenu, target: menuItem('Delete record'), family: 'item' },
  { name: 'Select option, disabled', story: DISABLED_STATES, open: openList('Destination'), target: option('Germany (not served)'), family: 'item' },
  { name: 'Combobox option, disabled', story: DISABLED_STATES, open: openList('Ship to market'), target: option('Germany (not served)'), family: 'item' },
  { name: 'MultiSelect option, disabled', story: DISABLED_STATES, open: openList('Ship to regions'), target: option('Germany (not served)'), family: 'item' },
  // In the Menu of the AppSwitcher a disabled app is skipped by the arrows and the typeahead (not a focus stop); in its
  // Sheet it keeps its focus stop, so that its reason can be read.
  { name: 'AppSwitcher app in the menu, with a reason', story: 'navigation-appswitcher--menu-open', target: menuItem('App two'), family: 'item' },
  {
    name: 'AppSwitcher app in the sheet, with a reason',
    story: 'navigation-appswitcher--sheet-open',
    target: role('link', 'App two'),
    family: 'item',
    focusable: true,
    inSheet: true,
  },
  {
    name: 'AppLauncher tile, with a reason',
    story: 'navigation-applauncher--disabled-app',
    target: role('link', 'App three'),
    family: 'item',
    focusable: true,
  },
  // Tabs and sections.
  {
    name: 'Tab, with a reason',
    story: DISABLED_STATES,
    target: role('tab', 'History'),
    family: 'transparent',
    focusable: true,
    reach: 'ArrowRight',
    from: role('tab', 'Overview'),
    pseudo: '::after',
  },
  { name: 'Tab, disabled', story: DISABLED_STATES, args: NATIVE, target: role('tab', 'History'), family: 'transparent' },
  { name: 'Accordion trigger, with a reason', story: DISABLED_STATES, target: button('Shipping'), family: 'transparent', focusable: true },
  { name: 'Accordion trigger, disabled', story: DISABLED_STATES, args: NATIVE, target: button('Shipping'), family: 'transparent' },
  // Calendar: a disabled one, and the unavailable days of an enabled one.
  {
    name: 'Calendar disabled, selected day',
    story: DISABLED_STATES,
    target: (page) => day('Disabled calendar', 'Wednesday, March 18, 2026')(page).locator('span').first(),
    family: 'filled',
  },
  { name: 'Calendar disabled, a day', story: DISABLED_STATES, target: day('Disabled calendar', 'Thursday, March 19, 2026'), family: 'transparent' },
  {
    name: 'Calendar, unavailable day',
    story: DISABLED_STATES,
    target: day('Calendar with unavailable days', 'Saturday, March 21, 2026'),
    // The day's number is a span inside the cell: it carries the grey and the strike.
    content: (page) => day('Calendar with unavailable days', 'Saturday, March 21, 2026')(page).locator('span').first(),
    family: 'transparent',
    struck: true,
  },
];

/** Opens the story of a row, closes the menu its play leaves open, and brings the target on the page. */
export async function openRow(page: Page, row: DisabledRow): Promise<Locator> {
  await expectPlayToPass(page, row.story, row.args);
  if (row.story === DISABLED_STATES) {
    // The play opens the menu for the picture: closed, so the page is not inert and the focus is free.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  }
  await row.open?.(page);
  const target = row.target(page);
  await expect(target).toBeVisible();
  return target;
}

type Rgba = number[];
const TRANSPARENT = 0;
const alphaOf = (c: Rgba) => c[3];
const rgb = (c: Rgba) => c.slice(0, 3);

/** The tokens of the disabled look and the surface, as the page resolves them. */
async function tokens(page: Page) {
  const [content, surface, white] = await Promise.all(
    (['--color-rop-disabled-content', '--color-rop-disabled-surface', '--color-rop-surface'] as const).map((t) => colourOf(page, t)),
  );
  return { content: content!, disabledSurface: surface!, surface: white! };
}

/** The four border colours and styles of an element. */
const borders = (el: Locator) =>
  el.evaluate((node) => {
    const s = getComputedStyle(node);
    return (['Top', 'Right', 'Bottom', 'Left'] as const).map((side) => ({
      style: s[`border${side}Style`],
      width: parseFloat(s[`border${side}Width`]),
    }));
  });

/** The visible "on" part of a choice control (tick or dash, thumb, dot), or null when there is none. */
const markOf = (box: Locator) =>
  box.evaluate((el) => {
    const input = el as HTMLInputElement;
    const kind = input.getAttribute('role') ?? input.type;
    if (kind === 'checkbox') {
      const shown = Array.from(el.parentElement!.querySelectorAll('svg')).find((s) => getComputedStyle(s).display !== 'none');
      return shown ? 'svg' : null;
    }
    const next = el.nextElementSibling as HTMLElement | null;
    if (!next || getComputedStyle(next).display === 'none') return null;
    return 'sibling';
  });

async function markColour(box: Locator): Promise<Rgba | null> {
  const which = await markOf(box);
  if (which === null) return null;
  if (which === 'svg') return colourOf(box.locator('xpath=..').locator('svg:visible').first(), 'color');
  return colourOf(box.locator('xpath=following-sibling::*[1]'), 'backgroundColor');
}

/** (a) The computed colours of the row's family equal the disabled tokens. */
export async function expectDisabledColours(page: Page, row: DisabledRow, target: Locator): Promise<void> {
  const t = await tokens(page);
  const content = row.content?.(page) ?? target;
  expect(await colourOf(content, 'color'), `${row.name}: content`).toEqual(t.content);
  for (const part of row.also?.(page) ?? []) expect(await colourOf(part, 'color'), `${row.name}: ${await part.innerText()}`).toEqual(t.content);
  const fill = await colourOf(target, 'backgroundColor', { alpha: true });
  const sides = ['borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor'] as const;
  const borderColours = await Promise.all(sides.map((side) => colourOf(target, side, { alpha: true })));
  switch (row.family) {
    case 'filled':
      expect(rgb(fill), `${row.name}: fill`).toEqual(t.disabledSurface);
      expect(alphaOf(fill)).toBe(255);
      for (const c of borderColours) expect(alphaOf(c), `${row.name}: no border colour of its own`).toBe(TRANSPARENT);
      break;
    case 'outlined':
      expect(rgb(fill), `${row.name}: fill`).toEqual(t.surface);
      for (const c of borderColours) expect(rgb(c), `${row.name}: border`).toEqual(t.content);
      break;
    case 'field': {
      expect(rgb(fill), `${row.name}: fill`).toEqual(t.disabledSurface);
      for (const c of borderColours) expect(rgb(c), `${row.name}: border`).toEqual(t.content);
      expect((await borders(target)).map((b) => b.style), `${row.name}: solid border`).toEqual(['solid', 'solid', 'solid', 'solid']);
      const locked = row.locked!(page);
      const lockedStyles = (await borders(locked)).map((b) => b.style);
      expect(lockedStyles, `${row.name}: the locked field beside it is dashed`).toEqual(['dashed', 'dashed', 'dashed', 'dashed']);
      expect(rgb(await colourOf(locked, 'borderTopColor')), `${row.name}: the locked border is another colour`).not.toEqual(t.content);
      break;
    }
    case 'transparent':
      expect(alphaOf(fill), `${row.name}: no fill`).toBe(TRANSPARENT);
      break;
    case 'choice': {
      for (const c of borderColours) expect(rgb(c), `${row.name}: box border`).toEqual(t.content);
      expect(rgb(fill), `${row.name}: box fill`).toEqual(t.disabledSurface);
      const mark = await markColour(target);
      const checked = await target.evaluate((el) => (el as HTMLInputElement).checked || el.getAttribute('aria-checked') === 'true');
      if (checked) expect(mark, `${row.name}: mark`).toEqual(t.content);
      break;
    }
    case 'item':
      break;
  }
  if (row.struck) expect(await content.evaluate((el) => getComputedStyle(el).textDecorationLine), `${row.name}: struck through`).toBe('line-through');
}

/** (b) No opacity: the control and every ancestor up to the document are at full opacity. */
export async function expectFullOpacity(row: DisabledRow, target: Locator): Promise<void> {
  const faded = await target.evaluate((el) => {
    const out: string[] = [];
    for (let n: Element | null = el; n; n = n.parentElement) {
      const o = getComputedStyle(n).opacity;
      if (o !== '1') out.push(`${n.tagName.toLowerCase()}${n.id ? `#${n.id}` : ''} ${o}`);
    }
    return out;
  });
  expect(faded, `${row.name}: no opacity on the control or its ancestors`).toEqual([]);
}

/** What a system colour computes to, as a colour, a background and a border, in this browser. */
export const systemColour = (page: Page, name: string): Promise<string> =>
  page.evaluate((colour) => {
    const probe = document.createElement('span');
    probe.style.color = colour;
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  }, name);

/** (c) Forced colours: content and borders `GrayText`, a fill `Canvas` or `ButtonFace` (or none), never an invented grey. */
export async function expectForcedColours(page: Page, row: DisabledRow, target: Locator): Promise<void> {
  const [grey, canvas, face] = await Promise.all(['GrayText', 'Canvas', 'ButtonFace'].map((c) => systemColour(page, c)));
  const read = (el: Locator, prop: 'color' | 'backgroundColor' | 'borderTopColor' | 'borderBottomColor') =>
    el.evaluate((node, p) => getComputedStyle(node)[p], prop);
  const content = row.content?.(page) ?? target;
  expect(await read(content, 'color'), `${row.name}: content`).toBe(grey);
  if (row.family === 'outlined' || row.family === 'field' || row.family === 'choice') {
    for (const side of ['borderTopColor', 'borderBottomColor'] as const) expect(await read(target, side), `${row.name}: border`).toBe(grey);
  }
  const fill = await read(target, 'backgroundColor');
  const none = await target.evaluate((el) => {
    const c = getComputedStyle(el).backgroundColor;
    return c === 'transparent' || /^rgba\(.*,\s*0\)$/.test(c);
  });
  expect(none || fill === canvas || fill === face, `${row.name}: fill ${fill} is Canvas, ButtonFace or none`).toBe(true);
}

/**
 * Opts the whole page out of the system colours, as a consumer region with `forced-color-adjust: none` does (the property
 * is inherited, so portals under the body are opted out too): the author colours are then used as written, which is
 * what shows whether a component's own forced-colors rule is there.
 */
export async function optOutOfForcedColours(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.body.style.forcedColorAdjust = 'none';
  });
  expect(await page.evaluate(() => getComputedStyle(document.body).forcedColorAdjust), 'the page is opted out').toBe('none');
}

const isFocused = (target: Locator) => target.evaluate((el) => el === document.activeElement);

/**
 * The keyboard brings the focus to a focusable row, never a script: a Tab stop is left with Shift+Tab and reached again
 * with Tab (a control only focusable by script, `tabindex="-1"`, or natively disabled, fails here); an item of a composite
 * widget is reached with the arrow of its row, from the item the focus is on.
 */
export async function reachFromKeyboard(page: Page, row: DisabledRow, target: Locator): Promise<void> {
  if (!row.reach) {
    await target.focus();
    await page.keyboard.press('Shift+Tab');
    expect(await isFocused(target), `${row.name}: Shift+Tab leaves it`).toBe(false);
    await page.keyboard.press('Tab');
  } else {
    if (row.from) await row.from(page).focus();
    for (let i = 0; i < 12 && !(await isFocused(target)); i++) await page.keyboard.press(row.reach);
  }
  await expect(target, `${row.name}: reached from the keyboard`).toBeFocused();
  expect(await target.evaluate((el) => el.matches(':focus-visible')), `${row.name}: focus-visible`).toBe(true);
}

/**
 * (d) A focusable disabled control: reached from the keyboard, its focus line is in `--color-rop-disabled-content` (an
 * item: its start bar), or `Highlight` with forced colours; the line is visible, at the geometry of its family.
 */
export async function expectDisabledFocusLine(page: Page, row: DisabledRow, target: Locator, forced: boolean): Promise<void> {
  if (!row.bar && !row.pseudo && !row.inSheet && !forced) await expectFocusRingVisible(target);
  await reachFromKeyboard(page, row, target);
  const expected = forced ? await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.outline = '2px solid Highlight';
    document.body.append(probe);
    const value = getComputedStyle(probe).outlineColor;
    probe.remove();
    return value;
  }) : null;
  if (row.bar && !forced) {
    const bar = await target.evaluate((el) => {
      const after = getComputedStyle(el, '::after');
      return { content: after.content, width: after.width };
    });
    expect(bar.content, `${row.name}: the bar is drawn`).not.toBe('none');
    expect(await colourOf(target, 'backgroundColor', { pseudo: '::after' }), `${row.name}: the bar`).toEqual((await tokens(page)).content);
    return;
  }
  const line = await target.evaluate(
    (el, pseudo) => {
      const s = getComputedStyle(el, pseudo);
      return { style: s.outlineStyle, width: parseFloat(s.outlineWidth), offset: parseFloat(s.outlineOffset), color: s.outlineColor };
    },
    row.pseudo ?? null,
  );
  expect(line.style, `${row.name}: a solid line`).toBe('solid');
  expect(line.width, `${row.name}: 2px at least`).toBeGreaterThanOrEqual(2);
  if (row.inSheet) expect(line.offset, `${row.name}: the line inside the item`).toBeLessThanOrEqual(-line.width);
  if (forced) expect(line.color, `${row.name}: Highlight`).toBe(expected);
  else expect(await colourOf(target, 'outlineColor', row.pseudo ? { pseudo: row.pseudo } : undefined), `${row.name}: the line`).toEqual((await tokens(page)).content);
}
