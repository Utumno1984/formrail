import { useRef } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSelectionBar } from './use-selection-bar';

// The row kept in view when the bar comes or grows. jsdom lays nothing out: the boxes are given here. The scroll area ends
// at 500, row N ends 10 x N below it, the bar is out of the way: what `scrollTop` becomes says which row was revealed.
const AREA_BOTTOM = 500;
const box = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON: () => ({}) });

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.id === 'area') return box(0, AREA_BOTTOM);
    const n = Number(this.getAttribute('data-n'));
    return n ? box(AREA_BOTTOM + 10 * n - 100, AREA_BOTTOM + 10 * n) : box(900, 1000);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

interface HostProps {
  ids: readonly number[];
  grown?: boolean;
}

function Host({ ids, grown }: HostProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const shown = ids.length > 0;
  const { bar } = useSelectionBar({ shown, rootRef, tableId: 'area', grown, selectedIds: new Set(ids.map(String)) });
  return (
    <div ref={rootRef}>
      <button type="button">Other</button>
      {shown ? <div {...bar} /> : null}
      <div id="area">
        <table>
          <tbody>
            {[1, 2, 3, 4, 5].map((n) => (
              <tr key={n} data-n={n} data-selected={ids.includes(n) ? '' : undefined}>
                <td>
                  <input type="checkbox" aria-label={`Row ${n}`} checked={ids.includes(n)} onChange={() => {}} />
                </td>
                <td>
                  <input type="checkbox" aria-label={`Own ${n}`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const check = (name: string) => screen.getByRole('checkbox', { name });
/** A click that does not move the focus, as in Safari. */
const click = (el: HTMLElement, shiftKey = false) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey })));
const scrolled = () => document.getElementById('area')!.scrollTop;

describe('useSelectionBar: the row just selected stays in view', () => {
  function start(props: HostProps) {
    const { rerender, unmount } = render(<Host {...props} />);
    return { update: (next: HostProps) => rerender(<Host {...next} />), unmount };
  }

  it('the bar grows after a click that gives no focus: the row clicked', () => {
    const { update } = start({ ids: [1] });
    click(check('Row 2'));
    update({ ids: [1, 2], grown: true });
    expect(document.body).toHaveFocus();
    expect(scrolled()).toBe(20);
  });

  it('the row clicked, not the one that has the focus', () => {
    const { update } = start({ ids: [1] });
    act(() => check('Row 1').focus());
    click(check('Row 3'));
    update({ ids: [1, 3], grown: true });
    expect(scrolled()).toBe(30);
  });

  it('with Shift the click selects a range: the row clicked', () => {
    const { update } = start({ ids: [1] });
    click(check('Row 4'), true);
    update({ ids: [1, 2, 3, 4], grown: true });
    expect(scrolled()).toBe(40);
  });

  it('stored later by the parent, which renders in between: the row clicked', () => {
    const { update } = start({ ids: [1] });
    click(check('Row 2'));
    update({ ids: [1] });
    expect(scrolled()).toBe(0);
    update({ ids: [1, 2], grown: true });
    expect(scrolled()).toBe(20);
  });

  it('a change from outside never scrolls to a row clicked before it', () => {
    const { update } = start({ ids: [1] });
    click(check('Row 2'));
    update({ ids: [1, 2] });
    // As many ids as the click asked for, its row among them.
    update({ ids: [2, 3], grown: true });
    expect(scrolled()).toBe(0);
  });

  it('nor to a row whose click was refused', () => {
    const { update } = start({ ids: [1] });
    click(check('Row 2'));
    update({ ids: [1, 2, 3], grown: true });
    expect(scrolled()).toBe(0);
  });

  it('nor to a row that was cleared', () => {
    const { update } = start({ ids: [1, 2] });
    click(check('Row 2'));
    update({ ids: [1, 3, 4], grown: true });
    expect(scrolled()).toBe(0);
  });

  it.each(['Other', 'Own 2'])('another click (%s) ends the one on the row', (name) => {
    const { update } = start({ ids: [1] });
    click(check('Row 2'));
    click(name === 'Other' ? screen.getByRole('button', { name }) : check(name));
    update({ ids: [1, 2], grown: true });
    expect(scrolled()).toBe(0);
  });

  it('a bar already grown, or that gets smaller, scrolls nothing; the next time it grows it does', () => {
    const { update } = start({ ids: [1], grown: true });
    click(check('Row 2'));
    update({ ids: [1, 2], grown: true });
    expect(scrolled()).toBe(0);
    click(check('Row 3'));
    update({ ids: [1, 2, 3] });
    expect(scrolled()).toBe(0);
    click(check('Row 4'));
    update({ ids: [1, 2, 3, 4], grown: true });
    expect(scrolled()).toBe(40);
  });

  it('a selection that changes with neither scrolls nothing', () => {
    const { update } = start({ ids: [1] });
    click(check('Row 2'));
    update({ ids: [1, 2] });
    expect(scrolled()).toBe(0);
  });

  it('without a click on a row: the row with the focus, else the only one selected, when the bar comes', () => {
    const { update } = start({ ids: [] });
    update({ ids: [3] });
    expect(scrolled()).toBe(30);
    cleanup();
    const second = start({ ids: [] });
    act(() => check('Row 2').focus());
    second.update({ ids: [2, 3] });
    expect(scrolled()).toBe(20);
    cleanup();
    const third = start({ ids: [] });
    third.update({ ids: [2, 3] });
    expect(scrolled()).toBe(0);
  });

  it('the listener goes with the report', () => {
    const removed = vi.spyOn(HTMLElement.prototype, 'removeEventListener');
    const { unmount } = start({ ids: [1] });
    unmount();
    expect(removed.mock.calls.filter(([type, , capture]) => type === 'click' && capture === true)).toHaveLength(1);
  });
});
