import { expect, type Locator, type Page } from '@playwright/test';
import { contrastRatio, colourOf, pixelsAt } from './colour';
import { ringOf, systemColour } from './field-focus';
import { expectFocusContrastChange, FOCUS_CONTRAST_MIN } from './focus-contrast';
import { expectFocusFillVisible, FOCUS_FILL_TEXT_MIN } from './focus-fill';
import { expectFocusRingInside, unfocus } from './geometry';
import { settle } from './motion';

// The focus contract: one row per control, and the same checks for all of them (e2e/focus-contract.spec.ts). The rule is
// design principle 6; the constants are in packages/core/src/internal/focus-ring.ts, whose guard fails when a file that
// uses one of them is in the `files` of no row.

export interface FocusRow {
  name: string;
  /** Files of `packages/core/src` whose indicator the row checks. Literals: the unit guard reads them from this source. */
  files: readonly string[];
  story: string;
  args?: string;
  viewport?: { width: number; height: number };
  /** Brings the target on the page (opens a menu, a list). */
  open?: (page: Page) => Promise<void>;
  /** The control that takes the focus, or (`active`) the option marked as active while the focus stays on its input. */
  target: (page: Page) => Locator;
  /** The element that draws the line, when it is not the target. */
  owner?: (page: Page) => Locator;
  /** The pseudo-element of the owner that draws it. */
  pseudo?: '::after';
  /**
   * What draws the indicator: `inset` a line in the focus colour inside the box; `content` the same line in the colour
   * of the content; `filled` a contrast line inside a filled control; `fill` a band behind the text and a line under it
   * (links); `item` a band and a bar at its start (the items of a list); `outset` a line outside the box, only for a
   * choice control without a label.
   */
  family: 'inset' | 'content' | 'filled' | 'fill' | 'item' | 'outset';
  /** The `outline-offset` of the line; for a fill and an item, whose outline shows only with forced colours, the one it has without them. */
  offset: string;
  /** The Switch with a label: its line may lie 2px outside the box. */
  allowOutset?: 2;
  /** An option marked by `aria-activedescendant`: it never takes the DOM focus. */
  active?: true;
  /** The line is measured for contrast alone, on the background of its owner: a current page whose bar the line follows. */
  lineOnly?: true;
  /** The line of a region crosses separators of 1px and what scrolls under it: its contrast is measured on the surfaces. */
  crossing?: true;
  /** The pointer gesture that must leave no indicator (default: a click on the target), or why there is none. */
  pointer?: ((page: Page, target: Locator) => Promise<void>) | 'a text field shows its focus on a click too' | 'out of reach of the pointer';
  /** The colour of the line with forced colours, on a control they paint as a selection (default: `Highlight`). */
  forced?: 'HighlightText';
  /** The control has a start and an end: checked in RTL too. */
  sides?: true;
}

const root = (page: Page) => page.locator('#storybook-root');
const canvas = (role: Parameters<Page['getByRole']>[0], name?: string | RegExp) => (page: Page) =>
  (name ? root(page).getByRole(role, { name, exact: typeof name === 'string' }) : root(page).getByRole(role)).first();
const css = (selector: string) => (page: Page) => root(page).locator(selector).first();
const testId = (id: string) => (page: Page) => page.getByTestId(id);
const item = (role: 'menuitem' | 'option', name: string) => (page: Page) => page.getByRole(role, { name, exact: true });
const press = (control: (page: Page) => Locator, key: string) => async (page: Page) => {
  await control(page).focus();
  await page.keyboard.press(key);
};
/** The pointer on an item of a list opened from the keyboard: highlighted, with no line. */
const hoverItem = async (_page: Page, target: Locator) => {
  // Two positions: the page sees a move only when the pointer is already over the list.
  for (const position of [{ x: 20, y: 4 }, { x: 30, y: 8 }]) await target.hover({ position });
  await expect(target).toHaveAttribute('data-highlighted', '');
};

/** What lies under a panel is not around its controls, but the helper counts it as a neighbour. */
const hideCanvas = async (page: Page) => void (await page.addStyleTag({ content: '#storybook-root { visibility: hidden; } #storybook-root [role="combobox"] { visibility: visible; } [data-state="open"].fixed.inset-0 { background: none; }' }));
/** A press without its release: a click would close the panel, or open the page of the link. */
const pressDown = async (page: Page, target: Locator) => {
  await target.hover();
  await page.mouse.down();
};

const TEXT_FIELD = 'a text field shows its focus on a click too';
const NARROW = { width: 375, height: 667 };
const BUTTON = { files: ['button/Button.tsx'], story: 'primitives-button--focus-state' };
const INLINE = { files: ['button/Button.tsx'], story: 'primitives-button--text-decoration', family: 'fill', offset: '0px' } as const;
const LINK = { files: ['breadcrumb/Breadcrumb.tsx'], family: 'fill', offset: '0px', sides: true } as const;
const SHELL = { files: ['app-shell/app-shell-styles.ts'], story: 'floorplans-app-shell--playground', sides: true } as const;
/** A tab that takes the focus becomes the active one. */
const TAB = { files: ['tabs/Tabs.tsx'], target: css('[role="tab"][data-state="active"]'), family: 'inset', pseudo: '::after', offset: '-2px' } as const;
const ANCHOR = { files: ['object-page/object-page-styles.ts'], story: 'floorplans-object-page-anchor-bar--playground', family: 'inset', pseudo: '::after', offset: '-2px' } as const;
const PILL = { files: ['list-report/list-report-filter-bar-styles.ts'], story: 'data-listreportfilterbar--playground' };
const FIELD = { family: 'inset', offset: '-2px' } as const;
const ITEM = { family: 'item', offset: '-1px', pointer: hoverItem, sides: true } as const;
const MENU = { ...ITEM, files: ['menu/Menu.tsx'], story: 'overlays-menu--playground', open: press(canvas('button', 'More actions'), 'ArrowDown') };
const ACTIVE = { ...ITEM, files: ['internal/listbox-styles.ts'], active: true, open: async (page: Page) => {
    await hideCanvas(page);
    await press(canvas('combobox'), 'ArrowDown')(page);
  }, target: (page: Page) => page.locator('[role="option"][data-highlighted]') } as const;
const DAY = { files: ['calendar/Calendar.tsx'], story: 'forms-calendar--manual', ...FIELD };

const CELL = { files: ['list-report/list-report-table-styles.ts'], story: 'floorplans-list-report--row-actions-inline-wide', family: 'inset' as const, pseudo: '::after' as const, offset: '-2px' };
/** The box around a checkbox alone in a cell: 28px, for one of 14px. */
const CELL_CHOICE = { files: CELL.files, story: CELL.story, family: 'outset', offset: '5px' } as const;
const ACTION = { files: ['button/Button.tsx'], story: 'floorplans-list-report--row-actions-inline-wide', family: 'content' as const, offset: '-2px' };
const REGION = { family: 'inset', offset: '-2px', crossing: true } as const;
const AROUND = { ...REGION, pseudo: '::after' } as const;
/** The backdrop of a modal lies under its panel, but the obstacle check cannot tell: it is made transparent. */
const clearBackdrop = (page: Page) => page.getByRole('dialog').evaluate((el) => {
  (el.previousElementSibling as HTMLElement).style.background = 'none';
});

/** The icon over the search is drawn again with the line, and Chromium rounds a few of its pixels by 1 to 4 levels of 255: it gets a layer of its own. */
const openPickerSheet = async (page: Page) => {
  await settle(page.getByRole('dialog'));
  await clearBackdrop(page);
  await page.addStyleTag({ content: '[role="dialog"] span:has(+ input) { will-change: transform; }' });
};

/** A Checkbox, Radio or Switch, with and without its label. */
function choice(role: 'checkbox' | 'radio' | 'switch', name: string, { files }: Pick<FocusRow, 'files'>): FocusRow[] {
  const at = { files, story: `forms-${name.toLowerCase()}--focus-state`, target: canvas(role) };
  const after = role === 'switch' ? ({ pseudo: '::after', allowOutset: 2, offset: '2px' } as const) : { offset: '-2px' };
  return [
    { ...at, name, owner: (page) => canvas(role)(page).locator('xpath=ancestor::label'), family: 'inset', sides: true, ...after },
    { ...at, name: `${name} without a label`, args: 'label:', family: 'outset', offset: '2px' },
  ];
}

export const FOCUS_ROWS: FocusRow[] = [
  // Buttons.
  { ...BUTTON, name: 'Button secondary', target: testId('focus-secondary-md'), family: 'inset', offset: '-2px' },
  { ...BUTTON, name: 'Button ghost', target: testId('focus-ghost-md'), family: 'content', offset: '-2px' },
  { ...BUTTON, name: 'Button icon-only', target: testId('focus-secondary-icon-md'), family: 'content', offset: '-2px' },
  { ...BUTTON, name: 'Button primary', target: testId('focus-primary-md'), family: 'filled', offset: '-4px' },
  { ...BUTTON, name: 'Button danger', target: testId('focus-danger-md'), family: 'filled', offset: '-4px' },
  { ...BUTTON, name: 'Button danger icon-xs', target: testId('focus-danger-icon-xs'), family: 'filled', offset: '-3px' },
  { ...INLINE, name: 'Button inline', target: testId('deco-inline') },
  { ...INLINE, name: 'Button inline with an icon', target: testId('deco-inline-lead'), sides: true },
  { ...INLINE, name: 'Button inline asChild', target: testId('deco-aschild-inline') },
  { ...BUTTON, name: 'ActionBar button', story: 'primitives-actionbar--rest', target: canvas('button', 'Duplicate'), family: 'inset', offset: '-2px' },
  { ...BUTTON, name: 'ActionBar button of the menu', story: 'primitives-actionbar--rest', target: canvas('button', 'More actions'), family: 'inset', offset: '-2px', pointer: pressDown, sides: true },
  // Fields.
  { ...FIELD, name: 'Input', files: ['internal/field-control-styles.ts'], story: 'forms-input--focus-state', target: canvas('textbox'), pointer: TEXT_FIELD },
  { ...FIELD, name: 'Textarea', files: ['internal/field-control-styles.ts'], story: 'forms-textarea--focus-state', target: canvas('textbox'), pointer: TEXT_FIELD },
  { ...FIELD, name: 'NumberInput', files: ['number-input/NumberInput.tsx'], story: 'forms-numberinput--focus-state', target: canvas('spinbutton'), pointer: TEXT_FIELD },
  { ...FIELD, name: 'DatePicker', files: ['internal/field-control-styles.ts'], story: 'forms-datepicker--focus-state', target: canvas('textbox'), pointer: TEXT_FIELD },
  { ...FIELD, name: 'DatePicker calendar button', files: ['button/Button.tsx'], story: 'forms-datepicker--focus-state', target: canvas('button', /^Choose date/), family: 'content', sides: true },
  { ...FIELD, name: 'Select', files: ['select/Select.tsx'], story: 'forms-select--focus-state', target: css('[role="combobox"]') },
  { ...FIELD, name: 'Combobox', files: ['internal/combobox-styles.ts'], story: 'forms-combobox--focus-state', target: canvas('combobox'), pointer: TEXT_FIELD },
  { ...FIELD, name: 'MultiSelect', files: ['internal/multi-select-styles.ts'], story: 'forms-multiselect--focus-state', target: canvas('combobox'), owner: css('[data-rop-multi-select]'), pointer: TEXT_FIELD, sides: true },
  { ...FIELD, name: 'Picker sheet search', files: ['internal/picker-parts.tsx'], story: 'internal-pickersheetfixture--single', viewport: NARROW, open: openPickerSheet, target: (page) => page.getByRole('searchbox'), pointer: TEXT_FIELD },
  // Choice controls.
  ...choice('checkbox', 'Checkbox', { files: ['checkbox/Checkbox.tsx'] }),
  ...choice('radio', 'RadioGroup', { files: ['radio-group/RadioGroup.tsx'] }),
  ...choice('switch', 'Switch', { files: ['switch/Switch.tsx'] }),
  // Links.
  { ...LINK, name: 'Breadcrumb link', story: 'navigation-breadcrumb--playground', target: canvas('link', 'Suppliers') },
  { ...LINK, name: 'Breadcrumb link, truncated', story: 'navigation-breadcrumb--unbroken-code', target: canvas('link') },
  { ...LINK, name: 'Breadcrumb button of the hidden items', story: 'navigation-breadcrumb--six-long-truncated', target: canvas('button', 'Show hidden path items'), pointer: pressDown },
  { ...LINK, name: 'Breadcrumb link asChild', story: 'navigation-breadcrumb--as-child-recipe', target: canvas('link', 'Invoices') },
  { ...SHELL, name: 'AppShell skip link', target: canvas('link', 'Skip to content'), family: 'fill', offset: '0px', pointer: 'out of reach of the pointer' },
  // Navigation.
  { ...SHELL, ...FIELD, name: 'AppShell link', target: css('[data-rop-app-shell-nav-link]:not([aria-current])') },
  { ...SHELL, ...FIELD, name: 'AppShell link, current page', target: css('[data-rop-app-shell-nav-link][aria-current]'), lineOnly: true },
  { name: 'AppSwitcher button', files: ['app-shell/AppSwitcher.tsx'], story: 'navigation-appswitcher--playground', target: css('[data-rop-app-switcher]'), family: 'content', offset: '-2px', sides: true },
  { ...FIELD, name: 'AppSwitcher item in the Sheet', files: ['app-shell/AppSwitcher.tsx'], story: 'navigation-appswitcher--sheet-open', viewport: NARROW, target: (page) => page.getByRole('dialog').locator('[data-rop-app-id]').last(), open: hideCanvas, pointer: pressDown, sides: true },
  { ...FIELD, name: 'AppLauncher tile', files: ['app-shell/AppLauncher.tsx'], story: 'navigation-applauncher--playground', target: canvas('link', 'App two'), sides: true },
  { ...TAB, name: 'Tabs', story: 'navigation-tabs--playground' },
  { ...TAB, name: 'Tabs, vertical', story: 'navigation-tabs--vertical', sides: true },
  { ...ANCHOR, name: 'Anchor Bar link', target: css('[data-object-page-anchor-bar] a:not([aria-current])') },
  { ...ANCHOR, name: 'Anchor Bar link, active', target: css('[data-object-page-anchor-bar] a[aria-current]') },
  { ...FIELD, offset: '-3px', name: 'Tabs panel', files: ['tabs/Tabs.tsx'], story: 'navigation-tabs--playground', open: (page) => page.getByRole('tab', { name: 'Attachments' }).click(), target: (page) => page.getByRole('tabpanel') },
  { ...FIELD, offset: '-3px', name: 'Accordion', files: ['accordion/Collapsible.tsx'], story: 'navigation-accordion--closed', target: canvas('button', 'Shipping') },
  { ...FIELD, offset: '-3px', name: 'Collapsible', files: ['accordion/Collapsible.tsx'], story: 'navigation-collapsible--closed', target: canvas('button', 'Advanced options') },
  // Filter pills.
  { ...PILL, name: 'Filter pill', target: css('[role="radio"][aria-checked="false"]'), family: 'inset', offset: '-2px', pointer: (_page, target) => target.hover() },
  { ...PILL, name: 'Filter pill, selected', target: css('[role="radio"][aria-checked="true"]'), family: 'inset', offset: '-2px', forced: 'HighlightText' },
  // Items of a list.
  { ...MENU, name: 'Menu item', target: item('menuitem', 'Duplicate') },
  { ...MENU, name: 'Menu item, danger', target: item('menuitem', 'Delete…') },
  // An icon alone: the line of the icon buttons, not the band of the rows.
  { ...MENU, name: 'Menu panel, close', args: 'presentation:sheet', target: item('menuitem', 'Close'), family: 'content', offset: '-2px', open: async (page) => {
      await MENU.open(page);
      await page.locator('[data-rop-menu-panel] > [aria-hidden]').evaluate((el: HTMLElement) => (el.style.background = 'none'));
      await settle(page.getByRole('menu'));
    } },
  { ...MENU, name: 'Menu item, unavailable', story: 'overlays-menu--disabled-with-reason', target: (page) => page.getByRole('menuitem', { name: /^Archive/ }) },
  { ...ITEM, name: 'Select option', files: ['internal/listbox-styles.ts', 'select/Select.tsx'], story: 'forms-select--focus-state', open: press(canvas('combobox'), 'Enter'), target: item('option', 'Approved') },
  { ...ACTIVE, name: 'Combobox option', story: 'forms-combobox--manual' },
  { ...ACTIVE, name: 'MultiSelect option', story: 'forms-multiselect--manual' },
  // Data.
  { ...DAY, name: 'Calendar day', target: canvas('gridcell', /March 11, 2026/) },
  { ...DAY, name: 'Calendar day, selected', open: (page) => canvas('gridcell', /March 11, 2026/)(page).click(), target: css('[role="gridcell"][aria-selected="true"]') },
  { ...FIELD, name: 'PageInfo cards', files: ['page-info/PageInfo.tsx'], story: 'data-pageinfo--cards', viewport: NARROW, target: canvas('region', 'Summary'), owner: testId('page-info'), pseudo: '::after', sides: true },
  // Tables and regions.
  { ...CELL_CHOICE, name: 'Table, select all', target: css('thead input') },
  { ...CELL_CHOICE, name: 'Table, checkbox of a selected row', target: css('tbody tr[data-selected] input'), pointer: pressDown },
  { ...CELL, name: 'Table, sort button', target: css('thead th button'), owner: css('thead th:has(button)'), sides: true },
  { ...CELL, name: 'Table, sort button in a narrow table', story: 'data-listreporttable--narrow-container', viewport: NARROW, target: (page) => root(page).locator('thead th button').nth(1), owner: (page) => root(page).locator('thead th:has(button)').nth(1), sides: true },
  { ...CELL, name: 'Table, link', story: 'showcase-record-editing--customer-list', target: css('tbody a[data-record-id]'), owner: css('tbody td:has(> div > a)'), pointer: pressDown },
  { ...CELL, name: 'Table, link of linkCell', files: ['list-report/cell-presets/link-cell.tsx'], story: 'data-cell-presets--link-no-play', target: css('tbody tr:nth-child(2) a'), owner: css('tbody tr:nth-child(2) td:has(> div > a)'), sides: true },
  { ...FIELD, name: 'Table, "+N" of tagsCell', files: ['list-report/cell-presets/MoreTags.tsx'], story: 'data-cell-presets--tags-no-play', target: css('tbody button'), sides: true },
  { ...ACTION, name: 'Row action', target: css('[data-rop-row-actions-form="wide"] button'), sides: true },
  { ...ACTION, name: 'Row action, danger', target: css('[data-rop-row-actions-form="wide"] button.text-rop-error') },
  { ...ACTION, name: 'Row action menu, narrow', viewport: NARROW, target: css('[data-rop-row-actions-form="narrow"] button') },
  { ...REGION, name: 'Table scroller', files: ['list-report/list-report-table-styles.ts'], story: 'data-listreporttable--sticky-after-scroll', target: css('[tabindex="0"]:has(> table)') },
  { ...AROUND, name: 'Object Page scroller', files: ['object-page/object-page-styles.ts'], story: 'floorplans-object-page-anchor-bar--scrollable', target: css('[data-object-page-scroller]'), owner: css(':has(> [data-object-page-scroller])') },
  { ...SHELL, ...AROUND, name: 'AppShell main', target: css('main'), owner: css(':has(> main)') },
  { ...FIELD, offset: '-3px', name: 'Dialog body', files: ['internal/modal.tsx'], story: 'overlays-dialog--long-content', open: clearBackdrop, target: (page) => page.getByRole('dialog').locator('.overflow-auto') },
  { ...FIELD, offset: '-3px', name: 'Sheet body', files: ['internal/modal.tsx'], story: 'overlays-sheet--long-content', open: clearBackdrop, target: (page) => page.getByRole('dialog').locator('.overflow-auto') },
  { ...FIELD, name: 'AppLauncher region', files: ['app-shell/AppLauncher.tsx'], story: 'navigation-applauncher--playground', target: css('[data-rop-app-launcher]') },
  { ...FIELD, name: 'Toast', files: ['toast/ToastProvider.tsx'], story: 'overlays-toast--tones', target: (page) => page.locator('[data-state="open"][tabindex="-1"]').first() },
  { ...FIELD, name: 'Object Page title', files: ['object-page/object-page-styles.ts'], story: 'floorplans-object-page-footer--manual', target: css('h1[tabindex]') },
  { ...FIELD, name: 'Object Page footer, truncated message', files: ['object-page/object-page-styles.ts'], story: 'floorplans-object-page-footer--long-error-manual', args: 'messageTone:info', target: css('[data-object-page-footer-message] [tabindex="0"]') },
  { ...FIELD, name: 'Object Page section title', files: ['object-page/object-page-styles.ts'], story: 'floorplans-object-page-anchor-bar--playground', target: css('h2[tabindex]') },
  // A Docs page story mounted by Tab with no control yet: its block holds the focus (showcase Docs pages).
  { ...FIELD, name: 'Docs story block holding the focus', files: ['showcase/docs-lazy-mount.tsx'], story: 'internal-docslazymountfixture--block-holding-the-focus', open: async (page) => {
      await press(canvas('button', 'Before'), 'Tab')(page);
      await expect(css('[data-docs-lazy-mounted]')(page)).toBeFocused();
    }, target: css('[data-docs-lazy-mounted][role="group"]') },
];

const ownerOf = (page: Page, row: FocusRow) => (row.owner ?? row.target)(page);

/** The colour the family gives to the line. */
function lineColour(page: Page, row: FocusRow): Promise<number[]> {
  if (row.family === 'content') return colourOf(row.target(page), 'color');
  return colourOf(page, row.family === 'filled' ? '--color-rop-primary-contrast' : '--color-rop-focus');
}

/** The line under the text of a link with the focus, and what is left of its own. */
const underlineOf = (link: Locator) => link.evaluate((el) => {
  const { boxShadow, textDecorationLine } = getComputedStyle(el);
  const colour = /^(?:color|rgba?)\([^)]*\) /.exec(boxShadow)?.[0] ?? '';
  const lengths = boxShadow.slice(colour.length);
  return { line: lengths.endsWith(' inset') ? `inset, ${lengths.slice(0, -' inset'.length)}` : lengths, text: textDecorationLine };
});

export const NO_BAND = { band: false, bar: false };

/**
 * The rows of a control that is disabled but stays focusable (#876): by the scoped rule of design principle 6 its line,
 * or the bar of an item, is the colour of its content, `--color-rop-disabled-content`, below 3:1 by design (WCAG 1.4.11
 * exempts an inactive control). Listed by name, so the 3:1 check is never lowered for any other row; the text in the
 * disabled grey is exempt with it, and every other text of the item (its reason) keeps the 4.5:1 of the band.
 */
export const DISABLED_FOCUS_ROWS: readonly string[] = ['Menu item, unavailable'];

/**
 * Whether an item of a list shows its band and the bar of the focus (a `danger` item has a bar of its own). The bar is
 * in `--color-rop-focus`, or in the token given: `--color-rop-disabled-content` for an item that is unavailable but
 * reachable, whose bar is the colour of its content (#876). The band is `--color-rop-focus-item`, or the token given:
 * `--color-rop-surface-subtle`, the neutral fill of such an item.
 */
export const itemBand = (
  item: Locator,
  barToken: `--color-rop-${string}` = '--color-rop-focus',
  bandToken: `--color-rop-${string}` = '--color-rop-focus-item',
) => item.evaluate((el, [token, bandToken]) => {
  const probe = document.createElement('span');
  probe.style.cssText = `background-color: var(${bandToken}); color: var(${token})`;
  document.body.append(probe);
  const { backgroundColor, color } = getComputedStyle(probe);
  probe.remove();
  const after = getComputedStyle(el, '::after');
  return { band: getComputedStyle(el).backgroundColor === backgroundColor, bar: after.content !== 'none' && after.backgroundColor === color };
}, [barToken, bandToken] as const);

/** An item of a list with the focus (or marked as active): a band, a bar at its start, shorter than the item, and nothing moves. */
async function expectItemBand(page: Page, row: FocusRow): Promise<void> {
  const target = row.target(page);
  if (!row.active) {
    await page.keyboard.press('Shift');
    await target.focus();
    expect(await target.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
  }
  const disabled = DISABLED_FOCUS_ROWS.includes(row.name);
  const barToken = disabled ? '--color-rop-disabled-content' : '--color-rop-focus';
  const bandToken = disabled ? '--color-rop-surface-subtle' : '--color-rop-focus-item';
  // The bar is there for an unavailable item too, in the disabled grey, on the neutral band: never the focus colours.
  expect(await itemBand(target, barToken, bandToken)).toEqual({ band: true, bar: true });
  if (disabled) expect(await itemBand(target), 'no bar nor band in the focus colours').toEqual({ band: false, bar: false });
  expect(await ringOf(target)).toEqual({ style: 'solid', width: '0px', offset: row.offset });
  // The same item under the pointer, highlighted without the band: no text of it moves.
  const read = () => target.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return [el.getBoundingClientRect(), ...range.getClientRects()].map(({ x, y, width, height }) => [x, y, width, height]);
  });
  const focused = await read();
  await target.evaluate((el) => el.parentElement!.setAttribute('data-rop-pointer', ''));
  expect(await itemBand(target)).toEqual(NO_BAND);
  expect(await read(), 'the item and its texts under the pointer').toEqual(focused);
  await target.evaluate((el) => el.parentElement!.removeAttribute('data-rop-pointer'));
  // What is painted: the bar at the start of the item, over any other, the band at its end.
  const box = (await target.boundingBox())!;
  const rtl = await target.evaluate((el) => getComputedStyle(el).direction === 'rtl');
  const bar = await target.evaluate((el) => {
    const { top, bottom, width } = getComputedStyle(el, '::after');
    return { top, bottom, width };
  });
  expect(bar).toEqual({ top: '3px', bottom: '3px', width: '3px' });
  const at = (px: number, y: number) => [rtl ? box.x + box.width - px : box.x + px, box.y + y] as const;
  const middle = box.height / 2;
  const [start, next, end, above, below] = await pixelsAt(page, [at(1, middle), at(5, middle), at(box.width - 5, middle), at(5, 1.5), at(5, box.height - 1.5)]);
  const [line, band, surface, grey] = await Promise.all(
    ([barToken, bandToken, '--color-rop-surface', '--color-rop-disabled-content'] as const).map((token) => colourOf(page, token)),
  );
  expect(start).toEqual(line);
  for (const point of [next, end, above, below]) expect(point).toEqual(band);
  if (!disabled) for (const behind of [band!, surface!]) expect(contrastRatio(line!, behind), 'the bar').toBeGreaterThanOrEqual(FOCUS_CONTRAST_MIN);
  // Every text of the item is read on the band (a disabled one: its name is the disabled grey, its reason is read).
  let readable = 0;
  for (const holder of await target.locator('xpath=descendant-or-self::*[text()[normalize-space()]]').all()) {
    const colour = await colourOf(holder, 'color');
    if (disabled && colour.join() === grey!.join()) continue;
    readable += 1;
    expect(contrastRatio(colour, band!), await holder.innerText()).toBeGreaterThanOrEqual(FOCUS_FILL_TEXT_MIN);
  }
  expect(readable, 'a text read on the band').toBeGreaterThan(0);
}

/** Keyboard: the indicator of the family, inside the box, in its colour, at its offset, with the contrast of the standard. */
export async function expectIndicator(page: Page, row: FocusRow): Promise<void> {
  const target = row.target(page);
  const owner = ownerOf(page, row);
  if (row.family === 'fill') {
    // The size too: the layout check of the helper leaves out an element outside the flow (the skip link).
    const size = () => target.evaluate((el) => [(el as HTMLElement).offsetWidth, (el as HTMLElement).offsetHeight]);
    const before = await size();
    await expectFocusFillVisible(target);
    expect(await size(), 'the size with the focus').toEqual(before);
    expect(await colourOf(target, 'backgroundColor')).toEqual(await colourOf(page, '--color-rop-focus-link'));
    expect(await colourOf(target, 'color')).toEqual(await colourOf(page, '--color-rop-focus'));
    expect(await underlineOf(target)).toEqual({ line: 'inset, 0px -2px 0px 0px', text: 'none' });
    expect(await ringOf(target)).toEqual({ style: 'solid', width: '2px', offset: row.offset });
    expect(await target.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('2px');
    return;
  }
  if (row.family === 'item') {
    await expectItemBand(page, row);
    return;
  }
  await expectFocusRingInside(target, { owner: row.owner && owner, allowOutset: row.family === 'outset' ? parseFloat(row.offset) : row.allowOutset });
  expect(await ringOf(owner, row.pseudo)).toEqual({ style: 'solid', width: '2px', offset: row.offset });
  const line = await colourOf(owner, 'outlineColor', { pseudo: row.pseudo });
  expect(line).toEqual(await lineColour(page, row));
  if (row.lineOnly) {
    const surface = await colourOf(page, '--color-rop-surface');
    const highlight = await colourOf(owner, 'backgroundColor');
    expect(highlight, 'the background of the item').not.toEqual(surface);
    for (const behind of [highlight, surface]) expect(contrastRatio(line, behind)).toBeGreaterThanOrEqual(FOCUS_CONTRAST_MIN);
  } else if (row.crossing) {
    for (const surface of ['--color-rop-surface', '--color-rop-surface-subtle'] as const) {
      expect(contrastRatio(line, await colourOf(page, surface)), surface).toBeGreaterThanOrEqual(FOCUS_CONTRAST_MIN);
    }
  } else {
    // An `outset` line starts at its offset from the box, and is 2px wide.
    await expectFocusContrastChange(target, { owner: row.owner && owner, pad: row.family === 'outset' ? parseFloat(row.offset) + 2 : undefined });
  }
}

/** Pointer: the control answers to it, with no indicator. */
export async function expectNoIndicatorFromPointer(page: Page, row: FocusRow): Promise<void> {
  const target = row.target(page);
  await page.evaluate(() => document.addEventListener('click', (event) => (event.target as Element).closest('a') && event.preventDefault()));
  if (typeof row.pointer === 'function') await row.pointer(page, target);
  else {
    await unfocus(page); // the play of the story may have left the control with the keyboard focus
    await target.click();
  }
  for (const [element, pseudo] of [[target, undefined], [ownerOf(page, row), row.pseudo]] as const) {
    expect((await ringOf(element, pseudo)).style).toBe('none');
  }
  if (row.family === 'fill') {
    expect(await colourOf(target, 'backgroundColor')).not.toEqual(await colourOf(page, '--color-rop-focus-link'));
    expect((await underlineOf(target)).line).toBe('none');
  }
  if (row.family === 'item') expect(await itemBand(target)).toEqual(NO_BAND);
}

/** Forced colours: a line in the system colour `Highlight` (or the `forced` of its row), 2px wide at least. */
export async function expectForcedColoursLine(page: Page, row: FocusRow): Promise<void> {
  const target = row.target(page);
  const owner = ownerOf(page, row);
  if (!row.active) {
    await page.keyboard.press('Shift');
    await target.focus();
  }
  const { style, width } = await ringOf(owner, row.pseudo);
  expect(style).toBe('solid');
  expect(parseFloat(width)).toBeGreaterThanOrEqual(2);
  expect(await owner.evaluate((el, pseudo) => getComputedStyle(el, pseudo).outlineColor, row.pseudo)).toBe(await systemColour(page, row.forced ?? 'Highlight'));
  if (row.family === 'item') {
    // As painted (`Highlight` is translucent): the same on the four sides, with nothing over them.
    const { x, y, width: w, height: h } = (await owner.boundingBox())!;
    const [top, ...sides] = await pixelsAt(page, [[x + w / 2, y + 2], [x + 2, y + h / 2], [x + w - 2, y + h / 2], [x + w / 2, y + h - 2]]);
    for (const side of sides) expect(side).toEqual(top);
    expect(top).not.toEqual(await colourOf(owner, 'backgroundColor'));
  }
}
