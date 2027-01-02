// The Combobox with its options in the sheet of a phone (#802). What needs a layout is in `e2e/combobox-sheet.spec.ts`.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Activity, StrictMode, useState, type ComponentProps, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Field } from '../field/Field';
import type * as PickerParts from '../internal/picker-parts';
import { Combobox, type ComboboxOption } from './Combobox';

const drawn: string[] = [];
vi.mock('../internal/picker-parts', async (original) => {
  const parts = await original<typeof PickerParts>();
  return {
    ...parts,
    PickerOption: (props: PickerParts.PickerOptionProps) => {
      drawn.push(props.label);
      return <parts.PickerOption {...props} />;
    },
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const CARRIERS: ComboboxOption[] = [
  { value: 'alpine', label: 'Alpine Freight' },
  { value: 'baltic', label: 'Baltic Lines' },
  { value: 'danube', label: 'Danube Shipping', disabled: true },
  { value: 'polar line', label: 'Polar Line' },
];

const field = () => screen.getByRole<HTMLInputElement>('combobox', { hidden: true });
const search = () => screen.getByRole<HTMLInputElement>('searchbox');
const sheet = () => screen.queryByRole('dialog');
const options = () => within(screen.getByRole('dialog')).queryAllByRole('option').map((option) => option.textContent);
const checked = () => within(screen.getByRole('dialog')).queryAllByRole('option', { selected: true }).map((option) => option.textContent);
const press = (el: Element, key: string, init = {}) => fireEvent.keyDown(el, { key, ...init });
const type = (text: string) => fireEvent.change(search(), { target: { value: text } });
const settle = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve))));
const open = () => {
  act(() => field().focus());
  fireEvent.click(field());
};

type Props = Partial<ComponentProps<typeof Combobox>> & { initial?: string };
function Carrier({ initial, onValueChange, ...props }: Props) {
  const [value, setValue] = useState(initial);
  return (
    <Combobox
      aria-label="Carrier"
      presentation="sheet"
      options={CARRIERS}
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onValueChange?.(next);
      }}
      {...props}
    />
  );
}

/** jsdom has no animations: Radix keeps the panel for as long as it reads the name of one. */
function withExit() {
  const real = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    const style = real(element, pseudo);
    if (!element.closest('[data-state]')) return style;
    return new Proxy(style, {
      get(target, key) {
        if (key === 'animationName') return element.getAttribute('data-state') === 'closed' ? 'out' : 'in';
        const value = Reflect.get(target, key) as unknown;
        return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
      },
    });
  });
  const leaving = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
  const end = async () => {
    for (const el of document.querySelectorAll('[data-state="closed"]')) {
      const event = new Event('animationend');
      Object.assign(event, { animationName: 'out' });
      act(() => void el.dispatchEvent(event));
    }
    await settle();
  };
  return { leaving, end };
}

describe('Combobox in the sheet', () => {
  it('typing in the search is no event of the form around the field, and does not make it dirty', () => {
    const heard: string[] = [];
    function Form() {
      const [dirty, setDirty] = useState(false);
      const hear = (event: { type: string }) => heard.push(event.type);
      return (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- it stands for a form that listens
        <form
          data-dirty={dirty}
          onChange={(event) => {
            hear(event);
            setDirty(true);
          }}
          onInput={hear}
          onBeforeInput={hear}
          onCompositionUpdate={hear}
          onCut={hear}
          onKeyDown={hear}
          onKeyUp={hear}
          onCompositionStart={hear}
          onCompositionEnd={hear}
          onPaste={hear}
        >
          <Field label="Carrier">
            <Combobox presentation="sheet" options={CARRIERS} />
          </Field>
        </form>
      );
    }
    const { container } = render(<Form />);
    fireEvent.click(field());
    fireEvent.keyDown(search(), { key: 'p' });
    fireEvent.change(search(), { target: { value: 'p' } });
    fireEvent.keyUp(search(), { key: 'p' });
    fireEvent.compositionStart(search());
    fireEvent.compositionUpdate(search());
    fireEvent.compositionEnd(search());
    fireEvent.paste(search());
    fireEvent.cut(search());
    // React makes its `onBeforeInput` from this one, where there is no `TextEvent`.
    fireEvent.keyPress(search(), { key: ' ', charCode: 32, keyCode: 32, which: 32 });
    expect(screen.getAllByRole('option')).toHaveLength(3);
    expect(container.querySelector('form')).toHaveAttribute('data-dirty', 'false');
    expect(heard).toEqual([]);
  });

  it('the search has the focus on the line after the click, in StrictMode too, at each opening', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <StrictMode>
        <Carrier />
      </StrictMode>,
    );
    for (let opening = 0; opening < 2; opening += 1) {
      field().click();
      expect(document.activeElement).toBe(search());
      expect(search()).toHaveValue('');
      type('pol');
      press(search(), 'Escape');
      expect(sheet()).toBeNull();
      await settle();
      expect(field()).toHaveFocus();
    }
  });

  it('a choice is one call and the same one none; both close, and nothing chosen is no call', () => {
    const onValueChange = vi.fn();
    render(<Carrier initial="alpine" onValueChange={onValueChange} />);
    open();
    expect(checked()).toEqual(['Alpine Freight']);
    type('al');
    press(search(), 'Escape');
    open();
    expect(options()).toHaveLength(4);
    fireEvent.click(screen.getByRole('option', { name: 'Alpine Freight' }));
    expect(sheet()).toBeNull();
    expect(onValueChange).not.toHaveBeenCalled();
    open();
    fireEvent.click(screen.getByRole('option', { name: 'Danube Shipping' }));
    expect(sheet()).not.toBeNull();
    fireEvent.click(screen.getByRole('option', { name: 'Polar Line' }));
    expect(sheet()).toBeNull();
    expect(onValueChange.mock.calls).toEqual([['polar line']]);
    expect(field()).toHaveValue('Polar Line');
  });

  it('a press on a row leaves the focus, and so the keyboard, where they are', () => {
    render(<Carrier />);
    open();
    expect(fireEvent.mouseDown(screen.getByRole('option', { name: 'Polar Line' }))).toBe(false);
  });

  it('Enter chooses nothing until an arrow says which, and a search takes that back', () => {
    const onValueChange = vi.fn();
    render(<Carrier initial="baltic" onValueChange={onValueChange} />);
    open();
    press(search(), 'Enter');
    type('l');
    press(search(), 'Enter');
    expect(sheet()).not.toBeNull();
    // From the chosen row, over the one that cannot be chosen.
    press(search(), 'ArrowDown');
    expect(document.getElementById(search().getAttribute('aria-activedescendant')!)).toHaveTextContent('Baltic Lines');
    press(search(), 'ArrowDown');
    const active = () => document.getElementById(search().getAttribute('aria-activedescendant') ?? '');
    expect(active()).toHaveTextContent('Polar Line');
    expect(active()).toHaveAttribute('data-rop-key-active');
    type('li');
    expect(active()).toBeNull();
    press(search(), 'Enter');
    expect(onValueChange).not.toHaveBeenCalled();
    // The chosen one is not among the results: from the first.
    type('fre');
    press(search(), 'ArrowDown');
    press(search(), 'Enter');
    expect(onValueChange.mock.calls).toEqual([['alpine']]);
  });

  it('Tab is for the other controls of the sheet', () => {
    render(<Carrier />);
    open();
    press(search(), 'Tab');
    expect(sheet()).not.toBeNull();
  });

  it('a filter of the application is asked as in the list next to the field: with an empty search only when nothing is chosen', () => {
    const filter = vi.fn((items: readonly ComboboxOption[], text: string) => (text === '' ? [] : items.slice(0, 2)));
    const { unmount } = render(<Carrier filter={filter} initial="polar line" />);
    open();
    expect(options()).toHaveLength(4);
    type('x');
    expect(filter).toHaveBeenLastCalledWith(CARRIERS, 'x');
    expect(options()).toHaveLength(2);
    unmount();
    render(<Carrier filter={filter} />);
    open();
    expect(options()).toHaveLength(0);
  });

  it('a key of a composition chooses nothing and closes nothing', () => {
    const onValueChange = vi.fn();
    render(<Carrier onValueChange={onValueChange} />);
    open();
    press(search(), 'ArrowDown');
    fireEvent.compositionStart(search());
    press(search(), 'Enter');
    fireEvent.compositionEnd(search());
    press(search(), 'Enter', { isComposing: true });
    press(search(), 'Enter', { keyCode: 229 });
    press(search(), 'Escape', { keyCode: 229 });
    expect(sheet()).not.toBeNull();
    expect(onValueChange).not.toHaveBeenCalled();
    press(search(), 'Enter');
    expect(onValueChange).toHaveBeenCalledTimes(1);
  });

  it('a composition begun on the field and ended by the opening does not hold the keys of the search', () => {
    const onValueChange = vi.fn();
    render(<Carrier onValueChange={onValueChange} />);
    act(() => field().focus());
    fireEvent.compositionStart(field());
    fireEvent.input(field(), { target: { value: 'p' }, data: 'p' });
    expect(search()).toHaveValue('p');
    press(search(), 'ArrowDown');
    press(search(), 'Enter');
    expect(onValueChange).toHaveBeenCalledTimes(1);
  });

  it('a character on the field opens the sheet, with AltGr too; a command, a space and Tab do not; an arrow does, and writes nothing', () => {
    render(<Carrier />);
    act(() => field().focus());
    for (const [key, init] of [['c', { ctrlKey: true }], ['c', { metaKey: true }], ['f', { altKey: true }], [' ', {}], ['Tab', {}], ['Enter', {}]] as const) {
      press(field(), key, init);
      expect(sheet(), key).toBeNull();
    }
    for (const [key, init] of [['p', {}], ['@', { ctrlKey: true, altKey: true }], ['ArrowDown', {}], ['ArrowUp', {}]] as const) {
      // The character is written where the focus is by then.
      expect(press(field(), key, init)).toBe(!key.startsWith('Arrow'));
      expect(search(), key).toHaveFocus();
      expect(search()).toHaveValue('');
      // An arrow only opens: no option is marked yet.
      expect(search()).not.toHaveAttribute('aria-activedescendant');
      press(search(), 'Escape');
    }
  });

  it('a text that no key announced goes to the search, once; a deletion and a space do nothing, and no form hears', () => {
    const onChange = vi.fn();
    render(
      <form onChange={onChange} onInput={onChange}>
        <Carrier initial="alpine" onInput={onChange} />
      </form>,
    );
    act(() => field().focus());
    press(field(), 'Unidentified', { keyCode: 229 });
    for (const data of [null, ' ']) {
      fireEvent.input(field(), { target: { value: 'Alpine Freigh' }, data });
      expect(sheet()).toBeNull();
      expect(field()).toHaveValue('Alpine Freight');
    }
    fireEvent.input(field(), { target: { value: 'Alpine Freightp' }, data: 'p' });
    expect(search()).toHaveValue('p');
    expect(search()).toHaveFocus();
    expect(field()).toHaveValue('Alpine Freight');
    type('po');
    // What the field says when a composition on it ends comes late.
    fireEvent.input(field(), { target: { value: 'Alpine Freightp' }, data: 'p' });
    expect(search()).toHaveValue('po');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('the list next to the field: its text is heard as before', () => {
    const onInput = vi.fn();
    render(
      <form onInput={onInput}>
        <Carrier presentation="popover" onInput={onInput} />
      </form>,
    );
    fireEvent.input(field(), { target: { value: 'p' } });
    expect(onInput).toHaveBeenCalledTimes(2);
  });

  it('a handler of the application that prevents the default keeps it closed: a key, a click', () => {
    const prevent = (event: { preventDefault: () => void }) => event.preventDefault();
    render(<Carrier onKeyDown={prevent} onClick={prevent} />);
    act(() => field().focus());
    press(field(), 'p');
    press(field(), 'ArrowDown');
    expect(sheet()).toBeNull();
    fireEvent.click(field());
    expect(sheet()).toBeNull();
  });

  it('what is pressed in the sheet is no press of a card around the field', () => {
    const onPress = vi.fn();
    render(
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- it stands for a card that is pressed as a whole
      <div onClick={onPress} onMouseDown={onPress} onPointerDown={onPress}>
        <Carrier clearOnEmpty initial="alpine" />
      </div>,
    );
    open();
    expect(onPress).toHaveBeenCalledTimes(1);
    onPress.mockClear();
    for (const el of [search(), screen.getByRole('option', { name: 'Danube Shipping' }), screen.getByRole('button', { name: 'Close: Carrier' })]) {
      fireEvent.pointerDown(el);
      fireEvent.mouseDown(el);
      fireEvent.click(el);
    }
    expect(sheet()).toBeNull();
    expect(onPress).not.toHaveBeenCalled();
  });

  it('the list of another search starts from its first row', () => {
    render(<Carrier />);
    open();
    const scroller = within(screen.getByRole('dialog')).getByRole('listbox').parentElement!;
    scroller.scrollTop = 80;
    type('l');
    expect(scroller.scrollTop).toBe(0);
  });

  it('the active row is the one of the search: the field, behind the sheet, names none', () => {
    render(<Carrier />);
    open();
    press(search(), 'ArrowDown');
    expect(search()).toHaveAttribute('aria-activedescendant');
    expect(field()).not.toHaveAttribute('aria-activedescendant');
  });

  it('a text emptied in the list next to the field, then the sheet: Enter in the empty search clears nothing', () => {
    const onValueChange = vi.fn();
    const props = { initial: 'alpine', clearOnEmpty: true, onValueChange };
    const { rerender } = render(<Carrier {...props} presentation="popover" />);
    open();
    fireEvent.change(field(), { target: { value: '' } });
    press(field(), 'Escape');
    rerender(<Carrier {...props} presentation="sheet" />);
    fireEvent.click(field());
    press(search(), 'Enter');
    expect(sheet()).not.toBeNull();
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('asks for no keyboard on the field, unless the field cannot open: then it is as it was', () => {
    const { rerender } = render(<Carrier inputMode="email" />);
    expect(field()).toHaveAttribute('inputmode', 'none');
    expect(field()).toHaveAttribute('aria-haspopup', 'dialog');
    rerender(
      <Field label="Carrier" state="locked" stateReason="Sent">
        <Carrier inputMode="email" />
      </Field>,
    );
    expect(field()).toHaveAttribute('inputmode', 'email');
    cleanup();
    render(<Carrier presentation="popover" inputMode="email" />);
    expect(field()).toHaveAttribute('inputmode', 'email');
    expect(field()).not.toHaveAttribute('aria-haspopup');
  });

  it('the search controls the list and every id is one, with no space: closed, open and on the way out', async () => {
    const { leaving, end } = withExit();
    render(<Carrier />);
    const check = (controller: HTMLElement) => {
      const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids) expect(id).not.toMatch(/\s/u);
      expect(document.getElementById(controller.getAttribute('aria-controls')!)).toHaveAttribute('role', 'listbox');
    };
    check(field());
    open();
    check(search());
    check(field());
    press(search(), 'Escape');
    expect(leaving()).toHaveAttribute('data-state', 'closed');
    check(field());
    await end();
    expect(leaving()).toBeNull();
    check(field());
  });

  it('on the way out the sheet keeps its search, its rows and its "Clear"', async () => {
    const { leaving, end } = withExit();
    const onValueChange = vi.fn();
    render(<Carrier initial="alpine" clearOnEmpty onValueChange={onValueChange} />);
    open();
    type('li');
    const before = leaving().textContent;
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onValueChange.mock.calls).toEqual([[undefined]]);
    expect(leaving().textContent).toBe(before);
    expect(leaving().querySelector('input')).toHaveValue('li');
    await end();
    open();
    expect(search()).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });

  it('a screen that turned while it was open: the sheet leaves with its rows, and the next opening is the list', async () => {
    let change = () => {};
    const media = { matches: false, addEventListener: (_: string, listener: () => void) => (change = listener), removeEventListener: () => {} };
    vi.stubGlobal('matchMedia', () => media);
    const { leaving, end } = withExit();
    render(<Carrier presentation="auto" />);
    open();
    type('li');
    const rows = options();
    media.matches = true;
    act(() => change());
    expect(search()).toHaveFocus();
    press(search(), 'Escape');
    expect([...leaving().querySelectorAll('[role="option"]')].map((option) => option.textContent)).toEqual(rows);
    await end();
    expect(field()).toHaveFocus();
    vi.restoreAllMocks();
    fireEvent.click(field());
    expect(sheet()).toBeNull();
    expect(screen.getByRole('listbox').querySelectorAll('[role="option"]')).toHaveLength(4);
  });

  it('"Clear" is there only with `clearOnEmpty` and a value, and an empty search is no clearing', () => {
    const onValueChange = vi.fn();
    const { rerender } = render(<Carrier key="1" initial="alpine" onValueChange={onValueChange} />);
    const clear = () => screen.queryByRole('button', { name: 'Clear' });
    open();
    expect(clear()).toBeNull();
    rerender(<Carrier key="2" clearOnEmpty onValueChange={onValueChange} />);
    open();
    expect(clear()).toBeNull();
    rerender(<Carrier key="3" initial="alpine" clearOnEmpty onValueChange={onValueChange} />);
    open();
    type('p');
    type('');
    press(search(), 'Enter');
    press(search(), 'Escape');
    expect(onValueChange).not.toHaveBeenCalled();
    open();
    fireEvent.click(clear()!);
    expect(sheet()).toBeNull();
    expect(onValueChange.mock.calls).toEqual([[undefined]]);
    expect(field()).toHaveValue('');
  });

  it('value and options from outside: the check and the rows follow, the search stays, and the active row if it is still there', () => {
    const onValueChange = vi.fn();
    const props = { 'aria-label': 'Carrier', presentation: 'sheet', clearOnEmpty: true, onValueChange } as const;
    const { rerender } = render(<Combobox {...props} options={CARRIERS} value="alpine" />);
    open();
    type('l');
    press(search(), 'ArrowDown');
    press(search(), 'ArrowDown');
    const active = search().getAttribute('aria-activedescendant');
    rerender(<Combobox {...props} options={CARRIERS.slice(1)} value="polar line" />);
    expect(checked()).toEqual(['Polar Line']);
    expect(options()).toEqual(['Baltic Lines', 'Polar Line']);
    expect(search()).toHaveValue('l');
    expect(search()).toHaveAttribute('aria-activedescendant', active);
    rerender(<Combobox {...props} options={CARRIERS.slice(2)} value="gone" />);
    expect(checked()).toEqual([]);
    expect(search()).not.toHaveAttribute('aria-activedescendant');
    expect(field()).toHaveValue('gone');
    expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument();
    rerender(<Combobox {...props} options={CARRIERS} value={undefined} />);
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('no results: said once by a region that was there before, with a way back', () => {
    render(<Carrier emptyLabel="No carriers" />);
    open();
    const region = within(screen.getByRole('dialog')).getByRole('status');
    expect(region).toBeEmptyDOMElement();
    type('zz');
    expect(region).toHaveTextContent('No carriers');
    // Not by the one of the page too.
    expect(screen.getAllByRole('status', { hidden: true }).filter((el) => el.textContent)).toEqual([region]);
    expect(options()).toEqual([]);
    expect(within(screen.getByRole('dialog')).getByRole('status')).toBe(region);
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear search' }).at(-1)!);
    expect(region).toBeEmptyDOMElement();
    expect(options()).toHaveLength(4);
    expect(search()).toHaveFocus();
    press(search(), 'Escape');
    cleanup();
    // Nothing was searched: there is nothing to correct.
    render(<Carrier options={[]} />);
    open();
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
    expect(screen.queryByText('Check the spelling or try fewer letters.')).toBeNull();
  });

  it('every text of the sheet can be given, one by one', () => {
    const labels = { search: 'Cerca', clearSearch: 'Svuota', noResultsHelp: 'Meno lettere', close: (title: string) => `Chiudi ${title}` };
    render(<Carrier clearOnEmpty initial="alpine" labels={labels} />);
    open();
    expect(search()).toHaveAccessibleName('Cerca');
    expect(search()).toHaveAttribute('placeholder', 'Cerca');
    expect(screen.getByRole('button', { name: 'Chiudi Carrier' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument();
    type('zz');
    expect(screen.getByText('Meno lettere')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Svuota' })).toHaveLength(2);
    cleanup();
    render(<Carrier clearOnEmpty initial="alpine" labels={{ clear: 'Togli' }} />);
    open();
    expect(screen.getByRole('button', { name: 'Togli' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close: Carrier' })).toBeInTheDocument();
  });

  it.each<[string, ReactNode, string]>([
    ['the label of the Field, without the mark of a required one', <Field key="a" label="Carrier" required><Carrier aria-label={undefined} /></Field>, 'Carrier'],
    ['`aria-labelledby`, before `aria-label`', <><b id="one">Carrier</b><i id="two">of the order</i><Carrier aria-labelledby="one two gone" /></>, 'Carrier of the order'],
    ['a label around it', <label key="c" htmlFor="c">Carrier <Carrier id="c" aria-label={undefined} placeholder="Search" /></label>, 'Carrier'],
    ['the placeholder, with nothing else', <Carrier key="d" aria-label={undefined} placeholder="Find a carrier" />, 'Find a carrier'],
  ])('the title is %s', (_, node, title) => {
    render(node);
    open();
    expect(screen.getByRole('dialog')).toHaveAccessibleName(title);
    expect(within(screen.getByRole('dialog')).getByRole('listbox')).toHaveAccessibleName(title);
  });

  it('nothing of the sheet is made while it is closed, and a character draws no row that stays', () => {
    let reads = 0;
    const many = Array.from({ length: 300 }, (_, i) => ({
      value: `${i}`,
      get label() {
        reads += 1;
        return `Option ${i}`;
      },
    }));
    const { rerender } = render(<Carrier options={many} />);
    reads = 0;
    rerender(<Carrier options={many} placeholder="Other" />);
    expect(reads).toBe(0);
    open();
    drawn.length = 0;
    type('option 29');
    expect(options()).toHaveLength(11);
    expect(drawn).toEqual([]);
    press(search(), 'ArrowDown');
    press(search(), 'ArrowDown');
    expect(drawn).toEqual(['Option 29', 'Option 29', 'Option 290']);
  });

  describe('disabled, forced and locked', () => {
    const inField = (state: 'default' | 'disabled' | 'locked' | 'forced') => (
      <Field label="Carrier" {...(state === 'default' ? { state } : { state, stateReason: 'Sent' })}>
        <Carrier initial="alpine" />
      </Field>
    );

    it.each(['disabled', 'locked', 'forced'] as const)('%s: never opens; while open it closes, and does not come back', (state) => {
      const { rerender } = render(inField(state));
      // Not even for the moment before something closes it.
      const expanded = new MutationObserver(() => undefined);
      expanded.observe(field(), { attributeFilter: ['aria-expanded'] });
      fireEvent.click(field());
      press(field(), 'p');
      press(field(), 'ArrowDown');
      expect(sheet()).toBeNull();
      expect(expanded.takeRecords()).toEqual([]);
      rerender(inField('default'));
      open();
      expect(sheet()).not.toBeNull();
      rerender(inField(state));
      expect(sheet()).toBeNull();
      rerender(inField('default'));
      expect(sheet()).toBeNull();
    });

    it('disabled by its own prop while open: closes, and does not come back', () => {
      const { rerender } = render(<Carrier />);
      open();
      rerender(<Carrier disabled />);
      expect(sheet()).toBeNull();
      rerender(<Carrier />);
      expect(sheet()).toBeNull();
    });

    it('disabled by its own prop with the list next to the field open: that one is as it was before the sheet', () => {
      const { rerender } = render(<Carrier presentation="popover" />);
      open();
      rerender(<Carrier presentation="popover" disabled />);
      expect(field()).toHaveAttribute('aria-expanded', 'true');
    });
  });

  describe('the focus that the page hears', () => {
    const log: string[] = [];
    const hear = (who: string) => ({ onFocus: () => void log.push(`${who} focus`), onBlur: () => void log.push(`${who} blur`) });
    const page = (state: 'default' | 'disabled' = 'default') => (
      <>
        <form {...hear('form')}>
          <Field label="Carrier" {...hear('field')} {...(state === 'default' ? { state } : { state, stateReason: 'Sent' })}>
            <Carrier {...hear('carrier')} />
          </Field>
        </form>
        <button type="button">Save</button>
      </>
    );
    const FOCUS = ['carrier focus', 'field focus', 'form focus'];
    const BLUR = ['carrier blur', 'field blur', 'form blur'];
    const take = () => log.splice(0);
    beforeEach(() => void take());

    it('one focus, and one blur when the field is really left, however many times the sheet opens', async () => {
      render(page());
      for (let opening = 0; opening < 2; opening += 1) {
        open();
        act(() => screen.getByRole('button', { name: 'Close: Carrier' }).focus());
        press(screen.getByRole('dialog'), 'Escape');
        await settle();
        expect(field()).toHaveFocus();
      }
      expect(take()).toEqual(FOCUS);
      act(() => screen.getByRole('button', { name: 'Save' }).focus());
      expect(take()).toEqual(BLUR);
      act(() => field().focus());
      expect(take()).toEqual(FOCUS);
    });

    it('left for something else while the sheet leaves: one blur then, and the next focus is heard', async () => {
      const { end } = withExit();
      render(page());
      open();
      press(search(), 'Escape');
      const save = screen.getByText('Save');
      fireEvent.pointerDown(save);
      act(() => save.focus());
      await end();
      expect(save).toHaveFocus();
      expect(take()).toEqual([...FOCUS, ...BLUR]);
      act(() => field().focus());
      expect(take()).toEqual(FOCUS);
    });

    it('a box around the field that takes the focus for a moment is no leaving', async () => {
      const { end } = withExit();
      const { container } = render(
        <div tabIndex={-1} data-testid="box">
          {page()}
        </div>,
      );
      open();
      press(search(), 'Escape');
      act(() => screen.getByTestId('box').focus());
      expect(container).toContainElement(document.activeElement as HTMLElement);
      await end();
      expect(field()).toHaveFocus();
      expect(take()).toEqual(FOCUS);
    });

    it('hidden by `<Activity>` while the sheet leaves: shown again, the next focus is heard', async () => {
      const { end } = withExit();
      const shown = (mode: 'visible' | 'hidden') => <Activity mode={mode}>{page()}</Activity>;
      const { rerender } = render(shown('visible'));
      open();
      press(search(), 'Escape');
      rerender(shown('hidden'));
      await end();
      act(() => (document.activeElement as HTMLElement).blur());
      take();
      rerender(shown('visible'));
      await settle();
      act(() => field().focus());
      expect(take()).toEqual(FOCUS);
    });

    it('the Field knows that it has the focus again, and keeps clear of a keyboard, also when one came with the sheet', async () => {
      const target = new EventTarget();
      const view = Object.assign(target, { height: 768, width: 400, offsetTop: 0, scale: 1 });
      vi.stubGlobal('visualViewport', view);
      vi.stubGlobal('innerHeight', 768);
      const keyboard = (height: number) => {
        view.height = 768 - height;
        act(() => void target.dispatchEvent(new Event('resize')));
      };
      const inset = () => document.documentElement.style.getPropertyValue('--rop-keyboard-inset');
      const onFocusCapture = vi.fn();
      render(
        <Field label="Carrier" onFocusCapture={onFocusCapture}>
          <Carrier />
        </Field>,
      );
      open();
      expect(onFocusCapture).toHaveBeenCalled();
      keyboard(300);
      // In the sheet it is not the Field's.
      act(() => screen.getByRole('button', { name: 'Close: Carrier' }).focus());
      expect(inset()).toBe('');
      press(search(), 'Escape');
      await settle();
      expect(field()).toHaveFocus();
      // One that is still up is going: the page makes no room for it.
      keyboard(200);
      expect(inset()).toBe('0px');
      view.width = 700;
      keyboard(200);
      expect(inset()).toBe('200px');
      act(() => field().blur());
      expect(inset()).toBe('');
    });

    it('disabled while open, the field does not get the focus back: the next one is heard', async () => {
      const { rerender } = render(page());
      open();
      take();
      rerender(page('disabled'));
      await settle();
      rerender(page());
      act(() => field().focus());
      expect(take()).toEqual(FOCUS);
    });
  });
});
