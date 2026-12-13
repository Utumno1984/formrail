import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useRef, useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Field } from '../field/Field';
import { useFocusFirstInvalidField } from '../object-page/use-focus-first-invalid-field';
import { FileUpload, type FileUploadProps } from './FileUpload';

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const pdf = (name = 'a.pdf', size = 2000) => new File([new Uint8Array(size)], name, { type: 'application/pdf', lastModified: 1 });
const txt = (name = 'a.txt') => new File(['x'], name, { type: 'text/plain', lastModified: 1 });

const user = () => userEvent.setup({ applyAccept: false });
const nativeInput = (container: HTMLElement) => container.querySelector<HTMLInputElement>('input[type="file"]')!;
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 5));
  });

function Controlled(props: FileUploadProps & { initial?: File[] }) {
  const { initial = [], onValueChange, ...rest } = props;
  const [files, setFiles] = useState<File[]>(initial);
  return (
    <FileUpload
      {...rest}
      value={files}
      onValueChange={(next) => {
        setFiles(next);
        onValueChange?.(next);
      }}
    />
  );
}

function dropOn(target: Element, files: File[], types: string[] = ['Files']) {
  const dataTransfer = { types, files, items: [], dropEffect: 'none' };
  fireEvent.drop(target, { dataTransfer });
}
const zoneOf = (container: HTMLElement) => nativeInput(container).parentElement!;

describe('FileUpload: Field wiring', () => {
  it('the button takes id, description, invalid, required and data-rop-name from the Field; named by label + button text', () => {
    render(
      <Field label="Attachments" name="attachments" help="PDF only" error="Wrong type" required>
        <FileUpload />
      </Field>,
    );
    // Label first, then the button itself (its own text): jsdom's name computation does not resolve
    // a self-reference, so the combined name is asserted in the e2e on a real browser.
    const button = screen.getByRole('button', { name: 'Attachments' });
    expect(button.getAttribute('aria-labelledby')).toMatch(/-label \S+$/);
    expect(button.getAttribute('aria-labelledby')!.split(' ')[1]).toBe(button.id);
    expect(button).toHaveAttribute('data-rop-name', 'attachments');
    expect(button).toHaveAttribute('aria-invalid', 'true');
    // `aria-required` is not allowed on role button (axe aria-allowed-attr): it is not emitted, the
    // required state reaches assistive technology as a visually hidden description instead.
    expect(button).not.toHaveAttribute('aria-required');
    // #729: the Field's messages in the order shown (help, then error), then the hidden required note.
    expect(button).toHaveAccessibleDescription('PDF only Wrong type Required');
    expect(button.id).not.toBe('');
    expect(button).not.toHaveAttribute('name');
    expect(button).not.toHaveAttribute('readonly');
    expect(button).not.toHaveAttribute('aria-readonly');
  });

  it('a required Field adds a visually hidden "Required" to the description (translatable); a non-required one does not', () => {
    const { rerender } = render(
      <Field label="Docs" required>
        <FileUpload />
      </Field>,
    );
    const button = screen.getByRole('button', { name: 'Docs' });
    expect(button).toHaveAccessibleDescription('Required');
    expect(screen.getByText('Required', { selector: '.sr-only' })).toBeInTheDocument();
    rerender(
      <Field label="Docs" required>
        <FileUpload labels={{ required: 'Obbligatorio' }} />
      </Field>,
    );
    expect(button).toHaveAccessibleDescription('Obbligatorio');
    rerender(
      <Field label="Docs">
        <FileUpload />
      </Field>,
    );
    expect(button).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByText('Required')).toBeNull();
  });

  it('outside a Field the button text names it and its own aria-describedby is kept', () => {
    render(
      <>
        <p id="own">Own</p>
        <FileUpload aria-describedby="own" />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Choose files' })).toHaveAccessibleDescription('Own');
  });

  it('useFocusFirstInvalidField finds the button through data-rop-name', () => {
    function Form() {
      const ref = useRef<HTMLDivElement>(null);
      useFocusFirstInvalidField({ containerRef: ref, fieldErrors: { docs: 'required' } });
      return (
        <div ref={ref}>
          <Field label="Docs" name="docs" error="required">
            <FileUpload />
          </Field>
        </div>
      );
    }
    render(<Form />);
    expect(screen.getByRole('button', { name: 'Docs' })).toHaveFocus();
  });

  it('forwards ref to the button, merges className on the root, leaks no non-DOM prop', () => {
    const ref = createRef<HTMLButtonElement>();
    const { container } = render(
      <FileUpload ref={ref} className="custom-root" accept=".pdf" maxFiles={2} maxSize={1} locale="en" multiple data-x="1" />,
    );
    expect(ref.current).toBe(screen.getByRole('button', { name: 'Choose files' }));
    expect(container.firstElementChild).toHaveClass('custom-root');
    expect(ref.current).toHaveAttribute('data-x', '1');
    for (const attr of ['maxfiles', 'maxsize', 'locale', 'labels', 'value', 'multiple', 'accept']) {
      expect(ref.current!.hasAttribute(attr)).toBe(false);
    }
  });

  // #1099: `style` follows `className`. A public API change: it used to reach the button.
  it('style goes to the root', () => {
    const plain = render(<FileUpload />);
    const plainButton = screen.getByRole('button', { name: 'Choose files' }).className;
    plain.unmount();
    const { container } = render(<FileUpload className="custom-root" style={{ margin: 8, color: 'rgb(1, 2, 3)' }} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root).toHaveClass('custom-root');
    expect(root.style.margin).toBe('8px');
    expect(root.style.color).toBe('rgb(1, 2, 3)');
    // The button keeps its own look: no inline style, the same classes as without `style`.
    const button = screen.getByRole('button', { name: 'Choose files' });
    expect(button).not.toHaveAttribute('style');
    expect(button.className).toBe(plainButton);
  });

  it('outside a Field, aria-required / aria-readonly never reach the button (axe aria-allowed-attr)', () => {
    const { container } = render(<FileUpload aria-required="true" aria-readonly="true" />);
    const button = screen.getByRole('button', { name: 'Choose files' });
    expect(button).not.toHaveAttribute('aria-required');
    expect(button).not.toHaveAttribute('aria-readonly');
    // Their meaning is kept: required -> hidden description, read-only -> read-only styling.
    expect(button).toHaveAccessibleDescription('Required');
    expect(button).toHaveAttribute('data-readonly', 'true');
    expect(zoneOf(container)).toHaveAttribute('data-readonly', 'true');
  });

  it("aria-required / aria-readonly 'false' are false, not truthy strings", () => {
    const { container } = render(<FileUpload aria-required="false" aria-readonly="false" />);
    const button = screen.getByRole('button', { name: 'Choose files' });
    expect(button).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByText('Required')).toBeNull();
    expect(button).not.toHaveAttribute('data-readonly');
    expect(zoneOf(container)).not.toHaveAttribute('data-readonly');
  });

  it('the native input is hidden, out of the tab order and has no name', () => {
    const { container } = render(<FileUpload accept=".pdf" multiple />);
    const input = nativeInput(container);
    expect(input).not.toBeVisible();
    expect(input).toHaveAttribute('tabindex', '-1');
    expect(input).not.toHaveAttribute('name');
    expect(input).toHaveAttribute('accept', '.pdf');
    expect(input).toHaveAttribute('multiple');
  });
});

describe('FileUpload: picker', () => {
  it('opens the native picker on click, Enter and Space', async () => {
    const { container } = render(<FileUpload />);
    const click = vi.spyOn(nativeInput(container), 'click');
    const u = user();
    await u.click(screen.getByRole('button', { name: 'Choose files' }));
    await u.keyboard('{Enter}');
    await u.keyboard(' ');
    expect(click).toHaveBeenCalledTimes(3);
  });

  it('reports the chosen files once per gesture and lists name and size', async () => {
    const onValueChange = vi.fn();
    const { container } = render(<FileUpload multiple locale="en" onValueChange={onValueChange} />);
    const files = [pdf('a.pdf', 1500), pdf('b.pdf', 2_500_000)];
    await user().upload(nativeInput(container), files);
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenCalledWith(files);
    const list = screen.getByRole('list', { name: 'Selected files' });
    expect(list).toHaveTextContent('a.pdf');
    expect(list).toHaveTextContent('1.5 kB');
    expect(list).toHaveTextContent('2.5 MB');
  });

  it('clears the native input after each change so the same file can be chosen again', async () => {
    const onValueChange = vi.fn();
    const { container } = render(<Controlled initial={[]} onValueChange={onValueChange} />);
    const input = nativeInput(container);
    const file = pdf();
    const u = user();
    await u.upload(input, file);
    expect(input.value).toBe('');
    await u.click(screen.getByRole('button', { name: 'Remove a.pdf' }));
    await u.upload(input, file);
    expect(onValueChange).toHaveBeenCalledTimes(3);
    expect(screen.getByText('a.pdf')).toBeInTheDocument();
  });

  it('validates the picker too: a rejected file goes to onReject, valid ones of the gesture still enter', async () => {
    const onValueChange = vi.fn();
    const onReject = vi.fn();
    const { container } = render(
      <FileUpload multiple accept=".pdf" onValueChange={onValueChange} onReject={onReject} />,
    );
    const good = pdf();
    const bad = txt();
    await user().upload(nativeInput(container), [bad, good]);
    expect(onValueChange).toHaveBeenCalledWith([good]);
    expect(onReject).toHaveBeenCalledTimes(1);
    expect(onReject).toHaveBeenCalledWith([{ file: bad, reason: 'type' }]);
  });

  it('a gesture of only rejected files calls onReject and not onValueChange', async () => {
    const onValueChange = vi.fn();
    const onReject = vi.fn();
    const { container } = render(<FileUpload accept=".pdf" maxSize={10} onValueChange={onValueChange} onReject={onReject} />);
    await user().upload(nativeInput(container), [txt()]);
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onReject).toHaveBeenCalledWith([{ file: expect.any(File), reason: 'type' }]);
    await user().upload(nativeInput(container), [pdf('big.pdf', 100)]);
    expect(onReject).toHaveBeenLastCalledWith([{ file: expect.any(File), reason: 'size' }]);
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('without multiple a new file replaces the previous one', async () => {
    const { container } = render(<FileUpload />);
    const u = user();
    await u.upload(nativeInput(container), pdf('a.pdf'));
    await u.upload(nativeInput(container), pdf('b.pdf'));
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('b.pdf')).toBeInTheDocument();
  });

  it('a 0-byte file is accepted and shown as 0 kB', async () => {
    const { container } = render(<FileUpload locale="en" />);
    await user().upload(nativeInput(container), new File([], 'empty.pdf', { type: 'application/pdf' }));
    expect(screen.getByRole('listitem')).toHaveTextContent('0 kB');
  });
});

describe('FileUpload: drop', () => {
  it('reports the dropped files once and validates them against accept', () => {
    const onValueChange = vi.fn();
    const onReject = vi.fn();
    const { container } = render(
      <FileUpload multiple accept=".pdf" onValueChange={onValueChange} onReject={onReject} />,
    );
    const good = pdf();
    const bad = txt('virus.exe');
    dropOn(zoneOf(container), [good, bad]);
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenCalledWith([good]);
    expect(onReject).toHaveBeenCalledWith([{ file: bad, reason: 'type' }]);
  });

  it('prevents the default of dragover and drop so the browser does not open the file', () => {
    const { container } = render(<FileUpload />);
    const zone = zoneOf(container);
    const dataTransfer = { types: ['Files'], files: [], items: [] };
    expect(fireEvent.dragOver(zone, { dataTransfer })).toBe(false);
    expect(fireEvent.drop(zone, { dataTransfer })).toBe(false);
  });

  it('ignores a drag of something that is not a file (no state, no callback, default not prevented)', () => {
    const onValueChange = vi.fn();
    const onReject = vi.fn();
    const { container } = render(<FileUpload onValueChange={onValueChange} onReject={onReject} />);
    const zone = zoneOf(container);
    const dataTransfer = { types: ['text/plain'], files: [], items: [] };
    fireEvent.dragEnter(zone, { dataTransfer });
    expect(zone).not.toHaveAttribute('data-dragging');
    expect(fireEvent.dragOver(zone, { dataTransfer })).toBe(true);
    fireEvent.drop(zone, { dataTransfer });
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onReject).not.toHaveBeenCalled();
  });

  it('skips folders and non-file items of a drop', () => {
    const onValueChange = vi.fn();
    const { container } = render(<FileUpload multiple onValueChange={onValueChange} />);
    const file = pdf();
    const folder = pdf('folder');
    const items = [
      { kind: 'file', getAsFile: () => file, webkitGetAsEntry: () => ({ isDirectory: false }) },
      { kind: 'file', getAsFile: () => folder, webkitGetAsEntry: () => ({ isDirectory: true }) },
      { kind: 'string', getAsFile: () => null },
    ];
    fireEvent.drop(zoneOf(container), { dataTransfer: { types: ['Files'], files: [file, folder], items } });
    expect(onValueChange).toHaveBeenCalledWith([file]);
  });

  it('data-dragging does not flicker over children (enter/leave counter) and clears on leave and on drop', () => {
    const { container } = render(<FileUpload />);
    const zone = zoneOf(container);
    const child = screen.getByRole('button', { name: 'Choose files' });
    const dataTransfer = { types: ['Files'], files: [], items: [] };
    fireEvent.dragEnter(zone, { dataTransfer });
    expect(zone).toHaveAttribute('data-dragging', 'true');
    fireEvent.dragEnter(child, { dataTransfer });
    fireEvent.dragLeave(zone, { dataTransfer });
    expect(zone).toHaveAttribute('data-dragging', 'true');
    fireEvent.dragLeave(child, { dataTransfer });
    expect(zone).not.toHaveAttribute('data-dragging');
    fireEvent.dragEnter(zone, { dataTransfer });
    dropOn(zone, []);
    expect(zone).not.toHaveAttribute('data-dragging');
  });

  it('a dragleave with empty dataTransfer.types (Safari/WebKit) still clears the drag state', () => {
    const { container } = render(<FileUpload />);
    const zone = zoneOf(container);
    const child = screen.getByRole('button', { name: 'Choose files' });
    fireEvent.dragEnter(zone, { dataTransfer: { types: ['Files'], files: [], items: [] } });
    fireEvent.dragEnter(child, { dataTransfer: { types: ['Files'], files: [], items: [] } });
    fireEvent.dragLeave(child, { dataTransfer: { types: [], files: [], items: [] } });
    expect(zone).toHaveAttribute('data-dragging', 'true');
    fireEvent.dragLeave(zone, { dataTransfer: { types: [], files: [], items: [] } });
    expect(zone).not.toHaveAttribute('data-dragging');
  });

  it('disabled: no drag state, the drop is ignored', () => {
    const onValueChange = vi.fn();
    const { container } = render(<FileUpload disabled onValueChange={onValueChange} />);
    const zone = zoneOf(container);
    fireEvent.dragEnter(zone, { dataTransfer: { types: ['Files'], files: [], items: [] } });
    expect(zone).not.toHaveAttribute('data-dragging');
    dropOn(zone, [pdf()]);
    expect(onValueChange).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Choose files' })).toBeDisabled();
  });
});

describe('FileUpload: remove, focus and announcement', () => {
  it('remove buttons have distinct names; removing reports the new list once', async () => {
    const onValueChange = vi.fn();
    const a = pdf('a.pdf');
    const b = pdf('b.pdf');
    render(<Controlled initial={[a, b]} multiple onValueChange={onValueChange} />);
    expect(screen.getByRole('button', { name: 'Remove a.pdf' })).toBeInTheDocument();
    await user().click(screen.getByRole('button', { name: 'Remove a.pdf' }));
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenCalledWith([b]);
  });

  it('removing the last file emits [] (not undefined)', async () => {
    const onValueChange = vi.fn();
    render(<Controlled initial={[pdf()]} onValueChange={onValueChange} />);
    await user().click(screen.getByRole('button', { name: 'Remove a.pdf' }));
    expect(onValueChange).toHaveBeenCalledWith([]);
  });

  it('moves the focus to the next Remove button, else the previous, else Choose files', async () => {
    render(<Controlled initial={[pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf')]} multiple />);
    const u = user();
    await u.click(screen.getByRole('button', { name: 'Remove b.pdf' }));
    expect(screen.getByRole('button', { name: 'Remove c.pdf' })).toHaveFocus();
    await u.click(screen.getByRole('button', { name: 'Remove c.pdf' }));
    expect(screen.getByRole('button', { name: 'Remove a.pdf' })).toHaveFocus();
    await u.click(screen.getByRole('button', { name: 'Remove a.pdf' }));
    expect(screen.getByRole('button', { name: 'Choose files' })).toHaveFocus();
  });

  it('keyboard removal keeps the focus inside the control', async () => {
    render(<Controlled initial={[pdf('a.pdf'), pdf('b.pdf')]} multiple />);
    const u = user();
    screen.getByRole('button', { name: 'Remove a.pdf' }).focus();
    await u.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Remove b.pdf' })).toHaveFocus();
    expect(document.body).not.toHaveFocus();
  });

  it('announces the count in a live region that is already mounted, only after user changes', async () => {
    const { container, rerender } = render(<FileUpload multiple value={[]} />);
    const status = screen.getByRole('status');
    expect(status).toBeEmptyDOMElement();
    // external change: nothing announced
    rerender(<FileUpload multiple value={[pdf('a.pdf')]} />);
    expect(status.textContent).toBe('');
    rerender(<FileUpload multiple />);
    await user().upload(nativeInput(container), [pdf('b.pdf'), pdf('c.pdf')]);
    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent?.trim()).toBe('2 files selected');
    await user().click(screen.getByRole('button', { name: 'Remove b.pdf' }));
    expect(status.textContent?.trim()).toBe('1 file selected');
    await user().click(screen.getByRole('button', { name: 'Remove c.pdf' }));
    expect(status.textContent?.trim()).toBe('No files selected');
  });

  it('the announcement text changes even when the count does not (replace in single mode)', async () => {
    const { container } = render(<FileUpload />);
    const status = screen.getByRole('status');
    const u = user();
    await u.upload(nativeInput(container), pdf('a.pdf'));
    const first = status.textContent;
    await u.upload(nativeInput(container), pdf('b.pdf'));
    expect(status.textContent).not.toBe(first);
    expect(status.textContent?.trim()).toBe('1 file selected');
  });

  it('labels are customisable', async () => {
    const { container } = render(
      <FileUpload
        labels={{ chooseFiles: 'Scegli', remove: (n) => `Togli ${n}`, selectedCount: (n) => `${n} file`, listLabel: 'File' }}
      />,
    );
    await user().upload(nativeInput(container), pdf());
    expect(screen.getByRole('button', { name: 'Scegli' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Togli a.pdf' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('1 file');
  });
});

describe('FileUpload: forced / locked / disabled', () => {
  const blockedField = (state: 'forced' | 'locked', children: ReactNode) => (
    <Field label="Docs" state={state} stateReason="Closed by contract">
      {children}
    </Field>
  );

  it.each(['forced', 'locked'] as const)('%s: focusable, opens nothing, ignores drop, no remove buttons, reason described', async (state) => {
    const onValueChange = vi.fn();
    const onReject = vi.fn();
    const { container } = render(
      blockedField(state, <FileUpload defaultValue={[pdf()]} onValueChange={onValueChange} onReject={onReject} />),
    );
    const button = screen.getByRole('button', { name: 'Docs' });
    const click = vi.spyOn(nativeInput(container), 'click');
    const u = user();
    await u.click(button);
    expect(button).toHaveFocus();
    await u.keyboard('{Enter}');
    await u.keyboard(' ');
    await u.click(screen.getByText('Docs'));
    expect(click).not.toHaveBeenCalled();
    dropOn(zoneOf(container), [pdf('new.pdf')]);
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onReject).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
    expect(screen.getByRole('listitem')).toHaveTextContent('a.pdf');
    expect(button).toHaveAccessibleDescription('Closed by contract');
    expect(button).not.toBeDisabled();
  });

  it.each(['forced', 'locked'] as const)('%s: the button and the area carry data-readonly (read-only styling), never aria-readonly', (state) => {
    const { container } = render(blockedField(state, <FileUpload />));
    const button = screen.getByRole('button', { name: 'Docs' });
    expect(button).toHaveAttribute('data-readonly', 'true');
    expect(button).not.toHaveAttribute('aria-readonly');
    expect(button).toHaveClass('border-dashed');
    expect(zoneOf(container)).toHaveAttribute('data-readonly', 'true');
  });

  it('an invalid Field marks the area data-invalid (error border); the default area is solid, forced / locked dashed (#729)', () => {
    const { container, rerender } = render(
      <Field label="Docs">
        <FileUpload />
      </Field>,
    );
    const zone = zoneOf(container);
    expect(zone).not.toHaveAttribute('data-invalid');
    expect(zone).toHaveClass('border-solid', 'data-[readonly=true]:border-dashed', 'data-[invalid=true]:not-data-[dragging=true]:border-rop-error');
    expect(zone).not.toHaveClass('border-dashed');
    rerender(
      <Field label="Docs" error="Attach the signed contract.">
        <FileUpload />
      </Field>,
    );
    expect(zoneOf(container)).toHaveAttribute('data-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Docs' })).toHaveAttribute('aria-invalid', 'true');
    rerender(
      <Field label="Docs" state="locked" stateReason="Closed by contract" error="Attach the signed contract.">
        <FileUpload />
      </Field>,
    );
    expect(zoneOf(container)).toHaveAttribute('data-invalid', 'true');
    expect(zoneOf(container)).toHaveAttribute('data-readonly', 'true');
  });

  it.each([false, 'false'] as const)('aria-invalid={%j} is not invalid: no data-invalid, alone or in a Field with no error (#729)', (value) => {
    const { container, rerender } = render(<FileUpload aria-label="Docs" aria-invalid={value} />);
    expect(zoneOf(container)).not.toHaveAttribute('data-invalid');
    rerender(
      <Field label="Docs">
        <FileUpload aria-invalid={value} />
      </Field>,
    );
    expect(zoneOf(container)).not.toHaveAttribute('data-invalid');
  });

  it.each([true, 'true', 'grammar', 'spelling'] as const)('aria-invalid={%j} is invalid: data-invalid, alone or in a Field with no error (#729)', (value) => {
    const { container, rerender } = render(<FileUpload aria-label="Docs" aria-invalid={value} />);
    expect(zoneOf(container)).toHaveAttribute('data-invalid', 'true');
    rerender(
      <Field label="Docs">
        <FileUpload aria-invalid={value} />
      </Field>,
    );
    expect(zoneOf(container)).toHaveAttribute('data-invalid', 'true');
  });

  it('default and disabled Field states have no read-only styling', () => {
    const { container, rerender } = render(
      <Field label="Docs">
        <FileUpload />
      </Field>,
    );
    expect(screen.getByRole('button', { name: 'Docs' })).not.toHaveAttribute('data-readonly');
    expect(zoneOf(container)).not.toHaveAttribute('data-readonly');
    rerender(
      <Field label="Docs" state="disabled">
        <FileUpload />
      </Field>,
    );
    expect(screen.getByRole('button', { name: 'Docs' })).not.toHaveAttribute('data-readonly');
    expect(zoneOf(container)).not.toHaveAttribute('data-readonly');
  });

  it('a change event while blocked (e.g. a stray input) changes nothing', () => {
    const onValueChange = vi.fn();
    const { container } = render(blockedField('locked', <FileUpload onValueChange={onValueChange} />));
    const input = nativeInput(container);
    Object.defineProperty(input, 'files', { configurable: true, value: [pdf()] });
    fireEvent.change(input);
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('a Field that becomes locked after mount blocks the next click and drop', async () => {
    const onValueChange = vi.fn();
    const { container, rerender } = render(
      <Field label="Docs">
        <FileUpload onValueChange={onValueChange} />
      </Field>,
    );
    rerender(blockedField('locked', <FileUpload onValueChange={onValueChange} />));
    const click = vi.spyOn(nativeInput(container), 'click');
    await user().click(screen.getByRole('button', { name: 'Docs' }));
    dropOn(zoneOf(container), [pdf()]);
    expect(click).not.toHaveBeenCalled();
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('disabled (Field state): the button is disabled and out of the tab order, no remove buttons', () => {
    render(
      <Field label="Docs" state="disabled" stateReason="Off">
        <FileUpload defaultValue={[pdf()]} />
      </Field>,
    );
    expect(screen.getByRole('button', { name: 'Docs' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
  });
});

describe('FileUpload: no echo, controlled and uncontrolled', () => {
  it.each([
    ['undefined', undefined],
    ['null', null],
    ['an empty array', [] as File[]],
  ])('value %s: no callback at mount nor when it changes afterwards', (_name, initial) => {
    const onValueChange = vi.fn();
    const onReject = vi.fn();
    const { rerender } = render(<FileUpload value={initial} onValueChange={onValueChange} onReject={onReject} />);
    rerender(<FileUpload value={[pdf()]} onValueChange={onValueChange} onReject={onReject} />);
    expect(screen.getByRole('listitem')).toHaveTextContent('a.pdf');
    rerender(<FileUpload value={initial} onValueChange={onValueChange} onReject={onReject} />);
    rerender(<FileUpload value={[]} onValueChange={onValueChange} onReject={onReject} />);
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onReject).not.toHaveBeenCalled();
  });

  it('value prop missing: no callback at mount, defaultValue is shown', () => {
    const onValueChange = vi.fn();
    render(<FileUpload defaultValue={[pdf()]} onValueChange={onValueChange} />);
    expect(screen.getByRole('listitem')).toHaveTextContent('a.pdf');
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('a controlled value the consumer does not update keeps the list of value', async () => {
    const onValueChange = vi.fn();
    const { container } = render(<FileUpload value={[]} onValueChange={onValueChange} />);
    await user().upload(nativeInput(container), pdf());
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('two identical files (same name, size, date): removing either keeps the focus on a Remove button, then on the next file', async () => {
    const u = user();
    // Controlled: the consumer can pass duplicates (the picker would not add them twice).
    render(<Controlled initial={[pdf('a.pdf'), pdf('a.pdf'), pdf('b.pdf')]} multiple />);
    await u.click(screen.getAllByRole('button', { name: 'Remove a.pdf' })[0]!);
    expect(screen.getAllByRole('button', { name: 'Remove a.pdf' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Remove a.pdf' })).toHaveFocus();
    await u.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Remove b.pdf' })).toHaveFocus();
    expect(document.body).not.toHaveFocus();
  });

  it('a refused removal followed by another change of the list is forgotten: a later list equal to the expected one does not steal the focus', async () => {
    const a = pdf('a.pdf');
    const b = pdf('b.pdf');
    const { rerender } = render(<FileUpload value={[a, b]} multiple />);
    await user().click(screen.getByRole('button', { name: 'Remove a.pdf' }));
    // The consumer ignored the removal, then changed the list for its own reasons.
    rerender(<FileUpload value={[a, b, pdf('c.pdf')]} multiple />);
    screen.getByRole('button', { name: 'Remove c.pdf' }).focus();
    // Much later the list happens to be what the old request expected: the focus stays where the user is.
    rerender(<FileUpload value={[b]} multiple />);
    expect(screen.queryByRole('button', { name: 'Remove b.pdf' })).not.toHaveFocus();
  });

  it('a stale focus request does not steal the focus when the consumer ignores a removal', async () => {
    render(<FileUpload value={[pdf('a.pdf'), pdf('b.pdf')]} multiple />);
    await user().click(screen.getByRole('button', { name: 'Remove a.pdf' }));
    expect(screen.getByRole('button', { name: 'Remove a.pdf' })).toHaveFocus();
  });
});

describe('FileUpload: native form reset', () => {
  it('an uncontrolled list returns to defaultValue without callbacks and clears the native input', async () => {
    const onValueChange = vi.fn();
    const initial = pdf('initial.pdf');
    const { container } = render(
      <form>
        <FileUpload multiple defaultValue={[initial]} onValueChange={onValueChange} />
        <button type="reset">Reset</button>
      </form>,
    );
    await user().upload(nativeInput(container), pdf('extra.pdf'));
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    onValueChange.mockClear();
    await user().click(screen.getByRole('button', { name: 'Reset' }));
    await settle();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('initial.pdf')).toBeInTheDocument();
    expect(onValueChange).not.toHaveBeenCalled();
    expect(nativeInput(container).value).toBe('');
  });

  it('without defaultValue a reset empties the list', async () => {
    const { container } = render(
      <form>
        <FileUpload multiple />
        <button type="reset">Reset</button>
      </form>,
    );
    await user().upload(nativeInput(container), pdf());
    await user().click(screen.getByRole('button', { name: 'Reset' }));
    await settle();
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('follows the form named by the `form` prop when it changes without a remount', async () => {
    const initial = pdf('initial.pdf');
    function Harness({ target }: { target: string }) {
      return (
        <>
          <form id="form-a" />
          <form id="form-b" />
          <FileUpload multiple form={target} defaultValue={[initial]} />
        </>
      );
    }
    const { container, rerender } = render(<Harness target="form-a" />);
    rerender(<Harness target="form-b" />);
    await user().upload(nativeInput(container), pdf('extra.pdf'));
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    // The old form no longer resets it.
    act(() => (container.querySelector('#form-a') as HTMLFormElement).reset());
    await settle();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    // The new one does.
    act(() => (container.querySelector('#form-b') as HTMLFormElement).reset());
    await settle();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('initial.pdf')).toBeInTheDocument();
  });

  it('a controlled list is not touched by a reset', async () => {
    const onValueChange = vi.fn();
    render(
      <form>
        <FileUpload value={[pdf()]} onValueChange={onValueChange} />
        <button type="reset">Reset</button>
      </form>,
    );
    await user().click(screen.getByRole('button', { name: 'Reset' }));
    await settle();
    expect(screen.getByRole('listitem')).toHaveTextContent('a.pdf');
    expect(onValueChange).not.toHaveBeenCalled();
  });
});
