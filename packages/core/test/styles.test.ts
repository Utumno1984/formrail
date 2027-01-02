// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cn } from '../src/index';
import { FOCUS_RING_LABEL } from '../src/internal/focus-ring';
import { paletteOrder, parseDerivedTokens, parseTokenScale } from '../src/utils/token-scale';
import { FORCED_FOCUS_CLASSES, customProperties, findGlobalLeaks, forcedFocusRules, stripComments, styleRules } from './helpers/css-analysis';

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tokensCss = readFileSync(join(packageDir, 'src/styles/tokens.css'), 'utf8');
const themeCss = readFileSync(join(packageDir, 'dist/theme.css'), 'utf8');
const focusCellsCss = readFileSync(join(packageDir, 'src/styles/focus-ring-cells.css'), 'utf8');
const controlsCss = readFileSync(join(packageDir, 'src/styles/controls.css'), 'utf8');
const stylesCss = readFileSync(join(packageDir, 'dist/styles.css'), 'utf8');

const tokenVars = customProperties(tokensCss);
const tokenNames = [...tokenVars.keys()];
const namesOf = (group: string): string[] =>
  tokenNames
    .filter((n) => n.startsWith(`--${group}-`) && !n.includes('--', 2 + group.length))
    .map((n) => n.slice(`--${group}-`.length));

describe('design tokens (src/styles/tokens.css, built into dist/theme.css and dist/styles.css)', () => {
  it('theme.css is the token source as is, followed by the component classes the sources name', () => {
    // The focus line of the table cells (#1112, part 6) and the states of Button and Checkbox (part 6b): a Tailwind v4
    // consumer (mode b) generates a class the sources name only from a definition it reads. Each part is needed.
    expect(themeCss).toBe(`${tokensCss}\n${focusCellsCss}\n${controlsCss}`);
    expect(themeCss.startsWith(tokensCss)).toBe(true);
    for (const [part, name] of [[focusCellsCss, 'rop-focus-cell-choice'], [controlsCss, 'rop-checkbox-mark']] as const) {
      expect(part).toContain(`@utility ${name} `);
      expect(themeCss).toContain(`@utility ${name} `);
    }
  });

  it('defines semantic colors, the typographic scale, sans + mono families, radii', () => {
    for (const color of ['text', 'surface', 'border', 'primary', 'info', 'success', 'warning', 'error']) {
      expect(tokenVars.has(`--color-rop-${color}`), `color ${color}`).toBe(true);
    }
    for (const size of ['caption', 'body', 'label', 'title-sm', 'title-md', 'title-lg']) {
      expect(tokenVars.has(`--text-rop-${size}`), `size ${size}`).toBe(true);
      expect(tokenVars.has(`--text-rop-${size}--line-height`), `line height ${size}`).toBe(true);
    }
    expect(tokenVars.has('--font-rop-sans')).toBe(true);
    expect(namesOf('radius').length).toBeGreaterThan(0);
  });

  it('the mono stack is a system stack ending with the generic `monospace`, no web font', () => {
    const mono = tokenVars.get('--font-rop-mono') ?? '';
    expect(mono.split(',').pop()?.trim()).toBe('monospace');
    expect(tokensCss).not.toMatch(/@font-face|url\(/);
    expect(stylesCss).not.toMatch(/@font-face|url\(/);
  });

  it('the z-index scale is strictly increasing: sticky < overlay < modal < popover < toast < tooltip', () => {
    // Read from the generated CSS, not from the source.
    const generated = customProperties(stylesCss);
    const order = ['sticky', 'overlay', 'modal', 'popover', 'toast', 'tooltip'];
    const values = order.map((name) => Number(generated.get(`--z-index-rop-${name}`)));
    expect(values.every((v) => Number.isInteger(v))).toBe(true);
    for (let i = 1; i < values.length; i += 1) {
      expect(values[i], `${order[i]} above ${order[i - 1]}`).toBeGreaterThan(values[i - 1] as number);
    }
  });

  it('every custom property lives in ONE namespace and none redefines a default Tailwind token', () => {
    const namespaces = new Set<string>();
    // Declarations only: an `@apply` of the component classes names utilities, such as the arbitrary property
    // `[--rop-fill-max-w:stretch]` of a Button, which the components use in styles.css alike and declare on the element.
    for (const name of customProperties(themeCss.replace(/@apply [^;]+;/g, '')).keys()) {
      const match = /^--(color|text|font|radius|z-index|icon|container|motion|animate|space|focus)-([a-z]+)-/.exec(name);
      expect(match, `${name} is outside a <group>-<namespace>- prefix`).not.toBeNull();
      namespaces.add(match?.[2] as string);
    }
    expect([...namespaces]).toEqual(['rop']);
    // Default Tailwind tokens must not appear in the token file.
    expect(stripComments(tokensCss)).not.toMatch(
      /--spacing\s*:|--color-(red|blue|gray|green)-\d+|--breakpoint-|--tw-/,
    );
    // No bare `@import "tailwindcss"` and no preflight reference in the published token file.
    expect(themeCss).not.toMatch(/@import|preflight/i);
  });
});

describe('derived tokens (optional overrides resolved at the point of use)', () => {
  const derived = parseDerivedTokens(tokensCss);

  it('the `@theme reference` block holds exactly the derived tokens of the public contract', () => {
    expect([...derived.keys()].sort()).toEqual(
      ['control-ink', 'error-active', 'error-hover', 'focus-link-text', 'primary-active', 'primary-hover', 'primary-muted', 'primary-subtle', 'primary-subtle-hover', 'primary-text', 'primary-text-active', 'primary-text-hover', 'readonly-indicator', 'readonly-surface', 'surface-pressed'].map(
        (name) => `--color-rop-${name}`,
      ),
    );
  });

  it('none is declared in the compiled CSS: the public name stays unset', () => {
    const declared = customProperties(stylesCss);
    for (const name of derived.keys()) expect(declared.has(name), name).toBe(false);
  });

  // Guard on an implicit Tailwind behaviour: `@theme reference` is what writes `var(<token>, <value>)`,
  // nothing in tokens.css does. If that ever changes, the whole theming contract goes with it.
  it('every compiled utility is var(<token>, <formula>), never a bare var(<token>)', () => {
    for (const [name, value] of derived) {
      // Public, and no component reads it since the count of the List Report lost its tint (#750): no utility.
      if (name === '--color-rop-primary-muted') expect(stylesCss, name).not.toContain(name);
      else expect(stylesCss, name).toContain(`var(${name}, ${value})`);
      expect(stylesCss, name).not.toContain(`var(${name})`);
    }
  });

  it('the base tokens and the literal palette stay declared and readable', () => {
    const declared = customProperties(stylesCss);
    for (const name of ['primary', 'error', 'surface-subtle', 'text-muted', 'blue-50', 'blue-600', 'blue-800']) {
      expect(declared.has(`--color-rop-${name}`), name).toBe(true);
    }
  });

});

describe('parseDerivedTokens', () => {
  it('reads the block as declared and ignores comments', () => {
    const css = '/* @theme reference { --x: 0; } */ @theme static { --a: 1; } @theme reference { /* note */ --b: var(--a); }';
    expect([...parseDerivedTokens(css)]).toEqual([['--b', 'var(--a)']]);
  });

  it('fails loudly without the block', () => {
    expect(() => parseDerivedTokens('@theme static { --a: 1; }')).toThrow(/no @theme reference block/);
  });

  it('fails loudly on a second @theme reference block, whatever its other options', () => {
    expect(() => parseDerivedTokens('@theme reference { --a: 1; } @theme reference { --b: 2; }')).toThrow(
      /2 @theme reference blocks/,
    );
    expect(() => parseDerivedTokens('@theme reference { --a: 1; } @theme inline reference { --b: 2; }')).toThrow(
      /2 @theme reference blocks/,
    );
  });

  it('fails loudly on a nested at-rule or rule instead of truncating the block at its first `}`', () => {
    expect(() =>
      parseDerivedTokens('@theme reference { --a: 1; @media (min-width: 1px) { --b: 2; } --c: 3; }'),
    ).toThrow(/nested rule or at-rule/);
    expect(() => parseDerivedTokens('@theme reference { @supports (color: red) { --a: 1; } }')).toThrow(
      /nested rule or at-rule/,
    );
  });

  it('a commented-out block or nested rule does not count (comments are stripped first)', () => {
    const css = '/* @theme reference { --x: 0; } */ @theme reference { --a: 1; /* @media x { } */ }';
    expect([...parseDerivedTokens(css)]).toEqual([['--a', '1']]);
  });

  it('fails loudly on a block that is never closed', () => {
    expect(() => parseDerivedTokens('@theme reference { --a: 1;')).toThrow(/is not closed/);
  });

  it('reads a last declaration without its optional `;`', () => {
    expect([...parseDerivedTokens('@theme reference { --a: 1; --b: var(--a) }')]).toEqual([
      ['--a', '1'],
      ['--b', 'var(--a)'],
    ]);
  });

  it('fails loudly on text that is not a declaration instead of dropping it', () => {
    expect(() => parseDerivedTokens('@theme reference { --a: 1 --b: 2; }')).toThrow(/not a declaration/);
    expect(() => parseDerivedTokens('@theme reference { --a: 1; stray; }')).toThrow(/not a declaration/);
    expect(() => parseDerivedTokens('@theme reference { stray --a: 1; }')).toThrow(/not a declaration/);
    expect(() => parseDerivedTokens('@theme reference { --a: ; }')).toThrow(/not a declaration/);
  });
});

describe('paletteOrder', () => {
  const base = '@theme static { --color-rop-a: #000; --color-rop-b: #111; --color-rop-c: #222; }';

  it('of tokens.css: each derived swatch right after the base colour its formula reads', () => {
    const order = paletteOrder(tokensCss);
    const after = (name: string) => order[order.indexOf(`rop-${name}`) + 1];
    expect(after('surface-subtle')).toBe('rop-surface-pressed');
    expect(after('surface-pressed')).toBe('rop-readonly-surface');
    expect(after('text-muted')).toBe('rop-readonly-indicator');
    expect(after('primary')).toBe('rop-primary-hover');
    // The hover of the primary text names `primary-hover` first, its active `primary-active`: each follows that swatch.
    expect(after('primary-hover')).toBe('rop-primary-text-hover');
    expect(after('primary-text-hover')).toBe('rop-primary-active');
    expect(after('primary-active')).toBe('rop-primary-text-active');
    expect(after('error')).toBe('rop-error-hover');
    expect(after('error-hover')).toBe('rop-error-active');
    expect([...order].sort()).toEqual([...parseTokenScale(tokensCss).color].sort());
  });

  it('keeps the declaration order among derived tokens of one base, and chains a derived-of-derived', () => {
    const css = `${base} @theme reference {
      --color-rop-a-2: color-mix(in srgb, var(--color-rop-a) 50%, black);
      --color-rop-b-1: var(--color-rop-b);
      --color-rop-a-3: var(--color-rop-a-2);
      --color-rop-a-1: var(--color-rop-a);
    }`;
    expect(paletteOrder(css)).toEqual(['rop-a', 'rop-a-2', 'rop-a-3', 'rop-a-1', 'rop-b', 'rop-b-1', 'rop-c']);
  });

  it('places a last derived token declared without `;` after its base', () => {
    const css = `${base} @theme reference {
      --color-rop-a-2: var(--color-rop-a);
      --color-rop-b-1: var(--color-rop-b);
      --color-rop-a-1: var(--color-rop-a)
    }`;
    expect(paletteOrder(css)).toEqual(['rop-a', 'rop-a-2', 'rop-a-1', 'rop-b', 'rop-b-1', 'rop-c']);
  });

  it('throws on a derived token whose name is not a color token (a wrong name)', () => {
    expect(() => paletteOrder(`${base} @theme reference { --colour-rop-a-1: var(--color-rop-a); }`)).toThrow(
      /--colour-rop-a-1 is not a color token/,
    );
    expect(() => paletteOrder(`${base} @theme reference { --color-rop-a--hover: var(--color-rop-a); }`)).toThrow(
      /--color-rop-a--hover is not a color token/,
    );
  });

  it('throws on a formula that reads no known color (a wrong anchor)', () => {
    expect(() => paletteOrder(`${base} @theme reference { --color-rop-x: var(--color-rop-missing); }`)).toThrow(
      /--color-rop-x .* references no other color token/,
    );
    expect(() => paletteOrder(`${base} @theme reference { --color-rop-x: #fff; }`)).toThrow(/references no other color token/);
    expect(() => paletteOrder(`${base} @theme reference { --color-rop-x: var(--color-rop-x); }`)).toThrow(
      /references no other color token/,
    );
  });

  it('throws on derived tokens that only read each other', () => {
    const css = `${base} @theme reference { --color-rop-x: var(--color-rop-y); --color-rop-y: var(--color-rop-x); }`;
    expect(() => paletteOrder(css)).toThrow(/rop-x, rop-y derive from each other in a cycle/);
  });
});

describe('styles.css (compiled)', () => {
  it('has no preflight, no global element selector, and every rule inside @layer', () => {
    expect(findGlobalLeaks(stylesCss)).toEqual([]);
    expect(stylesCss).toMatch(/@layer rop\.utilities\s*\{/);
    // Generic layer names would merge with (and reorder) the host app's own layers.
    expect(stylesCss).not.toMatch(/@layer\s+(theme|base|components|utilities|reset)\b/);
  });

  it('holds every component class of controls.css and focus-ring-cells.css, inside @layer rop.utilities', () => {
    // The components name these classes and nothing else styles them: a class missing from the bundle leaves a
    // Button, a Checkbox or a focused cell unstyled, and no Tailwind scan would add it back.
    const utilities = /@layer rop\.utilities\s*\{([\s\S]*?)\n\}/.exec(stylesCss)?.[1] ?? '';
    const names = [controlsCss, focusCellsCss].flatMap((css) => [...css.matchAll(/@utility ([\w-]+)\s*\{/g)].map((m) => m[1] as string));
    expect(names).toEqual(
      expect.arrayContaining(['rop-btn', 'rop-checkbox', 'rop-checkbox-dash', 'rop-focus-cell', 'rop-focus-cell-choice', 'rop-focus-content', 'rop-focus-labelled-box', 'rop-focus-inset', 'rop-focus-disabled', 'rop-focus-fill-link', 'rop-list-row-select', 'rop-list-node']),
    );
    expect(names).toHaveLength(51);
    const missing = names.filter((name) => !new RegExp(`\\.${name}(?![\\w-])`).test(utilities));
    expect(missing).toEqual([]);
  });

  it('a focus component class keeps its forced-colors Highlight rule in the compiled stylesheet', () => {
    // Before part 6c that rule was a utility on the element, which src/internal/focus-ring.test.ts proves cn() keeps next to
    // a consumer outline colour; in a class, cn() cannot drop it, so what must hold is that the build emits it.
    const source = focusCellsCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const classes = [...source.matchAll(/@utility (rop-focus-[\w-]+)\s*\{\s*@apply ([^;]*);/g)]
      .filter((m) => m[2]!.includes('[outline-color:Highlight]'))
      .map((m) => m[1] as string);
    expect(classes).toHaveLength(10);
    const missing = classes.filter(
      (name) => !new RegExp(String.raw`@media \(forced-colors: active\) \{\s*\.${name}(?![\w-])[^{}]*:focus-visible[^{}]*\{[^{}]*outline-color: Highlight !important;`).test(stylesCss),
    );
    expect(missing).toEqual([]);
  });

  it('in forced colours every declaration of a focus component class is !important: the system colour wins over a consumer one', () => {
    // A consumer focus colour (`focus-visible:outline-*`) is a utility with a variant, emitted after the component class at
    // the same specificity: without `!important` it would replace `Highlight` in forced colours (Firefox, mode (b)). The
    // cells' classes held the same rule before part 6c. Only the colour and the cell's inset are declared there, so a
    // consumer offset, radius or outline style still win as they did.
    const report = forcedFocusRules(stylesCss);
    expect(report.classes).toEqual(FORCED_FOCUS_CLASSES);
    expect(report.notImportant).toEqual([]);
    expect(report.properties).toEqual(['inset', 'outline-color']);
    // The focus lines of the two plates of a Button, a toggle that is on (#1116) and a pressed one: the other component
    // classes with one in forced colours.
    expect(report.otherOutlines).toHaveLength(2);
    expect(report.otherOutlines[0]).toMatch(/^\.rop-btn-toggle\.rop-btn-toggle\.rop-btn-toggle\[aria-pressed='true'\]:.*:focus-visible$/);
    expect(report.otherOutlines[1]).toMatch(/^\.rop-btn-plate\.rop-btn-plate\.rop-btn-plate:.*:focus-visible$/);
    expect(report.otherOutlinesNotImportant).toEqual([]);
  });

  it('in forced colours every outline colour of a focus line in the stylesheet is !important, the HighlightText of the filter pill included', () => {
    // Rule (d) of src/internal/focus-ring.guard.test.ts on the compiled output: a utility the library joins to a focus class
    // (the selected filter pill's `HighlightText`) loses to the class's `Highlight !important` unless it is `!important`
    // too; two `!important` rules then go by specificity and order, and the utility comes after the class.
    const forced = styleRules(stylesCss).filter(
      (rule) => rule.media.some((media) => media.includes('(forced-colors: active)')) && /:focus-visible|data-rop-key-active/.test(rule.selector),
    );
    const colours = forced.flatMap((rule) =>
      rule.declarations.filter((d) => d.property === 'outline-color' || d.property === 'outline').map((d) => ({ rule, d })),
    );
    expect(colours.length).toBeGreaterThan(20);
    expect(colours.filter(({ d }) => !d.important).map(({ rule, d }) => `${rule.selector} ${d.property}`)).toEqual([]);
    const pill = colours.filter(({ d }) => d.value === 'HighlightText');
    expect(pill).toHaveLength(1);
    expect(pill[0]!.rule.selector).toMatch(/aria-checked.*:focus-visible|:focus-visible.*aria-checked/);
    const inset = forced.findIndex((rule) => /^\.rop-focus-inset:focus-visible$/.test(rule.selector));
    expect(inset).toBeGreaterThanOrEqual(0);
    expect(forced.indexOf(pill[0]!.rule)).toBeGreaterThan(inset);
  });

  it('a component class next to plain utilities sets no look with its bare selector, which would lose to them on order', () => {
    // A component class is emitted before the plain utilities, at the same specificity when its selector holds no state:
    // a bare declaration of a property a plain utility of the element also sets (the Checkbox's forced-colours border
    // against `border-rop-text-muted`) would lose to it, where the utility it replaced came after it and won. Only the
    // motion of a state change and custom properties are bare. The cell and marks hold no plain utility. The Checkbox
    // row is checked too: its bare look is allowed only because the plain classes beside it (see below) set none of it.
    // The focus lines of the controls (INSET, DISABLED and FILL_LINK included) and the state classes of the List Report cells
    // (part 6c) sit beside plain utilities too.
    const beside = /^\.(rop-btn[\w-]*|rop-checkbox|rop-checkbox-row|rop-focus-(?:filled|filled-xs|content|outset|label|label-after|labelled-box|inset|disabled|fill-link)|rop-list-[\w-]+)$/;
    const rowLook = /^\.rop-checkbox-row (display|max-width|min-width|cursor|align-items|gap|font-family|font-size|line-height|color)$/;
    const bare: string[] = [];
    const open: string[] = [];
    for (const raw of stylesCss.split('\n')) {
      const line = raw.trim();
      if (line.endsWith('{')) open.push(line.slice(0, -1).trim());
      else if (line === '}') open.pop();
      else {
        const rule = [...open].reverse().find((s) => !s.startsWith('@'));
        const property = /^([\w-]+)\s*:/.exec(line)?.[1];
        if (rule && property && beside.test(rule)) bare.push(`${rule} ${property}`);
      }
    }
    expect(bare.length).toBeGreaterThan(0);
    expect(bare.filter((entry) => !/ (--[\w-]+|transition-(property|duration|timing-function))$/.test(entry) && !rowLook.test(entry))).toEqual([]);
    // The row's own look is bare, so no plain class on the same label may set one of those properties: the label gets
    // `rounded-rop-md`, the focus line (outline) and the consumer's margin, nothing else.
    expect(bare.some((entry) => rowLook.test(entry))).toBe(true);
    expect(FOCUS_RING_LABEL).not.toMatch(/(^|[\s:[])(display|max-w|min-w|cursor|items|gap|font|text|leading)\b/);
    // FOCUS_RING_LABEL names a component class: its rules have the focus in their selector, so none of them is bare.
    expect(FOCUS_RING_LABEL).toBe('rop-focus-label');
    expect(bare.filter((entry) => entry.startsWith('.rop-focus-label '))).toEqual([]);
    const checkboxSource = readFileSync(join(packageDir, 'src/checkbox/Checkbox.tsx'), 'utf8');
    expect(checkboxSource).toMatch(/const ROW_LABELLED = 'rounded-rop-md';/);
    expect(checkboxSource).toMatch(/cn\(ROW, hasInline && ROW_LABELLED, hasInline && FOCUS_RING_LABEL, margin\)/);
  });

  it('declares no custom property outside the rop namespace (no global --spacing, ...)', () => {
    const outside = [...customProperties(stylesCss).keys()].filter(
      // `--tw-*` are Tailwind's own inert internals (same policy as findGlobalLeaks): any font-weight
      // utility declares `--tw-font-weight`. `--rop-vv-*` are the Dialog's own visual-viewport
      // variables (#11), in the rop namespace. `--rop-list-report-*` is the List Report table's own
      // row-height variable (#49), also in the rop namespace; `--rop-object-page-footer-height` is the Object
      // Page footer's own declared row height (#57); `--rop-modal-from-*` are the modal panel's
      // enter / exit start values (#76). Any other non-rop property still fails.
      (name) =>
        !/^--(color|text|font|radius|z-index|icon|container|motion|animate|space|focus)-rop-/.test(name) &&
        !name.startsWith('--tw-') &&
        !name.startsWith('--rop-vv-') &&
        !name.startsWith('--rop-modal-from-') &&
        // The sizes of the picker sheet (#802): room above it, room around its controls, height of a row, fill of a box.
        !name.startsWith('--rop-picker-') &&
        // ProgressBar's own fill fraction (0..1).
        name !== '--rop-progress-fraction' &&
        // Spinner's own vertical-align length (cap-height centring, one `align-*` class reads it).
        name !== '--rop-spinner-align' &&
        // Spinner's own box side (a size token, or a consumer's custom size).
        name !== '--rop-spinner-size' &&
        // The text controls' and Button's width cap (#909): the container's stretch size, set only under
        // `@supports` of that value, read by one `max-w-*` class with `100%` as its fallback.
        name !== '--rop-fill-max-w' &&
        // `labelDisplay` of a Button (#1117): what its height adds to one line of text, and the form, read by its hint.
        name !== '--rop-btn-pad' &&
        name !== '--rop-label-hidden' &&
        // The `display` of a DescriptionList item in `auto` (#1185), set and read by the item itself.
        name !== '--rop-dl-display' &&
        // The side of the line of a vertical tab list (#1188), set by the Tabs root from its `dir` and read by its list.
        name !== '--rop-tabs-line-side' &&
        // The room above the title of an ObjectPageHeader with actions (#1185), set by the header and read by its parts.
        name !== '--rop-object-page-header-lead' &&
        // With actions given as data (#1185), set by that header and read by its parts: the gap before the actions, the least
        // width of the title, whether a second row can stay pinned, what the title and the actions ask for in the first one, the
        // room beside the actions, the least width of the subtitle and the air over it, and the width of its line.
        name !== '--rop-object-page-header-gap' &&
        name !== '--rop-object-page-title-least' &&
        name !== '--rop-object-page-header-rows' &&
        name !== '--rop-object-page-title-ask' &&
        name !== '--rop-object-page-actions-ask' &&
        name !== '--rop-object-page-title-pad' &&
        name !== '--rop-object-page-beside' &&
        name !== '--rop-object-page-subtitle-least' &&
        name !== '--rop-object-page-subtitle-air' &&
        name !== '--rop-object-page-header-line' &&
        !name.startsWith('--rop-list-report-') &&
        name !== '--rop-object-page-footer-height',
    );
    expect(outside).toEqual([]);
    // Tailwind's default spacing is inlined into the utilities, not referenced as a variable.
    expect(stylesCss).not.toContain('var(--spacing)');
  });

  it('the global (un-namespaced) `properties` layer holds only inert --tw-* defaults, none of the shadow/ring/outline/translate family', () => {
    // Tailwind v4 emits `@layer properties` whatever the prefix; it stays harmless as long as no
    // component pulls in the utilities that fill it with dozens of globals (checked here for #7).
    const block = /@layer properties\s*\{[\s\S]*?\n\}/.exec(stylesCss)?.[0] ?? '';
    const declared = [...block.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1] as string);
    expect(declared.length).toBeGreaterThan(0);
    expect(declared.filter((name) => !name.startsWith('--tw-'))).toEqual([]);
    expect(declared.filter((name) => /shadow|ring|outline|translate|rotate|scale|skew|blur/.test(name))).toEqual([]);
  });

  it('the leak checker allows only inert --tw-* internals, a real global reset still fails', () => {
    const internals =
      '@layer properties { @supports (x: y) { *, ::before, ::after, ::backdrop { --tw-shadow: 0 0 #0000; --tw-ring-inset: ; } } }';
    expect(findGlobalLeaks(`${internals} @property --tw-shadow { syntax: "*"; inherits: false; }`)).toEqual([]);
    expect(findGlobalLeaks('@layer base { * { margin: 0; } }')).toContain('global selector: *');
    expect(findGlobalLeaks('@layer base { *, ::before, ::after { margin: 0; } }').length).toBeGreaterThan(0);
    expect(
      findGlobalLeaks('@layer base { *, ::before { --tw-shadow: 0; margin: 0; } }').length,
    ).toBeGreaterThan(0);
    expect(findGlobalLeaks('@layer base { html { --tw-shadow: 0; } }')).toContain('global selector: html');
    expect(findGlobalLeaks('@property --other { syntax: "*"; inherits: false; }').length).toBeGreaterThan(0);
  });

  it('the leak checker allows only `@keyframes rop-*` at the top level (they cannot live in a layer); any other still fails', () => {
    expect(findGlobalLeaks('@keyframes rop-modal-in { from { opacity: 0; } to { opacity: 1; } }')).toEqual([]);
    expect(findGlobalLeaks('@keyframes spin { from { opacity: 0; } }')).toContain('rule outside @layer: @keyframes spin');
    expect(findGlobalLeaks('@keyframes fade-rop-in { to { opacity: 1; } }').length).toBeGreaterThan(0);
    // Not a way to smuggle a global rule in next to the keyframes.
    expect(findGlobalLeaks('@keyframes rop-a { to { opacity: 1; } } body { margin: 0; }')).toContain(
      'rule outside @layer: body',
    );
  });

  it('every `animation` utility of the library names a `rop-` keyframes that is defined, and each one is used', () => {
    const defined = [...stylesCss.matchAll(/@keyframes\s+(rop-[a-z0-9-]+)/g)].map((m) => m[1] as string);
    expect(defined.length).toBeGreaterThan(0);
    const used = [...customProperties(stylesCss).entries()]
      .filter(([name]) => name.startsWith('--animate-rop-'))
      .map(([, value]) => value.split(/\s+/)[0] as string);
    expect(new Set(used)).toEqual(new Set(defined));
  });

  it('the leak checker does not split a class name at an escaped comma, but still splits real selectors', () => {
    expect(
      findGlobalLeaks('@layer rop.utilities { .grid-cols-\\[minmax\\(0\\,1fr\\)\\] { display: grid; } }'),
    ).toEqual([]);
    expect(findGlobalLeaks('@layer base { .a, body { margin: 0; } }')).toContain('global selector: body');
  });

  it('the leak checker does fail on a reset, a global selector or an un-layered rule', () => {
    expect(findGlobalLeaks('*, ::before, ::after { box-sizing: border-box; }').length).toBeGreaterThan(0);
    expect(findGlobalLeaks('@layer base { html { line-height: 1.5; } }')).toContain('global selector: html');
    expect(findGlobalLeaks('@layer base { body { margin: 0; } }')).toContain('global selector: body');
    expect(findGlobalLeaks('@layer base { button { color: red; } }')).toContain('global selector: button');
    expect(findGlobalLeaks('.px-2 { padding-inline: 1px; }')).toContain('rule outside @layer: .px-2');
    expect(findGlobalLeaks('@layer theme { :root { color: red; } }')).toContain(
      ':root declares something other than custom properties',
    );
    expect(findGlobalLeaks('@layer utilities { .px-2 { padding-inline: 1px; } }')).toEqual([]);
    // Tailwind's nested `@supports` fallback for a derived token is fine while it only declares variables.
    expect(
      findGlobalLeaks('@layer theme { :root { --a: 1; @supports (color: red) { --b: var(--a); } } }'),
    ).toEqual([]);
    expect(
      findGlobalLeaks('@layer theme { :root { --a: 1; @supports (color: red) { color: red; } } }'),
    ).toContain(':root declares something other than custom properties');
    // Regression: unwrapping `@supports` must not merge its last declaration with whatever
    // follows the block when the source has no trailing `;` before the `}` (Tailwind's own output).
    expect(
      findGlobalLeaks('@layer theme { :root { @supports (color: red) { --b: 1 } color: red; } }'),
    ).toContain(':root declares something other than custom properties');
  });

  it('contains the utilities used by the sources (fixture) and the rop tokens as variables', () => {
    const fixture = readFileSync(join(packageDir, 'src/internal/style-fixture.ts'), 'utf8');
    expect(fixture).toContain('z-rop-popover');
    expect(stylesCss).toContain('.z-rop-popover');
    expect(stylesCss).toContain('.font-rop-mono');
    expect(stylesCss).toContain('.px-2');
    expect(stylesCss).toContain('--color-rop-primary');
  });

  it('the narrow form of the pagination row: under 20rem of row a slot of one form is not displayed, after `.hidden`', () => {
    const narrow = stylesCss.indexOf('@container list-report-pages (width < 20rem)');
    expect(narrow).toBeGreaterThan(-1);
    const rules = stylesCss.slice(narrow, stylesCss.indexOf('\n  }\n', narrow));
    expect(rules).toMatch(/\.\\@max-\\\[20rem\\\]\\\/list-report-pages\\:hidden \{\s*display: none;/);
    expect(rules).toMatch(/\.\\@max-\\\[20rem\\\]\\\/list-report-pages\\:list-item \{\s*display: list-item;/);
    // The default of a slot of the narrow form only (`hidden`) comes first, so the container rule wins over it.
    expect(stylesCss.indexOf('.hidden {')).toBeGreaterThan(-1);
    expect(stylesCss.indexOf('.hidden {')).toBeLessThan(narrow);
  });

  it('does NOT contain utilities no source uses (no safelist)', () => {
    expect(stylesCss).not.toContain('skew-x-12');
    // (was `.z-rop-sticky` until the List Report table header, #49, started using it)
    // (was `.z-rop-tooltip` until the overlay layer map, #10, started using every level)
    // (was `.text-rop-title-lg` until Title started using it, #6)
    // (was `.rounded-rop-lg` until the Dialog started using it, #11)
    // (was `.rounded-rop-sm` until StatusBadge started using it, #86; replaced by another unused utility)
    // (was `.bg-rop-blue-50` until the ListReport count pill, #75, started using it; replaced by another unused utility)
    expect(stylesCss).not.toContain('.bg-rop-blue-800');
  });

  it('is deterministic: two builds produce the same bytes as dist/styles.css', () => {
    const dirs = [mkdtempSync(join(tmpdir(), 'rop-css-a-')), mkdtempSync(join(tmpdir(), 'rop-css-b-'))];
    try {
      for (const dir of dirs) {
        execFileSync(process.execPath, [join(packageDir, 'scripts/build-css.mjs'), dir], {
          cwd: packageDir,
          stdio: 'pipe',
        });
      }
      const [a, b] = dirs.map((dir) => readFileSync(join(dir, 'styles.css')));
      expect(Buffer.compare(a as Buffer, b as Buffer)).toBe(0);
      expect(Buffer.compare(a as Buffer, readFileSync(join(packageDir, 'dist/styles.css')))).toBe(0);
    } finally {
      for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe('cn() knows every token of the CSS source', () => {
  it('there are tokens to check (the derivation did not silently produce an empty list)', () => {
    expect(namesOf('z-index')).toHaveLength(6);
    expect(namesOf('text').length).toBeGreaterThanOrEqual(6);
  });

  it.each(namesOf('z-index'))('z-index token %s conflicts with an arbitrary z', (name) => {
    expect(cn(`z-${name}`, 'z-[1]')).toBe('z-[1]');
    expect(cn('z-[1]', `z-${name}`)).toBe(`z-${name}`);
  });

  it.each(namesOf('text'))('font-size token %s conflicts with another size, not with a color', (name) => {
    expect(cn(`text-${name}`, 'text-lg')).toBe('text-lg');
    expect(cn(`text-${name}`, 'text-rop-error')).toBe(`text-${name} text-rop-error`);
  });

  it.each(namesOf('font'))('font-family token %s conflicts with an arbitrary family', (name) => {
    expect(cn(`font-${name}`, 'font-[family-name:Georgia]')).toBe('font-[family-name:Georgia]');
  });

  it.each(namesOf('color'))('color token %s conflicts with an arbitrary color', (name) => {
    expect(cn(`bg-${name}`, 'bg-[#fff]')).toBe('bg-[#fff]');
    expect(cn(`text-${name}`, 'text-[#fff]')).toBe('text-[#fff]');
  });
});
