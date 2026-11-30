import { createRef, useState } from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ObjectPage } from './ObjectPage';
import { ObjectPageFooter } from './ObjectPageFooter';
import { ObjectPageHeader } from './ObjectPageHeader';
import { ObjectPageSection } from './ObjectPageSection';

afterEach(() => vi.restoreAllMocks());

const slotOf = (container: HTMLElement) => container.querySelector('[data-object-page-footer-slot]') as HTMLElement;
const footerOf = (container: HTMLElement) => container.querySelector('[data-object-page-footer]') as HTMLElement;

describe('ObjectPageFooter placement', () => {
  it('goes to the slot below the scroller even when written before the sections', () => {
    const { container } = render(
      <ObjectPage>
        <ObjectPageFooter visible>
          <button>Salva</button>
        </ObjectPageFooter>
        <ObjectPageHeader title="Fattura" />
        <ObjectPageSection id="a" title="A">
          x
        </ObjectPageSection>
      </ObjectPage>,
    );
    const scroller = container.querySelector('[data-object-page-scroller]') as HTMLElement;
    expect(slotOf(container).contains(footerOf(container))).toBe(true);
    expect(scroller.contains(footerOf(container))).toBe(false);
    expect(scroller.nextElementSibling).toBe(slotOf(container));
  });

  it('is a region with the default name, holding the actions', () => {
    render(
      <ObjectPage>
        <ObjectPageFooter visible>
          <button>Salva</button>
        </ObjectPageFooter>
      </ObjectPage>,
    );
    const region = screen.getByRole('region', { name: 'Save actions' });
    expect(region).toContainElement(screen.getByRole('button', { name: 'Salva' }));
  });

  it('takes a custom label', () => {
    render(
      <ObjectPage>
        <ObjectPageFooter visible label="Azioni salvataggio" />
      </ObjectPage>,
    );
    expect(screen.getByRole('region', { name: 'Azioni salvataggio' })).toBeInTheDocument();
  });

  it('declares the room of the actions row with a CSS variable, hidden or not', () => {
    const { container, rerender } = render(
      <ObjectPage>
        <ObjectPageFooter visible={false} />
      </ObjectPage>,
    );
    expect(footerOf(container).className).toContain('[--rop-object-page-footer-height:3.5rem]');
    rerender(
      <ObjectPage>
        <ObjectPageFooter visible />
      </ObjectPage>,
    );
    expect(footerOf(container).className).toContain('[--rop-object-page-footer-height:3.5rem]');
  });

  it('forwards the ref to the footer element', () => {
    const ref = createRef<HTMLDivElement>();
    const { container } = render(
      <ObjectPage>
        <ObjectPageFooter ref={ref} visible />
      </ObjectPage>,
    );
    expect(ref.current).toBe(footerOf(container));
  });
});

describe('ObjectPageFooter hidden', () => {
  it('is mounted from the first render, inert and out of the accessibility tree', () => {
    const { container } = render(
      <ObjectPage>
        <ObjectPageFooter visible={false}>
          <button>Salva</button>
        </ObjectPageFooter>
      </ObjectPage>,
    );
    const footer = footerOf(container);
    expect(footer).toHaveAttribute('inert');
    expect(footer).toHaveClass('invisible');
    // Out of the accessibility tree comes from `visibility: hidden`, which jsdom (no stylesheet) does not
    // apply: e2e/object-page-footer.spec.ts checks it in a real browser.
  });

  it('puts inert on and off with `visible`', () => {
    const { container, rerender } = render(
      <ObjectPage>
        <ObjectPageFooter visible={false} />
      </ObjectPage>,
    );
    expect(footerOf(container)).toHaveAttribute('inert');
    rerender(
      <ObjectPage>
        <ObjectPageFooter visible />
      </ObjectPage>,
    );
    expect(footerOf(container)).not.toHaveAttribute('inert');
    expect(footerOf(container)).not.toHaveClass('invisible');
    rerender(
      <ObjectPage>
        <ObjectPageFooter visible={false} />
      </ObjectPage>,
    );
    expect(footerOf(container)).toHaveAttribute('inert');
  });

  it('keeps the same element (no remount) when `visible` changes', () => {
    const { container, rerender } = render(
      <ObjectPage>
        <ObjectPageFooter visible={false} />
      </ObjectPage>,
    );
    const before = footerOf(container);
    rerender(
      <ObjectPage>
        <ObjectPageFooter visible />
      </ObjectPage>,
    );
    expect(footerOf(container)).toBe(before);
  });
});

function Demo({ withHeader = true }: { withHeader?: boolean }) {
  const [visible, setVisible] = useState(true);
  return (
    <ObjectPage>
      {withHeader ? <ObjectPageHeader title="Fattura 2026/0142" /> : null}
      <ObjectPageFooter visible={visible}>
        <button onClick={() => setVisible(false)}>Salva</button>
      </ObjectPageFooter>
      <button onClick={() => setVisible(true)}>Modifica</button>
    </ObjectPage>
  );
}

describe('ObjectPageFooter focus', () => {
  it('moves the focus to the header title when it hides with the focus inside', async () => {
    render(<Demo />);
    await userEvent.click(screen.getByRole('button', { name: 'Salva' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Fattura 2026/0142' })).toHaveFocus();
    expect(document.body).not.toHaveFocus();
  });

  it('moves the focus to the page root when there is no header', async () => {
    const { container } = render(<Demo withHeader={false} />);
    await userEvent.click(screen.getByRole('button', { name: 'Salva' }));
    expect(container.firstElementChild).toHaveFocus();
    expect(container.firstElementChild).toHaveAttribute('tabindex', '-1');
    // The root is focusable only while it holds the focus.
    await userEvent.click(screen.getByRole('button', { name: 'Modifica' }));
    expect(container.firstElementChild).not.toHaveAttribute('tabindex');
  });

  it('does not touch the focus when it was somewhere else', async () => {
    const page = (visible: boolean) => (
      <ObjectPage>
        <ObjectPageHeader title="Fattura" />
        <ObjectPageFooter visible={visible}>
          <button>Salva</button>
        </ObjectPageFooter>
        <button>Altrove</button>
      </ObjectPage>
    );
    const { rerender } = render(page(true));
    const other = screen.getByRole('button', { name: 'Altrove' });
    other.focus();
    rerender(page(false));
    expect(other).toHaveFocus();
  });

  it('moves the focus out when the footer unmounts with the focus inside', async () => {
    function Unmounting() {
      const [on, setOn] = useState(true);
      return (
        <ObjectPage>
          <ObjectPageHeader title="Fattura" />
          {on ? (
            <ObjectPageFooter visible>
              <button onClick={() => setOn(false)}>Salva</button>
            </ObjectPageFooter>
          ) : null}
        </ObjectPage>
      );
    }
    render(<Unmounting />);
    await userEvent.click(screen.getByRole('button', { name: 'Salva' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });
});

describe('ObjectPageFooter message', () => {
  it('keeps a status live region mounted with no message', () => {
    const { container } = render(
      <ObjectPage>
        <ObjectPageFooter visible />
      </ObjectPage>,
    );
    const status = container.querySelector('[data-object-page-footer-message]') as HTMLElement;
    expect(status).toHaveAttribute('role', 'status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toBeEmptyDOMElement();
  });

  it('shows an info message on one line, with the tone name for assistive technology', () => {
    render(
      <ObjectPage>
        <ObjectPageFooter visible message="Salvataggio non riuscito" messageTone="info" />
      </ObjectPage>,
    );
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Information: Salvataggio non riuscito');
    const text = screen.getByText('Salvataggio non riuscito');
    expect(text).toHaveClass('whitespace-nowrap', 'text-ellipsis');
  });

  it('colours the icon by tone', () => {
    const { rerender } = render(
      <ObjectPage>
        <ObjectPageFooter visible message="x" messageTone="error" />
      </ObjectPage>,
    );
    expect(screen.getByRole('status').innerHTML).toContain('text-rop-error');
    rerender(
      <ObjectPage>
        <ObjectPageFooter visible message="x" messageTone="success" />
      </ObjectPage>,
    );
    expect(screen.getByRole('status').innerHTML).toContain('text-rop-success');
    expect(screen.getByRole('status')).toHaveTextContent('Success: x');
  });

  it('takes a custom tone label', () => {
    render(
      <ObjectPage>
        <ObjectPageFooter visible message="x" toneLabel="Fallito" />
      </ObjectPage>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Fallito: x');
  });
});

describe('ObjectPageFooter props', () => {
  it('does not leak its own props to the DOM', () => {
    const { container } = render(
      <ObjectPage>
        <ObjectPageFooter visible message="m" messageTone="error" toneLabel="t" label="l" />
      </ObjectPage>,
    );
    const footer = footerOf(container);
    for (const name of ['visible', 'message', 'messagetone', 'tonelabel']) {
      expect(footer.hasAttribute(name)).toBe(false);
    }
    expect(container.innerHTML).not.toMatch(/messageTone|toneLabel/);
  });

  it('lets className win over the defaults and passes HTML props on', () => {
    const { container } = render(
      <ObjectPage>
        <ObjectPageFooter visible className="bg-red-500 px-2" data-testid="f" />
      </ObjectPage>,
    );
    const footer = footerOf(container);
    expect(footer).toHaveClass('bg-red-500', 'px-2');
    expect(footer).not.toHaveClass('bg-rop-surface');
    expect(footer).not.toHaveClass('px-4');
    expect(footer).toHaveAttribute('data-testid', 'f');
  });
});

describe('ObjectPageFooter errors and duplicates', () => {
  it('throws in development outside an ObjectPage', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<ObjectPageFooter visible />)).toThrow(/must be rendered inside an <ObjectPage>/);
  });

  it('warns about a second footer and renders only the first', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { container } = render(
      <ObjectPage>
        <ObjectPageFooter visible label="Primo" />
        <ObjectPageFooter visible label="Secondo" />
      </ObjectPage>,
    );
    expect(container.querySelectorAll('[data-object-page-footer]')).toHaveLength(1);
    expect(screen.getByRole('region', { name: 'Primo' })).toBeInTheDocument();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('only one footer'));
  });

  it('renders the second footer once the first is gone', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { rerender } = render(
      <ObjectPage>
        <ObjectPageFooter visible label="Primo" />
        <ObjectPageFooter visible label="Secondo" />
      </ObjectPage>,
    );
    rerender(
      <ObjectPage>
        <ObjectPageFooter visible label="Secondo" />
      </ObjectPage>,
    );
    expect(screen.getByRole('region', { name: 'Secondo' })).toBeInTheDocument();
  });
});

// #789: an error message is never truncated: two lines, then an inline "Show details".
describe('ObjectPageFooter error details', () => {
  const observers: Array<{ cb: () => void; target?: Element; disconnected: boolean }> = [];
  let sizes = { scroll: 40, client: 40 };

  beforeEach(() => {
    observers.length = 0;
    sizes = { scroll: 40, client: 40 };
    vi.stubGlobal(
      'ResizeObserver',
      class {
        record: { cb: () => void; target?: Element; disconnected: boolean };
        constructor(cb: () => void) {
          this.record = { cb, disconnected: false };
          observers.push(this.record);
        }
        observe(target: Element) {
          this.record.target = target;
        }
        disconnect() {
          this.record.disconnected = true;
        }
        unobserve() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => sizes.scroll);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => sizes.client);
  });
  afterEach(() => vi.unstubAllGlobals());

  const LONG = 'Save failed: the server rejected the change because the invoice was updated by another user.';
  const page = (message: React.ReactNode, tone: 'error' | 'info' | 'success' = 'error', extra = {}) => (
    <ObjectPage>
      <ObjectPageFooter visible message={message} messageTone={tone} {...extra}>
        <button>Save</button>
      </ObjectPageFooter>
    </ObjectPage>
  );

  it('wraps the message (no nowrap, no ellipsis) and clamps it to two lines', () => {
    render(page(LONG));
    const text = screen.getByText(LONG);
    expect(text).not.toHaveClass('whitespace-nowrap');
    expect(text).not.toHaveClass('text-ellipsis');
    expect(text).toHaveClass('line-clamp-2');
  });

  it('renders no button while the text fits in two lines', () => {
    render(page('Short error'));
    expect(screen.queryByRole('button', { name: 'Show details' })).toBeNull();
  });

  it('renders the button only when the text is really clamped, and measures again on resize', () => {
    sizes = { scroll: 60, client: 40 };
    render(page(LONG));
    expect(screen.getByRole('button', { name: 'Show details' })).toBeInTheDocument();
    sizes = { scroll: 40, client: 40 };
    act(() => observers.at(-1)!.cb());
    expect(screen.queryByRole('button', { name: 'Show details' })).toBeNull();
  });

  it('does not loop: a resize notification with the same result renders nothing more', () => {
    sizes = { scroll: 60, client: 40 };
    render(page(LONG));
    const count = observers.length;
    act(() => observers.at(-1)!.cb());
    act(() => observers.at(-1)!.cb());
    expect(observers.length).toBe(count);
  });

  it('toggles with aria-expanded, aria-controls on the message, and keeps the focus on the button', async () => {
    sizes = { scroll: 80, client: 40 };
    const user = userEvent.setup();
    render(page(LONG));
    const button = screen.getByRole('button', { name: 'Show details' });
    const text = screen.getByText(LONG);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveAttribute('aria-controls', text.id);
    await user.click(button);
    const hide = screen.getByRole('button', { name: 'Hide details' });
    expect(hide).toBe(button);
    expect(hide).toHaveAttribute('aria-expanded', 'true');
    expect(hide).toHaveFocus();
    expect(text).not.toHaveClass('line-clamp-2');
    // Only the text scrolls (a focus stop for the keyboard); the footer itself does not.
    expect(text).toHaveClass('overflow-y-auto');
    expect(text).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('region', { name: 'Save actions' })).not.toHaveClass('overflow-y-auto');
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Show details' })).toHaveFocus();
    expect(text).toHaveClass('line-clamp-2');
    await user.keyboard(' ');
    expect(screen.getByRole('button', { name: 'Hide details' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('keeps the button out of the live region, whose text is the tone and the full message', () => {
    sizes = { scroll: 80, client: 40 };
    render(page(LONG));
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent(`Error: ${LONG}`);
    expect(status).not.toHaveTextContent('Show details');
    expect(status.contains(screen.getByRole('button', { name: 'Show details' }))).toBe(false);
  });

  it('collapses the details when the message changes, keeping the focus on the button', async () => {
    sizes = { scroll: 80, client: 40 };
    const user = userEvent.setup();
    const { rerender } = render(page(LONG));
    await user.click(screen.getByRole('button', { name: 'Show details' }));
    expect(screen.getByRole('button', { name: 'Hide details' })).toHaveAttribute('aria-expanded', 'true');
    rerender(page(`${LONG} And more detail than before.`));
    const button = screen.getByRole('button', { name: 'Show details' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
  });

  it('moves the focus to the message when the button goes away under it', async () => {
    sizes = { scroll: 80, client: 40 };
    const user = userEvent.setup();
    const { rerender } = render(page(LONG));
    await user.click(screen.getByRole('button', { name: 'Show details' }));
    sizes = { scroll: 40, client: 40 };
    rerender(page('Short now'));
    expect(screen.queryByRole('button', { name: /details/ })).toBeNull();
    expect(screen.getByText('Short now')).toHaveFocus();
  });

  for (const expand of [false, true]) {
    for (const [name, next, tone, expected] of [
      ['info', 'Heads up', 'info', (): HTMLElement => screen.getByText('Heads up')],
      ['success', 'Saved', 'success', (): HTMLElement => screen.getByText('Saved')],
      ['no message', null, 'error', (): HTMLElement => screen.getByRole('region', { name: 'Save actions' })],
    ] as const) {
      it(`the focus never falls to <body> when the details control goes away (${expand ? 'expanded' : 'collapsed'}): ${name}`, async () => {
        sizes = { scroll: 80, client: 40 };
        const user = userEvent.setup();
        const { rerender } = render(page(LONG));
        if (expand) await user.click(screen.getByRole('button', { name: 'Show details' }));
        screen.getByRole('button', { name: /details/ }).focus();
        rerender(page(next, tone));
        expect(screen.queryByRole('button', { name: /details/ })).toBeNull();
        expect(expected()).toHaveFocus();
      });
    }
  }

  it('the open text fades while more is below, and not at the end of the scroll (updated on scroll)', async () => {
    sizes = { scroll: 80, client: 40 };
    const user = userEvent.setup();
    const { container } = render(page(LONG));
    const text = () => container.querySelector<HTMLElement>('[data-object-page-footer-text]')!;
    expect(text()).not.toHaveAttribute('data-more');
    await user.click(screen.getByRole('button', { name: 'Show details' }));
    expect(text()).toHaveAttribute('data-more');
    act(() => {
      text().scrollTop = 40;
      text().dispatchEvent(new Event('scroll'));
    });
    expect(text()).not.toHaveAttribute('data-more');
    act(() => {
      text().scrollTop = 0;
      text().dispatchEvent(new Event('scroll'));
    });
    expect(text()).toHaveAttribute('data-more');
    await user.click(screen.getByRole('button', { name: 'Hide details' }));
    expect(text()).not.toHaveAttribute('data-more');
  });

  it('takes custom labels', async () => {
    sizes = { scroll: 80, client: 40 };
    const user = userEvent.setup();
    render(page(LONG, 'error', { showDetailsLabel: 'Mostra', hideDetailsLabel: 'Nascondi' }));
    await user.click(screen.getByRole('button', { name: 'Mostra' }));
    expect(screen.getByRole('button', { name: 'Nascondi' })).toBeInTheDocument();
  });

  it('leaves info and success on one truncated line, with no details button', () => {
    sizes = { scroll: 80, client: 40 };
    for (const tone of ['info', 'success'] as const) {
      const { unmount } = render(page(LONG, tone));
      expect(screen.getByText(LONG)).toHaveClass('whitespace-nowrap', 'text-ellipsis');
      expect(screen.queryByRole('button', { name: /details/ })).toBeNull();
      unmount();
    }
  });

  it('caps the expanded text at 40% of the visual viewport, following its resize', async () => {
    sizes = { scroll: 80, client: 40 };
    const listeners = new Set<() => void>();
    const vv = { height: 500, addEventListener: (_: string, l: () => void) => listeners.add(l), removeEventListener: (_: string, l: () => void) => listeners.delete(l) };
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    const user = userEvent.setup();
    const { container } = render(page(LONG));
    const bar = footerOf(container);
    expect(bar.style.getPropertyValue('--rop-object-page-footer-cap')).toBe('');
    await user.click(screen.getByRole('button', { name: 'Show details' }));
    expect(bar.style.getPropertyValue('--rop-object-page-footer-cap')).toBe('200px');
    vv.height = 300;
    act(() => listeners.forEach((l) => l()));
    expect(bar.style.getPropertyValue('--rop-object-page-footer-cap')).toBe('120px');
    await user.click(screen.getByRole('button', { name: 'Hide details' }));
    expect(bar.style.getPropertyValue('--rop-object-page-footer-cap')).toBe('');
    expect(listeners.size).toBe(0);
    Reflect.deleteProperty(window, 'visualViewport');
  });

  it('keeps a link inside the message reachable', () => {
    sizes = { scroll: 80, client: 40 };
    render(page(<>Save failed. <a href="/help">Read the help</a></>));
    expect(screen.getByRole('link', { name: 'Read the help' })).toBeInTheDocument();
  });

  it('below 640px the message row reserves no height: only a message gives it room (the bar grows upward)', () => {
    const { container, rerender } = render(page(null));
    const row = () => container.querySelector('[data-object-page-footer-message]')!.parentElement!;
    const status = () => container.querySelector('[data-object-page-footer-message]')!;
    for (const cls of ['h-[4.5rem]', 'h-10', 'h-[2.5rem]']) expect(row()).not.toHaveClass(cls);
    expect(status()).not.toHaveClass('h-10');
    expect(status()).not.toHaveClass('pt-2');
    rerender(page('One line', 'info'));
    expect(status()).toHaveClass('pt-2');
    rerender(page(LONG));
    expect(row()).not.toHaveClass('h-[4.5rem]');
  });
});
