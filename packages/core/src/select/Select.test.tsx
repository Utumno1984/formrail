import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '../dialog/Dialog';
import { Field, type FieldStateProps } from '../field/Field';
import { Input } from '../input/Input';
import { FOCUS_RING_INSET, FOCUS_RING_INVALID } from '../internal/focus-ring';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '../sheet/Sheet';
import { Select, type SelectOption, type SelectProps } from './Select';

// jsdom lacks what Radix Select measures and scrolls with.
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.setPointerCapture ??= () => undefined;
  proto.releasePointerCapture ??= () => undefined;
  proto.scrollIntoView ??= () => undefined;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const COUNTRIES: SelectOption[] = [
  { value: 'it', label: 'Italy' },
  { value: 'fr', label: 'France' },
  { value: 'de', label: 'Germany', disabled: true },
  { value: 'es', label: 'Spain' },
];

describe('Select', () => {
  it('inset and invalid focus constants: the trigger draws the line on its border, a consumer class still comes last (#1034)', () => {
    render(
      <Field label="Country" error="Required.">
        <Select options={COUNTRIES} />
      </Field>,
    );
    render(<Select aria-label="Custom" options={COUNTRIES} className="focus-visible:-outline-offset-4" />);
    const trigger = screen.getByRole('combobox', { name: 'Country' });
    const offsets = (el: HTMLElement) => el.className.split(' ').filter((c) => c.includes('outline-offset'));
    for (const part of [...FOCUS_RING_INSET.split(' '), ...FOCUS_RING_INVALID.split(' ')]) expect(trigger, part).toHaveClass(part);
    expect(trigger).toHaveAttribute('aria-invalid', 'true');
    // The default offset is a declaration of the INSET component class (#1112, part 6c), not a utility of the element; the
    // consumer offset is the only one in the class list, and wins through the cascade (e2e/focus-class-parity.spec.ts).
    expect(FOCUS_RING_INSET).toBe('rop-focus-inset');
    expect(offsets(trigger)).toEqual([]);
    const custom = screen.getByRole('combobox', { name: 'Custom' });
    expect(custom).toHaveClass(FOCUS_RING_INSET);
    expect(offsets(custom)).toEqual(['focus-visible:-outline-offset-4']);
  });

  it('is a combobox named by the Field label, described by the Field messages, with aria-expanded in sync', async () => {
    const user = userEvent.setup();
    render(
      <Field label="Country" help="Registered office" error="Required" required>
        <Select options={COUNTRIES} placeholder="Select" />
      </Field>,
    );
    const trigger = screen.getByRole('combobox', { name: 'Country' });
    // #729: the Field's messages in the order shown: the help, then the error.
    expect(trigger).toHaveAccessibleDescription('Registered office Required');
    expect(trigger).toHaveAttribute('aria-invalid', 'true');
    expect(trigger).toHaveAttribute('aria-required', 'true');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveTextContent('Select');
    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('click on an option selects it, closes the list, calls onValueChange once and shows the label', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    function Host() {
      const [v, setV] = useState<string | undefined>();
      return (
        <Select
          aria-label="Country"
          options={COUNTRIES}
          value={v}
          onValueChange={(next) => {
            onValueChange(next);
            setV(next);
          }}
        />
      );
    }
    render(<Host />);
    await user.click(screen.getByRole('combobox'));
    await user.click(screen.getByRole('option', { name: 'France' }));
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenCalledWith('fr');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('combobox')).toHaveTextContent('France');
    await user.click(screen.getByRole('combobox'));
    expect(screen.getByRole('option', { name: 'France' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('option', { name: 'Italy' })).toHaveAttribute('aria-selected', 'false');
    expect(within(screen.getByRole('option', { name: 'France' })).queryByRole('img')).toBeNull();
  });

  it('works uncontrolled with defaultValue', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Select aria-label="Country" options={COUNTRIES} defaultValue="it" onValueChange={onValueChange} />);
    expect(screen.getByRole('combobox')).toHaveTextContent('Italy');
    await user.click(screen.getByRole('combobox'));
    await user.click(screen.getByRole('option', { name: 'Spain' }));
    expect(screen.getByRole('combobox')).toHaveTextContent('Spain');
    expect(onValueChange).toHaveBeenCalledOnce();
  });

  it('keyboard: ArrowDown opens, disabled options are skipped, Enter selects, Escape closes without selecting', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Select aria-label="Country" options={COUNTRIES} defaultValue="fr" onValueChange={onValueChange} />);
    await user.tab();
    expect(screen.getByRole('combobox')).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'France' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('option', { name: 'Spain' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onValueChange).not.toHaveBeenCalled();
    await user.keyboard('{Enter}{ArrowDown}{Enter}');
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith('es');
  });

  it('typeahead moves to the matching option; Home and End go to the first and the last enabled', async () => {
    const user = userEvent.setup();
    render(<Select aria-label="Country" options={COUNTRIES} defaultValue="it" />);
    await user.click(screen.getByRole('combobox'));
    await user.keyboard('sp');
    expect(screen.getByRole('option', { name: 'Spain' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole('option', { name: 'Italy' })).toHaveFocus();
    await user.keyboard('{End}');
    expect(screen.getByRole('option', { name: 'Spain' })).toHaveFocus();
  });

  it('a disabled option cannot be picked', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Select aria-label="Country" options={COUNTRIES} onValueChange={onValueChange} />);
    await user.click(screen.getByRole('combobox'));
    await user.click(screen.getByRole('option', { name: 'Germany' }));
    expect(onValueChange).not.toHaveBeenCalled();
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  describe('no echo: a value changed from outside never reaches onValueChange', () => {
    it('after the options arrive late, to a known value, to an unknown one and to undefined', () => {
      const onValueChange = vi.fn();
      const { rerender } = render(
        <Select aria-label="Country" options={[]} value={undefined} onValueChange={onValueChange} placeholder="Select" />,
      );
      expect(screen.getByRole('combobox')).toHaveTextContent('Select');
      rerender(<Select aria-label="Country" options={[]} value="it" onValueChange={onValueChange} />);
      rerender(<Select aria-label="Country" options={COUNTRIES} value="it" onValueChange={onValueChange} />);
      expect(screen.getByRole('combobox')).toHaveTextContent('Italy');
      rerender(<Select aria-label="Country" options={COUNTRIES} value="xx" onValueChange={onValueChange} />);
      rerender(<Select aria-label="Country" options={COUNTRIES} value="de" onValueChange={onValueChange} />);
      rerender(
        <Select aria-label="Country" options={COUNTRIES} value={undefined} onValueChange={onValueChange} placeholder="Select" />,
      );
      expect(screen.getByRole('combobox')).toHaveTextContent('Select');
      expect(onValueChange).not.toHaveBeenCalled();
    });

    it('while the list is open the selection indicator follows the value', async () => {
      const user = userEvent.setup();
      const onValueChange = vi.fn();
      const { rerender } = render(<Select aria-label="Country" options={COUNTRIES} value="it" onValueChange={onValueChange} />);
      await user.click(screen.getByRole('combobox'));
      expect(screen.getByRole('option', { name: 'Italy' })).toHaveAttribute('aria-selected', 'true');
      rerender(<Select aria-label="Country" options={COUNTRIES} value="es" onValueChange={onValueChange} />);
      expect(screen.getByRole('option', { name: 'Spain' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('option', { name: 'Italy' })).toHaveAttribute('aria-selected', 'false');
      expect(onValueChange).not.toHaveBeenCalled();
    });

    it('through an async load driven by a state update', async () => {
      const onValueChange = vi.fn();
      function Host() {
        const [data, setData] = useState<{ options: SelectOption[]; value?: string }>({ options: [] });
        return (
          <>
            <button onClick={() => setData({ options: COUNTRIES, value: 'es' })}>carica</button>
            <Select aria-label="Country" options={data.options} value={data.value} onValueChange={onValueChange} />
          </>
        );
      }
      render(<Host />);
      await act(async () => screen.getByRole('button', { name: 'carica' }).click());
      expect(screen.getByRole('combobox')).toHaveTextContent('Spain');
      expect(onValueChange).not.toHaveBeenCalled();
    });
  });

  it('a value with no option shows the raw value, or unknownValueLabel, and calls nothing', () => {
    const onValueChange = vi.fn();
    const { rerender } = render(<Select aria-label="Country" options={COUNTRIES} value="zz" onValueChange={onValueChange} />);
    expect(screen.getByRole('combobox')).toHaveTextContent('zz');
    rerender(
      <Select aria-label="Country" options={COUNTRIES} value="zz" unknownValueLabel="(no longer available)" onValueChange={onValueChange} />,
    );
    expect(screen.getByRole('combobox')).toHaveTextContent('(no longer available)');
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('no value shows the placeholder and exposes no sentinel value', async () => {
    const user = userEvent.setup();
    render(<Select aria-label="Country" options={COUNTRIES} value={undefined} placeholder="Select" />);
    expect(screen.getByRole('combobox')).toHaveTextContent('Select');
    await user.click(screen.getByRole('combobox'));
    expect(screen.getAllByRole('option').every((o) => o.getAttribute('aria-selected') !== 'true')).toBe(true);
  });

  it('empty options: the list opens with a declared text and the trigger shows the placeholder', async () => {
    const user = userEvent.setup();
    render(<Select aria-label="Country" options={[]} placeholder="Select" />);
    expect(screen.getByRole('combobox')).toHaveTextContent('Select');
    await user.click(screen.getByRole('combobox'));
    expect(screen.getByText('No options')).toBeInTheDocument();
  });

  it('empty options: the listbox owns only a disabled option with the message, never selectable', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <form>
        <Select aria-label="Country" options={[]} emptyLabel="Nothing here" onValueChange={onValueChange} />
      </form>,
    );
    await user.click(screen.getByRole('combobox'));
    const list = screen.getByRole('listbox');
    const owned = within(list).getAllByRole('option');
    expect(owned.map((o) => [o.textContent, o.getAttribute('aria-disabled'), o.getAttribute('aria-selected')])).toEqual([
      ['Nothing here', 'true', 'false'],
    ]);
    // Out of Radix's collection: no native option is rendered for it.
    expect(document.querySelector('select option[value]:not([value=""])')).toBeNull();
    await user.keyboard('{ArrowDown}{Enter}');
    await user.click(owned[0]!);
    expect(onValueChange).not.toHaveBeenCalled();
    expect(owned[0]).not.toHaveFocus();
  });

  it('an explicit emptyLabel (any language) replaces the English default', async () => {
    const user = userEvent.setup();
    render(<Select aria-label="Country" options={[]} emptyLabel="Nothing to choose from" />);
    await user.click(screen.getByRole('combobox'));
    expect(screen.getByText('Nothing to choose from')).toBeInTheDocument();
    expect(screen.queryByText('No options')).toBeNull();
  });

  it('options removed while the list is open do not crash it', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Select aria-label="Country" options={COUNTRIES} />);
    await user.click(screen.getByRole('combobox'));
    rerender(<Select aria-label="Country" options={COUNTRIES.slice(2)} />);
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Germany', 'Spain']);
  });

  it('warns once in development about duplicate values and keeps the first', async () => {
    const user = userEvent.setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(
      <Select
        aria-label="Country"
        options={[
          { value: 'a', label: 'One' },
          { value: 'a', label: 'Two' },
        ]}
      />,
    );
    await user.click(screen.getByRole('combobox'));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['One']);
    expect(warn.mock.calls.filter(([m]) => String(m).includes('unique values'))).toHaveLength(1);
  });

  it('warns for every Select that has duplicates, not once per session', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const dup = [
      { value: 'a', label: 'One' },
      { value: 'a', label: 'Two' },
    ];
    render(<Select aria-label="One" options={dup} />);
    render(<Select aria-label="Two" options={dup} />);
    expect(warn.mock.calls.filter(([m]) => String(m).includes('unique values'))).toHaveLength(2);
  });

  describe('native form around the Select', () => {
    it('form.reset() never reports the value the Select mounted with', async () => {
      const user = userEvent.setup();
      const onValueChange = vi.fn();
      function Host() {
        const [v, setV] = useState<string | undefined>('it');
        return (
          <form data-testid="form">
            <Select
              aria-label="Country"
              options={COUNTRIES}
              value={v}
              onValueChange={(next) => {
                onValueChange(next);
                setV(next);
              }}
            />
          </form>
        );
      }
      render(<Host />);
      await user.click(screen.getByRole('combobox'));
      await user.click(screen.getByRole('option', { name: 'France' }));
      expect(onValueChange).toHaveBeenCalledExactlyOnceWith('fr');
      act(() => (screen.getByTestId('form') as HTMLFormElement).reset());
      expect(onValueChange).toHaveBeenCalledOnce();
      expect(screen.getByRole('combobox')).toHaveTextContent('France');
    });

    it('a forced Select fires no change event and no onValueChange on typeahead', async () => {
      const user = userEvent.setup();
      const onValueChange = vi.fn();
      const onFormChange = vi.fn();
      render(
        <form onChange={onFormChange}>
          <Field label="Country" state="forced" stateReason="Contract">
            <Select options={COUNTRIES} value="it" onValueChange={onValueChange} />
          </Field>
        </form>,
      );
      await user.tab();
      await user.keyboard('fr');
      expect(onValueChange).not.toHaveBeenCalled();
      expect(onFormChange).not.toHaveBeenCalled();
    });

    it('an unblocked Select does not reach onValueChange from a stray change of the hidden select', () => {
      const onValueChange = vi.fn();
      const { container } = render(
        <form>
          <Select aria-label="Country" options={COUNTRIES} value="it" onValueChange={onValueChange} />
        </form>,
      );
      // The options mount at the first focus (#1112): mount them, so the stray change below really
      // selects an existing native option instead of passing because the option is missing.
      act(() => screen.getByRole('combobox').focus());
      const native = container.querySelector('select');
      expect(native).not.toBeNull();
      expect(native!.querySelector('option[value="fr"]')).not.toBeNull();
      native!.value = 'fr';
      expect(native!.value).toBe('fr');
      act(() => {
        native!.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(onValueChange).not.toHaveBeenCalled();
      expect(screen.getByRole('combobox')).toHaveTextContent('Italy');
    });
  });

  it('a list open when the Field blocks does not reopen when the Field is unblocked', async () => {
    const user = userEvent.setup();
    function Host({ state }: { state: 'default' | 'locked' }) {
      return state === 'default' ? (
        <Field label="Country">
          <Select options={COUNTRIES} />
        </Field>
      ) : (
        <Field label="Country" state="locked" stateReason="Save in progress">
          <Select options={COUNTRIES} />
        </Field>
      );
    }
    const { rerender } = render(<Host state="default" />);
    await user.click(screen.getByRole('combobox'));
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    rerender(<Host state="locked" />);
    rerender(<Host state="default" />);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('the active option removed under the open list: the first enabled option takes the focus', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Select aria-label="Country" options={COUNTRIES} />);
    await user.click(screen.getByRole('combobox'));
    await user.keyboard('{ArrowDown}');
    rerender(<Select aria-label="Country" options={COUNTRIES.slice(2)} />);
    await waitFor(() => expect(screen.getByRole('option', { name: 'Spain' })).toHaveFocus());
  });

  it('inside a Sheet, picking an option leaves the sheet open and Escape closes the list first', async () => {
    const user = userEvent.setup();
    render(
      <Sheet>
        <SheetTrigger>Open</SheetTrigger>
        <SheetContent>
          <SheetTitle>Edit</SheetTitle>
          <Select aria-label="Country" options={COUNTRIES} />
        </SheetContent>
      </Sheet>,
    );
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.click(screen.getByRole('combobox', { name: 'Country' }));
    await user.click(screen.getByRole('option', { name: 'Spain' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('combobox', { name: 'Country' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('keeps the consumer tabIndex and aria-readonly when the Select is outside a Field', () => {
    render(<Select aria-label="Country" options={COUNTRIES} tabIndex={-1} aria-readonly />);
    expect(screen.getByRole('combobox')).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('combobox')).toHaveAttribute('aria-readonly', 'true');
  });

  describe('focus back on the trigger as the list closes (#1212)', () => {
    const openList = async (extra?: ReactNode, onValueChange?: (value: string) => void) => {
      const user = userEvent.setup();
      const view = render(
        <>
          <Select aria-label="Country" options={COUNTRIES} onValueChange={onValueChange} />
          {extra}
        </>,
      );
      const trigger = screen.getByRole('combobox');
      await user.tab();
      await user.keyboard('{ArrowDown}');
      await waitFor(() => expect(screen.getByRole('option', { name: 'Italy' })).toHaveFocus());
      return { user, trigger, ...view };
    };
    // Past Radix's own return of the focus (a timer of 0 ms, set before this one).
    const afterTimers = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

    it('Escape: in the same task, and a list opened again at once keeps the focus in it', async () => {
      const { trigger } = await openList();
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(screen.queryByRole('listbox')).toBeNull();
      expect(trigger).toHaveFocus();
      expect(trigger.closest('[aria-hidden="true"]')).toBeNull();
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
      const italy = screen.getByRole('option', { name: 'Italy' });
      await waitFor(() => expect(italy).toHaveFocus());
      const left = vi.fn();
      italy.addEventListener('blur', left);
      await afterTimers();
      expect(italy).toHaveFocus();
      expect(left).not.toHaveBeenCalled();
    });

    it('a focus moved right after the close stays where it went', async () => {
      await openList(<button type="button">Next</button>);
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      const next = screen.getByRole('button', { name: 'Next' });
      act(() => next.focus());
      await afterTimers();
      expect(next).toHaveFocus();
    });

    it('a focus lost right after the close (a press outside the list) comes back to the trigger', async () => {
      const { trigger } = await openList();
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      act(() => trigger.blur());
      expect(document.body).toHaveFocus();
      await afterTimers();
      expect(trigger).toHaveFocus();
    });

    it('Enter picks and does not open the list again', async () => {
      const onValueChange = vi.fn();
      const { user, trigger } = await openList(undefined, onValueChange);
      await user.keyboard('{Enter}');
      expect(onValueChange.mock.calls).toEqual([['it']]);
      expect(screen.queryByRole('listbox')).toBeNull();
      expect(trigger).toHaveFocus();
    });

    it('a press outside the list: one focus, given after the press and not before it', async () => {
      const { trigger } = await openList();
      await afterTimers(); // Radix listens to the presses outside from a timer on
      const focused = vi.fn();
      trigger.addEventListener('focus', focused);
      fireEvent.pointerDown(document.body);
      expect(screen.queryByRole('listbox')).toBeNull();
      expect(focused).not.toHaveBeenCalled();
      await afterTimers();
      expect(trigger).toHaveFocus();
      expect(focused).toHaveBeenCalledTimes(1);
      // The next closing is not a press outside: the focus is back in the same task again.
      fireEvent.keyDown(trigger, { key: 'ArrowDown' });
      await waitFor(() => expect(screen.getByRole('option', { name: 'Italy' })).toHaveFocus());
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(trigger).toHaveFocus();
    });

    it('a consumer that moves the focus from an effect on the new value keeps it there', async () => {
      function NextField() {
        const [value, setValue] = useState<string | undefined>(undefined);
        const next = useRef<HTMLInputElement>(null);
        useEffect(() => {
          if (value) next.current!.focus();
        }, [value]);
        return (
          <>
            <Select aria-label="Country" options={COUNTRIES} value={value} onValueChange={setValue} />
            <input aria-label="Next" ref={next} />
          </>
        );
      }
      const user = userEvent.setup();
      render(<NextField />);
      await user.tab();
      await user.keyboard('{ArrowDown}');
      await waitFor(() => expect(screen.getByRole('option', { name: 'Italy' })).toHaveFocus());
      await user.keyboard('{Enter}');
      expect(screen.getByRole('combobox')).toHaveTextContent('Italy');
      await afterTimers();
      expect(screen.getByRole('textbox', { name: 'Next' })).toHaveFocus();
    });

    it('the focus comes back without a scroll, and once the trigger is no longer hidden from assistive technology', async () => {
      const { trigger } = await openList();
      const hidden = () => trigger.closest('[aria-hidden="true"]') !== null;
      expect(hidden()).toBe(true);
      const hiddenAtFocus: boolean[] = [];
      trigger.addEventListener('focus', () => hiddenAtFocus.push(hidden()));
      const focus = vi.spyOn(trigger, 'focus');
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(hiddenAtFocus).toEqual([false]);
      expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
    });

    it('StrictMode, whose effects run twice: the list mounted by a pointer over the trigger gives it no focus', async () => {
      const user = userEvent.setup();
      render(
        <StrictMode>
          <Select aria-label="Country" options={COUNTRIES} />
        </StrictMode>,
      );
      await user.hover(screen.getByRole('combobox'));
      await afterTimers();
      expect(document.body).toHaveFocus();
    });

    // Opened by a pointer, the focus is on `body` until it goes into the list.
    it.each([
      ['StrictMode, whose effects run twice: the list mounted by the press itself', true],
      ['the list mounted, closed, by the hover before the press', false],
    ])('%s: opening it gives the trigger no focus', async (_, strict) => {
      const onFocus = vi.fn();
      const user = userEvent.setup();
      const select = <Select aria-label="Country" options={COUNTRIES} onFocus={onFocus} />;
      render(strict ? <StrictMode>{select}</StrictMode> : select);
      const trigger = screen.getByRole('combobox');
      if (!strict) await user.hover(trigger);
      fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
      await waitFor(() => expect(screen.getByRole('option', { name: 'Italy' })).toHaveFocus());
      expect(onFocus).not.toHaveBeenCalled();
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(trigger).toHaveFocus();
      await afterTimers(); // Radix's own return, else pending in the next test
    });

    // Radix keeps the ref on the list it has removed: the closed list mounted next has no node of its own.
    it.each([
      ['StrictMode, list mounted again', true],
      ['list mounted again', false],
    ])('%s: opened by a pointer after a blur, it gives the trigger no focus and no blur', async (_, strict) => {
      const onFocus = vi.fn();
      const onBlur = vi.fn();
      const select = <Select aria-label="Country" options={COUNTRIES} onFocus={onFocus} onBlur={onBlur} />;
      render(strict ? <StrictMode>{select}</StrictMode> : select);
      const trigger = screen.getByRole('combobox');
      const press = async () => {
        fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
        await waitFor(() => expect(screen.getByRole('option', { name: 'Italy' })).toHaveFocus());
      };
      await press();
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      await afterTimers();
      act(() => trigger.blur());
      onFocus.mockClear();
      onBlur.mockClear();
      await press();
      expect(onFocus).not.toHaveBeenCalled();
      expect(onBlur).not.toHaveBeenCalled();
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      await afterTimers();
    });

    it('opening the list, or removing the Select while it is open, gives no focus to the trigger', async () => {
      const spy = vi.spyOn(HTMLButtonElement.prototype, 'focus');
      const given = () => spy.mock.contexts.filter((el) => (el as HTMLElement).getAttribute('role') === 'combobox').length;
      const { unmount } = await openList();
      expect(given()).toBe(1); // the Tab of `openList`
      unmount();
      expect(given()).toBe(1);
    });
  });

  describe('Field states', () => {
    it('disabled: not focusable, not openable', async () => {
      const user = userEvent.setup();
      render(
        <Field label="Country" state="disabled">
          <Select options={COUNTRIES} />
        </Field>,
      );
      const trigger = screen.getByRole('combobox', { name: 'Country' });
      expect(trigger).toBeDisabled();
      await user.click(trigger);
      await user.tab();
      expect(trigger).not.toHaveFocus();
      expect(screen.queryByRole('listbox')).toBeNull();
    });

    it.each(['forced', 'locked'] as const)('%s: focusable, shows the value, never opens, value never changes', async (state) => {
      const user = userEvent.setup();
      const onValueChange = vi.fn();
      render(
        <Field label="Country" state={state} stateReason="Set by the contract">
          <Select options={COUNTRIES} value="it" onValueChange={onValueChange} />
        </Field>,
      );
      const trigger = screen.getByRole('combobox', { name: 'Country' });
      expect(trigger).toHaveTextContent('Italy');
      expect(trigger).toHaveAccessibleDescription('Set by the contract');
      expect(trigger).toHaveAttribute('aria-readonly', 'true');
      await user.tab();
      expect(trigger).toHaveFocus();
      await user.keyboard('{Enter}{ }{ArrowDown}{ArrowUp}fr');
      await user.click(trigger);
      expect(screen.queryByRole('listbox')).toBeNull();
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(onValueChange).not.toHaveBeenCalled();
    });
  });

  it('forwards the ref and merges className over the defaults, and does not leak wrapper props on the DOM', () => {
    const ref = { current: null as HTMLButtonElement | null };
    const warn = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <Select
        ref={ref}
        aria-label="Country"
        options={COUNTRIES}
        value="zz"
        unknownValueLabel="?"
        emptyLabel="empty"
        placeholder="Select"
        size="sm"
        data-testid="sel"
        className="py-4"
      />,
    );
    const trigger = screen.getByTestId('sel');
    expect(ref.current).toBe(trigger);
    expect(trigger).toHaveClass('py-4');
    expect(trigger).not.toHaveClass('py-[5px]');
    for (const name of ['options', 'unknownvaluelabel', 'unknownValueLabel', 'emptylabel', 'emptyLabel', 'size', 'defaultvalue', 'placeholder', 'onvaluechange']) {
      expect(trigger).not.toHaveAttribute(name);
    }
    expect(trigger.outerHTML).not.toMatch(/\[object Object\]|unknown/i);
    expect(warn).not.toHaveBeenCalled();
  });

  it('inside a Dialog, picking an option leaves the dialog open and Escape closes only the list first', async () => {
    const user = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger>Open</DialogTrigger>
        <DialogContent>
          <DialogTitle>Edit</DialogTitle>
          <Select aria-label="Country" options={COUNTRIES} />
        </DialogContent>
      </Dialog>,
    );
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.click(screen.getByRole('combobox', { name: 'Country' }));
    await user.click(screen.getByRole('option', { name: 'Spain' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Country' })).toHaveTextContent('Spain');
    await user.click(screen.getByRole('combobox', { name: 'Country' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  describe('options mounted when first needed (#1112)', () => {
    // Every option label is a component that logs its renders: a log entry is an option (or the
    // selected label in the trigger) that rendered.
    function Probe({ log, children }: { log: string[]; children: string }): ReactNode {
      log.push(children);
      return children;
    }
    const probed = (log: string[], source: SelectOption[] = COUNTRIES): SelectOption[] =>
      source.map((o) => ({ ...o, label: <Probe log={log}>{String(o.label)}</Probe> }));
    const nativeOptions = (form: HTMLElement) =>
      [...form.querySelectorAll('select option')].map((o) => (o as HTMLOptionElement).value).filter(Boolean);

    it('a closed, untouched Select mounts no option', () => {
      const log: string[] = [];
      const { container } = render(
        <form>
          <Select aria-label="Country" options={probed(log)} placeholder="Select" />
        </form>,
      );
      expect(log).toEqual([]);
      expect(nativeOptions(container)).toEqual([]);
      expect(screen.getByRole('combobox')).toHaveTextContent('Select');
    });

    it('typing in another field does not render the options of an untouched Select', async () => {
      const user = userEvent.setup();
      const untouched: string[] = [];
      const touched: string[] = [];
      function Form() {
        const [text, setText] = useState('');
        // Options built in the render, as a page usually does: new label elements on every render.
        return (
          <>
            <Input aria-label="Name" value={text} onChange={(event) => setText(event.target.value)} />
            <Select aria-label="Untouched" options={probed(untouched)} />
            <Select aria-label="Touched" options={probed(touched)} />
          </>
        );
      }
      render(<Form />);
      act(() => screen.getByRole('combobox', { name: 'Touched' }).focus());
      touched.length = 0;
      await user.click(screen.getByRole('textbox', { name: 'Name' }));
      await user.keyboard('abc');
      expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('abc');
      expect(untouched).toEqual([]);
      // The probe does see renders: the options of the Select focused once render on every keystroke.
      expect(touched.length).toBeGreaterThan(0);
    });

    it.each([
      ['Tab', async (user: ReturnType<typeof userEvent.setup>) => user.tab()],
      ['a label click', async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByText('Country'))],
      ['a scripted focus()', async () => act(() => screen.getByRole('combobox', { name: 'Country' }).focus())],
      ['a pointer entering it', async (user: ReturnType<typeof userEvent.setup>) => user.hover(screen.getByRole('combobox', { name: 'Country' }))],
    ] as const)('the first focus or pointer mounts the options, which stay mounted: %s', async (_, gesture) => {
      const user = userEvent.setup();
      const log: string[] = [];
      function Host() {
        const [, setTick] = useState(0);
        return (
          <form>
            <Field label="Country">
              <Select options={probed(log)} />
            </Field>
            <button type="button" onClick={() => setTick((t) => t + 1)}>
              Render again
            </button>
          </form>
        );
      }
      const { container } = render(<Host />);
      expect(log).toEqual([]);
      await gesture(user);
      expect(log).toEqual(expect.arrayContaining(['Italy', 'France', 'Germany', 'Spain']));
      expect(nativeOptions(container)).toEqual(['it', 'fr', 'de', 'es']);
      // Away from the Select (pointer and focus), then a render of the page: still mounted.
      await user.keyboard('{Escape}');
      await user.unhover(screen.getByRole('combobox', { name: 'Country' }));
      act(() => screen.getByRole('button', { name: 'Render again' }).focus());
      log.length = 0;
      await user.click(screen.getByRole('button', { name: 'Render again' }));
      expect(log).toEqual(expect.arrayContaining(['Italy', 'France', 'Germany', 'Spain']));
      expect(nativeOptions(container)).toEqual(['it', 'fr', 'de', 'es']);
    });

    it('focusing one of two Selects mounts only its own options', () => {
      const first: string[] = [];
      const second: string[] = [];
      render(
        <>
          <Select aria-label="First" options={probed(first)} />
          <Select aria-label="Second" options={probed(second)} />
        </>,
      );
      act(() => screen.getByRole('combobox', { name: 'Second' }).focus());
      expect(first).toEqual([]);
      expect(second.length).toBeGreaterThan(0);
    });

    it('a key in the same task as a scripted focus() still finds the options (typeahead)', () => {
      const onValueChange = vi.fn();
      render(<Select aria-label="Country" options={COUNTRIES} defaultValue="it" onValueChange={onValueChange} />);
      const trigger = screen.getByRole('combobox');
      // No render between the two: the focus has not been rendered when the key arrives.
      act(() => {
        trigger.focus();
        trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true }));
      });
      expect(onValueChange).toHaveBeenCalledExactlyOnceWith('fr');
      expect(trigger).toHaveTextContent('France');
      expect(screen.queryByRole('listbox')).toBeNull();
    });

    it('typeahead right after Tab on an untouched closed Select picks the first matching enabled option', async () => {
      const user = userEvent.setup();
      const first = vi.fn();
      const second = vi.fn();
      render(
        <>
          <Select aria-label="First" options={COUNTRIES} onValueChange={first} />
          <Select aria-label="Second" options={COUNTRIES} onValueChange={second} />
        </>,
      );
      await user.tab();
      // Germany is disabled: no enabled option starts with "g".
      await user.keyboard('g');
      expect(first).not.toHaveBeenCalled();
      await user.tab();
      await user.keyboard('s');
      expect(second).toHaveBeenCalledExactlyOnceWith('es');
      expect(screen.getByRole('combobox', { name: 'Second' })).toHaveTextContent('Spain');
    });

    it('an outside value change before the options mount shows its label and calls nothing', () => {
      const log: string[] = [];
      const options = probed(log);
      const onValueChange = vi.fn();
      const { rerender } = render(
        <form>
          <Select aria-label="Country" options={options} value="it" onValueChange={onValueChange} />
        </form>,
      );
      expect(screen.getByRole('combobox')).toHaveTextContent('Italy');
      rerender(
        <form>
          <Select aria-label="Country" options={options} value="es" onValueChange={onValueChange} />
        </form>,
      );
      expect(screen.getByRole('combobox')).toHaveTextContent('Spain');
      rerender(
        <form>
          <Select aria-label="Country" options={options} value={undefined} placeholder="Select" onValueChange={onValueChange} />
        </form>,
      );
      expect(screen.getByRole('combobox')).toHaveTextContent('Select');
      expect(onValueChange).not.toHaveBeenCalled();
      // Only the trigger rendered a label: the options are still not mounted.
      expect(new Set(log)).toEqual(new Set(['Italy', 'Spain']));
    });

    it('an unknown value before the options mount shows the unknown label', () => {
      const onValueChange = vi.fn();
      const { rerender } = render(<Select aria-label="Country" options={COUNTRIES} value="it" onValueChange={onValueChange} />);
      rerender(<Select aria-label="Country" options={COUNTRIES} value="zz" onValueChange={onValueChange} />);
      expect(screen.getByRole('combobox')).toHaveTextContent('zz');
      rerender(
        <Select aria-label="Country" options={COUNTRIES} value="zz" unknownValueLabel="(no longer available)" onValueChange={onValueChange} />,
      );
      expect(screen.getByRole('combobox')).toHaveTextContent('(no longer available)');
      expect(onValueChange).not.toHaveBeenCalled();
    });

    it('options changed from outside while untouched: the trigger follows, and the first open lists the new options', async () => {
      const user = userEvent.setup();
      const onValueChange = vi.fn();
      const { rerender } = render(<Select aria-label="Country" options={COUNTRIES} value="it" onValueChange={onValueChange} />);
      const others: SelectOption[] = [
        { value: 'pt', label: 'Portugal' },
        { value: 'at', label: 'Austria' },
      ];
      rerender(<Select aria-label="Country" options={others} value="it" unknownValueLabel="(gone)" onValueChange={onValueChange} />);
      expect(screen.getByRole('combobox')).toHaveTextContent('(gone)');
      await user.click(screen.getByRole('combobox'));
      expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Portugal', 'Austria']);
      expect(onValueChange).not.toHaveBeenCalled();
    });

    it('empty options on an untouched Select: the first click opens the list with the empty label', async () => {
      const user = userEvent.setup();
      render(<Select aria-label="Country" options={[]} emptyLabel="Nothing here" placeholder="Select" />);
      await user.click(screen.getByRole('combobox'));
      expect(within(screen.getByRole('listbox')).getByRole('option', { name: 'Nothing here' })).toHaveAttribute('aria-disabled', 'true');
    });

    it.each([
      ['controlled', { value: 'it' }],
      ['uncontrolled', { defaultValue: 'it' }],
    ] as const)('form.reset() on an untouched Select changes nothing (%s)', (_, valueProps) => {
      const onValueChange = vi.fn();
      const { rerender } = render(
        <form data-testid="form">
          <Select aria-label="Country" options={COUNTRIES} {...valueProps} onValueChange={onValueChange} />
        </form>,
      );
      if ('value' in valueProps) {
        rerender(
          <form data-testid="form">
            <Select aria-label="Country" options={COUNTRIES} value="es" onValueChange={onValueChange} />
          </form>,
        );
      }
      const shown = screen.getByRole('combobox').textContent;
      act(() => (screen.getByTestId('form') as HTMLFormElement).reset());
      expect(screen.getByRole('combobox').textContent).toBe(shown);
      expect(onValueChange).not.toHaveBeenCalled();
    });

    it("the trigger's name and ARIA attributes do not change when the options mount", async () => {
      const user = userEvent.setup();
      const log: string[] = [];
      render(
        <Field label="Country" help="Registered office" error="Required" required>
          <Select options={probed(log)} value="it" />
        </Field>,
      );
      const trigger = screen.getByRole('combobox', { name: 'Country' });
      const attributes = () => Object.fromEntries([...trigger.attributes].map((a) => [a.name, a.value]));
      const before = attributes();
      expect(trigger).toHaveAccessibleName('Country');
      expect(trigger).toHaveAccessibleDescription('Registered office Required');
      expect(log.filter((l) => l !== 'Italy')).toEqual([]);
      // A pointer mounts the options without moving the focus (which would itself change nothing).
      await user.hover(trigger);
      expect(log).toEqual(expect.arrayContaining(['France', 'Spain']));
      expect(attributes()).toEqual(before);
      expect(trigger).toHaveAccessibleName('Country');
      expect(trigger).toHaveAccessibleDescription('Registered office Required');
      expect(trigger).toHaveTextContent('Italy');
    });

    it('a synthetic pointerdown with no pointer or focus before still opens the full list', () => {
      render(<Select aria-label="Country" options={COUNTRIES} value="es" />);
      // What a consumer's test does with `fireEvent`: no pointerenter, no focus before the press.
      fireEvent.pointerDown(screen.getByRole('combobox'), { button: 0, ctrlKey: false, pointerType: 'mouse' });
      expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Italy', 'France', 'Germany', 'Spain']);
      expect(screen.getByRole('option', { name: 'Spain' })).toHaveAttribute('aria-selected', 'true');
    });

    it('inside a Dialog, the initial focus mounts the options and a key picks at once', async () => {
      const user = userEvent.setup();
      const onValueChange = vi.fn();
      render(
        <Dialog>
          <DialogTrigger>Open</DialogTrigger>
          <DialogContent>
            <DialogTitle>Edit</DialogTitle>
            <Select aria-label="Country" options={COUNTRIES} onValueChange={onValueChange} />
          </DialogContent>
        </Dialog>,
      );
      await user.click(screen.getByRole('button', { name: 'Open' }));
      await waitFor(() => expect(screen.getByRole('combobox', { name: 'Country' })).toHaveFocus());
      await user.keyboard('s');
      expect(onValueChange).toHaveBeenCalledExactlyOnceWith('es');
      expect(screen.getByRole('combobox', { name: 'Country' })).toHaveTextContent('Spain');
    });
    it("forwards the consumer's onFocus and onPointerEnter, once each", async () => {
      const user = userEvent.setup();
      const onFocus = vi.fn();
      const onPointerEnter = vi.fn();
      render(<Select aria-label="Country" options={COUNTRIES} onFocus={onFocus} onPointerEnter={onPointerEnter} />);
      const trigger = screen.getByRole('combobox');
      await user.hover(trigger);
      expect(onPointerEnter).toHaveBeenCalledOnce();
      expect(onFocus).not.toHaveBeenCalled();
      act(() => trigger.focus());
      expect(onFocus).toHaveBeenCalledOnce();
      // The consumer gets the event itself (compared by property: a React event is too deep to diff).
      expect((onFocus.mock.calls[0]![0] as FocusEvent).target).toBe(trigger);
      expect((onPointerEnter.mock.calls[0]![0] as PointerEvent).target).toBe(trigger);
      expect(onPointerEnter).toHaveBeenCalledOnce();
    });

    // Focus and keys sent from inside an effect, as a grid does with the key that opened a cell
    // editor: no render happens between the focus and the keys, and React cannot flush one there.
    type EffectKind = 'useEffect' | 'useLayoutEffect';
    // A key as `Ctrl+s`, `Alt+f`, `Meta+i` or a plain key name.
    const keydown = (spec: string) => {
      const [, modifier, key] = /^(?:(Ctrl|Alt|Meta)\+)?(.+)$/.exec(spec)!;
      return new KeyboardEvent('keydown', {
        key,
        ctrlKey: modifier === 'Ctrl',
        altKey: modifier === 'Alt',
        metaKey: modifier === 'Meta',
        bubbles: true,
        cancelable: true,
      });
    };
    function KeysFromEffect({ effect, keys, ...props }: SelectProps & { effect: EffectKind; keys: readonly string[] | null }) {
      const trigger = useRef<HTMLButtonElement>(null);
      const useKind = effect === 'useEffect' ? useEffect : useLayoutEffect;
      useKind(() => {
        if (!keys) return;
        trigger.current!.focus();
        for (const key of keys) {
          trigger.current!.dispatchEvent(keydown(key));
        }
      }, [keys]);
      return <Select ref={trigger} {...props} />;
    }

    it.each(['useEffect', 'useLayoutEffect'] as const)(
      'a focus and a key sent from inside a %s on an untouched Select pick once, with no console error',
      (effect) => {
        const errors = vi.spyOn(console, 'error');
        const onValueChange = vi.fn();
        const props = { effect, 'aria-label': 'Country', options: COUNTRIES, defaultValue: 'it', onValueChange } as const;
        const { rerender } = render(<KeysFromEffect {...props} keys={null} />);
        rerender(<KeysFromEffect {...props} keys={['f']} />);
        expect(onValueChange).toHaveBeenCalledExactlyOnceWith('fr');
        expect(screen.getByRole('combobox')).toHaveTextContent('France');
        expect(screen.queryByRole('listbox')).toBeNull();
        expect(errors).not.toHaveBeenCalled();
      },
    );

    it('keys from effects: the search buffer carries over once the options are registered ("s", then "w", then "i")', () => {
      const errors = vi.spyOn(console, 'error');
      const onValueChange = vi.fn();
      const currencies: SelectOption[] = [
        { value: 'eur', label: 'Euro' },
        { value: 'sek', label: 'Swedish krona' },
        { value: 'chf', label: 'Swiss franc' },
      ];
      const props = { effect: 'useEffect', 'aria-label': 'Currency', options: currencies, onValueChange } as const;
      const { rerender } = render(<KeysFromEffect {...props} keys={null} />);
      // Before the options are registered: this component's own search.
      rerender(<KeysFromEffect {...props} keys={['s']} />);
      expect(onValueChange.mock.calls).toEqual([['sek']]);
      // After: Radix's search, whose buffer already holds the "s" ("sw" keeps the Swedish krona,
      // "swi" moves to the Swiss franc; without the "s", "w" and "wi" would match nothing).
      rerender(<KeysFromEffect {...props} keys={['w']} />);
      expect(onValueChange.mock.calls).toEqual([['sek']]);
      rerender(<KeysFromEffect {...props} keys={['i']} />);
      expect(onValueChange.mock.calls).toEqual([['sek'], ['chf']]);
      expect(screen.getByRole('combobox')).toHaveTextContent('Swiss franc');
      expect(errors).not.toHaveBeenCalled();
    });

    // A consumer's click handler focuses the Select and replays a key, and its onValueChange renders
    // synchronously: the options mount in the middle of that keydown, between this component's search
    // and Radix's, which then runs with the new value and its items. The key still picks once.
    describe.each(['untouched', 'mounted'] as const)('a synchronous render during the key: %s', (before) => {
      it('a key replayed from a click handler, with flushSync in onValueChange, picks once; the next key and a click still pick', async () => {
        const user = userEvent.setup();
        const errors = vi.spyOn(console, 'error');
        const calls: string[] = [];
        const options: SelectOption[] = [
          { value: 'se', label: 'Sweden' },
          { value: 'ch', label: 'Swiss franc' },
          { value: 'es', label: 'Spain' },
        ];
        function Replay() {
          const [value, setValue] = useState<string | undefined>(undefined);
          const trigger = useRef<HTMLButtonElement>(null);
          return (
            <>
              <button
                type="button"
                onClick={() => {
                  trigger.current!.focus();
                  trigger.current!.dispatchEvent(keydown('s'));
                }}
              >
                Edit
              </button>
              <Select
                ref={trigger}
                aria-label="Pick"
                options={options}
                value={value}
                onValueChange={(next) => {
                  calls.push(next);
                  flushSync(() => setValue(next));
                }}
              />
            </>
          );
        }
        render(<Replay />);
        const trigger = screen.getByRole('combobox');
        if (before === 'mounted') {
          act(() => trigger.focus());
          act(() => trigger.blur());
        }
        fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
        expect(calls).toEqual(['se']);
        expect(trigger).toHaveTextContent('Sweden');
        // Neither a click on an option nor the next key (Radix's, "ss" searching as "s" from Spain:
        // Sweden) is dropped.
        await user.click(trigger);
        await user.click(screen.getByRole('option', { name: 'Spain' }));
        expect(calls).toEqual(['se', 'es']);
        act(() => void trigger.dispatchEvent(keydown('s')));
        expect(calls).toEqual(['se', 'es', 'se']);
        expect(trigger).toHaveTextContent('Sweden');
        expect(errors).not.toHaveBeenCalled();
      });
    });

    it('a space inside the search does not open the list before the options are registered either', () => {
      const onValueChange = vi.fn();
      const options: SelectOption[] = [
        { value: 'sp', label: 'Spain' },
        { value: 'sb', label: 'Space bar' },
        { value: 'sc', label: 'Space capsule' },
      ];
      const props = { effect: 'useEffect', 'aria-label': 'Thing', options, onValueChange } as const;
      const { rerender } = render(<KeysFromEffect {...props} keys={null} />);
      rerender(<KeysFromEffect {...props} keys={['s', 'p', 'a', 'c', 'e', ' ', 'c']} />);
      expect(onValueChange.mock.calls.at(-1)).toEqual(['sc']);
      expect(screen.queryByRole('listbox')).toBeNull();
    });

    // Keys sent to the trigger without a focus never mount the options: this component's search runs
    // for every one of them, next to Radix's (which has no items). The same keys on a Select whose
    // options are mounted give the reference (Radix's own typeahead).
    describe.each(['untouched', 'mounted'] as const)('keys before and after the options mount: %s', (before) => {
      function setup(options: SelectOption[], props: Partial<SelectProps> = {}) {
        const onValueChange = vi.fn();
        const view = render(<Select aria-label="Pick" options={options} onValueChange={onValueChange} {...props} />);
        const trigger = screen.getByRole('combobox');
        if (before === 'mounted') {
          act(() => trigger.focus());
          act(() => trigger.blur());
        }
        const press = (spec: string) => act(() => void trigger.dispatchEvent(keydown(spec)));
        return { ...view, trigger, press, onValueChange };
      }

      it('the search buffer empties one second after the last key, not before and not after', () => {
        vi.useFakeTimers();
        try {
          const { press, onValueChange } = setup([
            { value: 'se', label: 'Sweden' },
            { value: 'es', label: 'Spain' },
            { value: 'pt', label: 'Portugal' },
            { value: 'at', label: 'Austria' },
            { value: 'fr', label: 'France' },
          ]);
          press('s');
          act(() => vi.advanceTimersByTime(999));
          press('p'); // "sp" (a shorter delay: "p", Portugal)
          act(() => vi.advanceTimersByTime(999));
          press('a'); // "spa" stays on Spain (a delay counted from the first key: "a", Austria)
          act(() => vi.advanceTimersByTime(1000));
          press('f'); // "f" (a longer delay, or no reset: "spaf", nothing)
          expect(onValueChange.mock.calls).toEqual([['se'], ['es'], ['fr']]);
        } finally {
          vi.useRealTimers();
        }
      });

      it('a space that opens the list empties the search', () => {
        const { press, onValueChange } = setup([
          { value: 'se', label: 'Sweden' },
          { value: 'fr', label: 'France' },
        ]);
        press(' ');
        press('f');
        expect(onValueChange.mock.calls).toEqual([['fr']]);
      });

      it('keys on a locked Select, Ctrl+Space included, pick nothing and do not enter the search', () => {
        const options: SelectOption[] = [
          { value: 'se', label: 'Sweden' },
          { value: 'wa', label: 'Wales' },
        ];
        const onValueChange = vi.fn();
        const field = (state: 'locked' | undefined) => (
          <Field label="Pick" {...((state ? { state, stateReason: 'Saving.' } : {}) as FieldStateProps)}>
            <Select options={options} onValueChange={onValueChange} />
          </Field>
        );
        const { rerender } = render(field('locked'));
        const trigger = screen.getByRole('combobox');
        if (before === 'mounted') {
          act(() => trigger.focus());
          act(() => trigger.blur());
        }
        const press = (spec: string) => act(() => void trigger.dispatchEvent(keydown(spec)));
        press('s');
        press('Ctrl+ ');
        expect(onValueChange).not.toHaveBeenCalled();
        expect(screen.queryByRole('listbox')).toBeNull();
        rerender(field(undefined));
        press('w'); // "w" (had the "s" entered the search: "sw", Sweden)
        expect(onValueChange.mock.calls).toEqual([['wa']]);
      });

      it('a key the consumer prevents is not searched', () => {
        const { press, onValueChange } = setup([{ value: 'se', label: 'Sweden' }], {
          onKeyDown: (event) => event.preventDefault(),
        });
        press('s');
        expect(onValueChange).not.toHaveBeenCalled();
      });

      it('modified keys and named keys are not searched', () => {
        const { press, onValueChange } = setup([
          { value: 'se', label: 'Sweden' },
          { value: 'sh', label: 'Shetland' },
        ]);
        for (const spec of ['Ctrl+s', 'Alt+s', 'Meta+s', 'Shift', 'Escape']) press(spec);
        expect(onValueChange).not.toHaveBeenCalled();
        press('s'); // "s" (had any of them entered the search, nothing would match)
        expect(onValueChange.mock.calls).toEqual([['se']]);
      });

      it('disabled options are skipped, the first option of a duplicate value wins, and textValue is what matches', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { press, onValueChange } = setup([
          { value: 'de', label: 'Germany', disabled: true },
          { value: 'gr', label: 'Greece' },
          { value: 'x', label: 'Ireland' },
          { value: 'x', label: 'Belgium' },
          { value: 'nl', label: 'Netherlands', textValue: 'Holland' },
        ]);
        vi.useFakeTimers();
        try {
          for (const key of ['g', 'b', 'n', 'h']) {
            press(key);
            act(() => vi.advanceTimersByTime(1000));
          }
        } finally {
          vi.useRealTimers();
        }
        expect(onValueChange.mock.calls).toEqual([['gr'], ['nl']]);
      });

      it('an element label is searched by its plain text', () => {
        const { press, onValueChange } = setup([
          { value: 'se', label: <b>Sweden</b> },
          { value: 'fr', label: <>F<i>rance</i></> },
        ]);
        press('f');
        expect(onValueChange.mock.calls).toEqual([['fr']]);
      });

      it('the search starts after the current option', () => {
        const { press, onValueChange } = setup(
          [
            { value: 'se', label: 'Sweden' },
            { value: 'ch', label: 'Swiss franc' },
          ],
          { value: 'se' },
        );
        press('s');
        expect(onValueChange.mock.calls).toEqual([['ch']]);
      });
    });

    // The same keys, sent from an effect, give the same picks whether the options were mounted before
    // (Radix's own typeahead) or not (this component's search on `options`): random option lists
    // (disabled options, `textValue`, a duplicate value, labels with spaces), current values and keys.
    it('keys sent from an effect pick the same before and after the options mount (random cases)', () => {
      const errors = vi.spyOn(console, 'error');
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      let seed = 1112;
      const next = () => {
        seed = (seed + 0x6d2b79f5) >>> 0;
        let t = seed;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const pickOne = <T,>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!;
      const LABELS = ['Sweden', 'Swiss franc', 'Spain', 'Space bar', ' Space', 'France', 'finland', 'Euro', 'SS', 'Ice'];
      const KEYS = ['s', 'S', 's', 'w', 'i', 'f', ' ', 'e', 'Shift', 'Ctrl+s', 'Alt+f', 'Meta+i'];
      let picked = 0;
      let opened = 0;
      for (let trial = 0; trial < 50; trial += 1) {
        const options: SelectOption[] = [];
        const count = 2 + Math.floor(next() * 5);
        for (let i = 0; i < count; i += 1) {
          const duplicate = options.length > 0 && next() < 0.1;
          options.push({
            value: duplicate ? pickOne(options).value : `o${i}`,
            label: pickOne(LABELS),
            ...(next() < 0.25 ? { disabled: true } : {}),
            ...(next() < 0.15 ? { textValue: pickOne(['swe', 'Sp', 'zed']) } : {}),
          });
        }
        const current = pickOne([undefined, 'zz', ...options.map((o) => o.value)]);
        const valueProps = next() < 0.5 ? { value: current } : current === undefined ? {} : { defaultValue: current };
        const keys: string[] = [];
        const length = 1 + Math.floor(next() * 4);
        // Mostly first characters of the options (so most cases pick), sometimes any other key.
        const initials = options.map((o) => (o.textValue ?? String(o.label))[0]!);
        for (let i = 0; i < length; i += 1) {
          keys.push(i > 0 && next() < 0.3 ? keys[i - 1]! : next() < 0.5 ? pickOne(initials) : pickOne(KEYS));
        }
        const runs = (['mounted', 'untouched'] as const).map((before) => {
          const onValueChange = vi.fn();
          const props = { effect: 'useEffect', 'aria-label': 'Pick', options, ...valueProps, onValueChange } as const;
          const { rerender, unmount } = render(<KeysFromEffect {...props} keys={null} />);
          if (before === 'mounted') {
            act(() => screen.getByRole('combobox').focus());
            act(() => screen.getByRole('combobox').blur());
          }
          rerender(<KeysFromEffect {...props} keys={keys} />);
          // Hidden from the accessibility tree while a space has opened the list.
          const trigger = screen.getByRole('combobox', { hidden: true });
          const result = { calls: onValueChange.mock.calls, text: trigger.textContent, open: trigger.getAttribute('aria-expanded') };
          unmount();
          return result;
        });
        const where = JSON.stringify({ trial, options, current, valueProps, keys });
        expect(runs[1], where).toEqual(runs[0]);
        if (runs[0]!.calls.length > 0) picked += 1;
        if (runs[0]!.open === 'true') opened += 1;
      }
      // The cases do exercise the typeahead, and a space that opens the list (fixed seed: 29 and 8 of 50).
      expect(picked).toBeGreaterThanOrEqual(20);
      expect(opened).toBeGreaterThanOrEqual(4);
      expect(errors).not.toHaveBeenCalled();
      // Two renders of a Radix Select per case: longer than the default timeout on a loaded machine.
    }, 30_000);
  });
});
