import { describe, expect, it } from 'vitest';
import { findTypeaheadMatch, type TypeaheadItem } from './typeahead';

const items: TypeaheadItem[] = [
  { value: 'se', textValue: 'Sweden' },
  { value: 'fr', textValue: 'France' },
  { value: 'ch', textValue: 'Swiss franc' },
  { value: 'es', textValue: 'Spain' },
  { value: 'sp', textValue: 'Space bar' },
];
const pick = (search: string, current = '') => findTypeaheadMatch(items, search, current)?.value;

describe('findTypeaheadMatch (Radix Select typeahead rule)', () => {
  it('no current option: the first option whose text starts with the search', () => {
    expect(pick('s')).toBe('se');
    expect(pick('f')).toBe('fr');
  });

  it('is case-insensitive on both sides', () => {
    expect(pick('S')).toBe('se');
    expect(pick('sW')).toBe('se');
    expect(findTypeaheadMatch([{ value: 'x', textValue: 'ÉCLAIR' }], 'é', '')?.value).toBe('x');
  });

  it('a one-character search starts after the current option and skips it', () => {
    expect(pick('s', 'se')).toBe('ch');
    expect(pick('s', 'ch')).toBe('es');
  });

  it('wraps to the start after the last option', () => {
    expect(pick('s', 'sp')).toBe('se');
    expect(pick('f', 'sp')).toBe('fr');
  });

  it('a one-character search with the current option as the only match picks nothing', () => {
    expect(pick('f', 'fr')).toBeUndefined();
  });

  it('a longer search starts at the current option and keeps it (so picks nothing)', () => {
    expect(pick('sw', 'se')).toBeUndefined();
    expect(pick('sw', 'ch')).toBeUndefined();
    expect(pick('sw', 'es')).toBe('se');
    expect(pick('swi', 'se')).toBe('ch');
  });

  it('a repeated character is that character: it cycles through the matches', () => {
    expect(pick('ss', 'se')).toBe('ch');
    expect(pick('sss', 'ch')).toBe('es');
    expect(pick('ss')).toBe('se');
  });

  it('a mixed search is not "repeated": it matches as typed', () => {
    expect(pick('sp')).toBe('es');
    expect(pick('spac')).toBe('sp');
    expect(pick('sa')).toBeUndefined();
  });

  it('a space inside the search is part of the text', () => {
    expect(pick('space ')).toBe('sp');
    expect(pick('swiss f')).toBe('ch');
    expect(pick('swiss g')).toBeUndefined();
  });

  it('an unknown current value starts from the first option', () => {
    expect(pick('s', 'zz')).toBe('se');
  });

  it('no match, or no items, picks nothing', () => {
    expect(pick('x')).toBeUndefined();
    expect(findTypeaheadMatch([], 's', '')).toBeUndefined();
  });

  it('an empty text never matches', () => {
    expect(findTypeaheadMatch([{ value: 'a', textValue: '' }], 'a', '')).toBeUndefined();
  });
});
