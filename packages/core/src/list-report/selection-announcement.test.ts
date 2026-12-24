import { describe, expect, it } from 'vitest';
import { nextLiveText, sameIds, selectAllOutcome, type LiveText } from './selection-announcement';

describe('nextLiveText', () => {
  const start: LiveText = { said: null, table: '', text: '' };

  it('nothing changed: the same state (no re-render)', () => {
    expect(nextLiveText(start, null, '')).toBe(start);
    const said = { text: '60 selected' };
    const after = nextLiveText(start, said, '');
    expect(nextLiveText(after, said, '')).toBe(after);
  });

  it('a new announcement of the selection wins over the table text that did not change', () => {
    const said = { text: '60 selected (35 on other pages)' };
    expect(nextLiveText({ said: null, table: 'Page 2 of 3', text: 'Page 2 of 3' }, said, 'Page 2 of 3')).toEqual({
      said,
      table: 'Page 2 of 3',
      text: '60 selected (35 on other pages)',
    });
  });

  it('a change of the table replaces the announcement of the selection', () => {
    const said = { text: '60 selected' };
    const shown = nextLiveText(start, said, '');
    expect(nextLiveText(shown, said, 'Page 2 of 3')).toEqual({ said, table: 'Page 2 of 3', text: 'Page 2 of 3' });
  });

  it('both new in the same render: the gesture is said', () => {
    const said = { text: '60 selected' };
    expect(nextLiveText(start, said, '5 results').text).toBe('60 selected');
  });

  it('the same text from a new use: a trailing no-break space, so it is read again; then plain again', () => {
    const first = nextLiveText(start, { text: '60 selected' }, '');
    const second = nextLiveText(first, { text: '60 selected' }, '');
    expect(second.text).toBe('60 selected\u00a0');
    expect(nextLiveText(second, { text: '60 selected' }, '').text).toBe('60 selected');
  });

  it('the same text as the table one on screen is read again too', () => {
    expect(nextLiveText({ said: null, table: '60 selected', text: '60 selected' }, { text: '60 selected' }, '60 selected').text).toBe('60 selected\u00a0');
  });

  it('a removed announcement (no frame any more) leaves the table text', () => {
    const shown = nextLiveText(start, { text: '60 selected' }, 'Page 1 of 3');
    expect(nextLiveText(shown, null, 'Page 1 of 3')).toEqual({ said: null, table: 'Page 1 of 3', text: 'Page 1 of 3' });
  });
});

describe('sameIds', () => {
  it('compares the ids, not the sets', () => {
    const one = new Set(['a', 'b']);
    expect(sameIds(one, one)).toBe(true);
    expect(sameIds(one, new Set(['b', 'a']))).toBe(true);
    expect(sameIds(one, new Set(['a', 'c']))).toBe(false);
    expect(sameIds(one, new Set(['a']))).toBe(false);
    expect(sameIds(new Set(['a']), one)).toBe(false);
  });
});

describe('selectAllOutcome', () => {
  it('waits for a change, says a whole selection, drops any other', () => {
    const before = new Set(['a']);
    expect(selectAllOutcome(before, new Set(['a']), false)).toBe('wait');
    // Every result selected because the results changed, not the selection: still waiting.
    expect(selectAllOutcome(before, before, true)).toBe('wait');
    expect(selectAllOutcome(before, new Set(['a', 'b']), true)).toBe('say');
    expect(selectAllOutcome(before, new Set(['b']), false)).toBe('drop');
  });
});
