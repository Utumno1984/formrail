import menuSource from '../menu/Menu.tsx?raw';
import tokensCss from './tokens.css?raw';

// Resolves a token from the real tokens.css (hex, var(), color-mix in srgb, white/black), so the
// contrast checks follow the shipped values instead of numbers copied by hand.
type Rgb = [number, number, number];

const declarations = new Map<string, string>();
for (const m of tokensCss.matchAll(/(--[\w-]+):\s*([^;]+);/g)) declarations.set(m[1]!, m[2]!.trim());

function resolve(value: string, decls: Map<string, string> = declarations): Rgb {
  const v = value.trim();
  const hex = v.match(/^#([0-9a-f]{6})$/i);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1]!.slice(i, i + 2), 16)) as Rgb;
  if (v === 'white') return [255, 255, 255];
  if (v === 'black') return [0, 0, 0];
  const ref = v.match(/^var\((--[\w-]+)\)$/);
  if (ref) return resolve(decls.get(ref[1]!) ?? fail(`missing token ${ref[1]}`), decls);
  const mix = v.match(/^color-mix\(in srgb,\s*(.+?)\s+(\d+(?:\.\d+)?)%,\s*(.+)\)$/);
  if (mix) {
    const p = Number(mix[2]) / 100;
    const a = resolve(mix[1]!, decls);
    const b = resolve(mix[3]!, decls);
    return a.map((c, i) => c * p + b[i]! * (1 - p)) as Rgb;
  }
  return fail(`unsupported color expression: ${v}`);
}

function fail(message: string): never {
  throw new Error(message);
}

const token = (name: string): Rgb => resolve(declarations.get(`--color-rop-${name}`) ?? fail(`missing ${name}`));

const luminance = ([r, g, b]: Rgb) => {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

describe('primary scale tokens', () => {
  it('blue-600 is the only hardcoded step; every other one is a color-mix of it', () => {
    const steps = [50, 100, 200, 300, 400, 500, 600, 700, 800];
    const hardcoded = steps.filter((s) => /#[0-9a-f]{3,8}\b/i.test(declarations.get(`--color-rop-blue-${s}`) ?? ''));
    expect(hardcoded).toEqual([600]);
    for (const s of [50, 100, 200, 300, 400, 500]) {
      expect(declarations.get(`--color-rop-blue-${s}`)).toMatch(/^color-mix\(in srgb, var\(--color-rop-blue-600\) \d+%, white\)$/);
    }
    for (const s of [700, 800]) {
      expect(declarations.get(`--color-rop-blue-${s}`)).toMatch(/^color-mix\(in srgb, var\(--color-rop-blue-600\) \d+%, black\)$/);
    }
  });

  it('primary / hover / active resolve to blue-600 / 700 / 800', () => {
    expect(token('primary')).toEqual(token('blue-600'));
    expect(token('primary-hover')).toEqual(token('blue-700'));
    expect(token('primary-active')).toEqual(token('blue-800'));
  });

  it('primary-subtle / subtle-hover / muted resolve to blue-50 / 100 / 300 by default', () => {
    expect(token('primary-subtle')).toEqual(token('blue-50'));
    expect(token('primary-subtle-hover')).toEqual(token('blue-100'));
    expect(token('primary-muted')).toEqual(token('blue-300'));
  });

  it('the scale gets monotonically darker from 50 to 800', () => {
    const lum = [50, 100, 200, 300, 400, 500, 600, 700, 800].map((s) => luminance(token(`blue-${s}`)));
    for (let i = 1; i < lum.length; i += 1) expect(lum[i]!).toBeLessThan(lum[i - 1]!);
  });
});

describe('contrast', () => {
  const white = token('primary-contrast');

  it.each(['blue-600', 'blue-700', 'blue-800'])('white text on %s is at least 4.5:1 (WCAG AA)', (name) => {
    expect(contrast(token(name), white)).toBeGreaterThanOrEqual(4.5);
  });

  // Pressed states (#196): the text that sits on the pressed backgrounds.
  it.each(['error-hover', 'error-active'])('white text on %s is at least 4.5:1 (WCAG AA)', (name) => {
    expect(contrast(token(name), white)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['text', 'text-muted', 'primary-active'])('%s text on the pressed surface is at least 4.5:1 (WCAG AA)', (name) => {
    expect(contrast(token(name), token('surface-pressed'))).toBeGreaterThanOrEqual(4.5);
  });

  it('the pressed surface is darker than the hover surface, which is darker than the surface', () => {
    expect(luminance(token('surface-pressed'))).toBeLessThan(luminance(token('surface-subtle')));
    expect(luminance(token('surface-subtle'))).toBeLessThan(luminance(token('surface')));
    expect(luminance(token('error-active'))).toBeLessThan(luminance(token('error-hover')));
  });

  // The line of a control on the surfaces, the bar of an item and the line under a link on their fill.
  it.each(['surface', 'surface-subtle', 'focus-item', 'focus-link'])('the focus colour on %s is at least 3:1 (WCAG 1.4.11)', (name) => {
    expect(contrast(token('focus'), token(name))).toBeGreaterThanOrEqual(3);
  });

  it.each([
    ['text', 'focus-item'],
    [/text-rop-error focus-visible:text-rop-([\w-]+)/.exec(menuSource)?.[1] ?? 'error', 'focus-item'], // a danger item
    ['focus-link-text', 'focus-link'],
  ])('%s on the focus fill %s is at least 4.5:1 (WCAG AA)', (text, fill) => {
    expect(contrast(token(text), token(fill))).toBeGreaterThanOrEqual(4.5);
  });

  // The focus fills follow the surface (a mix of the primary with `--color-rop-surface`), so a dark theme of the
  // consumer does not leave a light fill behind light text (#1040 follow-up).
  it.each(['focus-item', 'focus-link'])('%s on the default surface is the same colour as before (blue-100)', (name) => {
    const [a, b] = [token(name), token('blue-100')];
    for (let i = 0; i < 3; i += 1) expect(Math.abs(a[i]! - b[i]!)).toBeLessThanOrEqual(1);
  });

  it.each(['focus-item', 'focus-link'])('%s in a dark theme: the text on it is at least 4.5:1, and it is not light', (name) => {
    const dark = new Map(declarations);
    dark.set('--color-rop-surface', '#14181d');
    dark.set('--color-rop-text', '#f2f5f8');
    const fill = resolve(declarations.get(`--color-rop-${name}`)!, dark);
    expect(contrast(resolve('var(--color-rop-text)', dark), fill)).toBeGreaterThanOrEqual(4.5);
    expect(luminance(fill)).toBeLessThan(0.1);
  });

  it('an item unavailable with a reason: its text on the focus fill is at least 4.5:1 (WCAG AA)', () => {
    const colour = /group-focus-visible\/rop-menu-item:text-\[(color-mix\([^\]]*\))\]/.exec(menuSource)![1]!.replaceAll('_', ' ').replace(/,(?! )/g, ', ');
    expect(contrast(resolve(colour), token('focus-item'))).toBeGreaterThanOrEqual(4.5);
  });

  // StatusBadge: the dark text token on each tone's background. The tinted tones are the tone token
  // at 10% opacity over the white surface (`bg-rop-<tone>/10`), mixed here in srgb; neutral is the
  // subtle surface. Both are computed from the real tokens.
  const over = (name: string, alpha: number): Rgb =>
    token(name).map((c, i) => c * alpha + token('surface')[i]! * (1 - alpha)) as Rgb;
  const badgeBackgrounds: Record<string, Rgb> = {
    neutral: token('surface-subtle'),
    info: over('info', 0.1),
    success: over('success', 0.1),
    warning: over('warning', 0.1),
    error: over('error', 0.1),
  };
  it.each(Object.keys(badgeBackgrounds))('StatusBadge %s: text on its background is at least 4.5:1 (WCAG AA)', (tone) => {
    expect(contrast(token('text'), badgeBackgrounds[tone]!)).toBeGreaterThanOrEqual(4.5);
  });

  // MessageStrip: the tone colour at 4% over the white surface (`bg-rop-<tone>/4`). The muted secondary text must
  // keep at least 5:1 and the normal text 7:1 on it (a heavier tint, 10%, left the muted text near 4.6:1).
  it.each(['info', 'success', 'warning', 'error'])('MessageStrip %s: muted text is at least 5:1 and normal text at least 7:1 on the 4%% background', (tone) => {
    const bg = token(tone).map((c, i) => c * 0.04 + token('surface')[i]! * 0.96) as Rgb;
    expect(contrast(token('text-muted'), bg)).toBeGreaterThanOrEqual(5);
    expect(contrast(token('text'), bg)).toBeGreaterThanOrEqual(7);
  });

  // The tone is also the icon / contour of a badge (non-text, WCAG 1.4.11). Contract: a redefined tone token
  // must keep at least 3:1 against the surface and against its own 10% tint.
  it.each(['info', 'success', 'warning', 'error'])('StatusBadge %s: the tone on the surface and on its tint is at least 3:1 (WCAG 1.4.11)', (tone) => {
    expect(contrast(token(tone), token('surface'))).toBeGreaterThanOrEqual(3);
    expect(contrast(token(tone), badgeBackgrounds[tone]!)).toBeGreaterThanOrEqual(3);
  });

  // Avatar: initials (text) and generic icon (text-muted) on the subtle surface; the outline
  // (border) is a non-text contour, not subject to the text threshold.
  it.each(['text', 'text-muted'])('Avatar: %s on the subtle surface is at least 4.5:1 (WCAG AA)', (name) => {
    expect(contrast(token(name), token('surface-subtle'))).toBeGreaterThanOrEqual(4.5);
  });

  // ProgressBar: the fill tones against the track (non-text component, WCAG 1.4.11).
  it.each(['primary', 'success', 'error'])('ProgressBar %s fill on the track is at least 3:1 (WCAG 1.4.11)', (tone) => {
    expect(contrast(token(tone), token('border-subtle'))).toBeGreaterThanOrEqual(3);
  });

  // Control outlines (Input, Select, Combobox, secondary Button), WCAG 1.4.11.
  it.each(['surface', 'surface-subtle'])('control outline (border) on %s is at least 3:1 (WCAG 1.4.11)', (name) => {
    expect(contrast(token('border'), token(name))).toBeGreaterThanOrEqual(3);
  });

  it('the soft neutral (border-subtle) stays lighter than the control outline', () => {
    expect(luminance(token('border-subtle'))).toBeGreaterThan(luminance(token('border')));
  });

  // Checkbox: the box border (text-muted) on the surface and the white mark on the filled box, WCAG 1.4.11.
  it.each(['surface', 'surface-subtle'])('Checkbox: the box border (text-muted) on %s is at least 3:1 (WCAG 1.4.11)', (name) => {
    expect(contrast(token('text-muted'), token(name))).toBeGreaterThanOrEqual(3);
  });

  it('Checkbox: the white mark on the filled (primary) box is at least 3:1', () => {
    expect(contrast(token('primary'), token('primary-contrast'))).toBeGreaterThanOrEqual(3);
  });

  // RadioGroup: the circle border (text-muted) on the surface and the selected border/dot (primary), WCAG 1.4.11.
  it.each(['surface', 'surface-subtle'])('RadioGroup: the circle border (text-muted) on %s is at least 3:1 (WCAG 1.4.11)', (name) => {
    expect(contrast(token('text-muted'), token(name))).toBeGreaterThanOrEqual(3);
  });

  it('RadioGroup: the selected dot and border (primary) on the surface are at least 3:1', () => {
    expect(contrast(token('primary'), token('surface'))).toBeGreaterThanOrEqual(3);
  });

  it('RadioGroup: the invalid border (error) on the surface is at least 3:1', () => {
    expect(contrast(token('error'), token('surface'))).toBeGreaterThanOrEqual(3);
  });

  // Switch: off = text-muted border and thumb on the surface; on = primary track with a primary-contrast thumb.
  it.each(['surface', 'surface-subtle'])('Switch: the off track border and thumb (text-muted) on %s are at least 3:1 (WCAG 1.4.11)', (name) => {
    expect(contrast(token('text-muted'), token(name))).toBeGreaterThanOrEqual(3);
  });

  it.each(['surface', 'surface-subtle'])('Switch: the on track (primary) on %s is at least 3:1', (name) => {
    expect(contrast(token('primary'), token(name))).toBeGreaterThanOrEqual(3);
  });

  it('Switch: the on thumb (primary-contrast) on the on track (primary) is at least 3:1', () => {
    expect(contrast(token('primary'), token('primary-contrast'))).toBeGreaterThanOrEqual(3);
  });

  // Forced / locked controls (#223): the neutral "on" indicator and the dashed border on the plain
  // and the read-only surfaces (WCAG 1.4.11), the text inside a read-only field (1.4.3).
  it.each(['surface', 'readonly-surface'])('forced/locked: the indicator (readonly-indicator) on %s is at least 3:1 (WCAG 1.4.11)', (name) => {
    expect(contrast(token('readonly-indicator'), token(name))).toBeGreaterThanOrEqual(3);
  });

  it('forced/locked + invalid: the error border on the read-only surface is at least 3:1 (WCAG 1.4.11)', () => {
    expect(contrast(token('error'), token('readonly-surface'))).toBeGreaterThanOrEqual(3);
  });

  it('forced/locked: the text on the read-only surface is at least 4.5:1 (WCAG AA)', () => {
    expect(contrast(token('text'), token('readonly-surface'))).toBeGreaterThanOrEqual(4.5);
  });

  // Invalid (#223): the tick / dash / thumb (primary-contrast) on the error fill of a Checkbox, a
  // Switch and a selected Calendar day; the same at hover and pressed.
  it.each(['error', 'error-hover', 'error-active'])('invalid: primary-contrast on the %s fill is at least 4.5:1', (name) => {
    expect(contrast(token(name), token('primary-contrast'))).toBeGreaterThanOrEqual(4.5);
  });

  it('the read-only tokens are aliases of the neutral scale, not new colours', () => {
    expect(declarations.get('--color-rop-readonly-surface')).toBe('var(--color-rop-surface-subtle)');
    expect(declarations.get('--color-rop-readonly-indicator')).toBe('var(--color-rop-text-muted)');
  });

  // The focus ring token is its own colour (blue-800 by default), not an alias of the primary: a light primary
  // must not drag the ring down to a faint line (#863, WCAG 1.4.11).
  it('the focus ring token is independent of the primary', () => {
    expect(declarations.get('--color-rop-focus')).toBe('var(--color-rop-blue-800)');
    expect(declarations.get('--color-rop-focus')).not.toMatch(/--color-rop-primary(?![\w-])/);
    expect(token('focus')).toEqual(token('blue-800'));
    expect(tokensCss).toMatch(/@theme static\s*\{[\s\S]*--color-rop-focus:/);
    withPrimary('#ffd84d', () => {
      expect(token('focus')).toEqual(token('blue-800'));
    });
  });
});

// The tints of the primary (row selection, count flash, #293) follow whatever --color-rop-primary an app
// declares, so the text drawn on them is checked against dark and light primaries, not only the default
// blue. The expressions are resolved from the real tokens.css with the base colour swapped.
function withPrimary<T>(hex: string, run: () => T): T {
  const previous = declarations.get('--color-rop-primary');
  declarations.set('--color-rop-primary', hex);
  try {
    return run();
  } finally {
    declarations.set('--color-rop-primary', previous!);
  }
}

const PRIMARIES: Record<string, string> = {
  'default blue': '#0a6ed1',
  'dark violet': '#6b3fa0',
  'near black': '#10081c',
  'light yellow': '#ffd84d',
  'near white': '#fafafa',
};

describe('primary tints with a redeclared --color-rop-primary (#293)', () => {
  it.each(Object.entries(PRIMARIES))('%s: the tints are 8% / 16% / 50% of the primary on white', (_name, hex) => {
    withPrimary(hex, () => {
      const base = resolve(hex);
      const mixed = (p: number) => base.map((c) => c * p + 255 * (1 - p));
      expect(token('primary-subtle')).toEqual(mixed(0.08));
      expect(token('primary-subtle-hover')).toEqual(mixed(0.16));
      expect(token('primary-muted')).toEqual(mixed(0.5));
    });
  });

  // What is really drawn on each tint: the cell text on a selected row at rest (subtle) and hovered or
  // pressed (subtle-hover); the muted text of the count pill on the flash (subtle). No row cell uses the
  // muted text, so muted on subtle-hover is not a case (it is 4.4:1 even with the default blue).
  const cases = Object.entries(PRIMARIES).flatMap(([name, hex]) =>
    [
      ['text', 'primary-subtle'],
      ['text', 'primary-subtle-hover'],
      ['text-muted', 'primary-subtle'],
    ].map(([fg, tint]) => [name, fg!, tint!, hex] as const),
  );
  it.each(cases)('%s: %s on %s is at least 4.5:1 (WCAG AA)', (_name, fg, tint, hex) => {
    withPrimary(hex, () => {
      expect(contrast(token(fg), token(tint))).toBeGreaterThanOrEqual(4.5);
    });
  });
});

// The ring is the focus token on every background it can sit on, whatever the primary: the surfaces, the pressed
// surface and the two tints of the primary (selected row at rest and hovered), computed for each test primary
// (the tints follow the primary, the ring does not). WCAG 1.4.11 asks for 3:1.
describe('focus ring contrast with a redeclared --color-rop-primary (#863)', () => {
  // The test primaries of #293 plus the forest preset of Foundations/Theming (the violet preset is the dark violet).
  const FOCUS_PRIMARIES: Record<string, string> = { ...PRIMARIES, 'forest preset': '#1f6b3a' };
  const backgrounds = ['surface', 'surface-subtle', 'surface-pressed', 'primary-subtle', 'primary-subtle-hover'];
  const cases = Object.entries(FOCUS_PRIMARIES).flatMap(([name, hex]) => backgrounds.map((bg) => [name, bg, hex] as const));
  it.each(cases)('%s: the focus ring on %s is at least 3:1 (WCAG 1.4.11)', (_name, bg, hex) => {
    withPrimary(hex, () => {
      // The tints really follow the primary (otherwise this would only re-test the default blue).
      if (bg.startsWith('primary-')) expect(token(bg)).toEqual(resolve(hex).map((c) => c * (bg === 'primary-subtle' ? 0.08 : 0.16) + 255 * (bg === 'primary-subtle' ? 0.92 : 0.84)));
      expect(token('focus')).toEqual(token('blue-800'));
      expect(contrast(token('focus'), token(bg))).toBeGreaterThanOrEqual(3);
    });
  });

  // The future inner ring of the filled buttons is primary-contrast on the fill. A light primary needs a dark
  // primary-contrast of its own (the consumer sets both, as the Theming story does with the text colour): those two
  // primaries are checked with that pairing, the others with the default white.
  const LIGHT = new Set(['light yellow', 'near white']);
  it.each(Object.entries(FOCUS_PRIMARIES))('%s: primary-contrast on primary, primary-hover and primary-active is at least 3:1', (name, hex) => {
    const previous = declarations.get('--color-rop-primary-contrast')!;
    if (LIGHT.has(name)) declarations.set('--color-rop-primary-contrast', declarations.get('--color-rop-text')!);
    try {
      withPrimary(hex, () => {
        for (const fill of ['primary', 'primary-hover', 'primary-active']) {
          expect(contrast(token('primary-contrast'), token(fill)), fill).toBeGreaterThanOrEqual(3);
        }
      });
    } finally {
      declarations.set('--color-rop-primary-contrast', previous);
    }
  });

  it('the default primary-contrast is white (the inner ring of the filled controls)', () => {
    expect(token('primary-contrast')).toEqual([255, 255, 255]);
  });

  it.each(['error', 'error-hover', 'error-active'])('primary-contrast on %s is at least 3:1', (fill) => {
    expect(contrast(token('primary-contrast'), token(fill))).toBeGreaterThanOrEqual(3);
  });
});

// A figure written in a token comment is the ratio of the colours as the page draws them (8-bit channels), to 2 decimals.
const token8 = (name: string): Rgb => token(name).map(Math.round) as Rgb;
const expectFigure = (ratio: number, figure: number) => expect(Math.abs(ratio - figure)).toBeLessThanOrEqual(0.005 + 1e-9);

// The disabled look (#876): two base tokens, a neutral grey that no brand colour tints. The figures are the ones written in
// the token comment of tokens.css; the invariants keep a disabled outline lighter than an enabled one.
describe('disabled tokens (#876)', () => {
  it('declares the two base tokens with their decided values', () => {
    expect(declarations.get('--color-rop-disabled-content')).toBe('#a7b4c2');
    expect(declarations.get('--color-rop-disabled-surface')).toBe('#e9edf1');
  });

  it.each([
    ['disabled-content', 'surface', 2.11],
    ['disabled-content', 'surface-subtle', 1.95],
    ['disabled-content', 'primary-subtle', 1.88],
    ['disabled-content', 'disabled-surface', 1.79],
    ['disabled-surface', 'surface', 1.18],
  ] as const)('%s on %s is %s:1', (fg, bg, figure) => {
    expectFigure(contrast(token8(fg), token8(bg)), figure);
  });

  it('a disabled outline is visible (2:1 or more), lighter than an enabled one (border) and darker than border-subtle', () => {
    const surface = token('surface');
    const disabled = contrast(token('disabled-content'), surface);
    expect(disabled).toBeGreaterThanOrEqual(2);
    expect(disabled).toBeLessThan(contrast(token('border'), surface));
    expect(disabled).toBeGreaterThan(contrast(token('border-subtle'), surface));
  });

  it('a disabled field is darker than a read-only one (they differ by fill as well as by border)', () => {
    expect(luminance(token('disabled-surface'))).toBeLessThan(luminance(token('readonly-surface')));
  });

  it.each(['#0a6ed1', '#ffd84d'])('the disabled tokens do not move with the primary %s', (hex) => {
    const before = [token('disabled-content'), token('disabled-surface')];
    withPrimary(hex, () => {
      expect([token('disabled-content'), token('disabled-surface')]).toEqual(before);
      expectFigure(contrast(token8('disabled-content'), token8('surface')), 2.11);
    });
  });
});

// One ink for a light bordered control (#932, option (b), stroke S1): between the text and the surface, at least 4.5:1 (its
// label) and so 3:1 (its border) on every background a secondary Button is drawn on. The figures are the token comment's.
describe('control ink (#932)', () => {
  it('is mixed from the text and the surface, not a fixed colour', () => {
    expect(declarations.get('--color-rop-control-ink')).toBe('color-mix(in srgb, var(--color-rop-text) 80%, var(--color-rop-surface))');
  });

  it.each([
    ['surface', 7.39],
    ['surface-subtle', 6.83],
    ['surface-pressed', 6.25],
    ['primary-subtle', 6.6],
    ['primary-subtle-hover', 5.92],
  ] as const)('on %s it is %s:1 (at least 4.5:1)', (bg, figure) => {
    const ratio = contrast(token8('control-ink'), token8(bg));
    expectFigure(ratio, figure);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  it('is lighter than the text and far darker than the field border, so a button stands apart from a field', () => {
    const surface = token('surface');
    const ink = contrast(token('control-ink'), surface);
    expect(ink).toBeLessThan(contrast(token('text'), surface));
    expect(ink).toBeGreaterThan(contrast(token('border'), surface) + 3);
  });

  it('follows a wrapper that redefines the text and the surface, and keeps 4.5:1 there', () => {
    const previous = ['--color-rop-text', '--color-rop-surface'].map((n) => declarations.get(n)!);
    declarations.set('--color-rop-text', '#000000');
    declarations.set('--color-rop-surface', '#f0f0f0');
    try {
      expect(token('control-ink').map(Math.round)).toEqual([48, 48, 48]);
      expect(contrast(token('control-ink'), token('surface'))).toBeGreaterThanOrEqual(4.5);
    } finally {
      declarations.set('--color-rop-text', previous[0]!);
      declarations.set('--color-rop-surface', previous[1]!);
    }
  });
});
