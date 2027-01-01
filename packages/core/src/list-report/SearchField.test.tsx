import { createRef, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SearchField, type SearchFieldProps } from './SearchField';
import type { ListReportColumn, UseListReportOptions } from './types';
import { useListReport } from './use-list-report';
import { OwnSearchSource } from './SearchFieldOwnSource.example';

// The example imports the package by name: the sources, not the built `dist`.
vi.mock('@formrail/core', async () => ({ SearchField: (await import('./SearchField')).SearchField }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

interface Row {
  id: string;
  name: string;
}

const ROWS: Row[] = [
  { id: 'a', name: 'Rossi Mario' },
  { id: 'b', name: 'Bianchi Anna' },
  { id: 'c', name: 'Rossi Luca' },
  { id: 'd', name: 'Verdi' },
];
const COLUMNS: ListReportColumn<Row>[] = [{ id: 'name', header: 'Name', accessor: (r) => r.name }];

type Extra = Partial<UseListReportOptions<Row>>;
type FieldProps = Partial<Omit<SearchFieldProps, 'table'>>;

function Harness({ options, field, listName = 'rows' }: { options?: Extra; field?: FieldProps; listName?: string }) {
  const table = useListReport<Row>({ rows: ROWS, columns: COLUMNS, getRowId: (r) => r.id, ...options });
  return (
    <>
      <SearchField table={table} {...field} />
      <ul aria-label={listName}>
        {table.rows.map((r) => (
          <li key={r.id}>{r.name}</li>
        ))}
      </ul>
    </>
  );
}

const listed = (name = 'rows') => within(screen.getByRole('list', { name })).queryAllByRole('listitem').map((li) => li.textContent);

describe('SearchField', () => {
  it('is a search box named "Search", with the label as placeholder and no clear button', () => {
    render(<Harness />);
    const box = screen.getByRole('searchbox', { name: 'Search' });
    expect(box).toHaveAttribute('type', 'search');
    expect(box).toHaveAttribute('enterkeyhint', 'search');
    expect(box).toHaveAttribute('placeholder', 'Search');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('search')).toBeNull();
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('label, placeholder and clearLabel name the parts; the placeholder follows the label', async () => {
    const { unmount } = render(<Harness field={{ label: 'Find' }} />);
    expect(screen.getByRole('searchbox', { name: 'Find' })).toHaveAttribute('placeholder', 'Find');
    unmount();
    render(<Harness field={{ label: 'Find', placeholder: 'Type a name', clearLabel: 'Reset' }} />);
    const box = screen.getByRole('searchbox', { name: 'Find' });
    expect(box).toHaveAttribute('placeholder', 'Type a name');
    await userEvent.type(box, 'x');
    expect(screen.getByRole('button', { name: 'Reset' })).toBeInTheDocument();
  });

  it('typing edits the draft and the rows change only after the delay', () => {
    vi.useFakeTimers();
    const onSearchQueryChange = vi.fn();
    render(<Harness options={{ onSearchQueryChange, searchCommitDelay: 500 }} />);
    const input = screen.getByRole('searchbox');
    fireEvent.change(input, { target: { value: 'ross' } });
    expect(input).toHaveValue('ross');
    expect(listed()).toHaveLength(4);
    act(() => void vi.advanceTimersByTime(499));
    expect(listed()).toHaveLength(4);
    act(() => void vi.advanceTimersByTime(1));
    expect(listed()).toEqual(['Rossi Mario', 'Rossi Luca']);
    expect(onSearchQueryChange).toHaveBeenCalledOnce();
  });

  it('Enter commits at once, a double Enter reports once, and an enclosing form is not submitted', async () => {
    const onSubmit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    const onSearchQueryChange = vi.fn();
    render(
      <form onSubmit={onSubmit}>
        <Harness options={{ onSearchQueryChange, searchCommitDelay: null }} />
      </form>,
    );
    await userEvent.type(screen.getByRole('searchbox'), 'rossi');
    expect(listed()).toHaveLength(4);
    await userEvent.keyboard('{Enter}{Enter}');
    expect(listed()).toEqual(['Rossi Mario', 'Rossi Luca']);
    expect(onSearchQueryChange).toHaveBeenCalledExactlyOnceWith('rossi');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('Enter during an IME composition does not commit', () => {
    const onSearchQueryChange = vi.fn();
    render(<Harness options={{ onSearchQueryChange, searchCommitDelay: null }} />);
    const input = screen.getByRole('searchbox');
    fireEvent.change(input, { target: { value: 'ろ' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    expect(onSearchQueryChange).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSearchQueryChange).toHaveBeenCalledOnce();
  });

  it('shows defaultSearchQuery at mount without notifying', () => {
    const onSearchQueryChange = vi.fn();
    render(<Harness options={{ defaultSearchQuery: 'verdi', onSearchQueryChange }} />);
    expect(screen.getByRole('searchbox')).toHaveValue('verdi');
    expect(listed()).toEqual(['Verdi']);
    expect(onSearchQueryChange).not.toHaveBeenCalled();
  });

  it('pasted text with line breaks becomes spaces', () => {
    render(<Harness options={{ searchCommitDelay: null }} />);
    const input = screen.getByRole('searchbox') as HTMLInputElement;
    input.focus();
    fireEvent.paste(input, { clipboardData: { getData: () => 'rossi\r\nmario' } });
    expect(input).toHaveValue('rossi mario');
  });

  it('the clear button empties draft and query at once and refocuses the input', async () => {
    const onSearchQueryChange = vi.fn();
    render(<Harness options={{ defaultSearchQuery: 'verdi', onSearchQueryChange }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.getByRole('searchbox')).toHaveFocus();
    expect(listed()).toHaveLength(4);
    expect(onSearchQueryChange).toHaveBeenCalledExactlyOnceWith('');
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
  });

  it('Escape with a draft clears it and is consumed; with an empty draft it goes on', async () => {
    const outside = vi.fn();
    document.addEventListener('keydown', outside);
    const onSearchQueryChange = vi.fn();
    render(<Harness options={{ defaultSearchQuery: 'verdi', onSearchQueryChange }} />);
    screen.getByRole('searchbox').focus();
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(listed()).toHaveLength(4);
    expect(outside).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    document.removeEventListener('keydown', outside);
    expect(outside).toHaveBeenCalledOnce();
    expect(onSearchQueryChange).toHaveBeenCalledOnce();
  });

  it('Escape during an IME composition is left to the IME', () => {
    render(<Harness options={{ defaultSearchQuery: 'verdi' }} />);
    const input = screen.getByRole('searchbox');
    input.focus();
    fireEvent.keyDown(input, { key: 'Escape', isComposing: true });
    expect(input).toHaveValue('verdi');
  });

  it('installs one window Escape listener per mounted field and removes it on unmount; each Escape acts on its own field', async () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const keydowns = (spy: typeof add) => spy.mock.calls.filter(([type]) => type === 'keydown');
    const { unmount } = render(
      <>
        <Harness options={{ defaultSearchQuery: 'verdi' }} field={{ label: 'First' }} listName="first" />
        <Harness options={{ defaultSearchQuery: 'anna' }} field={{ label: 'Second' }} listName="second" />
      </>,
    );
    expect(keydowns(add)).toHaveLength(2);
    const first = screen.getByRole('searchbox', { name: 'First' });
    const second = screen.getByRole('searchbox', { name: 'Second' });
    second.focus();
    await userEvent.keyboard('{Escape}');
    expect(second).toHaveValue('');
    expect(first).toHaveValue('verdi');
    expect(listed('first')).toEqual(['Verdi']);
    expect(listed('second')).toHaveLength(4);
    first.focus();
    await userEvent.keyboard('{Escape}');
    expect(first).toHaveValue('');
    expect(keydowns(add)).toHaveLength(2);
    unmount();
    expect(keydowns(remove).map(([, listener]) => listener)).toEqual(keydowns(add).map(([, listener]) => listener));
  });

  it('a controlled searchQuery changed from outside never takes back what is being typed', async () => {
    function Controlled() {
      const [query, setQuery] = useState('');
      const table = useListReport<Row>({
        rows: ROWS,
        columns: COLUMNS,
        getRowId: (r) => r.id,
        searchQuery: query,
        onSearchQueryChange: setQuery,
        searchCommitDelay: null,
      });
      return (
        <>
          <SearchField table={table} />
          <button type="button" onClick={() => setQuery('verdi')}>
            outside
          </button>
        </>
      );
    }
    render(<Controlled />);
    const input = screen.getByRole('searchbox');
    await userEvent.type(input, 'ross');
    await userEvent.click(screen.getByRole('button', { name: 'outside' }));
    expect(input).toHaveValue('ross');
  });

  it('with manualSearch and server pagination: one call per commit, no local filtering, no echo of an outside value', () => {
    vi.useFakeTimers();
    const onSearchQueryChange = vi.fn();
    const server: Extra = { manualSearch: true, manualPagination: true, rowCount: 40, searchCommitDelay: 300, onSearchQueryChange };
    const { rerender } = render(<Harness options={{ ...server, searchQuery: '' }} />);
    const input = screen.getByRole('searchbox');
    fireEvent.change(input, { target: { value: 'zz' } });
    act(() => void vi.advanceTimersByTime(300));
    expect(onSearchQueryChange).toHaveBeenCalledExactlyOnceWith('zz');
    // The rows are the caller's: nothing is searched here.
    expect(listed()).toHaveLength(4);
    rerender(<Harness options={{ ...server, searchQuery: 'zz' }} />);
    rerender(<Harness options={{ ...server, searchQuery: 'from outside' }} />);
    act(() => void vi.advanceTimersByTime(1000));
    expect(input).toHaveValue('from outside');
    expect(listed()).toHaveLength(4);
    expect(onSearchQueryChange).toHaveBeenCalledOnce();
  });

  it('works with any source of the same shape', async () => {
    const setSearchDraft = vi.fn();
    const commitSearch = vi.fn();
    render(<SearchField table={{ searchDraft: 'a', setSearchDraft, commitSearch }} />);
    await userEvent.type(screen.getByRole('searchbox'), 'b{Enter}');
    expect(setSearchDraft).toHaveBeenCalledWith('ab');
    expect(commitSearch).toHaveBeenCalledOnce();
  });

  it('the copy-paste source of your own applies the empty text on the clear button and on Escape', async () => {
    render(<OwnSearchSource />);
    const input = screen.getByRole('searchbox', { name: 'Search names' });
    await userEvent.type(input, 'delta{Enter}');
    expect(listed('Names')).toEqual(['Delta Summary']);
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(input).toHaveValue('');
    expect(listed('Names')).toHaveLength(3);
    await userEvent.type(input, 'amber{Enter}');
    expect(listed('Names')).toEqual(['Amber Plan']);
    await userEvent.keyboard('{Escape}');
    expect(input).toHaveValue('');
    expect(listed('Names')).toHaveLength(3);
  });

  it('a paste with line breaks in the middle of the text, and over a selection, replaces only that range', () => {
    const onSearchQueryChange = vi.fn();
    render(<Harness options={{ searchCommitDelay: null, onSearchQueryChange }} />);
    const input = screen.getByRole('searchbox') as HTMLInputElement;
    input.focus();
    const paste = (text: string) => fireEvent.paste(input, { clipboardData: { getData: () => text } });
    fireEvent.change(input, { target: { value: 'abcd' } });
    input.setSelectionRange(2, 2);
    paste('x\ny');
    expect(input).toHaveValue('abx ycd');
    fireEvent.change(input, { target: { value: 'abcdef' } });
    input.setSelectionRange(1, 5);
    paste('x\ny');
    expect(input).toHaveValue('ax yf');
    // The pasted text reached the draft, not only the DOM: Enter applies it.
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSearchQueryChange).toHaveBeenLastCalledWith('ax yf');
  });

  it('an empty placeholder stays empty: only a missing one falls back to the label', () => {
    render(<Harness field={{ placeholder: '' }} />);
    expect(screen.getByRole('searchbox')).toHaveAttribute('placeholder', '');
  });

  it('a consumed Escape is also default-prevented; with an empty draft it is not', () => {
    render(<Harness options={{ defaultSearchQuery: 'verdi' }} />);
    const input = screen.getByRole('searchbox');
    input.focus();
    // `fireEvent` returns false when the default was prevented.
    expect(fireEvent.keyDown(input, { key: 'Escape' })).toBe(false);
    expect(fireEvent.keyDown(input, { key: 'Escape' })).toBe(true);
  });

  it('ref points to the input: an object ref and a callback ref, attached once', async () => {
    const ref = createRef<HTMLInputElement>();
    const { unmount } = render(<Harness field={{ ref } as FieldProps} />);
    expect(ref.current).toBe(screen.getByRole('searchbox'));
    unmount();
    expect(ref.current).toBeNull();
    const callback = vi.fn();
    const { rerender } = render(<Harness field={{ ref: callback } as FieldProps} />);
    rerender(<Harness field={{ ref: callback } as FieldProps} />);
    await userEvent.type(screen.getByRole('searchbox'), 'ab');
    expect(callback).toHaveBeenCalledExactlyOnceWith(screen.getByRole('searchbox'));
    const next = createRef<HTMLInputElement>();
    rerender(<Harness field={{ ref: next } as FieldProps} />);
    expect(next.current).toBe(screen.getByRole('searchbox'));
  });

  it('className is merged on the root; its own props do not reach the DOM', () => {
    const { container } = render(
      <Harness field={{ className: 'min-w-8 custom', label: 'L', placeholder: 'P', clearLabel: 'C' }} options={{ defaultSearchQuery: 'x' }} />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.classList).toContain('custom');
    expect(root.classList).toContain('min-w-8');
    expect(root.classList).not.toContain('min-w-0');
    for (const name of ['table', 'label', 'clearlabel']) {
      expect(root.outerHTML.toLowerCase()).not.toMatch(new RegExp(`<(?!label)[a-z]+[^>]*\\s${name}=`));
    }
  });

  it('renders on the server and hydrates without a mismatch', async () => {
    const app = <Harness options={{ defaultSearchQuery: 'verdi' }} />;
    const container = document.createElement('div');
    container.innerHTML = renderToString(app);
    expect(container.querySelector('input[type="search"]')).toHaveAttribute('value', 'verdi');
    document.body.appendChild(container);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const recovered = vi.fn();
    const root = await act(async () => hydrateRoot(container, app, { onRecoverableError: recovered }));
    expect(recovered).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    act(() => root.unmount());
    container.remove();
  });
});
