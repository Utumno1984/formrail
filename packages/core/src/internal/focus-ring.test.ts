import { describe, expect, it } from 'vitest';
import * as ring from './focus-ring';
import tokensCss from '../styles/tokens.css?raw';
import cellsCss from '../styles/focus-ring-cells.css?raw';

// Pins the declarations of each variant (#863): a geometry or colour change is a decision, not a side effect.
const HIGHLIGHT = 'forced-colors:focus-visible:[outline-color:Highlight]';

// The line (its width is a custom property), its place inside the contour, and the item of a list reached from the keyboard.
const LINE = '[outline:var(--focus-rop-width)_solid_var(--color-rop-focus)]';
const INSIDE = '-outline-offset-(--focus-rop-width)';
const ITEM = '[&:is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]';
// The same item when it is unavailable but reachable (#876): grey line and bar, neutral fill, `Highlight` in forced colours.
const ITEM_OFF = '[&:is([aria-disabled=true],[data-disabled]):is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]';
const expected: Record<string, string> = {
  FOCUS_RING_INSET: `[:where(&:focus-visible)]:rounded-(--focus-rop-radius) focus-visible:${LINE} focus-visible:${INSIDE} ${HIGHLIGHT}`,
  FOCUS_RING_INSET_ERROR: `focus-visible:[outline:var(--focus-rop-width)_solid_var(--color-rop-error)] focus-visible:${INSIDE} ${HIGHLIGHT}`,
  FOCUS_RING_INVALID:
    'aria-invalid:focus-visible:[outline-color:var(--color-rop-error)] forced-colors:aria-invalid:focus-visible:[outline-color:Highlight]',
  FOCUS_RING_DISABLED:
    'aria-disabled:focus-visible:[outline-color:var(--color-rop-disabled-content)] forced-colors:aria-disabled:focus-visible:[outline-color:Highlight]',
  FOCUS_RING_DISABLED_DEEP:
    'data-[disabled]:focus-visible:after:[outline-color:var(--color-rop-disabled-content)] forced-colors:data-[disabled]:focus-visible:after:[outline-color:Highlight]',
  FOCUS_RING_FILLED: `focus-visible:[outline:var(--focus-rop-width)_solid_var(--color-rop-primary-contrast)] focus-visible:outline-offset-[calc(-2px_-_var(--focus-rop-width))] ${HIGHLIGHT}`,
  FOCUS_RING_FILLED_XS: `focus-visible:[outline:var(--focus-rop-width)_solid_var(--color-rop-primary-contrast)] focus-visible:outline-offset-[calc(-1px_-_var(--focus-rop-width))] ${HIGHLIGHT}`,
  FOCUS_RING_CONTENT: `focus-visible:[outline:var(--focus-rop-width)_solid_currentColor] focus-visible:${INSIDE} ${HIGHLIGHT}`,
  FOCUS_RING_INSET_CLEAR: 'focus-visible:outline-offset-[calc(-1px_-_var(--focus-rop-width))]',
  FOCUS_RING_INSET_DEEP:
    `focus-visible:after:${LINE} focus-visible:after:${INSIDE} forced-colors:focus-visible:after:[outline-color:Highlight] ` +
    'focus-visible:relative focus-visible:after:absolute focus-visible:after:inset-[3px] focus-visible:after:rounded-(--focus-rop-radius) focus-visible:after:pointer-events-none focus-visible:[outline-style:none]',
  FOCUS_RING_ITEM:
    `${ITEM}:[outline:var(--focus-rop-item-line)_solid_var(--color-rop-focus)] ${ITEM}:outline-offset-[calc(-1px_-_var(--focus-rop-item-line))] ` +
    `${ITEM}:bg-rop-focus-item ${ITEM}:rounded-rop-sm ${ITEM}:after:absolute ${ITEM}:after:start-0 ${ITEM}:after:inset-y-[3px] ` +
    `${ITEM}:after:w-(--focus-rop-item-bar) ${ITEM}:after:rounded-e-full ${ITEM}:after:bg-rop-focus ` +
    `forced-colors:${ITEM}:[outline-width:2px] forced-colors:${ITEM}:-outline-offset-3 forced-colors:${ITEM}:[outline-color:Highlight] forced-colors:${ITEM}:after:hidden ` +
    `${ITEM_OFF}:[outline-color:var(--color-rop-disabled-content)] ${ITEM_OFF}:bg-rop-surface-subtle ${ITEM_OFF}:after:bg-rop-disabled-content ` +
    `forced-colors:${ITEM_OFF}:[outline-color:Highlight]`,
  FOCUS_FILL_LINK:
    'focus-visible:bg-rop-focus-link! focus-visible:text-rop-focus-link-text! focus-visible:no-underline! focus-visible:[box-shadow:inset_0_calc(var(--focus-rop-link-underline)_*_-1)_0_var(--color-rop-focus)] ' +
    `focus-visible:rounded-[2px] focus-visible:[outline:2px_solid_transparent] focus-visible:outline-offset-0 ${HIGHLIGHT} supports-[box-decoration-break:clone]:[box-decoration-break:clone]`,
  FOCUS_RING_OUTSET: `focus-visible:${LINE} focus-visible:outline-offset-2 ${HIGHLIGHT}`,
  FOCUS_RING_INSET_WITHIN: `has-[input:focus-visible]:${LINE} has-[input:focus-visible]:${INSIDE} forced-colors:has-[input:focus-visible]:[outline-color:Highlight]`,
  FOCUS_RING_INVALID_WITHIN:
    'data-[invalid]:has-[input:focus-visible]:[outline-color:var(--color-rop-error)] forced-colors:data-[invalid]:has-[input:focus-visible]:[outline-color:Highlight]',
  FOCUS_RING_LABEL:
    `has-[>:first-child_input:focus-visible]:${LINE} has-[>:first-child_input:focus-visible]:${INSIDE} ` +
    'forced-colors:has-[>:first-child_input:focus-visible]:[outline-color:Highlight]',
  FOCUS_RING_LABEL_AFTER:
    `has-[>:first-child_input:focus-visible]:after:${LINE} has-[>:first-child_input:focus-visible]:after:outline-offset-2 ` +
    'forced-colors:has-[>:first-child_input:focus-visible]:after:[outline-color:Highlight]',
  FOCUS_RING_LABELLED_BOX:
    `focus-visible:${LINE} focus-visible:outline-offset-2 ${HIGHLIGHT} ` +
    'group-has-[:focus-visible]/row:focus-visible:[outline-style:none]',
  FOCUS_RING_INSET_CHILD: `focus-visible:${LINE} focus-visible:${INSIDE} ${HIGHLIGHT} [&:is(:has(>:focus-visible)>*)]:focus-visible:[outline-style:none]`,
  // Component classes (#1112): the declarations are in styles/focus-ring-cells.css, pinned below with the same values the
  // utilities of these three constants had.
  FOCUS_RING_CELL: 'rop-focus-cell',
  FOCUS_RING_CELL_LINK: 'rop-focus-cell-link',
  FOCUS_RING_CELL_CHOICE: 'rop-focus-cell-choice',
  FOCUS_RING_INSET_OVER_CHILD:
    `has-[>[data-rop-focus-child]:focus-visible]:after:${LINE} has-[>[data-rop-focus-child]:focus-visible]:after:${INSIDE} has-[>[data-rop-focus-child]:focus-visible]:after:rounded-(--focus-rop-radius) ` +
    'forced-colors:has-[>[data-rop-focus-child]:focus-visible]:after:[outline-color:Highlight]',
};

// The focus states a ring is gated on: the control itself, a box over its input, a label over the box of its
// choice control, on the label or its ::after (and that box under such a label), a box over its marked direct child (and
// that child under its box), a table cell, on its ::after, over its only control (and that control in such a cell), the highlighted
// item of a list reached from the keyboard, or its ::after.
const GATE = String.raw`(?:has-\[:focus-visible\](?::after)?|has-\[>div>:is\(a,span\):only-child:not\(\[data-rop-focus-fill\]\):focus-visible\](?::after)?|\[:where\(&:focus-visible\)\]|\[&:is\(:has\(>:focus-visible\)>\*\)\]:focus-visible|\[&:has\(\S*:focus-visible\)\S*:focus-visible\]|has-\[input:focus-visible\]|has-\[>:first-child_input:focus-visible\](?::after)?|group-has-\[:focus-visible\]/row|focus-visible(?::after)?|has-\[>\[data-rop-focus-child\]:focus-visible\]:after|\[&:is\((?:\[aria-disabled=true\],\[data-disabled\]\):is\()?:focus-visible,\[data-rop-key-active\]\):not\(\[data-rop-pointer\]_\*\)\](?::after)?)`;

// Constants that name a component class (#1112, part 6c): their declarations are the `@apply` list of that class in
// styles/focus-ring-cells.css, pinned with the same values (`expected`) the constant had, and read by every check below.
const COMPONENT_CLASSES: Record<string, string> = {
  FOCUS_RING_INSET: 'rop-focus-inset',
  FOCUS_RING_DISABLED: 'rop-focus-disabled',
  FOCUS_FILL_LINK: 'rop-focus-fill-link',
  FOCUS_RING_FILLED: 'rop-focus-filled',
  FOCUS_RING_FILLED_XS: 'rop-focus-filled-xs',
  FOCUS_RING_CONTENT: 'rop-focus-content',
  FOCUS_RING_OUTSET: 'rop-focus-outset',
  FOCUS_RING_LABEL: 'rop-focus-label',
  FOCUS_RING_LABEL_AFTER: 'rop-focus-label-after',
  FOCUS_RING_LABELLED_BOX: 'rop-focus-labelled-box',
};
// The plain utilities a constant keeps beside its class: a rule with no state in its selector (FILL_LINK's `clone`, there
// without focus too) would be bare in a component class.
const PLAIN_BESIDE: Record<string, string> = {
  FOCUS_FILL_LINK: 'supports-[box-decoration-break:clone]:[box-decoration-break:clone]',
};
const sheet = cellsCss.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');
/** The `@apply` list of a component class, or '' when the class is not a single `@apply`. */
const applied = (name: string) => sheet.match(new RegExp(String.raw`@utility ${name} \{ @apply ([^;{}]*); \}`))?.[1] ?? '';
/**
 * A class's `@apply` list without the `!` of its forced-colours utilities: the utilities the constant listed. In a class
 * they are `!important` so that `Highlight` wins over a consumer focus colour emitted after it (pinned below).
 */
const unforced = (list: string) =>
  list
    .split(' ')
    .map((part) => (part.startsWith('forced-colors:') ? part.replace(/!$/, '') : part))
    .join(' ');
/** The declarations of a constant: its own utilities, or those of the component class it names. */
const declarationsOf = (name: string): string =>
  name in COMPONENT_CLASSES
    ? [unforced(applied(COMPONENT_CLASSES[name]!)), PLAIN_BESIDE[name]].filter(Boolean).join(' ')
    : (ring as Record<string, string>)[name]!;

describe('focus ring constants', () => {
  it('exports exactly the documented variants', () => {
    expect(Object.keys(ring).sort()).toEqual(Object.keys(expected).sort());
  });

  it.each(Object.entries(expected))('%s keeps its declarations', (name, value) => {
    expect(declarationsOf(name)).toBe(value);
  });

  it.each(Object.entries(COMPONENT_CLASSES))('%s: in forced colours every utility of %s is !important, so Highlight wins over a consumer colour', (_name, className) => {
    const forced = applied(className)
      .split(' ')
      .filter((part) => part.startsWith('forced-colors:'));
    expect(forced.length).toBeGreaterThan(0);
    for (const part of forced) expect(part, part).toMatch(/^forced-colors:.*:\[outline-color:Highlight\]!$/);
  });

  it.each(Object.entries(COMPONENT_CLASSES))('%s names its component class, %s, and nothing else', (name, className) => {
    expect((ring as Record<string, string>)[name]).toBe([className, PLAIN_BESIDE[name]].filter(Boolean).join(' '));
    expect(sheet).toContain(`@utility ${className} {`);
    expect(applied(className)).not.toBe('');
  });

  it('reads the @apply list of a class, and nothing for a class that is not one', () => {
    expect(applied('rop-focus-outset')).toBe(`${expected.FOCUS_RING_OUTSET}!`);
    expect(unforced(applied('rop-focus-outset'))).toBe(expected.FOCUS_RING_OUTSET);
    expect(applied('rop-focus-cell')).toBe('');
    expect(applied('rop-focus-missing')).toBe('');
  });

  // The INVALID, DISABLED, SELECTED and INSET_CLEAR constants are joined to another, not a ring of their own,
  // FOCUS_FILL_LINK is a background, and the CELL constants name component classes (their rules are pinned below).
  const rings = Object.keys(ring)
    .filter((name) => !/^FOCUS_RING_(?:INVALID|DISABLED|SELECTED|INSET_CLEAR|CELL)|^FOCUS_FILL/.test(name))
    .map((name) => [name, declarationsOf(name)] as const);

  it.each(rings)('%s is outline only, gated on the focus state, with Highlight in forced-colors', (_name, value) => {
    expect(value).toMatch(new RegExp(String.raw`(?:^|\s)${GATE}:\[outline:var\(--focus-rop-(?:width|item-line)\)_solid_(?:var\(--color-rop-[a-z-]+\)|currentColor)\](?:\s|$)`));
    expect(value).not.toMatch(/(?:^|\s)(?:shadow|ring)(?:-|\s|$)|box-shadow/);
    expect(value).toContain('[outline-color:Highlight]');
    expect(value).toMatch(new RegExp(String.raw`forced-colors:${GATE}:\[outline-color:Highlight\]`));
    // Every utility of the ring is behind the focus state (a bare utility would draw the ring at rest).
    for (const part of value.split(' ')) expect(part, part).toMatch(new RegExp(String.raw`^(?:${GATE}|forced-colors):`));
  });

  it('the colour and the width of a variant are tokens declared by tokens.css', () => {
    for (const [key, value] of rings) {
      // The content variant has no token: its line is the colour of the content (pinned below).
      if (key === 'FOCUS_RING_CONTENT') continue;
      const names = [...value.matchAll(/var\((--(?:color|focus)-rop-[a-z-]+)\)/g)].map((m) => m[1]!);
      expect(names.length).toBeGreaterThan(1);
      for (const name of names) expect(tokensCss, name).toContain(`${name}:`);
    }
  });

  it('only the filled and error variants leave the focus token, and never use the primary', () => {
    // And the content variant (currentColor, pinned below).
    for (const [name, value] of rings) {
      expect(value, name).not.toContain('--color-rop-primary)');
      if (!/FILLED|ERROR|CONTENT/.test(name)) expect(value, name).toContain('var(--color-rop-focus)');
    }
  });

  it('FOCUS_RING_CONTENT draws a currentColor line inside the contour', () => {
    const content = declarationsOf('FOCUS_RING_CONTENT');
    const declarations = content.split(' ');
    expect(declarations).toContain('focus-visible:[outline:var(--focus-rop-width)_solid_currentColor]');
    expect(declarations).toContain('focus-visible:-outline-offset-(--focus-rop-width)');
    expect(content).not.toContain('var(--color');
    expect(content).not.toMatch(/(?:^|\s)focus-visible:outline-offset/);
  });
});

// The disabled line (#876, design principle 6): a disabled control that stays focusable draws the line of its family in the
// disabled grey; only the colour changes, and forced colours keep Highlight.
describe.each([
  ['FOCUS_RING_DISABLED', 'an aria-disabled control under :focus-visible', declarationsOf('FOCUS_RING_DISABLED'), 'aria-disabled:focus-visible'],
  ['FOCUS_RING_DISABLED_DEEP', 'the ::after of a data-disabled trigger under :focus-visible', ring.FOCUS_RING_DISABLED_DEEP, 'data-[disabled]:focus-visible:after'],
])('%s: the disabled colour of the line', (_name, on, value, gate) => {
  const parts = value.split(' ');

  it(`only sets the colour, on ${on}, to the disabled content token`, () => {
    expect(parts).toEqual([`${gate}:[outline-color:var(--color-rop-disabled-content)]`, `forced-colors:${gate}:[outline-color:Highlight]`]);
    expect(tokensCss).toContain('--color-rop-disabled-content:');
    expect(value).not.toMatch(/\[outline:|outline-offset|--color-rop-primary|--color-rop-focus/);
  });

  it('its forced-colors rule has the same selector as the disabled colour, so Highlight wins over it', () => {
    const selector = (part: string) => part.replace(/^forced-colors:/, '').replace(/:\[outline-color:[^\]]+\]$/, '');
    expect(selector(parts[1]!)).toBe(selector(parts[0]!));
  });
});

describe.each([
  ['FOCUS_RING_INVALID', 'an aria-invalid control under :focus-visible', ring.FOCUS_RING_INVALID, 'aria-invalid:focus-visible'],
  ['FOCUS_RING_INVALID_WITHIN', 'a data-invalid box over a :focus-visible input', ring.FOCUS_RING_INVALID_WITHIN, 'data-[invalid]:has-[input:focus-visible]'],
])('%s: the error colour of the inset line', (_name, on, value, gate) => {
  const parts = value.split(' ');

  it(`only sets the colour, on ${on}, to the error token`, () => {
    expect(parts).toEqual([`${gate}:[outline-color:var(--color-rop-error)]`, `forced-colors:${gate}:[outline-color:Highlight]`]);
    expect(tokensCss).toContain('--color-rop-error:');
    // No width, style or offset: the geometry is INSET's, so the line does not move when the field turns valid.
    expect(value).not.toMatch(/\[outline:|outline-offset/);
  });

  it('its forced-colors rule has the same selector as the error colour, so Highlight wins over it', () => {
    const selector = (part: string) => part.replace(/^forced-colors:/, '').replace(/:\[outline-color:[^\]]+\]$/, '');
    expect(selector(parts[1]!)).toBe(selector(parts[0]!));
  });
});

// The default look (a fill and a bar on the item of a list, a fill and a line under a link) and the one of a line alone are
// two sets of these values: their names are public.
describe('focus look: the custom properties', () => {
  it('tokens.css declares every one of them, with the default look', () => {
    const value = (name: string) => new RegExp(String.raw`^  ${name}: (.+);$`, 'm').exec(tokensCss)?.[1];
    expect(
      Object.fromEntries(['width', 'radius', 'item-bar', 'item-line', 'link-underline'].map((name) => [name, value(`--focus-rop-${name}`)])),
    ).toEqual({ width: '2px', radius: '6px', 'item-bar': '3px', 'item-line': '0px', 'link-underline': '2px' });
    expect(Object.fromEntries(['focus', 'focus-item', 'focus-link', 'focus-link-text'].map((name) => [name, value(`--color-rop-${name}`)]))).toEqual({
      focus: 'var(--color-rop-blue-800)',
      'focus-item': 'color-mix(in srgb, var(--color-rop-blue-600) 16%, var(--color-rop-surface))',
      'focus-link': 'color-mix(in srgb, var(--color-rop-blue-600) 16%, var(--color-rop-surface))',
      'focus-link-text': 'var(--color-rop-focus)',
    });
  });

  it('every one of them is read by a constant', () => {
    // Read through the declarations of each constant: the ones that name a component class read them in its `@apply` list.
    const all = Object.keys(ring).map(declarationsOf).join(' ');
    for (const name of tokensCss.match(/--(?:focus-rop|color-rop-focus)[\w-]*(?=:)/g)!) {
      // A colour is read as a variable or through its utility.
      expect(all.includes(`(${name})`) || all.includes(`-${name.replace('--color-', '')}`), name).toBe(true);
    }
  });
});

describe('focus ring and consumer classes', () => {
  // The constants that are still utilities: tailwind-merge sees their forced-colors utility on the element and must keep it.
  it('a consumer outline colour class does not drop the forced-colors Highlight utility (tailwind-merge)', async () => {
    const { cn } = await import('../utils/cn');
    const utilities = Object.entries(ring)
      .filter(([name, value]) => !(name in COMPONENT_CLASSES) && value.includes('outline-color'))
      .map(([, value]) => value);
    expect(utilities).toHaveLength(9);
    for (const value of utilities) {
      const merged = cn(value, 'focus-visible:outline-red-500');
      expect(merged).toContain('[outline-color:Highlight]');
      expect(merged).toContain('focus-visible:outline-red-500');
    }
  });

  // The constants that name a component class: the Highlight rule is inside the class (its compiled rule is checked in
  // test/styles.test.ts), so the class must stay whole on the element next to a consumer outline colour.
  it('a consumer outline colour class keeps the component class that holds the forced-colors Highlight rule', async () => {
    const { cn } = await import('../utils/cn');
    const named = Object.keys(COMPONENT_CLASSES).filter((name) => declarationsOf(name).includes('[outline-color:Highlight]'));
    expect(named.sort()).toEqual(Object.keys(COMPONENT_CLASSES).sort());
    for (const name of named) {
      const merged = cn((ring as Record<string, string>)[name]!, 'focus-visible:outline-red-500').split(' ');
      expect(merged).toContain(COMPONENT_CLASSES[name]);
      expect(merged).toContain('focus-visible:outline-red-500');
    }
  });
});

// The component classes of the cells (#1112): the declarations the utilities of FOCUS_RING_CELL, FOCUS_RING_CELL_LINK and
// FOCUS_RING_CELL_CHOICE had, one rule each, with the same selectors (so the same specificity). Comments and white space aside.
describe('the component classes of the cell focus line', () => {
  const css = cellsCss.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');
  const LINK = '&:has(> div > :is(a, span):only-child:not([data-rop-focus-fill]):focus-visible)';
  const AFTER =
    "{ content: ''; position: absolute; inset: 1px; outline: var(--focus-rop-width) solid var(--color-rop-focus); " +
    'outline-offset: calc(var(--focus-rop-width) * -1); @apply rounded-(--focus-rop-radius); pointer-events: none; }';
  const FORCED = '{ inset: calc(0.25rem * 0.5) !important; outline-color: Highlight !important; }';

  it.each([
    ['rop-focus-cell', `&:has(:is(:focus-visible))::after ${AFTER}`],
    ['rop-focus-cell', '&:has(:focus-visible) :focus-visible { outline-style: none; }'],
    ['rop-focus-cell', `@media (forced-colors: active) { &:has(:is(:focus-visible))::after ${FORCED} }`],
    ['rop-focus-cell-link', `${LINK} { position: relative; }`],
    ['rop-focus-cell-link', `${LINK}::after ${AFTER}`],
    ['rop-focus-cell-link', `${LINK} > div > :focus-visible { outline-style: none; }`],
    ['rop-focus-cell-link', `@media (forced-colors: active) { ${LINK}::after ${FORCED} }`],
    [
      'rop-focus-cell-choice',
      "& label > :only-child input:not([role='switch']):focus-visible { outline-offset: calc((min(28px, var(--rop-list-report-row-height) - 4px) - 14px) / 2 - var(--focus-rop-width)); }",
    ],
  ])('%s: %s', (name, rule) => {
    const body = css.match(new RegExp(String.raw`@utility ${name} \{(.*?)\} (?:@utility|$)`))?.[1] ?? '';
    expect(body).toContain(rule);
  });

  it('each class is named by its constant, and every token it reads is declared by tokens.css', () => {
    expect(new Set([...css.matchAll(/@utility ([\w-]+)/g)].map((m) => m[1]))).toEqual(
      new Set([ring.FOCUS_RING_CELL, ring.FOCUS_RING_CELL_LINK, ring.FOCUS_RING_CELL_CHOICE, ...Object.values(COMPONENT_CLASSES)]),
    );
    for (const [, name] of css.matchAll(/var\((--(?:color|focus)-rop-[a-z-]+)\)/g)) expect(tokensCss, name).toContain(`${name}:`);
  });
});
