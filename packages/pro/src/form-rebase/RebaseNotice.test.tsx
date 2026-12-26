import { act, createRef, useRef, useState, type ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { KEYBOARD_INSET_EVENT } from '@formrail/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChangeEntry } from '../change-summary/types';
import { RebaseNotice, snapListHeight, type RebaseNoticeProps } from './RebaseNotice';
import type { RebaseConflict } from './types';

afterEach(cleanup);

const entry = (path: string, label: string): ChangeEntry => ({
  path,
  label,
  labelPath: label.split(' > '),
  kind: 'changed',
  before: 'a',
  after: 'b',
  beforeMissing: false,
  afterMissing: false,
});

const conflict = (path: string, label: string, mine: unknown, theirs: unknown, missing: Partial<Pick<RebaseConflict, 'mineMissing' | 'theirsMissing'>> = {}): RebaseConflict => ({
  path,
  label,
  base: undefined,
  mine,
  theirs,
  baseMissing: false,
  mineMissing: missing.mineMissing ?? false,
  theirsMissing: missing.theirsMissing ?? false,
});

const DUE = conflict('dueDate', 'Due date', new Date(Date.UTC(2026, 2, 5)), new Date(Date.UTC(2026, 2, 12)));
const NOTES = conflict('notes', 'Notes', 'Mine', 'Theirs');
const QTY = conflict('lines.1.qty', 'Lines > Item 2 > Qty', 2, 3);

function props(over: Partial<RebaseNoticeProps> = {}): RebaseNoticeProps {
  return {
    applied: [],
    conflicts: [],
    onAcceptTheirs: vi.fn(),
    onKeepMine: vi.fn(),
    onAcceptAllTheirs: vi.fn(),
    locale: 'en-US',
    timeZone: 'UTC',
    ...over,
  };
}

/** Text a screen reader gets: DOM order, visually hidden text included, aria-hidden excluded. */
function readText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
  if (!(node instanceof Element) || node.getAttribute('aria-hidden') === 'true') return '';
  return Array.from(node.childNodes).map(readText).join('');
}

const live = () => screen.getByRole('status');
const strip = () => document.querySelector<HTMLElement>('.rop-pro-rebase-notice');

describe('<RebaseNotice />: rendering', () => {
  it('nothing to say: no strip, only the (empty) live region', () => {
    render(<RebaseNotice {...props()} />);
    expect(strip()).toBeNull();
    expect(live()).toHaveTextContent('');
    expect(live()).toHaveClass('rop-pro-rebase-notice__live');
  });

  it('applied only: information tone, the names of the fields, no list of conflicts', () => {
    render(<RebaseNotice {...props({ applied: [entry('status', 'Status'), entry('amount', 'Amount')] })} />);
    const node = strip()!;
    expect(readText(node)).toBe('Information: This record was updated while you were editing.Status and Amount were updated.');
    expect(within(node).queryByRole('list')).toBeNull();
    expect(node.querySelector('.text-rop-info')).not.toBeNull();
  });

  it('one applied change names its field', () => {
    render(<RebaseNotice {...props({ applied: [entry('status', 'Status')] })} />);
    expect(strip()).toHaveTextContent('Status was updated.');
  });

  it('conflicts: warning tone, a named list, both values (formatted with locale/timeZone) and the two named choices', async () => {
    const onAcceptTheirs = vi.fn();
    const onKeepMine = vi.fn();
    render(<RebaseNotice {...props({ conflicts: [DUE, NOTES], onAcceptTheirs, onKeepMine })} />);
    expect(strip()!.querySelector('.text-rop-warning')).not.toBeNull();
    expect(strip()).toHaveTextContent('2 fields you edited were also changed on the server.');
    const items = within(screen.getByRole('list', { name: 'Conflicts' })).getAllByRole('listitem');
    expect(items.map(readText)).toEqual([
      'Due date Yours: Mar 5, 2026 Server: Mar 12, 2026 Use server value Keep mine',
      'Notes Yours: Mine Server: Theirs Use server value Keep mine',
    ]);
    // Visible text "Use server value", accessible name with the field (label in name).
    const accept = screen.getByRole('button', { name: 'Use server value for Due date' });
    expect(accept).toHaveTextContent('Use server value');
    await userEvent.click(accept);
    expect(onAcceptTheirs).toHaveBeenCalledWith('dueDate');
    await userEvent.click(screen.getByRole('button', { name: 'Keep mine for Notes' }));
    expect(onKeepMine).toHaveBeenCalledWith('notes');
  });

  it('two values that read the same at the default level are told apart (precise rendering)', () => {
    render(<RebaseNotice {...props({ conflicts: [conflict('n', 'N', null, undefined)] })} />);
    expect(readText(screen.getByRole('listitem'))).toBe('N Yours: Null Server: Undefined Use server value Keep mine');
  });

  it('a side with no value reads "Removed", and renderValue is never called for it', () => {
    const renderValue = vi.fn((value: unknown) => <span>{`[${String(value)}]`}</span>);
    render(
      <RebaseNotice
        {...props({ conflicts: [conflict('lines.1', 'Lines > Item 2', 'row', undefined, { theirsMissing: true })], renderValue })}
      />,
    );
    expect(readText(screen.getByRole('listitem'))).toBe('Lines > Item 2 Yours: [row] Server: Removed Use server value Keep mine');
    expect(renderValue).toHaveBeenCalled();
    for (const [value] of renderValue.mock.calls) expect(value).toBe('row');
  });

  it('renderValue (the ChangeSummary one) gets the value and the conflict as a change from mine to theirs', () => {
    const renderValue = vi.fn((value: unknown, e: ChangeEntry): ReactNode => `${e.path}=${String(value)}`);
    render(<RebaseNotice {...props({ conflicts: [QTY], renderValue })} />);
    expect(renderValue).toHaveBeenCalledWith(2, {
      path: 'lines.1.qty',
      label: 'Lines > Item 2 > Qty',
      labelPath: ['Lines', 'Item 2', 'Qty'],
      kind: 'changed',
      before: 2,
      after: 3,
      beforeMissing: false,
      afterMissing: false,
    });
    expect(readText(screen.getByRole('listitem'))).toContain('Yours: lines.1.qty=2 Server: lines.1.qty=3');
  });

  it('renderValue gets the labelPath of an open conflict (useFormRebase) as it is, never the label split on " > "', () => {
    const renderValue = vi.fn((value: unknown, entry: ChangeEntry) => `${entry.path}=${String(value)}`);
    const open = { ...conflict('a.b', 'Size > large > Height', 1, 2), currentPath: 'a.b', labelPath: ['Size > large', 'Height'] };
    render(<RebaseNotice {...props({ conflicts: [open], renderValue })} />);
    expect(renderValue.mock.calls[0]![1]).toMatchObject({ labelPath: ['Size > large', 'Height'], label: 'Size > large > Height' });
  });

  it('"Use all server values" from two conflicts up, calling onAcceptAllTheirs', async () => {
    const onAcceptAllTheirs = vi.fn();
    const view = render(<RebaseNotice {...props({ conflicts: [DUE], onAcceptAllTheirs })} />);
    expect(screen.queryByRole('button', { name: 'Use all server values' })).toBeNull();
    view.rerender(<RebaseNotice {...props({ conflicts: [DUE, NOTES], onAcceptAllTheirs })} />);
    await userEvent.click(screen.getByRole('button', { name: 'Use all server values' }));
    expect(onAcceptAllTheirs).toHaveBeenCalledTimes(1);
  });

  it('pending: shown (and the strip appears for it alone)', () => {
    render(<RebaseNotice {...props({ pending: true })} />);
    expect(strip()).toHaveTextContent('Applying server update after saving…');
  });

  it('labels: partial overrides merged with the defaults; undefined keys keep the default', () => {
    render(
      <RebaseNotice
        {...props({
          applied: [entry('a', 'A')],
          conflicts: [NOTES],
          labels: { title: 'This invoice was updated while you were editing.', mine: 'Mine', acceptTheirsFor: (l) => `Take theirs: ${l}`, keepMine: undefined },
        })}
      />,
    );
    expect(strip()).toHaveTextContent('This invoice was updated while you were editing.');
    expect(screen.getByRole('listitem')).toHaveTextContent('Mine: Mine');
    expect(screen.getByRole('button', { name: 'Take theirs: Notes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep mine for Notes' })).toHaveTextContent('Keep mine');
  });

  it('the strip is not a live region (the region is a separate element), forwards ref, className and attributes; no prop leaks to the DOM', () => {
    const ref = createRef<HTMLDivElement>();
    render(<RebaseNotice {...props({ applied: [entry('a', 'A')], conflicts: [NOTES] })} ref={ref} className="my-notice" data-testid="notice" />);
    const node = screen.getByTestId('notice');
    expect(ref.current).toBe(node);
    expect(node).toHaveClass('rop-pro-rebase-notice', 'my-notice');
    expect(node).not.toHaveAttribute('role');
    expect(node).not.toHaveAttribute('aria-live');
    expect(node.contains(live())).toBe(false);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    for (const name of ['applied', 'conflicts', 'pending', 'labels', 'locale', 'timezone', 'rendervalue']) {
      expect(node.hasAttribute(name), name).toBe(false);
    }
  });
});

describe('<RebaseNotice />: which fields were applied (#722)', () => {
  const change = (path: string, label: string, before: unknown, after: unknown, missing: Partial<Pick<ChangeEntry, 'beforeMissing' | 'afterMissing'>> = {}): ChangeEntry => ({
    ...entry(path, label),
    before,
    after,
    beforeMissing: missing.beforeMissing ?? false,
    afterMissing: missing.afterMissing ?? false,
  });

  it('the list of applied fields is a tab stop only when it measurably scrolls, never by the number of fields (no layout here: never)', () => {
    for (const n of [4, 12, 13, 40]) {
      const list = Array.from({ length: n }, (_, i) => entry(`f${i}`, `F${i}`));
      const view = render(<RebaseNotice {...props({ applied: list })} />);
      const ul = view.container.querySelector('ul.rop-pro-rebase-notice__applied')!;
      expect(ul.querySelectorAll('li:not([aria-hidden])')).toHaveLength(n);
      // The invisible probe item is a list item for the DOM only: hidden from the accessibility tree by aria-hidden alone.
      expect(within(ul as HTMLElement).getAllByRole('listitem')).toHaveLength(n);
      expect(within(ul as HTMLElement).getAllByRole('listitem', { hidden: true })).toHaveLength(n + 1);
      expect(ul.hasAttribute('tabindex')).toBe(false);
      expect(ul.hasAttribute('data-more')).toBe(false);
      view.unmount();
    }
  });

  describe('the cap is moved so that its edge cuts a row in half (snapListHeight)', () => {
    // Rows of 57px every 69px (the default density): [0,57], [69,126], ...
    const rows = (n: number, height = 57, pitch = 69): [number, number][] => Array.from({ length: n }, (_, i) => [i * pitch, i * pitch + height]);

    it('nothing to snap when the content fits under the cap', () => {
      expect(snapListHeight(rows(4), 400)).toBeNull();
      expect(snapListHeight([], 400)).toBeNull();
      expect(snapListHeight(rows(4), Number.NaN)).toBeNull();
      expect(snapListHeight(rows(4), Infinity)).toBeNull();
    });

    it('a cap in the lower half of a row cuts through the middle of that row', () => {
      // Row 4 spans [276, 333], its middle is 304.5.
      expect(snapListHeight(rows(8), 320)).toBe(304.5);
      expect(snapListHeight(rows(8), 304.5)).toBe(304.5);
    });

    it('a cap in the upper half of a row (or in the gap before it) cuts the previous row in half: never above the cap', () => {
      expect(snapListHeight(rows(8), 280)).toBe(207 + 28.5);
      expect(snapListHeight(rows(8), 340)).toBe(276 + 28.5);
    });

    it('a few pixels of overflow become half a row: the last row is cut in the middle', () => {
      // 7 rows are 471px tall; a 469px cap would hide 2px of the last row.
      const cut = snapListHeight(rows(7), 469)!;
      expect(cut).toBe(414 + 28.5);
      expect(471 - cut).toBeGreaterThanOrEqual(28);
    });

    it('rows of any height: wrapped labels and stacked values', () => {
      const tall = rows(6, 101, 113);
      const cut = snapListHeight(tall, 400)!;
      const row = tall.find(([top, bottom]) => top < cut && bottom > cut)!;
      expect(cut).toBe(row[0] + (row[1] - row[0]) / 2);
      expect(cut).toBeLessThanOrEqual(400);
    });

    it('a single row taller than the cap keeps the cap: only when the FIRST row crosses it', () => {
      expect(snapListHeight([[0, 300]], 200)).toBeNull();
      expect(snapListHeight([[0, 300], [312, 612]], 100)).toBeNull();
      expect(snapListHeight([[0, 300], [312, 612]], 299)).toBeNull();
    });

    it('a cap in the upper half of the second row, or in the gap after the first, cuts the first row in half', () => {
      // The cut goes through row 0 (its middle, 50), not "nothing": the box would otherwise show a sliver of row 1.
      expect(snapListHeight([[0, 100], [112, 300]], 120)).toBe(50);
      expect(snapListHeight([[0, 100], [112, 300]], 105)).toBe(50);
      expect(snapListHeight([[0, 100], [112, 300]], 100)).toBe(50);
    });

    it('content exactly as tall as the cap fits: nothing to cut', () => {
      expect(snapListHeight(rows(4), 4 * 69 - 12)).toBeNull();
      expect(snapListHeight(rows(4), 4 * 69 - 12 - 1)).not.toBeNull();
    });
  });

  /** The layout jsdom does not have: rows of 57px every 69px under a 300px CSS cap, a scroll position, a clamp on measure. */
  const SNAP_PROPERTY = '--_rop-pro-rebase-snap';
  function layout(rowCount: number) {
    const state = { rows: rowCount, scrollTop: 0, clamp: false };
    const content = () => state.rows * 69 - 12;
    const style = document.createElement('style');
    style.textContent = '.rop-pro-rebase-notice__applied { max-height: 300px; }';
    document.head.append(style);
    const spies = [
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(content),
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return Math.min(content(), parseFloat(this.style.getPropertyValue(SNAP_PROPERTY) || '300'));
      }),
      vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(() => state.scrollTop),
      vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation((value: number) => {
        state.scrollTop = value;
      }),
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const isRow = this.tagName === 'LI';
        if (!isRow && state.clamp) state.scrollTop = 0; // the browser clamps the scroll position when the box changes size
        const index = isRow ? Array.from(this.parentElement!.children).indexOf(this) : -1;
        const top = index < 0 ? 0 : index * 69 - state.scrollTop;
        const height = index < 0 ? content() : 57;
        return { top, bottom: top + height, left: 0, right: 0, width: 0, height, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
      }),
    ];
    return {
      state,
      /** The CSS cap in px (the stylesheet of the real component says `min(var, 40dvh)`; jsdom has no layout, so a plain value). */
      setCap: (px: number) => {
        style.textContent = `.rop-pro-rebase-notice__applied { max-height: ${px}px; }`;
      },
      list: (view: { container: HTMLElement }) => view.container.querySelector<HTMLElement>('ul.rop-pro-rebase-notice__applied')!,
      snap: (list: HTMLElement) => list.style.getPropertyValue(SNAP_PROPERTY),
      restore: () => {
        for (const spy of spies) spy.mockRestore();
        style.remove();
      },
    };
  }
  const fields = (n: number) => Array.from({ length: n }, (_, i) => entry(`f${i}`, `F${i}`));

  it('the list moves its height to the middle of a row and clears it when the content fits', () => {
    const l = layout(8);
    try {
      const view = render(<RebaseNotice {...props({ applied: fields(8) })} />);
      const list = l.list(view);
      // Row 4 spans [276, 333] and crosses the 300px cap, its middle (304.5) is below it: the cut goes through row 3.
      expect(l.snap(list)).toBe('235.5px');
      // The fade covers the cut row only: from its top (207) to the edge (235.5).
      expect(list.style.getPropertyValue('--_rop-pro-rebase-fit-fade')).toBe('28.5px');
      expect(list.getAttribute('tabindex')).toBe('0');
      // Fewer fields: the content fits under the CSS cap, the snap goes away.
      l.state.rows = 4;
      view.rerender(<RebaseNotice {...props({ applied: fields(4) })} />);
      expect(l.snap(list)).toBe('');
      expect(list.style.getPropertyValue('--_rop-pro-rebase-fit-fade')).toBe('');
      expect(list.hasAttribute('tabindex')).toBe(false);
    } finally {
      l.restore();
    }
  });

  it('a list that has been scrolled is measured in content coordinates (the scroll position is part of the origin)', () => {
    const l = layout(8);
    l.state.scrollTop = 100;
    try {
      const list = l.list(render(<RebaseNotice {...props({ applied: fields(8) })} />));
      expect(l.snap(list)).toBe('235.5px');
    } finally {
      l.restore();
    }
  });

  it('the scroll position is put back after a measure (the browser clamps it while the snap is off)', () => {
    const l = layout(8);
    l.state.scrollTop = 100;
    l.state.clamp = true;
    try {
      render(<RebaseNotice {...props({ applied: fields(8) })} />);
      expect(l.state.scrollTop).toBe(100);
    } finally {
      l.restore();
    }
  });

  it('a window resize and the opening of the details measure again (the browsers without observers, and the cases they miss)', () => {
    const l = layout(8);
    l.setCap(1000);
    try {
      const view = render(<RebaseNotice {...props({ applied: fields(8) })} />);
      const list = l.list(view);
      expect(l.snap(list)).toBe('');
      // The viewport got shorter: the CSS cap is lower than the content now.
      l.setCap(300);
      window.dispatchEvent(new Event('resize'));
      expect(l.snap(list)).toBe('235.5px');
      l.setCap(1000);
      view.container.querySelector('details')!.dispatchEvent(new Event('toggle'));
      expect(l.snap(list)).toBe('');
    } finally {
      l.restore();
    }
  });

  it('a row without a label shows its path in the list, as the names in the sentence fall back to the count', () => {
    const view = render(<RebaseNotice {...props({ applied: [entry('a', 'A'), entry('b', 'B'), entry('c', 'C'), entry('lines.1.qty', '')] })} />);
    const rows = view.container.querySelectorAll('ul.rop-pro-rebase-notice__applied li:not([aria-hidden])');
    expect(rows).toHaveLength(4);
    expect(rows[3]!.querySelector('.rop-pro-rebase-notice__label')!.textContent).toBe('lines.1.qty');
  });

  it('the tab stop follows a content change that keeps the count and the box size (the observers on the content, not only on the box)', async () => {
    let overflows = false;
    const heights = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => (overflows ? 500 : 100));
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
    try {
      const four = (suffix: string) => ['a', 'b', 'c', 'd'].map((id) => entry(id, `${id.toUpperCase()}${suffix}`));
      const view = render(<RebaseNotice {...props({ applied: four('') })} />);
      const list = () => view.container.querySelector('ul.rop-pro-rebase-notice__applied')!;
      expect(list().hasAttribute('tabindex')).toBe(false);
      overflows = true;
      view.rerender(<RebaseNotice {...props({ applied: four(' (new text)') })} />);
      await waitFor(() => expect(list().getAttribute('tabindex')).toBe('0'));
      expect(list().hasAttribute('data-more')).toBe(true);
    } finally {
      heights.mockRestore();
      client.mockRestore();
    }
  });

  it('the list keeps its tab stop while it has the focus, and drops it on blur once it no longer overflows (blur reads the state; it does not snap again)', async () => {
    let overflows = true;
    const heights = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => (overflows ? 500 : 100));
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
    try {
      const view = render(<RebaseNotice {...props({ applied: ['a', 'b', 'c', 'd'].map((id) => entry(id, id)) })} />);
      const list = view.container.querySelector<HTMLElement>('ul.rop-pro-rebase-notice__applied')!;
      await waitFor(() => expect(list.getAttribute('tabindex')).toBe('0'));
      act(() => list.focus());
      expect(document.activeElement).toBe(list);
      overflows = false;
      fireEvent.scroll(list);
      expect(list.getAttribute('tabindex')).toBe('0');
      expect(document.activeElement).toBe(list);
      act(() => list.blur());
      await waitFor(() => expect(list.hasAttribute('tabindex')).toBe(false));
    } finally {
      heights.mockRestore();
      client.mockRestore();
    }
  });

  it.each([
    [['Price'], 'Price was updated.'],
    [['Price', 'Stock'], 'Price and Stock were updated.'],
    [['Price', 'Stock', 'Tax'], 'Price, Stock and Tax were updated.'],
  ])('%j are named in the sentence, with no list', (names, sentence) => {
    render(<RebaseNotice {...props({ applied: names.map((n) => entry(n, n)) })} />);
    expect(readText(strip()!)).toBe(`Information: This record was updated while you were editing.${sentence}`);
    expect(strip()!.querySelector('details')).toBeNull();
    expect(live()).toHaveTextContent(`${sentence}`);
  });

  it('more than three: the count, and the fields in a list closed until opened, each with the value before and after', async () => {
    const applied = [
      change('a', 'Price', 10, 12),
      change('b', 'Stock', 1, 2),
      change('c', 'Tax', 'x', 'y'),
      change('d', 'Note', null, ''),
      change('e', 'Lines > Item 2 > Qty', 2, 3),
    ];
    render(<RebaseNotice {...props({ applied })} />);
    const details = strip()!.querySelector('details')!;
    expect(details).not.toHaveAttribute('open');
    expect(within(details).getByText('5 fields were updated.').tagName).toBe('SUMMARY');
    const rows = within(within(details).getByRole('list', { name: 'Updated fields', hidden: true })).getAllByRole('listitem', { hidden: true }).filter((li) => !li.hasAttribute('aria-hidden'));
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent('Price Before: 10 Now: 12');
    // `null` and `''` stay two different texts.
    const [before, after] = Array.from(rows[3]!.querySelectorAll('.rop-pro-rebase-notice__side'), (n) => n.textContent!.replace(/^\w+:\s*/, ''));
    expect(before).not.toBe('');
    expect(after).not.toBe('');
    expect(before).not.toBe(after);
    // An array path is a readable label, not a technical id.
    expect(rows[4]).toHaveTextContent('Lines > Item 2 > Qty Before: 2 Now: 3');
    await userEvent.click(within(details).getByText('5 fields were updated.'));
    expect(details).toHaveAttribute('open');
  });

  it('a side with no value reads "Removed"', () => {
    const applied = [change('a', 'A', 1, undefined, { afterMissing: true }), entry('b', 'B'), entry('c', 'C'), entry('d', 'D')];
    render(<RebaseNotice {...props({ applied })} />);
    expect(strip()!.querySelector('details')).toHaveTextContent('A Before: 1 Now: Removed');
  });

  it('opening the list does not move the focus, and the summary is the only new tab stop before the list', async () => {
    const applied = ['A', 'B', 'C', 'D'].map((n) => entry(n, n));
    render(
      <>
        <input aria-label="Price" />
        <RebaseNotice {...props({ applied })} />
      </>,
    );
    const input = screen.getByRole('textbox', { name: 'Price' });
    input.focus();
    strip()!.querySelector('details')!.open = true;
    expect(document.activeElement).toBe(input);
  });

  it('conflicts only: no "0 fields were updated" text', () => {
    render(<RebaseNotice {...props({ conflicts: [NOTES] })} />);
    expect(strip()).not.toHaveTextContent(/updated\./);
    expect(strip()!.querySelector('details')).toBeNull();
  });

  it('an entry without a label falls back to the count', () => {
    render(<RebaseNotice {...props({ applied: [entry('a', ''), entry('b', 'B')] })} />);
    expect(strip()).toHaveTextContent('2 fields were updated.');
  });

  it('replacing `labels.applied` alone keeps counting (backward compatible); `appliedFields` brings the names back', () => {
    const applied = [entry('a', 'Price'), entry('b', 'Stock')];
    const view = render(<RebaseNotice {...props({ applied, labels: { applied: (n) => `${n} changes` } })} />);
    expect(strip()).toHaveTextContent('2 changes');
    view.rerender(<RebaseNotice {...props({ applied, labels: { applied: (n) => `${n} changes`, appliedFields: (l) => `Changed: ${l.join('+')}` } })} />);
    expect(strip()).toHaveTextContent('Changed: Price+Stock');
  });
});

describe('<RebaseNotice />: announcement', () => {
  /**
   * The texts the live region had, one per commit that changed it (a change of its text is what a screen reader
   * reads): `take()` after each render records the text if that render changed it.
   */
  function watch(region: HTMLElement) {
    const texts: string[] = [];
    const observer = new MutationObserver(() => undefined);
    observer.observe(region, { childList: true, characterData: true, subtree: true });
    const take = () => {
      if (observer.takeRecords().length > 0) texts.push(region.textContent ?? '');
    };
    return { texts, take, stop: () => observer.disconnect() };
  }

  it('one announcement per update, from the region mounted before it; resolving or re-rendering announces nothing', async () => {
    const view = render(<RebaseNotice {...props()} />);
    const region = live();
    const { texts, take, stop } = watch(region);
    const applied = [entry('status', 'Status')];
    view.rerender(<RebaseNotice {...props({ applied, conflicts: [DUE, NOTES] })} />);
    take();
    // The same element as before the update: never a region created together with its message.
    expect(live()).toBe(region);
    expect(texts).toEqual([
      'This record was updated while you were editing. Status was updated. 2 fields you edited were also changed on the server.',
    ]);
    // A conflict resolved (same `applied`), a re-render with a new conflicts array: nothing more.
    view.rerender(<RebaseNotice {...props({ applied, conflicts: [NOTES] })} />);
    take();
    view.rerender(<RebaseNotice {...props({ applied, conflicts: [{ ...NOTES }] })} />);
    take();
    expect(texts).toHaveLength(1);
    stop();
  });

  it('a second update with the same text is announced again (the text still changes)', async () => {
    const view = render(<RebaseNotice {...props()} />);
    const { texts, take, stop } = watch(live());
    view.rerender(<RebaseNotice {...props({ applied: [entry('status', 'Status')] })} />);
    take();
    view.rerender(<RebaseNotice {...props({ applied: [entry('status', 'Status')] })} />);
    take();
    expect(texts).toHaveLength(2);
    expect(texts[0]).not.toBe(texts[1]);
    expect(texts[1]!.trim()).toBe(texts[0]);
    stop();
  });

  it('an update with nothing to show (empty lists) announces nothing', async () => {
    const view = render(<RebaseNotice {...props()} />);
    const { texts, take, stop } = watch(live());
    view.rerender(<RebaseNotice {...props({ applied: [] })} />);
    take();
    expect(texts).toEqual([]);
    stop();
  });

  it('pending is announced when it starts, then the update when it lands', async () => {
    const view = render(<RebaseNotice {...props()} />);
    const { texts, take, stop } = watch(live());
    view.rerender(<RebaseNotice {...props({ pending: true })} />);
    take();
    view.rerender(<RebaseNotice {...props({ pending: true })} />);
    take();
    view.rerender(<RebaseNotice {...props({ applied: [entry('status', 'Status')] })} />);
    take();
    expect(texts.map((t) => t.trim())).toEqual([
      'This record was updated while you were editing. Applying server update after saving…',
      'This record was updated while you were editing. Status was updated.',
    ]);
    stop();
  });

  it('a pending update that changes nothing once applied: the end is announced, the region never stays on "Applying…"', () => {
    const view = render(<RebaseNotice {...props()} />);
    const { texts, take, stop } = watch(live());
    view.rerender(<RebaseNotice {...props({ pending: true })} />);
    take();
    view.rerender(<RebaseNotice {...props({ pending: false, applied: [] })} />);
    take();
    expect(texts.map((t) => t.trim())).toEqual([
      'This record was updated while you were editing. Applying server update after saving…',
      'This record was updated while you were editing. Server update applied after saving: no field changed.',
    ]);
    expect(strip()).toBeNull();
    stop();
  });

  it('an update never moves the focus', () => {
    const view = render(
      <>
        <input aria-label="Notes" />
        <RebaseNotice {...props()} />
      </>,
    );
    const input = screen.getByRole('textbox', { name: 'Notes' });
    input.focus();
    view.rerender(
      <>
        <input aria-label="Notes" />
        <RebaseNotice {...props({ applied: [entry('status', 'Status')], conflicts: [DUE, NOTES] })} />
      </>,
    );
    expect(input).toHaveFocus();
  });
});

describe('<RebaseNotice />: focus after a choice', () => {
  /** A notice whose choices remove the conflict, as `useFormRebase` does. */
  function Harness({
    initial,
    applied = [],
    moveFocus,
    focusTargetFor,
  }: {
    initial: RebaseConflict[];
    applied?: ChangeEntry[];
    moveFocus?: () => void;
    focusTargetFor?: RebaseNoticeProps['focusTargetFor'];
  }) {
    const [conflicts, setConflicts] = useState(initial);
    const drop = (path: string) => {
      setConflicts((list) => list.filter((c) => c.path !== path));
      moveFocus?.();
    };
    return (
      <>
        <input aria-label="Due date input" />
        <RebaseNotice
          {...props({ applied, conflicts, onAcceptTheirs: drop, onKeepMine: drop, onAcceptAllTheirs: () => setConflicts([]), focusTargetFor })}
        />
      </>
    );
  }

  it('goes to the same choice of the conflict that takes its place, else of the previous one', async () => {
    render(<Harness initial={[DUE, NOTES, QTY]} applied={[entry('status', 'Status')]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Keep mine for Notes' }));
    expect(screen.getByRole('button', { name: 'Keep mine for Lines > Item 2 > Qty' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Use server value for Lines > Item 2 > Qty' }));
    expect(screen.getByRole('button', { name: 'Use server value for Due date' })).toHaveFocus();
  });

  it('the first of three conflicts closed: the same choice of the new first one', async () => {
    render(<Harness initial={[DUE, NOTES, QTY]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Keep mine for Due date' }));
    expect(screen.getByRole('button', { name: 'Keep mine for Notes' })).toHaveFocus();
  });

  it('the last conflict closed with a mouse click and no focus before (nothing of the notice left): focusTargetFor(conflict) takes the focus', async () => {
    const target = vi.fn((c: RebaseConflict) => (c.path === 'dueDate' ? screen.getByRole('textbox', { name: 'Due date input' }) : null));
    render(<Harness initial={[DUE]} focusTargetFor={target} />);
    expect(document.activeElement).toBe(document.body);
    await userEvent.click(screen.getByRole('button', { name: 'Keep mine for Due date' }));
    expect(strip()).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Due date input' })).toHaveFocus();
    expect(target).toHaveBeenCalledWith(expect.objectContaining({ path: 'dueDate' }));
  });

  it('focusTargetFor wins over where the focus came from; the strip is the last resort', async () => {
    const other = document.createElement('input');
    other.setAttribute('aria-label', 'Other');
    document.body.appendChild(other);
    try {
      render(<Harness initial={[DUE]} applied={[entry('status', 'Status')]} focusTargetFor={() => screen.getByRole('textbox', { name: 'Due date input' })} />);
      await userEvent.click(other);
      await userEvent.click(screen.getByRole('button', { name: 'Use server value for Due date' }));
      expect(screen.getByRole('textbox', { name: 'Due date input' })).toHaveFocus();
    } finally {
      other.remove();
    }
  });

  it('the focus left the notice for <body> (blur), then the conflict closes: the focus is not taken back', () => {
    const view = render(<RebaseNotice {...props({ applied: [entry('status', 'Status')], conflicts: [DUE, NOTES] })} />);
    const button = screen.getByRole('button', { name: 'Keep mine for Notes' });
    button.focus();
    button.blur();
    expect(document.activeElement).toBe(document.body);
    view.rerender(<RebaseNotice {...props({ applied: [entry('status', 'Status')], conflicts: [DUE] })} />);
    expect(document.activeElement).toBe(document.body);
  });

  it('the last conflict: back to where the focus was before entering the notice', async () => {
    render(<Harness initial={[DUE]} />);
    const input = screen.getByRole('textbox', { name: 'Due date input' });
    await userEvent.click(input);
    await userEvent.click(screen.getByRole('button', { name: 'Use server value for Due date' }));
    expect(strip()).toBeNull();
    expect(input).toHaveFocus();
  });

  it('the last conflict, came from nowhere, the strip stays (applied): the strip takes the focus', async () => {
    render(<Harness initial={[DUE]} applied={[entry('status', 'Status')]} />);
    screen.getByRole('button', { name: 'Keep mine for Due date' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(strip()).toHaveFocus();
    expect(strip()).toHaveAttribute('tabindex', '-1');
  });

  it('"Use all server values": back to where the focus was before', async () => {
    render(<Harness initial={[DUE, NOTES]} applied={[entry('status', 'Status')]} />);
    const input = screen.getByRole('textbox', { name: 'Due date input' });
    await userEvent.click(input);
    await userEvent.click(screen.getByRole('button', { name: 'Use all server values' }));
    expect(input).toHaveFocus();
  });

  it('a callback that moves the focus itself wins', async () => {
    const elsewhere = document.createElement('button');
    document.body.appendChild(elsewhere);
    try {
      render(<Harness initial={[DUE, NOTES]} moveFocus={() => elsewhere.focus()} />);
      await userEvent.click(screen.getByRole('button', { name: 'Keep mine for Due date' }));
      expect(elsewhere).toHaveFocus();
    } finally {
      elsewhere.remove();
    }
  });

  it('a conflict closed while the focus is elsewhere moves nothing', async () => {
    const view = render(
      <>
        <input aria-label="Other" />
        <RebaseNotice {...props({ conflicts: [DUE, NOTES] })} />
      </>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Keep mine for Notes' }));
    const other = screen.getByRole('textbox', { name: 'Other' });
    await userEvent.click(other);
    view.rerender(
      <>
        <input aria-label="Other" />
        <RebaseNotice {...props({ conflicts: [DUE] })} />
      </>,
    );
    expect(other).toHaveFocus();
  });
});

describe('<RebaseNotice />: the content in view never moves (#384, second review)', () => {
  const rect = (top: number, height: number) =>
    ({ top, bottom: top + height, left: 0, right: 0, width: 0, height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;

  /**
   * jsdom has no layout. Inside the container: the element after the notice is at 100 without the strip, 100 +
   * its height with it, minus the container's scroll. `strip` is the height the strip has when rendered.
   */
  function insideLayout(stripHeight: number) {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const notice = document.querySelector('.rop-pro-rebase-notice');
      const scroller = document.querySelector<HTMLElement>('[data-scroller]')!;
      if (this === notice) return rect(50, stripHeight);
      if (this === scroller) return rect(0, 200);
      if (this.matches('[aria-label="Due date"]')) return rect(100 + (notice ? stripHeight : 0) - scroller.scrollTop, 20);
      if (this.matches('button')) return rect(10 - scroller.scrollTop, 20);
      return rect(0, 0);
    });
  }

  function Inside({ conflicts }: { conflicts: RebaseConflict[] }) {
    return (
      <div data-scroller="" style={{ overflowY: 'auto', height: 200 }}>
        <button type="button">Above</button>
        <RebaseNotice {...props({ conflicts })} />
        <input aria-label="Due date" />
      </div>
    );
  }

  for (const focus of ['the field after the notice', 'a button above the notice', 'nothing'] as const) {
    it(`focus on ${focus}: appearing and going away scroll the container by as much, the field after it does not move`, () => {
      const view = render(<Inside conflicts={[]} />);
      const field = screen.getByRole('textbox', { name: 'Due date' });
      const scroller = document.querySelector<HTMLElement>('[data-scroller]')!;
      insideLayout(80);
      if (focus === 'the field after the notice') field.focus();
      if (focus === 'a button above the notice') screen.getByRole('button', { name: 'Above' }).focus();
      // The mocked layout replaces the real one: a resize makes the notice record where the content is now.
      window.dispatchEvent(new Event('resize'));
      const before = field.getBoundingClientRect().top;
      view.rerender(<Inside conflicts={[DUE]} />);
      expect(scroller.scrollTop).toBe(80);
      expect(field.getBoundingClientRect().top).toBe(before);
      view.rerender(<Inside conflicts={[]} />);
      expect(scroller.scrollTop).toBe(0);
      expect(field.getBoundingClientRect().top).toBe(before);
      vi.restoreAllMocks();
    });
  }

  it('outside the container, right above it (scrollContainerRef): the container scrolls by the notice, a covered focused field is brought back into view', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    function Page({ conflicts }: { conflicts: RebaseConflict[] }) {
      const ref = useRef<HTMLDivElement>(null);
      return (
        <div>
          <div data-notice-row="">
            <RebaseNotice {...props({ conflicts, scrollContainerRef: ref })} />
          </div>
          <div data-page="">
            <div data-scroller="" ref={ref} style={{ overflowY: 'auto', height: 200 }}>
              <input aria-label="Top field" />
              <input aria-label="Due date" />
            </div>
          </div>
        </div>
      );
    }
    const view = render(<Page conflicts={[]} />);
    const scroller = document.querySelector<HTMLElement>('[data-scroller]')!;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const strip = document.querySelector('.rop-pro-rebase-notice') ? 80 : 0;
      // The page (and its scroller) start below the notice; the fields move inside the scroller.
      if (this.matches('[data-page]')) return rect(strip, 400);
      if (this === scroller) return rect(strip, 200);
      if (this.matches('[aria-label="Top field"]')) return rect(strip + 10 - scroller.scrollTop, 20);
      if (this.matches('[aria-label="Due date"]')) return rect(strip + 150 - scroller.scrollTop, 20);
      return rect(0, 0);
    });
    const due = screen.getByRole('textbox', { name: 'Due date' });
    due.focus();
    window.dispatchEvent(new Event('resize'));
    const before = due.getBoundingClientRect().top;
    view.rerender(<Page conflicts={[DUE]} />);
    expect(scroller.scrollTop).toBe(80);
    expect(due.getBoundingClientRect().top).toBe(before);
    expect(scrollIntoView).not.toHaveBeenCalled();
    view.rerender(<Page conflicts={[]} />);
    expect(scroller.scrollTop).toBe(0);
    expect(due.getBoundingClientRect().top).toBe(before);
    // The focused field was in the top strip of the container: covered once the notice is there -> into view.
    screen.getByRole('textbox', { name: 'Top field' }).focus();
    view.rerender(<Page conflicts={[DUE]} />);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });
});

describe('<RebaseNotice />: focus not obscured (WCAG 2.4.11, #470): a field being typed in is kept in view, below a sticky bar', () => {
  const rect = (top: number, height: number) =>
    ({ top, bottom: top + height, left: 0, right: 100, width: 100, height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
  const STRIP = 80;
  const BAR = 30;

  /**
   * The recommended placement (the notice right above the container), with a sticky bar stuck at the top of the
   * container (an Anchor Bar). jsdom has no layout: every box is mocked, the container scrolls by `scrollTop`, and
   * `scrollIntoView` aligns the element's top with the container's (what `block: 'nearest'` does from above).
   */
  function Page({ conflicts }: { conflicts: RebaseConflict[] }) {
    const ref = useRef<HTMLDivElement>(null);
    return (
      <div>
        <div data-notice-row="">
          <RebaseNotice {...props({ conflicts, scrollContainerRef: ref })} />
        </div>
        <div data-page="">
          <div data-scroller="" ref={ref} style={{ overflowY: 'auto', height: 200 }}>
            <nav data-bar="" style={{ position: 'sticky', top: 0 }}>
              <a href="#due">Bar link</a>
            </nav>
            <button type="button">Back</button>
            <input aria-label="Top field" />
            <input aria-label="Due date" id="due" />
          </div>
        </div>
      </div>
    );
  }

  function setup() {
    let barHeight = BAR;
    const view = render(<Page conflicts={[]} />);
    const scroller = document.querySelector<HTMLElement>('[data-scroller]')!;
    const bar = document.querySelector<HTMLElement>('[data-bar]')!;
    const top = () => (document.querySelector('.rop-pro-rebase-notice') ? STRIP : 0);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.matches('[data-page]')) return rect(top(), 400);
      if (this === scroller) return rect(top(), 200);
      if (this === bar || this.matches('[data-bar] a')) return rect(top(), barHeight);
      if (this.matches('button')) return rect(top() + 40 - scroller.scrollTop, 20);
      if (this.matches('[aria-label="Top field"]')) return rect(top() + 70 - scroller.scrollTop, 20);
      if (this.matches('[aria-label="Due date"]')) return rect(top() + 150 - scroller.scrollTop, 20);
      return rect(0, 0);
    });
    const scrollIntoView = vi.fn(function (this: HTMLElement) {
      scroller.scrollTop -= scroller.getBoundingClientRect().top - this.getBoundingClientRect().top;
    });
    Element.prototype.scrollIntoView = scrollIntoView;
    // The point just under the container's top edge is the bar's while the bar is there.
    const link = bar.querySelector('a')!;
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: vi.fn((_x: number, y: number) => (y < top() + barHeight ? link : scroller)),
    });
    window.dispatchEvent(new Event('resize'));
    return { view, scroller, scrollIntoView, link, setBar: (px: number) => void (barHeight = px) };
  }

  afterEach(() => {
    vi.restoreAllMocks();
    delete (document as { elementFromPoint?: unknown }).elementFromPoint;
  });

  /** Makes `element` match `:focus-visible` (keyboard) or not (pointer), whatever jsdom decides: the rule must not depend on it. */
  function modality(element: HTMLElement, shown: boolean) {
    const matches = Element.prototype.matches;
    vi.spyOn(element, 'matches').mockImplementation(function (this: HTMLElement, selector: string) {
      return selector === ':focus-visible' ? shown : matches.call(this, selector);
    });
  }

  for (const shown of [true, false]) {
    it(`a button in the covered strip, focus indicator ${shown ? 'shown (keyboard)' : 'not shown (pointer)'}: the content does not move for it, the focus stays (the documented 2.4.11 choice)`, () => {
      const { view, scroller, scrollIntoView } = setup();
      const back = screen.getByRole('button', { name: 'Back' });
      back.focus();
      modality(back, shown);
      const due = screen.getByRole('textbox', { name: 'Due date' });
      const before = due.getBoundingClientRect().top;
      view.rerender(<Page conflicts={[DUE]} />);
      expect(scroller.scrollTop).toBe(STRIP);
      expect(due.getBoundingClientRect().top).toBe(before);
      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(back).toHaveFocus();
    });
  }

  it('a field being typed in, in the covered strip: back in view and no longer under the sticky bar (the pointer does not matter)', () => {
    const { view, scroller } = setup();
    const field = screen.getByRole('textbox', { name: 'Top field' });
    field.focus();
    modality(field, false);
    view.rerender(<Page conflicts={[DUE]} />);
    expect(field.getBoundingClientRect().top).toBe(STRIP + BAR + 8);
    expect(scroller.scrollTop).toBe(32);
  });

  it('a container that pins less once the notice has shortened it (an Object Page) is asked to measure first, only it: the field lands below what stays pinned', () => {
    const { view, scroller, scrollIntoView, setBar } = setup();
    const asked = vi.fn(() => {
      expect(scrollIntoView).not.toHaveBeenCalled();
      setBar(10);
    });
    const outside = vi.fn();
    scroller.addEventListener(KEYBOARD_INSET_EVENT, asked);
    document.addEventListener(KEYBOARD_INSET_EVENT, outside);
    const field = screen.getByRole('textbox', { name: 'Top field' });
    field.focus();
    view.rerender(<Page conflicts={[DUE]} />);
    document.removeEventListener(KEYBOARD_INSET_EVENT, outside);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(outside).not.toHaveBeenCalled();
    expect(field.getBoundingClientRect().top).toBe(STRIP + 10 + 8);
  });

  it('a focused control outside the strip, or inside the sticky bar itself, moves nothing', () => {
    const { view, scroller, scrollIntoView, link } = setup();
    const due = screen.getByRole('textbox', { name: 'Due date' });
    due.focus();
    const before = due.getBoundingClientRect().top;
    view.rerender(<Page conflicts={[DUE]} />);
    expect(scroller.scrollTop).toBe(STRIP);
    expect(due.getBoundingClientRect().top).toBe(before);
    view.rerender(<Page conflicts={[]} />);
    expect(scroller.scrollTop).toBe(0);
    link.focus();
    modality(link, true);
    view.rerender(<Page conflicts={[DUE]} />);
    expect(scroller.scrollTop).toBe(STRIP);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});

describe('<RebaseNotice />: what covers the top of the container (#470, round 2)', () => {
  const rect = (top: number, height: number) =>
    ({ top, bottom: top + height, left: 0, right: 100, width: 100, height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
  const STRIP = 80;
  const BAR = 30;
  const SECOND_BAR = 20;

  /**
   * The notice right above the container. A sticky bar (with a search field in it) is stuck at the top of the
   * container, optionally a second sticky bar under it. "Gap field" sits 4px under the bar once the notice is there:
   * in view and not covered, but its focus ring (drawn outside it) would be.
   */
  function Page({ conflicts, stacked }: { conflicts: RebaseConflict[]; stacked: boolean }) {
    const ref = useRef<HTMLDivElement>(null);
    return (
      <div>
        <div data-notice-row="">
          <RebaseNotice {...props({ conflicts, scrollContainerRef: ref })} />
        </div>
        <div data-page="">
          <div data-scroller="" ref={ref} style={{ overflowY: 'auto', height: 200 }}>
            <nav data-bar="" style={{ position: 'sticky', top: 0 }}>
              <a href="#gap">Bar link</a>
              <input aria-label="Search" />
            </nav>
            {stacked ? (
              <div data-second-bar="" style={{ position: 'sticky', top: BAR }}>
                <span>Second bar</span>
              </div>
            ) : null}
            <input aria-label="Top field" />
            <input aria-label="Gap field" id="gap" />
          </div>
        </div>
      </div>
    );
  }

  function setup(stacked: boolean) {
    const view = render(<Page conflicts={[]} stacked={stacked} />);
    const scroller = document.querySelector<HTMLElement>('[data-scroller]')!;
    const top = () => (document.querySelector('.rop-pro-rebase-notice') ? STRIP : 0);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.matches('[data-page]')) return rect(top(), 400);
      if (this === scroller) return rect(top(), 200);
      if (this.matches('[data-bar]')) return rect(top(), BAR);
      if (this.matches('[data-bar] a')) return rect(top(), BAR);
      if (this.matches('[aria-label="Search"]')) return rect(top() + 5, 20);
      if (this.matches('[data-second-bar], [data-second-bar] span')) return rect(top() + BAR, SECOND_BAR);
      if (this.matches('[aria-label="Top field"]')) return rect(top() + 70 - scroller.scrollTop, 20);
      // 4px under the bar once the notice is there and the container compensated it (scrollTop = STRIP).
      if (this.matches('[aria-label="Gap field"]')) return rect(top() + BAR + 4 - scroller.scrollTop + STRIP, 20);
      return rect(0, 0);
    });
    Element.prototype.scrollIntoView = vi.fn(function (this: HTMLElement) {
      scroller.scrollTop -= scroller.getBoundingClientRect().top - this.getBoundingClientRect().top;
    });
    const link = document.querySelector<HTMLElement>('[data-bar] a')!;
    const second = document.querySelector<HTMLElement>('[data-second-bar] span');
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: vi.fn((_x: number, y: number) => {
        if (y < top() + BAR) return link;
        if (second && y < top() + BAR + SECOND_BAR) return second;
        return scroller;
      }),
    });
    window.dispatchEvent(new Event('resize'));
    return { view, scroller };
  }

  afterEach(() => {
    vi.restoreAllMocks();
    delete (document as { elementFromPoint?: unknown }).elementFromPoint;
  });

  it('a field being typed in INSIDE the sticky bar (a search field): the bar does not cover its own field, nothing moves', () => {
    const { view, scroller } = setup(false);
    const search = screen.getByRole('textbox', { name: 'Search' });
    search.focus();
    view.rerender(<Page conflicts={[DUE]} stacked={false} />);
    expect(scroller.scrollTop).toBe(STRIP);
    expect(search).toHaveFocus();
  });

  it('two sticky bars stacked at the top: the field lands below BOTH, with 8px of room', () => {
    const { view, scroller } = setup(true);
    const field = screen.getByRole('textbox', { name: 'Top field' });
    field.focus();
    view.rerender(<Page conflicts={[DUE]} stacked />);
    expect(field.getBoundingClientRect().top).toBe(STRIP + BAR + SECOND_BAR + 8);
    // Compensated to 80, brought to the container's top (70), then 58px more to clear both bars.
    expect(scroller.scrollTop).toBe(12);
  });

  it('a field just under the bar (4px): in view and uncovered, but its focus ring would be: it moves down to 8px of room', () => {
    const { view, scroller } = setup(false);
    const field = screen.getByRole('textbox', { name: 'Gap field' });
    field.focus();
    view.rerender(<Page conflicts={[DUE]} stacked={false} />);
    expect(field.getBoundingClientRect().top).toBe(STRIP + BAR + 8);
    expect(scroller.scrollTop).toBe(STRIP - 4);
  });
});

describe('<RebaseNotice />: the box it sits in resized from outside (#470)', () => {
  const rect = (top: number, height: number) =>
    ({ top, bottom: top + height, left: 0, right: 0, width: 0, height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;

  /**
   * The recommended placement (the notice right above the container), with a real scroll range: the frame is 400px
   * tall, the notice row takes `height.strip` of it, the container the rest, its content is 620px tall. So its
   * maximum scroll position is 300 with an 80px strip, 270 with a 50px one (the browser clamps to it).
   */
  function outsideFixture() {
    const height = { strip: 80 };
    function Page({ conflicts, onKeepMine }: { conflicts: RebaseConflict[]; onKeepMine?: (path: string) => void }) {
      const ref = useRef<HTMLDivElement>(null);
      return (
        <div>
          <div data-notice-row="">
            <RebaseNotice {...props({ conflicts, scrollContainerRef: ref, ...(onKeepMine ? { onKeepMine } : {}) })} />
          </div>
          <div data-page="">
            <div data-scroller="" ref={ref} style={{ overflowY: 'auto' }}>
              <button type="button">Top action</button>
              <input aria-label="Due date" />
            </div>
          </div>
        </div>
      );
    }
    const row = () => (document.querySelector('.rop-pro-rebase-notice') ? height.strip : 0);
    const install = (scroller: HTMLElement) => {
      Object.defineProperty(scroller, 'clientHeight', { configurable: true, get: () => 400 - row() });
      Object.defineProperty(scroller, 'scrollHeight', { configurable: true, get: () => 620 });
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this.matches('[data-page]')) return rect(row(), 400 - row());
        if (this === scroller) return rect(row(), 400 - row());
        return rect(0, 0);
      });
    };
    return { height, Page, install };
  }

  it('outside the container: a scroll position the browser clamped in the relayout (no scroll event yet) is not counted twice', () => {
    const { height, Page, install } = outsideFixture();
    const view = render(<Page conflicts={[DUE]} />);
    const scroller = document.querySelector<HTMLElement>('[data-scroller]')!;
    install(scroller);
    try {
      // At the bottom of the content (scrollTop 300): recorded there.
      scroller.scrollTop = 300;
      window.dispatchEvent(new Event('resize'));
      // The strip shrinks by 30: the container grows by 30 at its top, and the browser, at the end of the content,
      // already pulled its scroll position up by those 30px in the relayout (no scroll event dispatched yet).
      height.strip = 50;
      scroller.scrollTop = 270;
      view.rerender(<Page conflicts={[NOTES]} />);
      // 300 - 30, not 270 - 30: the content in view does not move.
      expect(scroller.scrollTop).toBe(270);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('inside (default) placement, near the end, partial clamp: the field after the notice does not move', () => {
    // The notice inside the container, the content near its end: scrollTop 110 of a maximum of 115. The strip
    // shrinks from 80 to 50px, the content by 30px: the new maximum is 85 and the browser clamps the position to it
    // in the relayout. The follower's own move already includes that clamp: the record must not count it again.
    const height = { strip: 80 };
    function Inside({ conflicts }: { conflicts: RebaseConflict[] }) {
      return (
        <div data-scroller="" style={{ overflowY: 'auto', height: 200 }}>
          <button type="button">Above</button>
          <RebaseNotice {...props({ conflicts })} />
          <input aria-label="Due date" />
        </div>
      );
    }
    const view = render(<Inside conflicts={[DUE, NOTES]} />);
    const scroller = document.querySelector<HTMLElement>('[data-scroller]')!;
    const strip = () => (document.querySelector('.rop-pro-rebase-notice') ? height.strip : 0);
    const max = () => 235 + strip() - 200;
    let position = 0;
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, get: () => 200 });
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, get: () => 235 + strip() });
    // What a browser does: the position stays within [0, max], also when the content gets shorter under it.
    Object.defineProperty(scroller, 'scrollTop', {
      configurable: true,
      get: () => Math.min(Math.max(position, 0), max()),
      set: (value: number) => void (position = Math.min(Math.max(value, 0), max())),
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this === scroller) return rect(0, 200);
      if (this.matches('[aria-label="Due date"]')) return rect(100 + strip() - scroller.scrollTop, 20);
      return rect(0, 0);
    });
    try {
      scroller.scrollTop = 110;
      window.dispatchEvent(new Event('resize'));
      const field = screen.getByRole('textbox', { name: 'Due date' });
      expect(field.getBoundingClientRect().top).toBe(70);
      height.strip = 50;
      view.rerender(<Inside conflicts={[DUE]} />);
      expect(scroller.scrollTop).toBe(80);
      expect(field.getBoundingClientRect().top).toBe(70);
    } finally {
      vi.restoreAllMocks();
    }
  });

  /** A notice whose "Keep mine" closes the conflict, shrinks the strip by 30px and then runs `also` in the same task. */
  function KeepMineHarness({ Page, height, also }: { Page: ReturnType<typeof outsideFixture>['Page']; height: { strip: number }; also: () => void }) {
    const [conflicts, setConflicts] = useState([DUE, NOTES]);
    return (
      <Page
        conflicts={conflicts}
        onKeepMine={(path) => {
          height.strip = 50;
          setConflicts((list) => list.filter((c) => c.path !== path));
          also();
        }}
      />
    );
  }

  it('a callback that scrolls the container in the same task (no scroll event yet): that scroll is kept, only the notice is compensated', async () => {
    const { height, Page, install } = outsideFixture();
    let scroller: HTMLElement | null = null;
    render(<KeepMineHarness Page={Page} height={height} also={() => void (scroller!.scrollTop += 120)} />);
    scroller = document.querySelector<HTMLElement>('[data-scroller]')!;
    install(scroller);
    try {
      scroller.scrollTop = 100;
      window.dispatchEvent(new Event('resize'));
      await userEvent.click(screen.getByRole('button', { name: 'Keep mine for Due date' }));
      // 100 + 120 (the callback's scroll) - 30 (the notice got shorter), not 100 - 30.
      expect(scroller.scrollTop).toBe(190);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('a callback that moves the focus to a control higher up (the browser scrolls to it), from the end of the content: the focus is not scrolled away again', async () => {
    const { height, Page, install } = outsideFixture();
    let scroller: HTMLElement | null = null;
    const moveFocus = () => {
      screen.getByRole('button', { name: 'Top action' }).focus();
      // What the browser does when the focus goes to a control out of view: it scrolls the container to it.
      scroller!.scrollTop = 40;
    };
    render(<KeepMineHarness Page={Page} height={height} also={moveFocus} />);
    scroller = document.querySelector<HTMLElement>('[data-scroller]')!;
    install(scroller);
    try {
      scroller.scrollTop = 300;
      window.dispatchEvent(new Event('resize'));
      await userEvent.click(screen.getByRole('button', { name: 'Keep mine for Due date' }));
      expect(screen.getByRole('button', { name: 'Top action' })).toHaveFocus();
      // 40 - 30 from where the browser put it, not 300 - 30 (back at the end, the focused control out of view).
      expect(scroller.scrollTop).toBe(10);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('a consumer that caps the notice row (no render of the notice): recorded again, the next render does not scroll by that move', () => {
    const callbacks: ResizeObserverCallback[] = [];
    const observed: Element[] = [];
    class FakeResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        callbacks.push(callback);
      }
      observe(target: Element) {
        observed.push(target);
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    function Page({ conflicts }: { conflicts: RebaseConflict[] }) {
      const ref = useRef<HTMLDivElement>(null);
      return (
        <div>
          <div data-notice-row="">
            <RebaseNotice {...props({ conflicts, scrollContainerRef: ref })} />
          </div>
          <div data-page="">
            <div data-scroller="" ref={ref} style={{ overflowY: 'auto', height: 200 }}>
              <input aria-label="Due date" />
            </div>
          </div>
        </div>
      );
    }
    // The height of the notice row: the strip's, unless the consumer caps it.
    const layout = { cap: Infinity };
    const row = () => (document.querySelector('.rop-pro-rebase-notice') ? Math.min(80, layout.cap) : 0);
    try {
      const view = render(<Page conflicts={[]} />);
      const scroller = document.querySelector<HTMLElement>('[data-scroller]')!;
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this.matches('[data-page]')) return rect(row(), 400);
        if (this === scroller) return rect(row(), 200);
        if (this.matches('[aria-label="Due date"]')) return rect(row() + 150 - scroller.scrollTop, 20);
        return rect(0, 0);
      });
      window.dispatchEvent(new Event('resize'));
      expect(observed).toContain(document.querySelector('[data-notice-row]'));
      view.rerender(<Page conflicts={[DUE]} />);
      expect(scroller.scrollTop).toBe(80);
      // The keyboard opens: the consumer caps the row at 50px, the page moves up by 30px (no render of the notice).
      layout.cap = 50;
      act(() => {
        for (const callback of callbacks) callback([], {} as ResizeObserver);
      });
      // A later render of the notice (a second conflict arrives with the same strip height) scrolls by nothing.
      view.rerender(<Page conflicts={[DUE, NOTES]} />);
      expect(scroller.scrollTop).toBe(80);
      view.unmount();
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });
});

describe('<RebaseNotice />: server rendering', () => {
  it('hydrates the server HTML (explicit locale and time zone) without a mismatch', async () => {
    const tree = <RebaseNotice {...props({ applied: [entry('status', 'Status')], conflicts: [DUE] })} />;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const recoverable = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    try {
      container.innerHTML = renderToString(tree);
      expect(container.textContent).toContain('Mar 12, 2026');
      let root: ReturnType<typeof hydrateRoot> | undefined;
      await act(async () => {
        root = hydrateRoot(container, tree, { onRecoverableError: recoverable });
      });
      expect(recoverable).not.toHaveBeenCalled();
      expect(errors).not.toHaveBeenCalled();
      act(() => root!.unmount());
    } finally {
      container.remove();
      errors.mockRestore();
    }
  });
});
