// @vitest-environment node
// Node, so that "the server" is real (no `window`); the browser cases stub a `window`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// #1112, part 6: one number format per resolved locale list, the runtime default included in a browser.
describe('getNumberFormat cache', () => {
  // A fresh module per test: an empty cache.
  beforeEach(() => vi.resetModules());
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** A fresh module (empty cache) and a count of the formats it constructs. */
  async function fresh() {
    const spy = vi.spyOn(Intl, 'NumberFormat');
    const { getNumberFormat } = await import('./number-format');
    return { get: getNumberFormat, built: spy.mock.calls };
  }

  it('the default format is cached in the browser', async () => {
    vi.stubGlobal('window', {});
    const { get, built } = await fresh();
    const def = get(undefined);
    expect(get(undefined)).toBe(def);
    // An invalid tag degrades to the default and shares its entry.
    expect(get('en_US')).toBe(def);
    expect(get('')).toBe(def);
    expect(get(['!!'])).toBe(def);
    expect(built).toEqual([[undefined]]);
    // A locale has its own entry, by the resolved list.
    const de = get('de-DE');
    expect(de).not.toBe(def);
    expect(get(['x_y', 'de-DE'])).toBe(de);
    expect(de.format(1234.5)).toBe('1.234,5');
    expect(get('en-US')).not.toBe(de);
    expect(built).toEqual([[undefined], [['de-DE']], [['en-US']]]);
    // The whole list is the key, not its first tag: after a tag the runtime does not support, the fallbacks differ.
    const zzDe = get(['zz', 'de-DE']);
    const zzEn = get(['zz', 'en-US']);
    expect(zzDe).not.toBe(zzEn);
    expect([zzDe.format(1234.5), zzEn.format(1234.5)]).toEqual(['1.234,5', '1,234.5']);
  });

  it('with no locale on the server nothing is cached', async () => {
    expect(typeof window).toBe('undefined');
    const { get, built } = await fresh();
    expect(get(undefined)).not.toBe(get(undefined));
    expect(get('en_US')).not.toBe(get(''));
    expect(built).toHaveLength(4);
    // With a usable locale the format does not depend on the runtime default: cached on a server too.
    expect(get('de-DE')).toBe(get('de-DE'));
    expect(built).toHaveLength(5);
  });
});
