import { createRef, useState } from 'react';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Pagination } from './Pagination';

afterEach(() => vi.restoreAllMocks());

const buttons = () => within(screen.getByRole('navigation')).getAllByRole('button');
const names = () => buttons().map((b) => b.getAttribute('aria-label'));

describe('Pagination structure', () => {
  it('without the internal narrow form, the slots are the range of `siblingCount` and nothing else', () => {
    const { container } = render(<Pagination page={4} pageCount={40} />);
    const slots = Array.from(container.querySelectorAll('li'));
    expect(slots.map((li) => li.textContent)).toEqual(['', '1', '2', '3', '4', '5', '…', '40', '']);
    expect(slots.every((li) => li.className === 'list-none')).toBe(true);
  });

  it('is a named nav with a list of buttons, the current page has aria-current', () => {
    render(<Pagination page={3} pageCount={10} />);
    expect(screen.getByRole('navigation', { name: 'Pagination' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Page 3' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Page 4' })).not.toHaveAttribute('aria-current');
  });

  it('labels (nav, buttons, page function) and aria-label are configurable', () => {
    const { rerender } = render(
      <Pagination
        page={2}
        pageCount={5}
        labels={{ navigation: 'Paginazione', previous: 'Precedente', next: 'Successiva', page: (n) => `Pagina ${n}` }}
      />,
    );
    expect(screen.getByRole('navigation', { name: 'Paginazione' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Precedente' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Successiva' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pagina 2' })).toHaveAttribute('aria-current', 'page');
    rerender(<Pagination page={2} pageCount={5} aria-label="Results" labels={{ navigation: 'Paginazione' }} />);
    expect(screen.getByRole('navigation', { name: 'Results' })).toBeInTheDocument();
  });

  it('ellipses are decorative: aria-hidden, not focusable, not buttons', () => {
    render(<Pagination page={60} pageCount={120} />);
    const hidden = screen.getByRole('navigation').querySelectorAll('li[aria-hidden="true"]');
    expect(hidden).toHaveLength(2);
    hidden.forEach((li) => expect(li.querySelector('button, a, [tabindex]')).toBeNull());
    expect(screen.getAllByRole('button')).toHaveLength(2 + 5);
  });

  it('the buttons are tab stops in order and the tab sequence is the same for every page', () => {
    render(<Pagination page={60} pageCount={120} />);
    expect(names()).toEqual(['Previous page', 'Page 1', 'Page 59', 'Page 60', 'Page 61', 'Page 120', 'Next page']);
  });
});

describe('Pagination edges', () => {
  it('first page: Previous disabled; last page: Next disabled', () => {
    const { rerender } = render(<Pagination page={1} pageCount={5} />);
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeEnabled();
    rerender(<Pagination page={5} pageCount={5} />);
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
  });

  it.each([0, 1, -3, Number.NaN, 0.4, Infinity])('pageCount %s renders a single current page "1" with both arrows disabled', (pageCount) => {
    render(<Pagination page={1} pageCount={pageCount} />);
    expect(names()).toEqual(['Previous page', 'Page 1', 'Next page']);
    expect(screen.getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
  });

  it('disabled disables every button and keeps the same markup shape', () => {
    const { rerender } = render(<Pagination page={60} pageCount={120} />);
    const before = names();
    rerender(<Pagination page={60} pageCount={120} disabled />);
    expect(names()).toEqual(before);
    buttons().forEach((b) => expect(b).toBeDisabled());
  });

  it('page above pageCount shows the last page, logs an error, and never calls onPageChange', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onPageChange = vi.fn();
    render(<Pagination page={9} pageCount={4} onPageChange={onPageChange} />);
    expect(screen.getByRole('button', { name: 'Page 4' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0]![0])).toContain('outside 1..4');
    expect(onPageChange).not.toHaveBeenCalled();
  });

  it.each([0, -2, Number.NaN, 1.7])('invalid page %s is treated as the first page without crashing', (page) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<Pagination page={page} pageCount={10} />);
    expect(screen.getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
  });

  it('a valid page does not log', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<Pagination page={3} pageCount={10} />);
    expect(error).not.toHaveBeenCalled();
  });
});

describe('Pagination controlled, no echo', () => {
  it('calls onPageChange on a click with the requested page, never for the current page', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    render(<Pagination page={5} pageCount={10} onPageChange={onPageChange} />);
    await user.click(screen.getByRole('button', { name: 'Page 6' }));
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    await user.click(screen.getByRole('button', { name: 'Page 5' }));
    expect(onPageChange.mock.calls).toEqual([[6], [6], [4]]);
  });

  it('changing page or pageCount from outside never calls onPageChange', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onPageChange = vi.fn();
    const { rerender } = render(<Pagination page={5} pageCount={10} onPageChange={onPageChange} />);
    rerender(<Pagination page={6} pageCount={10} onPageChange={onPageChange} />);
    rerender(<Pagination page={6} pageCount={3} onPageChange={onPageChange} />);
    rerender(<Pagination page={6} pageCount={0} onPageChange={onPageChange} />);
    rerender(<Pagination page={2} pageCount={50} onPageChange={onPageChange} />);
    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('a rapid double click on Next gives values consistent with the controlled page, never past the end', async () => {
    const user = userEvent.setup();
    const calls: number[] = [];
    function Host() {
      const [page, setPage] = useState(8);
      return (
        <Pagination
          page={page}
          pageCount={9}
          onPageChange={(n) => {
            calls.push(n);
            setPage(n);
          }}
        />
      );
    }
    render(<Host />);
    await user.dblClick(screen.getByRole('button', { name: 'Next page' }));
    expect(calls).toEqual([9]);
    expect(screen.getByRole('button', { name: 'Page 9' })).toHaveAttribute('aria-current', 'page');
  });

  it('a parent that does not update keeps asking for the same next page (no stale arithmetic)', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    render(<Pagination page={3} pageCount={10} onPageChange={onPageChange} />);
    await user.dblClick(screen.getByRole('button', { name: 'Next page' }));
    expect(onPageChange.mock.calls).toEqual([[4], [4]]);
  });
});

describe('Pagination focus', () => {
  function Host({ initial, pageCount = 10 }: { initial: number; pageCount?: number }) {
    const [page, setPage] = useState(initial);
    return <Pagination page={page} pageCount={pageCount} onPageChange={setPage} />;
  }

  it('Next disabled by the last page: the focus goes to the current page, not body', async () => {
    const user = userEvent.setup();
    render(<Host initial={9} />);
    screen.getByRole('button', { name: 'Next page' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Page 10' })).toHaveFocus();
  });

  it('Previous disabled at page 1: the focus goes to the current page', async () => {
    const user = userEvent.setup();
    render(<Host initial={2} />);
    screen.getByRole('button', { name: 'Previous page' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Page 1' })).toHaveFocus();
  });

  it('keyboard Enter repeated on Next up to the last page never leaves the focus on body', async () => {
    const user = userEvent.setup();
    render(<Host initial={1} pageCount={30} />);
    screen.getByRole('button', { name: 'Next page' }).focus();
    for (let i = 0; i < 29; i++) {
      await user.keyboard('{Enter}');
      expect(document.body).not.toHaveFocus();
    }
    expect(screen.getByRole('button', { name: 'Page 30' })).toHaveFocus();
  });

  it('a page number that moves in the list keeps the focus (keyed by number, same DOM node)', async () => {
    const user = userEvent.setup();
    render(<Host initial={1} pageCount={120} />);
    const five = screen.getByRole('button', { name: 'Page 5' }); // [1 2 3 4 5 … 120]
    await user.click(five);
    // now [1 … 4 5 6 … 120]: "5" is at another index
    const after = screen.getByRole('button', { name: 'Page 5' });
    expect(after).toBe(five);
    expect(after).toHaveFocus();
  });

  it('the focused button removed by a pageCount change: the focus goes to the current page', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender } = render(<Pagination page={2} pageCount={10} />);
    screen.getByRole('button', { name: 'Page 5' }).focus();
    rerender(<Pagination page={2} pageCount={4} />);
    expect(screen.queryByRole('button', { name: 'Page 5' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Page 2' })).toHaveFocus();
  });

  it('does not steal the focus when the user had moved it elsewhere', () => {
    const { rerender } = render(
      <>
        <Pagination page={2} pageCount={10} />
        <button>outside</button>
      </>,
    );
    screen.getByRole('button', { name: 'Page 5' }).focus();
    screen.getByRole('button', { name: 'outside' }).focus();
    rerender(
      <>
        <Pagination page={2} pageCount={4} />
        <button>outside</button>
      </>,
    );
    expect(screen.getByRole('button', { name: 'outside' })).toHaveFocus();
  });

  it('does not steal the focus after the user blurred to nothing and the page later changes', () => {
    const { rerender } = render(<Pagination page={2} pageCount={10} />);
    const eight = screen.getByRole('button', { name: 'Page 5' });
    eight.focus();
    eight.blur();
    rerender(<Pagination page={2} pageCount={4} />);
    expect(document.body).toHaveFocus();
  });
});

describe('Pagination DOM hygiene', () => {
  it('forwards the ref, merges className (consumer wins) and passes the rest to the nav', () => {
    const ref = createRef<HTMLElement>();
    render(<Pagination ref={ref} page={1} pageCount={3} className="inline-flex" data-testid="p" id="pg" />);
    const nav = screen.getByTestId('p');
    expect(ref.current).toBe(nav);
    expect(nav.tagName).toBe('NAV');
    expect(nav).toHaveAttribute('id', 'pg');
    expect(nav.classList.contains('inline-flex')).toBe(true);
    expect(nav.classList.contains('inline-block')).toBe(false);
  });

  it('does not leak non-DOM props as attributes', () => {
    render(
      <Pagination
        data-testid="p"
        page={3}
        pageCount={20}
        siblingCount={2}
        boundaryCount={2}
        disabled
        onPageChange={() => {}}
        labels={{ next: 'Avanti' }}
      />,
    );
    const html = screen.getByTestId('p').outerHTML.toLowerCase();
    for (const leak of ['pagecount', 'siblingcount', 'boundarycount', 'onpagechange', 'labels']) {
      expect(html).not.toContain(leak);
    }
    expect(screen.getByTestId('p')).not.toHaveAttribute('disabled');
  });

  it('numeric slots share a min-width based on the digits of pageCount and use tabular digits', () => {
    render(<Pagination page={1} pageCount={120} />);
    const page = screen.getByRole('button', { name: 'Page 1' });
    expect(page.style.minWidth).toContain('3ch');
    expect(page.className).toContain('tabular-nums');
    expect(screen.getByRole('button', { name: 'Next page' }).style.minWidth).toBe(page.style.minWidth);
  });

  it('an explicit undefined label behaves like an absent one (default text, never an unnamed control)', () => {
    render(
      <Pagination
        page={2}
        pageCount={5}
        labels={{ navigation: undefined, previous: undefined, next: undefined, page: undefined }}
      />,
    );
    expect(screen.getByRole('navigation', { name: 'Pagination' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Page 2' })).toBeInTheDocument();
  });

  it('a stable ref callback is attached once, not detached and re-attached on every render', () => {
    const calls: Array<HTMLElement | null> = [];
    const ref = (node: HTMLElement | null) => {
      calls.push(node);
    };
    const { rerender } = render(<Pagination ref={ref} page={1} pageCount={5} />);
    rerender(<Pagination ref={ref} page={2} pageCount={5} />);
    rerender(<Pagination ref={ref} page={3} pageCount={5} />);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toBe(screen.getByRole('navigation'));
  });
});

describe('Pagination unknown total (pageCount null)', () => {
  it('unknown total: previous / current / next', () => {
    const { rerender } = render(<Pagination page={1} pageCount={null} hasNextPage />);
    expect(names()).toEqual(['Previous page', 'Page 1', 'Next page']);
    expect(screen.getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeEnabled();
    // no last page and no ellipsis: nothing claims a total
    expect(screen.getByRole('navigation').querySelectorAll('li')).toHaveLength(3);

    rerender(<Pagination page={5} pageCount={null} hasNextPage siblingCount={3} boundaryCount={2} />);
    expect(names()).toEqual(['Previous page', 'Page 5', 'Next page']);
    expect(screen.getByRole('button', { name: 'Page 5' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeEnabled();

    rerender(<Pagination page={5} pageCount={null} hasNextPage={false} />);
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();

    // a page far beyond any number the control could have guessed: Next still follows hasNextPage
    rerender(<Pagination page={5000} pageCount={null} hasNextPage labels={{ page: (n) => `Pagina ${n}` }} />);
    expect(screen.getByRole('button', { name: 'Pagina 5000' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Next page' })).toBeEnabled();
  });

  it('unknown total: hasNextPage omitted means no next page', () => {
    render(<Pagination page={2} pageCount={null} />);
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeEnabled();
  });

  it('unknown total: Previous and Next ask for the adjacent page, the current page asks for nothing', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    render(<Pagination page={4} pageCount={null} hasNextPage onPageChange={onPageChange} />);
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    await user.click(screen.getByRole('button', { name: 'Page 4' }));
    expect(onPageChange.mock.calls).toEqual([[5], [3]]);
  });

  it('null is unknown, 0 is one page', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    // `undefined` (a missing count at runtime), NaN, 0, negative and fractional below 1: one page, hasNextPage ignored
    for (const pageCount of [0, -3, Number.NaN, 0.4, Infinity, undefined]) {
      const { unmount } = render(<Pagination page={1} pageCount={pageCount as number} hasNextPage />);
      expect(names(), String(pageCount)).toEqual(['Previous page', 'Page 1', 'Next page']);
      expect(screen.getByRole('button', { name: 'Next page' }), String(pageCount)).toBeDisabled();
      unmount();
    }
    // `null`: no upper bound, the page is shown as given and nothing is logged
    const { unmount } = render(<Pagination page={7} pageCount={null} hasNextPage />);
    expect(screen.getByRole('button', { name: 'Page 7' })).toHaveAttribute('aria-current', 'page');
    expect(error).not.toHaveBeenCalled();
    unmount();
    // a numeric count clamps the same page and says so
    render(<Pagination page={7} pageCount={0} hasNextPage />);
    expect(screen.getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('a numeric pageCount ignores hasNextPage: the markup is identical with true, false or absent', () => {
    const html = (props: { page: number; hasNextPage?: boolean }) => {
      const { container, unmount } = render(<Pagination pageCount={10} {...props} />);
      const out = container.innerHTML;
      unmount();
      return out;
    };
    for (const page of [3, 10]) {
      const absent = html({ page });
      expect(html({ page, hasNextPage: true }), `page ${page}`).toBe(absent);
      expect(html({ page, hasNextPage: false }), `page ${page}`).toBe(absent);
    }
    render(<Pagination page={10} pageCount={10} hasNextPage />);
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
  });

  it('unknown total: no echo', () => {
    const onPageChange = vi.fn();
    const { rerender } = render(<Pagination page={1} pageCount={null} hasNextPage onPageChange={onPageChange} />);
    rerender(<Pagination page={2} pageCount={null} hasNextPage onPageChange={onPageChange} />);
    rerender(<Pagination page={2} pageCount={null} hasNextPage={false} onPageChange={onPageChange} />);
    rerender(<Pagination page={9} pageCount={null} hasNextPage={false} onPageChange={onPageChange} />);
    rerender(<Pagination page={9} pageCount={null} hasNextPage onPageChange={onPageChange} />);
    // the total becomes known, then unknown again
    rerender(<Pagination page={9} pageCount={9} onPageChange={onPageChange} />);
    rerender(<Pagination page={9} pageCount={null} hasNextPage onPageChange={onPageChange} />);
    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('an invalid page with an unknown total shows page 1 and logs once', () => {
    for (const page of [0, -2, Number.NaN]) {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const onPageChange = vi.fn();
      const { unmount } = render(<Pagination page={page} pageCount={null} hasNextPage onPageChange={onPageChange} />);
      expect(screen.getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
      expect(error).toHaveBeenCalledTimes(1);
      expect(String(error.mock.calls[0]![0])).toContain('unknown total');
      expect(onPageChange).not.toHaveBeenCalled();
      unmount();
      vi.restoreAllMocks();
    }
  });

  it('every slot reserves three digits from page 1 to 999, then the digits of the page', () => {
    const minWidth = (page: number) => {
      const { unmount } = render(<Pagination page={page} pageCount={null} hasNextPage />);
      const widths = buttons().map((b) => b.style.minWidth);
      unmount();
      expect(new Set(widths).size).toBe(1);
      return widths[0];
    };
    const three = minWidth(1);
    expect(three).toContain('3ch');
    for (const page of [9, 10, 99, 100, 999]) expect(minWidth(page), `page ${page}`).toBe(three);
    expect(minWidth(1000)).toContain('4ch');
  });

  it('the current page is one DOM node while paging, and hasNextPage does not leak to the DOM', async () => {
    const user = userEvent.setup();
    function Host() {
      const [page, setPage] = useState(1);
      return <Pagination data-testid="p" page={page} pageCount={null} hasNextPage onPageChange={setPage} />;
    }
    render(<Host />);
    const current = screen.getByRole('button', { name: 'Page 1' });
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByRole('button', { name: 'Page 2' })).toBe(current);
    expect(screen.getByTestId('p').outerHTML.toLowerCase()).not.toContain('hasnextpage');
  });
});

describe('Pagination unknown total focus', () => {
  // A cursor server with `last` pages: it says whether a next page exists for the page it returns.
  function Host({ last, initial = 1 }: { last: number; initial?: number }) {
    const [page, setPage] = useState(initial);
    return <Pagination page={page} pageCount={null} hasNextPage={page < last} onPageChange={setPage} />;
  }

  it('Enter on Next up to the end: the focus goes to the current page, never body', async () => {
    const user = userEvent.setup();
    render(<Host last={4} />);
    screen.getByRole('button', { name: 'Next page' }).focus();
    for (let i = 0; i < 3; i++) {
      await user.keyboard('{Enter}');
      expect(document.body).not.toHaveFocus();
    }
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Page 4' })).toHaveFocus();
  });

  it('hasNextPage turning false in a later render (the response after the click) still moves the focus', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    const { rerender } = render(<Pagination page={3} pageCount={null} hasNextPage onPageChange={onPageChange} />);
    screen.getByRole('button', { name: 'Next page' }).focus();
    await user.keyboard('{Enter}');
    expect(onPageChange).toHaveBeenCalledWith(4);
    // the parent shows page 4 at once, the server has not answered yet: Next stays enabled and focused
    rerender(<Pagination page={4} pageCount={null} hasNextPage onPageChange={onPageChange} />);
    expect(screen.getByRole('button', { name: 'Next page' })).toHaveFocus();
    // the answer: no page after 4
    rerender(<Pagination page={4} pageCount={null} hasNextPage={false} onPageChange={onPageChange} />);
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Page 4' })).toHaveFocus();
  });

  it('disabled wins over hasNextPage: every button is disabled', () => {
    render(<Pagination page={3} pageCount={null} hasNextPage disabled />);
    expect(buttons()).toHaveLength(3);
    for (const button of buttons()) expect(button, button.getAttribute('aria-label')!).toBeDisabled();
  });

  it('Next focused, disabled while loading, then the last page answer: the focus is on the current page', () => {
    const { rerender } = render(<Pagination page={3} pageCount={null} hasNextPage />);
    const next = screen.getByRole('button', { name: 'Next page' });
    next.focus();
    // the next page loads: the whole control is disabled although a next page was announced
    rerender(<Pagination page={4} pageCount={null} hasNextPage disabled />);
    expect(next).toBeDisabled();
    // A browser moves the focus off a button that gets disabled ("focus fixup"); jsdom does not, and ignores
    // blur() on a disabled element, so the attribute is lifted for the call. React is not told.
    next.removeAttribute('disabled');
    next.blur();
    next.setAttribute('disabled', '');
    expect(document.body).toHaveFocus();
    // the answer: no page after 4
    rerender(<Pagination page={4} pageCount={null} hasNextPage={false} />);
    expect(document.body).not.toHaveFocus();
    expect(screen.getByRole('button', { name: 'Page 4' })).toHaveFocus();
  });
});

// The List Report's row chooses the narrow form with a container query: a slot of the wide form only becomes
// `display: none` with no render, and the browser's focus fixup moves the focus to body with a blur that has no
// related target. jsdom lays nothing out (`getClientRects()` is always empty), so a displayed element is declared
// by giving it a client rect, and the fixup is `blur()` (a focusout with no related target, the focus on body).
describe('Pagination narrow form: a focused slot hidden by the host CSS', () => {
  const NARROW = { siblingCount: 0, wideOnlyClassName: 'wide-only', narrowOnlyClassName: 'narrow-only' };
  function Narrow(props: { page: number; disabled?: boolean }) {
    const internal = { narrowForm: NARROW } as object;
    return <Pagination page={props.page} pageCount={40} disabled={props.disabled} {...internal} />;
  }
  const page = (n: number) => screen.getByRole('button', { name: `Page ${n}` });
  const displayed = (el: HTMLElement) => vi.spyOn(el, 'getClientRects').mockReturnValue([new DOMRect(0, 0, 32, 32)] as unknown as DOMRectList);
  function frames() {
    const queue = new Map<number, FrameRequestCallback>();
    let id = 0;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      queue.set(++id, cb);
      return id;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((handle) => {
      queue.delete(handle);
    });
    return {
      get pending() {
        return queue.size;
      },
      flush() {
        const callbacks = [...queue.values()];
        queue.clear();
        act(() => callbacks.forEach((cb) => cb(0)));
      },
    };
  }

  it('the focused slot hidden (blur to body, not displayed any more): the next frame puts the focus on the current page, without scrolling', () => {
    const frame = frames();
    render(<Narrow page={1} />); // wide [1 2 3 4 5 … 40], narrow [1 2 3 … 40]
    const current = page(1);
    displayed(current);
    const focus = vi.spyOn(current, 'focus');
    page(4).focus();
    page(4).blur();
    expect(document.body).toHaveFocus(); // the fixup itself; the restore waits for the next frame
    frame.flush();
    expect(current).toHaveFocus();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('a blur to nothing with the slot still displayed (a click outside) leaves the focus where the user put it', () => {
    const frame = frames();
    render(<Narrow page={1} />);
    displayed(page(1));
    displayed(page(4));
    page(4).focus();
    page(4).blur();
    frame.flush();
    expect(document.body).toHaveFocus();
  });

  it('the focus moved to another element (a related target) that then goes away: not pulled back into the control', () => {
    const frame = frames();
    const { rerender } = render(
      <>
        <Narrow page={1} />
        <button>outside</button>
      </>,
    );
    displayed(page(1));
    page(4).focus();
    screen.getByRole('button', { name: 'outside' }).focus(); // Page 4 is not displayed either: only the related target tells
    rerender(<Narrow page={1} />); // the outside button is removed, the focus is on body
    expect(document.body).toHaveFocus();
    frame.flush();
    expect(document.body).toHaveFocus();
  });

  it('the user focused something else before the next frame: the focus stays there', () => {
    const frame = frames();
    render(
      <>
        <Narrow page={1} />
        <button>outside</button>
      </>,
    );
    displayed(page(1));
    page(4).focus();
    page(4).blur();
    screen.getByRole('button', { name: 'outside' }).focus();
    frame.flush();
    expect(screen.getByRole('button', { name: 'outside' })).toHaveFocus();
  });

  it('without the internal narrow form (the standalone control hides nothing): no restore', () => {
    const frame = frames();
    render(<Pagination page={1} pageCount={40} />);
    displayed(page(1));
    page(4).focus();
    page(4).blur();
    frame.flush();
    expect(document.body).toHaveFocus();
  });

  it('a page change rendered before the next frame removes the hidden slot: the focus is on the new current page at once', () => {
    frames();
    const { rerender } = render(<Narrow page={1} />);
    page(4).focus();
    page(4).blur();
    rerender(<Narrow page={10} />); // [1 … 9 10 11 … 40]: Page 4 is gone
    expect(screen.queryByRole('button', { name: 'Page 4' })).toBeNull();
    expect(page(10)).toHaveFocus();
  });

  it('the whole row hidden (the current page not displayed either): nothing to restore, and no later render pulls the focus back', () => {
    const frame = frames();
    const { rerender } = render(<Narrow page={1} />);
    page(4).focus();
    page(4).blur();
    frame.flush();
    expect(document.body).toHaveFocus();
    rerender(<Narrow page={10} />); // Page 4 removed long after the user's focus was lost
    expect(document.body).toHaveFocus();
  });

  it('unmounted before the next frame: the frame is cancelled', () => {
    const frame = frames();
    const { unmount } = render(<Narrow page={1} />);
    page(4).focus();
    page(4).blur();
    expect(frame.pending).toBe(1);
    unmount();
    expect(frame.pending).toBe(0);
  });

  it('two slots hidden one after the other before a frame: one frame, one restore', () => {
    const frame = frames();
    render(<Narrow page={1} />);
    displayed(page(1));
    page(4).focus();
    page(4).blur();
    page(5).focus();
    page(5).blur();
    expect(frame.pending).toBe(1);
    frame.flush();
    expect(page(1)).toHaveFocus();
  });

  it('after the restore the current page is the focused slot: removed by a later page change, the focus follows to the new one', () => {
    const frame = frames();
    const { rerender } = render(<Narrow page={5} />); // wide [1 … 4 5 6 … 40], narrow [1 … 5 … 40]
    displayed(page(5));
    page(4).focus();
    page(4).blur();
    frame.flush();
    expect(page(5)).toHaveFocus();
    rerender(<Narrow page={10} />); // [1 … 9 10 11 … 40]: Page 5 is gone
    expect(page(10)).toHaveFocus();
  });

  it('the onBlur of the consumer is still called', () => {
    frames();
    const onBlur = vi.fn();
    const internal = { narrowForm: NARROW } as object;
    render(<Pagination page={1} pageCount={40} onBlur={onBlur} {...internal} />);
    page(4).focus();
    page(4).blur();
    expect(onBlur).toHaveBeenCalledTimes(1);
  });
});
