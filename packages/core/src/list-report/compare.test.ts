// @vitest-environment node
// Node, so that "the server" is real (no `window`); the browser cases stub a `window`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCollator } from './compare';

describe('createCollator', () => {
  // Regression (#500): `new Intl.Collator('en_US')` throws a RangeError, and `useListReport({ locale })` called it
  // straight from the render. An invalid tag now degrades to the runtime default, like `resolveLocale` of the calendar.
  it.each([['en_US'], [''], [['!!']], [[]], [['!!', 'x_y']]])('invalid locale %j: no exception, the runtime default collation', (locale) => {
    expect(() => createCollator(locale as string | string[])).not.toThrow();
    expect(createCollator(locale as string | string[]).compare('a2', 'a10')).toBeLessThan(0); // numeric: true
  });

  it('a valid locale or array still drives the collation', () => {
    expect(createCollator('sv').compare('z', 'ä')).toBeLessThan(0);
    expect(createCollator('de').compare('ä', 'z')).toBeLessThan(0);
    expect(createCollator(['!!', 'sv']).compare('z', 'ä')).toBeLessThan(0);
  });
});

// #1112, part 6: one collator per resolved locale list, so that a second List Report mount builds none.
describe('createCollator cache', () => {
  // A fresh module per test: an empty cache.
  beforeEach(() => vi.resetModules());
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** A fresh module (empty cache) and a count of the collators it constructs. */
  async function fresh() {
    const spy = vi.spyOn(Intl, 'Collator');
    const { createCollator: create } = await import('./compare');
    return { create, built: spy.mock.calls };
  }

  it('createCollator returns the cached collator for the same resolved locales', async () => {
    vi.stubGlobal('window', {});
    const { create, built } = await fresh();
    const de = create('de');
    // The key is the resolved list: an invalid tag before it, or the array form, is the same entry.
    expect(create('de')).toBe(de);
    expect(create(['!!', 'de'])).toBe(de);
    expect(create(['de'])).toBe(de);
    expect(built).toHaveLength(1);
    // Another locale (a locale changed after mount) gets its own collator, and the first one comes back from the cache.
    const sv = create('sv');
    expect(sv).not.toBe(de);
    expect(sv.compare('z', 'ä')).toBeLessThan(0);
    expect(create('de')).toBe(de);
    expect(built).toHaveLength(2);
    // The default in a browser is the page's: cached too, and an invalid tag shares its entry.
    const def = create();
    expect(create()).toBe(def);
    expect(create('en_US')).toBe(def);
    expect(create('')).toBe(def);
    expect(def).not.toBe(de);
    expect(built).toHaveLength(3);
  });

  it('with no locale on the server nothing is cached', async () => {
    expect(typeof window).toBe('undefined');
    const { create, built } = await fresh();
    expect(create()).not.toBe(create());
    expect(create('en_US')).not.toBe(create(''));
    expect(built).toHaveLength(4);
    // With a usable locale the collator does not depend on the runtime default: cached on a server too.
    expect(create('de')).toBe(create('de'));
    expect(built).toHaveLength(5);
  });
});
