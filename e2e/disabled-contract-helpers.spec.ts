import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  expectDisabledColours,
  expectDisabledFocusLine,
  expectForcedColours,
  expectFullOpacity,
  optOutOfForcedColours,
  reachFromKeyboard,
  type DisabledFamily,
  type DisabledRow,
} from './helpers/disabled-contract';

// Self-tests of the assertions of the disabled contract (#876): each `expect*` of e2e/helpers/disabled-contract.ts
// passes on a conforming element and fails, with its own message, on one that differs by a single thing. The elements
// are mounted in a blank page that defines the two disabled tokens, so no story is involved.

const GREY = '#a7b4c2';
const SURFACE = '#e9edf1';
const STYLE = `<style>
:root { --color-rop-disabled-content: ${GREY}; --color-rop-disabled-surface: ${SURFACE}; --color-rop-surface: #ffffff; }
* { box-sizing: border-box; font: 14px sans-serif; }
</style>`;

const mount = async (page: Page, html: string): Promise<Locator> => {
  await page.setContent(`${STYLE}${html}`);
  return page.locator('#t');
};

const row = (over: Partial<DisabledRow> = {}): DisabledRow => ({
  name: 'R',
  story: 'none',
  target: (page) => page.locator('#t'),
  family: 'transparent',
  ...over,
});

interface ColourCase {
  what: string;
  family: DisabledFamily;
  html: string;
  extra?: Partial<DisabledRow>;
  /** The message of the failure; null when the element conforms. */
  fails: RegExp | null;
}

const filled = (style: string) => `<button id="t" style="${style}">Approve</button>`;
const FILLED = `background: ${SURFACE}; color: ${GREY}; border: 1px solid transparent;`;
const OUTLINED = `background: #ffffff; color: ${GREY}; border: 1px solid ${GREY};`;
const FIELD = `background: ${SURFACE}; color: ${GREY}; border: 1px solid ${GREY};`;
const field = (target: string, locked: string) => `<input id="t" style="${target}"><input id="locked" style="${locked}">`;
const LOCKED = `background: #f5f6f7; color: #333333; border: 1px dashed #5a6572;`;
const lockedRow: Partial<DisabledRow> = { locked: (page) => page.locator('#locked') };
const choiceBox = (style: string, label = `color: ${GREY};`) =>
  `<label id="label" style="${label}"><input id="t" type="radio" disabled style="appearance: none; width: 16px; height: 16px; ${style}"><span>Label</span></label>`;
const BOX = `background: ${SURFACE}; border: 1px solid ${GREY};`;

const COLOUR_CASES: ColourCase[] = [
  { what: 'a filled control: fill, content, transparent border', family: 'filled', html: filled(FILLED), fails: null },
  { what: 'filled: the wrong fill', family: 'filled', html: filled(FILLED.replace(SURFACE, '#ffffff')), fails: /R: fill/ },
  { what: 'filled: a border colour of its own', family: 'filled', html: filled(FILLED.replace('transparent', GREY)), fails: /no border colour of its own/ },
  { what: 'filled: the content is not the disabled grey', family: 'filled', html: filled(FILLED.replace(`color: ${GREY}`, 'color: #000000')), fails: /R: content/ },
  { what: 'an outlined control', family: 'outlined', html: filled(OUTLINED), fails: null },
  { what: 'outlined: one side of another colour', family: 'outlined', html: filled(`${OUTLINED} border-left-color: #000000;`), fails: /R: border/ },
  { what: 'outlined: a filled background', family: 'outlined', html: filled(OUTLINED.replace('#ffffff', SURFACE)), fails: /R: fill/ },
  { what: 'a field beside a locked one', family: 'field', html: field(`${FIELD} border-style: solid;`, LOCKED), extra: lockedRow, fails: null },
  { what: 'field: the wrong fill', family: 'field', html: field(FIELD.replace(SURFACE, '#ffffff'), LOCKED), extra: lockedRow, fails: /R: fill/ },
  { what: 'field: a dashed border', family: 'field', html: field(`${FIELD} border-style: dashed;`, LOCKED), extra: lockedRow, fails: /solid border/ },
  { what: 'field: the locked one is not dashed', family: 'field', html: field(FIELD, LOCKED.replace('dashed', 'solid')), extra: lockedRow, fails: /the locked field beside it is dashed/ },
  { what: 'field: the locked border has the disabled colour', family: 'field', html: field(FIELD, LOCKED.replace('#5a6572', GREY)), extra: lockedRow, fails: /the locked border is another colour/ },
  { what: 'a transparent control', family: 'transparent', html: filled(`background: transparent; color: ${GREY}; border: 0;`), fails: null },
  { what: 'transparent: a fill', family: 'transparent', html: filled(`background: ${SURFACE}; color: ${GREY};`), fails: /no fill/ },
  { what: 'a choice: box border and fill, label in grey', family: 'choice', html: choiceBox(BOX), extra: { content: (page) => page.locator('#label') }, fails: null },
  { what: 'choice: the box border', family: 'choice', html: choiceBox(BOX.replace(`1px solid ${GREY}`, '1px solid #000000')), extra: { content: (page) => page.locator('#label') }, fails: /box border/ },
  { what: 'choice: the box fill', family: 'choice', html: choiceBox(BOX.replace(SURFACE, '#ffffff')), extra: { content: (page) => page.locator('#label') }, fails: /box fill/ },
  { what: 'choice: the label', family: 'choice', html: choiceBox(BOX, 'color: #000000;'), extra: { content: (page) => page.locator('#label') }, fails: /R: content/ },
  {
    what: 'a checked checkbox: the tick in grey',
    family: 'choice',
    html: `<label id="label" style="color: ${GREY};"><input id="t" type="checkbox" checked disabled style="appearance: none; ${BOX}"><svg style="color: ${GREY}" width="10" height="10"></svg></label>`,
    extra: { content: (page) => page.locator('#label') },
    fails: null,
  },
  {
    what: 'choice: a checked tick in another colour',
    family: 'choice',
    html: `<label id="label" style="color: ${GREY};"><input id="t" type="checkbox" checked disabled style="appearance: none; ${BOX}"><svg style="color: #000000" width="10" height="10"></svg></label>`,
    extra: { content: (page) => page.locator('#label') },
    fails: /R: mark/,
  },
  { what: 'a struck day', family: 'transparent', html: filled(`background: transparent; color: ${GREY}; text-decoration: line-through;`), extra: { struck: true }, fails: null },
  { what: 'struck: no line', family: 'transparent', html: filled(`background: transparent; color: ${GREY};`), extra: { struck: true }, fails: /struck through/ },
  {
    what: 'an icon beside the name in the content grey',
    family: 'transparent',
    html: `<button id="t" style="background: transparent; color: ${GREY}; border: 0;">Name<i id="icon" style="color: ${GREY}">x</i></button>`,
    extra: { also: (page) => [page.locator('#icon')] },
    fails: null,
  },
  {
    what: 'also: the icon is another colour',
    family: 'transparent',
    html: `<button id="t" style="background: transparent; color: ${GREY}; border: 0;">Name<i id="icon" style="color: #000000">x</i></button>`,
    extra: { also: (page) => [page.locator('#icon')] },
    fails: /R: x/,
  },
];

test.describe('expectDisabledColours: input -> verdict', () => {
  for (const c of COLOUR_CASES) {
    test(`${c.what}: ${c.fails ? 'fails' : 'passes'}`, async ({ page }) => {
      const target = await mount(page, c.html);
      const check = expectDisabledColours(page, row({ family: c.family, ...c.extra }), target);
      if (c.fails) await expect(check).rejects.toThrow(c.fails);
      else await check;
    });
  }
});

test.describe('expectFullOpacity: input -> verdict', () => {
  test('full opacity all the way up passes', async ({ page }) => {
    await expectFullOpacity(row(), await mount(page, '<div><button id="t">x</button></div>'));
  });
  test('opacity on the control fails', async ({ page }) => {
    await expect(expectFullOpacity(row(), await mount(page, '<button id="t" style="opacity: 0.4">x</button>'))).rejects.toThrow(/no opacity on the control or its ancestors/);
  });
  test('opacity on an ancestor fails, and the message names it', async ({ page }) => {
    await expect(expectFullOpacity(row(), await mount(page, '<div id="wrap" style="opacity: 0.99"><button id="t">x</button></div>'))).rejects.toThrow(/div#wrap 0\.99/);
  });
});

test.describe('expectForcedColours: input -> verdict', () => {
  // `forced-color-adjust: none` keeps the colours as written, so the helper reads what the component declared.
  const forced = (style: string) => `<button id="t" style="forced-color-adjust: none; ${style}">x</button>`;
  const OK = 'color: GrayText; background: ButtonFace; border: 1px solid GrayText;';
  const cases: [string, DisabledFamily, string, RegExp | null][] = [
    ['GrayText content, ButtonFace fill', 'filled', forced(OK), null],
    ['a Canvas fill', 'filled', forced(OK.replace('ButtonFace', 'Canvas')), null],
    ['no fill', 'transparent', forced(OK.replace('ButtonFace', 'transparent')), null],
    ['content not GrayText', 'transparent', forced(OK.replace('color: GrayText', 'color: red')), /R: content/],
    ['an invented grey as fill', 'filled', forced(OK.replace('ButtonFace', '#e9edf1')), /is Canvas, ButtonFace or none/],
    ['outlined: borders GrayText', 'outlined', forced(OK), null],
    ['outlined: a border not GrayText', 'outlined', forced(`${OK} border-top-color: red;`), /R: border/],
    ['field: the bottom border not GrayText', 'field', forced(`${OK} border-bottom-color: red;`), /R: border/],
    ['choice: a border not GrayText', 'choice', forced(`${OK} border-top-color: red;`), /R: border/],
    ['transparent: borders are not looked at', 'transparent', forced(`${OK} border-top-color: red;`), null],
  ];
  for (const [what, family, html, fails] of cases) {
    test(`${what}: ${fails ? 'fails' : 'passes'}`, async ({ page }) => {
      await page.emulateMedia({ forcedColors: 'active' });
      const target = await mount(page, html);
      const check = expectForcedColours(page, row({ family }), target);
      if (fails) await expect(check).rejects.toThrow(fails);
      else await check;
    });
  }
});

test('optOutOfForcedColours: the page ends up with forced-color-adjust: none', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await mount(page, '<button id="t">x</button>');
  expect(await page.evaluate(() => getComputedStyle(document.body).forcedColorAdjust)).toBe('auto');
  await optOutOfForcedColours(page);
  expect(await page.evaluate(() => getComputedStyle(document.body).forcedColorAdjust)).toBe('none');
});

test.describe('reachFromKeyboard: input -> verdict', () => {
  const stops = (attrs: string) => `<button>before</button><button id="t" ${attrs}>x</button><button>after</button>`;
  test('a Tab stop is reached again with Tab', async ({ page }) => {
    await reachFromKeyboard(page, row(), await mount(page, stops('')));
  });
  test('a control that is focusable only by script (tabindex -1) fails', async ({ page }) => {
    await expect(reachFromKeyboard(page, row(), await mount(page, stops('tabindex="-1"')))).rejects.toThrow(/reached from the keyboard/);
  });
  test('a control that Shift+Tab does not leave (a focus trap on itself) fails', async ({ page }) => {
    const target = await mount(page, stops('onkeydown="if (event.key === \'Tab\') event.preventDefault()"'));
    await expect(reachFromKeyboard(page, row(), target)).rejects.toThrow(/Shift\+Tab leaves it/);
  });
  test('an item of a composite widget is reached with its arrow key, from the item given', async ({ page }) => {
    const html = `<div onkeydown="
      const items = [...this.querySelectorAll('[role=menuitem]')];
      const i = items.indexOf(document.activeElement);
      if (event.key === 'ArrowDown') { event.preventDefault(); items[Math.min(i + 1, items.length - 1)].focus(); }
    "><button role="menuitem" id="first">a</button><button role="menuitem" id="t">b</button></div>`;
    const target = await mount(page, html);
    await reachFromKeyboard(page, row({ reach: 'ArrowDown', from: (p) => p.locator('#first') }), target);
  });
  test('the wrong arrow key never gets there: fails', async ({ page }) => {
    const html = `<div><button role="menuitem" id="first">a</button><button role="menuitem" id="t" tabindex="-1">b</button></div>`;
    const target = await mount(page, html);
    await expect(reachFromKeyboard(page, row({ reach: 'ArrowRight', from: (p) => p.locator('#first') }), target)).rejects.toThrow(/reached from the keyboard/);
  });
});

test.describe('expectDisabledFocusLine: input -> verdict', () => {
  const OK = `outline: 2px solid ${GREY}; outline-offset: -2px;`;
  const stops = (rule: string) => `<style>#t:focus-visible { ${rule} } #t { outline: none; }</style><button>before</button><button id="t">x</button><button>after</button>`;
  const BAR = (rule: string) => `<style>#t { position: relative; outline: none; } #t::after { ${rule} }</style><button>before</button><button id="t" tabindex="0">x</button><button>after</button>`;
  const cases: { what: string; html: string; forced: boolean; extra?: Partial<DisabledRow>; fails: RegExp | null }[] = [
    { what: 'a solid 2px line in the disabled grey', html: stops(OK), forced: false, fails: null },
    { what: 'a line of another colour', html: stops(OK.replace(GREY, '#0a6ed1')), forced: false, fails: /R: the line/ },
    { what: 'a dotted line', html: stops(OK.replace('solid', 'dotted')), forced: false, fails: /a solid line/ },
    { what: 'a 1px line', html: stops(OK.replace('2px solid', '1px solid').replace('-2px', '-1px')), forced: false, fails: /2px at least/ },
    { what: 'no line at all', html: stops('outline: none;'), forced: false, fails: /./ },
    { what: 'in a sheet: the line outside the item', html: stops(OK.replace('-2px', '2px')), forced: false, extra: { inSheet: true }, fails: /the line inside the item/ },
    { what: 'in a sheet: the line inside the item', html: stops(OK), forced: false, extra: { inSheet: true }, fails: null },
    { what: 'a bar in the disabled grey', html: BAR(`content: ""; position: absolute; left: 0; top: 0; width: 3px; height: 100%; background: ${GREY};`), forced: false, extra: { bar: true }, fails: null },
    { what: 'a bar that is not drawn', html: BAR('content: none;'), forced: false, extra: { bar: true }, fails: /the bar is drawn/ },
    { what: 'a bar of another colour', html: BAR('content: ""; position: absolute; left: 0; top: 0; width: 3px; height: 100%; background: #0a6ed1;'), forced: false, extra: { bar: true }, fails: /R: the bar/ },
    { what: 'forced colours: Highlight', html: stops('outline: 2px solid Highlight; outline-offset: -2px;'), forced: true, fails: null },
    { what: 'forced colours: the grey of the light theme', html: stops(OK), forced: true, fails: /R: Highlight/ },
  ];
  for (const c of cases) {
    test(`${c.what}: ${c.fails ? 'fails' : 'passes'}`, async ({ page }) => {
      if (c.forced) await page.emulateMedia({ forcedColors: 'active' });
      const target = await mount(page, c.html);
      if (c.forced) await optOutOfForcedColours(page);
      const check = expectDisabledFocusLine(page, row({ focusable: true, ...c.extra }), target, c.forced);
      if (c.fails) await expect(check).rejects.toThrow(c.fails);
      else await check;
    });
  }
});
