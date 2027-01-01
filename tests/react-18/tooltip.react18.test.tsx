import { act, createRef, StrictMode, version } from 'react';
import { createRoot } from 'react-dom/client';
import { Button, Dialog, DialogContent, DialogTitle, DialogTrigger, Tooltip } from '../../packages/core/src';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has no ResizeObserver, which Radix's popper uses to measure the trigger and the content.
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let dispose: (() => void) | undefined;

function mount(element: React.ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(element));
  dispose = () => {
    act(() => root.unmount());
    container.remove();
  };
  return { container, rerender: (next: React.ReactElement) => act(() => root.render(next)) };
}

// React 18 takes a `ref` only through `forwardRef`: the element between Radix's trigger and the child must use it.
describe('Tooltip relationship on React 18', () => {
  afterEach(() => {
    dispose?.();
    vi.restoreAllMocks();
  });

  it('runs against React 18', () => {
    expect(version.startsWith('18.')).toBe(true);
  });

  it("forwards the ref, follows a change of relationship while open, keeps the child's own description", () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ref = createRef<HTMLButtonElement>();
    const at = (relationship: 'label' | 'description') => (
      <StrictMode>
        <Tooltip content="Delete" relationship={relationship} open>
          <Button ref={ref} aria-describedby="own">
            Delete
          </Button>
        </Tooltip>
      </StrictMode>
    );
    const { container, rerender } = mount(at('label'));
    const button = container.querySelector('button')!;
    expect(ref.current).toBe(button);
    expect(document.querySelector('[role="tooltip"]')).not.toBeNull();
    expect(button.getAttribute('aria-describedby')).toBe('own');
    rerender(at('description'));
    const id = document.querySelector('[role="tooltip"]')!.id;
    expect(button.getAttribute('aria-describedby')!.split(' ').sort()).toEqual(['own', id].sort());
    expect(container.querySelector('button')).toBe(button);
    rerender(at('label'));
    expect(button.getAttribute('aria-describedby')).toBe('own');
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('a nested asChild trigger still gets the ref and the handlers', () => {
    const ref = createRef<HTMLButtonElement>();
    const { container } = mount(
      <Dialog>
        <Tooltip content="Delete" relationship="label">
          <DialogTrigger asChild>
            <Button ref={ref}>Delete</Button>
          </DialogTrigger>
        </Tooltip>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Confirm</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    const button = container.querySelector('button')!;
    expect(ref.current).toBe(button);
    act(() => button.click());
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });
});
