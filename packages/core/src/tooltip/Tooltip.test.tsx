import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, forwardRef, StrictMode, useState, type ButtonHTMLAttributes } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Button } from '../button/Button';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '../dialog/Dialog';
import { Tooltip, TooltipProvider } from './Tooltip';

beforeAll(() => {
  // jsdom has no ResizeObserver, which Radix's popper uses to measure the trigger and the content.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const queryTooltip = () => screen.queryByRole('tooltip');

describe('Tooltip: opens only on real gestures', () => {
  it('opens on hover and describes the trigger while open', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Elimina riga" delayDuration={0}>
        <Button size="icon-xs" aria-label="Elimina riga">
          x
        </Button>
      </Tooltip>,
    );
    const trigger = screen.getByRole('button', { name: 'Elimina riga' });
    expect(queryTooltip()).toBeNull();
    expect(trigger).not.toHaveAttribute('aria-describedby');
    await user.hover(trigger);
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('Elimina riga');
    expect(trigger.getAttribute('aria-describedby')).toBe(tooltip.id);
    // Radix keeps it open while the pointer is inside the grace area towards the tooltip (it is
    // hoverable); a pointer move elsewhere closes it.
    await user.unhover(trigger);
    await user.pointer({ target: document.body, coords: { clientX: 900, clientY: 900 } });
    await waitFor(() => expect(queryTooltip()).toBeNull());
    expect(trigger).not.toHaveAttribute('aria-describedby');
  });

  it('opens when the focus arrives by Tab and closes when it leaves', async () => {
    const user = userEvent.setup();
    render(
      <>
        <button>prima</button>
        <Tooltip content="Aiuto">
          <Button>Con tooltip</Button>
        </Tooltip>
      </>,
    );
    await user.tab();
    expect(queryTooltip()).toBeNull();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Con tooltip' })).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Aiuto');
    await user.tab({ shift: true });
    await act(async () => undefined);
    expect(queryTooltip()).toBeNull();
  });

  it('never opens at mount, with autoFocus, or on a programmatic focus()', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Aiuto" delayDuration={0}>
        {/* eslint-disable-next-line jsx-a11y/no-autofocus -- the autoFocus trigger is the case under test */}
        <Button autoFocus>Auto</Button>
      </Tooltip>,
    );
    const button = screen.getByRole('button', { name: 'Auto' });
    expect(button).toHaveFocus();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(queryTooltip()).toBeNull();

    act(() => button.blur());
    act(() => button.focus());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(queryTooltip()).toBeNull();

    // The same button reached with the keyboard does open it.
    act(() => button.blur());
    await user.tab();
    expect(button).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
  });

  it('a focus() right after a non-navigation key (Enter) does not open it', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Button onClick={() => document.getElementById('target')?.focus()}>Sposta il fuoco</Button>
        <Tooltip content="Aiuto" delayDuration={0}>
          <Button id="target">Bersaglio</Button>
        </Tooltip>
      </>,
    );
    await user.tab();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Bersaglio' })).toHaveFocus();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(queryTooltip()).toBeNull();
  });

  it('a panel opened by ArrowDown whose autoFocus lands on a trigger does not open it', async () => {
    const user = userEvent.setup();
    function Menu() {
      const [open, setOpen] = useState(false);
      return (
        <>
          {/* Another tooltip, already mounted: the key tracking must not depend on it being the first. */}
          <Tooltip content="Altro" delayDuration={0}>
            <Button>Altro</Button>
          </Tooltip>
          <button onKeyDown={(e) => e.key === 'ArrowDown' && setOpen(true)}>Menu</button>
          {open && (
            <Tooltip content="Dentro il menu" delayDuration={0}>
              {/* eslint-disable-next-line jsx-a11y/no-autofocus -- the autoFocus trigger is the case under test */}
              <Button autoFocus>Prima voce</Button>
            </Tooltip>
          )}
        </>
      );
    }
    render(<Menu />);
    screen.getByRole('button', { name: 'Menu' }).focus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('button', { name: 'Prima voce' })).toHaveFocus();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(queryTooltip()).toBeNull();
  });

  it('arrow keys moving the focus between triggers that already exist do open the tooltip', async () => {
    const user = userEvent.setup();
    function Toolbar() {
      const [refs] = useState(() => [createRef<HTMLButtonElement>(), createRef<HTMLButtonElement>()]);
      return (
        <div
          role="toolbar"
          aria-label="Azioni"
          onKeyDown={(e) => e.key === 'ArrowRight' && refs[1]!.current?.focus()}
        >
          <Tooltip content="Uno" delayDuration={0}>
            <Button ref={refs[0]}>Uno</Button>
          </Tooltip>
          <Tooltip content="Due" delayDuration={0}>
            <Button ref={refs[1]} tabIndex={-1}>
              Due
            </Button>
          </Tooltip>
        </div>
      );
    }
    render(<Toolbar />);
    await user.tab();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: 'Due' })).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Due');
  });

  it('a click closes it and its focus does not reopen it', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Tooltip content="Aiuto" delayDuration={0}>
        <Button onClick={onClick}>Azione</Button>
      </Tooltip>,
    );
    const button = screen.getByRole('button', { name: 'Azione' });
    await user.hover(button);
    await screen.findByRole('tooltip');
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    await act(async () => undefined);
    expect(queryTooltip()).toBeNull();
  });
});

describe('Tooltip: empty content', () => {
  for (const [label, content] of [
    ['empty string', ''],
    ['whitespace', '   '],
    ['null', null],
    ['undefined', undefined],
    ['false', false],
  ] as const) {
    it(`${label}: no tooltip and no aria-describedby`, async () => {
      const user = userEvent.setup();
      render(
        <Tooltip content={content} delayDuration={0}>
          <Button>Vuoto</Button>
        </Tooltip>,
      );
      const button = screen.getByRole('button', { name: 'Vuoto' });
      await user.hover(button);
      await user.tab();
      await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
      expect(queryTooltip()).toBeNull();
      expect(button).not.toHaveAttribute('aria-describedby');
    });
  }

  it('an empty-content trigger does not make the next tooltip of the provider skip its delay', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider delayDuration={400}>
        <Tooltip content="">
          <Button>Vuoto</Button>
        </Tooltip>
        <Tooltip content="Pieno">
          <Button>Pieno</Button>
        </Tooltip>
      </TooltipProvider>,
    );
    await user.hover(screen.getByRole('button', { name: 'Vuoto' }));
    await user.unhover(screen.getByRole('button', { name: 'Vuoto' }));
    await user.hover(screen.getByRole('button', { name: 'Pieno' }));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(queryTooltip()).toBeNull();
    expect(await screen.findByRole('tooltip', undefined, { timeout: 1500 })).toHaveTextContent('Pieno');
  });

  it('a missing child (false, null) renders nothing and does not throw', () => {
    expect(() =>
      render(
        <>
          <Tooltip content="x">{false as const}</Tooltip>
          <Tooltip content="x">{null}</Tooltip>
        </>,
      ),
    ).not.toThrow();
    expect(queryTooltip()).toBeNull();
  });

  it('content that becomes empty while open closes the tooltip', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <Tooltip content="Testo" delayDuration={0}>
        <Button>Cambia</Button>
      </Tooltip>,
    );
    const button = screen.getByRole('button', { name: 'Cambia' });
    await user.hover(button);
    await screen.findByRole('tooltip');
    rerender(
      <Tooltip content="" delayDuration={0}>
        <Button>Cambia</Button>
      </Tooltip>,
    );
    expect(queryTooltip()).toBeNull();
    expect(button).not.toHaveAttribute('aria-describedby');
  });

  it('content that changes while open updates the text', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <Tooltip content="Uno" delayDuration={0}>
        <Button>Testo</Button>
      </Tooltip>,
    );
    await user.hover(screen.getByRole('button', { name: 'Testo' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Uno');
    rerender(
      <Tooltip content="Due" delayDuration={0}>
        <Button>Testo</Button>
      </Tooltip>,
    );
    expect(screen.getByRole('tooltip')).toHaveTextContent('Due');
  });
});

describe('Tooltip: disabled trigger', () => {
  it('by default a disabled trigger gets no tooltip and stays out of the tab order wrapper', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <Tooltip content="Motivo" delayDuration={0}>
        <Button disabled>Disattivo</Button>
      </Tooltip>,
    );
    const button = screen.getByRole('button', { name: 'Disattivo' });
    await user.hover(button);
    await user.tab();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
    expect(queryTooltip()).toBeNull();
    expect(button).not.toHaveAttribute('aria-describedby');
    expect(container.querySelector('span[tabindex]')).toBeNull();
  });

  it('with disabledTriggerFocusable a focusable span is the trigger and opens it by keyboard', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <Tooltip content="Motivo" disabledTriggerFocusable>
        <Button disabled>Disattivo</Button>
      </Tooltip>,
    );
    const span = container.querySelector<HTMLElement>('span[tabindex="0"]');
    expect(span).not.toBeNull();
    expect(span).toContainElement(screen.getByRole('button', { name: 'Disattivo' }));
    await user.tab();
    expect(span).toHaveFocus();
    const tooltip = await screen.findByRole('tooltip');
    expect(span!.getAttribute('aria-describedby')).toBe(tooltip.id);
  });

  it('disabledTriggerFocusable does not wrap an enabled trigger', () => {
    const { container } = render(
      <Tooltip content="Motivo" disabledTriggerFocusable>
        <Button>Attivo</Button>
      </Tooltip>,
    );
    expect(container.querySelector('span[tabindex]')).toBeNull();
  });

  it('a tooltip open when the trigger becomes disabled is closed, and does not come back', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <Tooltip content="Motivo" delayDuration={0}>
        <Button>Stato</Button>
      </Tooltip>,
    );
    await user.hover(screen.getByRole('button', { name: 'Stato' }));
    await screen.findByRole('tooltip');
    rerender(
      <Tooltip content="Motivo" delayDuration={0}>
        <Button disabled>Stato</Button>
      </Tooltip>,
    );
    expect(queryTooltip()).toBeNull();
    rerender(
      <Tooltip content="Motivo" delayDuration={0}>
        <Button>Stato</Button>
      </Tooltip>,
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
    expect(queryTooltip()).toBeNull();
  });
});

describe('Tooltip: provider', () => {
  it('works with no TooltipProvider (supplies its own)', async () => {
    const user = userEvent.setup();
    expect(() =>
      render(
        <Tooltip content="Senza provider" delayDuration={0}>
          <Button>Solo</Button>
        </Tooltip>,
      ),
    ).not.toThrow();
    await user.hover(screen.getByRole('button', { name: 'Solo' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Senza provider');
  });

  it('works inside a TooltipProvider', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider delayDuration={0}>
        <Tooltip content="Con provider">
          <Button>Dentro</Button>
        </Tooltip>
      </TooltipProvider>,
    );
    await user.hover(screen.getByRole('button', { name: 'Dentro' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Con provider');
  });
});

describe('Tooltip: controlled', () => {
  it('open={true} shows it and Escape asks to close through onOpenChange', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <Tooltip content="Fisso" open onOpenChange={onOpenChange}>
        <Button>Controllato</Button>
      </Tooltip>,
    );
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Fisso');
    await user.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    // Controlled: it stays open until the consumer says otherwise.
    expect(queryTooltip()).not.toBeNull();
  });

  it('open={false} ignores hover but reports the request', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <Tooltip content="Chiuso" open={false} onOpenChange={onOpenChange} delayDuration={0}>
        <Button>Controllato</Button>
      </Tooltip>,
    );
    await user.hover(screen.getByRole('button', { name: 'Controllato' }));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(queryTooltip()).toBeNull();
  });
});

describe('Tooltip: asChild and no leak', () => {
  it('preserves the child ref and its handlers', async () => {
    const user = userEvent.setup();
    const ref = createRef<HTMLButtonElement>();
    const onClick = vi.fn();
    const onFocus = vi.fn();
    render(
      <Tooltip content="Ref">
        <Button ref={ref} onClick={onClick} onFocus={onFocus}>
          Mio
        </Button>
      </Tooltip>,
    );
    const button = screen.getByRole('button', { name: 'Mio' });
    expect(ref.current).toBe(button);
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onFocus).toHaveBeenCalledTimes(1);
  });

  it('does not leak wrapper props onto the trigger or the content', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip
        content="Contenuto"
        side="bottom"
        align="start"
        sideOffset={9}
        delayDuration={0}
        onOpenChange={() => undefined}
        disabledTriggerFocusable
      >
        <Button aria-label="Nome">i</Button>
      </Tooltip>,
    );
    const trigger = screen.getByRole('button', { name: 'Nome' });
    await user.hover(trigger);
    const tooltip = await screen.findByRole('tooltip');
    const forbidden = [
      'content',
      'side',
      'align',
      'sideoffset',
      'delayduration',
      'open',
      'onopenchange',
      'disabledtriggerfocusable',
      'collisionpadding',
      'aschild',
    ];
    for (const node of [trigger, tooltip]) {
      const names = node.getAttributeNames().map((n) => n.toLowerCase());
      for (const name of forbidden) expect(names).not.toContain(name);
    }
  });
});

describe('Tooltip: unmount', () => {
  it('leaves no orphan tooltip when the trigger unmounts while open', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <Tooltip content="Orfano" delayDuration={0}>
        <Button>Via</Button>
      </Tooltip>,
    );
    await user.hover(screen.getByRole('button', { name: 'Via' }));
    await screen.findByRole('tooltip');
    rerender(<div />);
    expect(queryTooltip()).toBeNull();
    expect(document.body.querySelector('[data-radix-popper-content-wrapper]')).toBeNull();
  });
});

const pause = (ms = 30) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));

describe('Tooltip: relationship="label"', () => {
  const byName = (name = 'Delete') => screen.getByRole('button', { name });

  it('label: no description while open (hover)', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Delete" relationship="label" delayDuration={0}>
        <Button aria-label="Delete">x</Button>
      </Tooltip>,
    );
    const button = byName();
    await user.hover(button);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Delete');
    // Radix did open it on this trigger.
    expect(button).toHaveAttribute('data-state', 'delayed-open');
    expect(button).not.toHaveAttribute('aria-describedby');
    expect(button).toHaveAccessibleName('Delete');
  });

  it('label: no description while open (keyboard)', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Delete" relationship="label">
        <Button aria-label="Delete">x</Button>
      </Tooltip>,
    );
    await user.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Delete');
    expect(byName()).not.toHaveAttribute('aria-describedby');
    expect(byName()).toHaveAccessibleName('Delete');
  });

  it('label: no description while open (controlled)', async () => {
    render(
      <Tooltip content="Delete" relationship="label" open>
        <Button aria-label="Delete">x</Button>
      </Tooltip>,
    );
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Delete');
    expect(byName()).not.toHaveAttribute('aria-describedby');
  });

  const OwnDescription = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(function OwnDescription(
    props,
    ref,
  ) {
    return (
      <button type="button" ref={ref} aria-describedby="own" {...props}>
        Delete
      </button>
    );
  });

  for (const relationship of ['label', 'description'] as const) {
    it(`${relationship}: the trigger's own description is kept, closed and open`, async () => {
      const user = userEvent.setup();
      render(
        <>
          <Tooltip content="Delete" relationship={relationship} delayDuration={0}>
            <Button aria-describedby="hint error">Delete</Button>
          </Tooltip>
          <p id="hint">Hint</p>
        </>,
      );
      expect(byName()).toHaveAttribute('aria-describedby', 'hint error');
      await user.hover(byName());
      const tooltip = await screen.findByRole('tooltip');
      expect(byName().getAttribute('aria-describedby')!.split(' ').sort()).toEqual(
        (relationship === 'label' ? ['hint', 'error'] : ['hint', 'error', tooltip.id]).sort(),
      );
    });
  }

  it('label: a description a custom trigger sets itself, before its props, is not erased', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Delete" relationship="label" delayDuration={0}>
        <OwnDescription />
      </Tooltip>,
    );
    expect(byName()).toHaveAttribute('aria-describedby', 'own');
    await user.hover(byName());
    await screen.findByRole('tooltip');
    expect(byName()).toHaveAttribute('aria-describedby', 'own');
  });

  it('the attribute follows a relationship that changes while open, and the trigger is not remounted', async () => {
    const user = userEvent.setup();
    const ref = vi.fn();
    const at = (relationship: 'label' | 'description') => (
      <Tooltip content="Delete" relationship={relationship} delayDuration={0}>
        <Button ref={ref}>Delete</Button>
      </Tooltip>
    );
    const { rerender } = render(at('description'));
    const button = byName();
    await user.tab();
    const tooltip = await screen.findByRole('tooltip');
    expect(button).toHaveAttribute('aria-describedby', tooltip.id);
    ref.mockClear();
    rerender(at('label'));
    expect(button).not.toHaveAttribute('aria-describedby');
    expect(byName()).toBe(button);
    expect(button).toHaveFocus();
    rerender(at('description'));
    expect(button).toHaveAttribute('aria-describedby', screen.getByRole('tooltip').id);
    expect(byName()).toBe(button);
    expect(ref).not.toHaveBeenCalled();
  });

  it('a disabled trigger wrapped by disabledTriggerFocusable keeps the description and warns', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const user = userEvent.setup();
    const { container } = render(
      <Tooltip content="Delete" relationship="label" disabledTriggerFocusable>
        <Button disabled>Delete</Button>
      </Tooltip>,
    );
    const span = container.querySelector<HTMLElement>('span[tabindex="0"]')!;
    await user.tab();
    const tooltip = await screen.findByRole('tooltip');
    expect(span).toHaveAttribute('aria-describedby', tooltip.id);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain('wrapped in a focusable span');
  });

  it('an enabled trigger with disabledTriggerFocusable is not described', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Delete" relationship="label" disabledTriggerFocusable>
        <Button>Delete</Button>
      </Tooltip>,
    );
    await user.tab();
    await screen.findByRole('tooltip');
    expect(byName()).not.toHaveAttribute('aria-describedby');
  });

  it('empty content: no tooltip, no attribute, no warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const user = userEvent.setup();
    const { container } = render(
      <Tooltip content="" relationship="label" open>
        <button type="button" />
      </Tooltip>,
    );
    await user.tab();
    await pause();
    expect(queryTooltip()).toBeNull();
    expect(container.querySelector('button')).not.toHaveAttribute('aria-describedby');
    expect(warn).not.toHaveBeenCalled();
  });

  it('content that is not a string is allowed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(
      <Tooltip content={<kbd>Del</kbd>} relationship="label" open>
        <Button aria-label="Delete">x</Button>
      </Tooltip>,
    );
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Del');
    expect(warn).not.toHaveBeenCalled();
  });

  it("another asChild trigger inside still gets its props and the consumer's ref", async () => {
    const user = userEvent.setup();
    const ref = createRef<HTMLButtonElement>();
    render(
      <Dialog>
        <Tooltip content="Delete" relationship="label" delayDuration={0}>
          <DialogTrigger asChild>
            <Button ref={ref}>Delete</Button>
          </DialogTrigger>
        </Tooltip>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Confirm</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    const button = byName();
    expect(ref.current).toBe(button);
    expect(button).toHaveAttribute('aria-haspopup', 'dialog');
    await user.hover(button);
    await screen.findByRole('tooltip');
    expect(button).not.toHaveAttribute('aria-describedby');
    await user.click(button);
    expect(await screen.findByRole('dialog', { name: 'Confirm' })).toBeInTheDocument();
  });
});

describe('Tooltip: relationship="label" warns in development about a trigger with no name', () => {
  const PREFIX = '[formrail] <Tooltip relationship="label">';
  const spy = () => vi.spyOn(console, 'warn').mockImplementation(() => {});
  afterEach(() => vi.unstubAllEnvs());

  it('once per mount, when it opens, also in StrictMode', async () => {
    const warn = spy();
    const user = userEvent.setup();
    render(
      <StrictMode>
        <Tooltip content="Delete" relationship="label" delayDuration={0}>
          <button type="button" aria-label="  " />
        </Tooltip>
      </StrictMode>,
    );
    expect(warn).not.toHaveBeenCalled();
    const button = screen.getByRole('button');
    for (let i = 0; i < 2; i += 1) {
      await user.tab();
      await screen.findByRole('tooltip');
      await user.keyboard('{Escape}');
      expect(queryTooltip()).toBeNull();
      act(() => button.blur());
    }
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain(PREFIX);
  });

  for (const [label, child] of [
    ['aria-label', <button key="a" type="button" aria-label="Delete" />],
    ['aria-labelledby', <button key="b" type="button" aria-labelledby="name" />],
    ['text', <button key="c" type="button">Delete</button>],
  ] as const) {
    it(`not for a trigger named by ${label}`, async () => {
      const warn = spy();
      render(
        <>
          <span id="name">Delete</span>
          <Tooltip content="Delete" relationship="label" open>
            {child}
          </Tooltip>
        </>,
      );
      await screen.findByRole('tooltip');
      expect(warn).not.toHaveBeenCalled();
    });
  }

  // Names that come from somewhere else than the ARIA attributes or the text of the trigger.
  for (const [label, content] of [
    ['an image alt', <Tooltip key="a" content="Delete" relationship="label" open><button type="button"><img alt="Delete" src="x.png" /></button></Tooltip>],
    ['a labelled child', <Tooltip key="b" content="Delete" relationship="label" open><button type="button"><span role="img" aria-label="Delete" /></button></Tooltip>],
    ['title', <Tooltip key="c" content="Delete" relationship="label" open><button type="button" title="Delete" /></Tooltip>],
    ['a <label for>', <><label htmlFor="box">Delete</label><Tooltip content="Delete" relationship="label" open><input id="box" type="checkbox" /></Tooltip></>],
    ['the value of a submit input', <Tooltip key="e" content="Delete" relationship="label" open><input type="submit" value="Delete" /></Tooltip>],
  ] as const) {
    it(`not for a trigger named by ${label}`, async () => {
      const warn = spy();
      render(content);
      await screen.findByRole('tooltip');
      expect(warn).not.toHaveBeenCalled();
    });
  }

  it('for a trigger whose only image is decorative (alt="")', async () => {
    const warn = spy();
    render(
      <Tooltip content="Delete" relationship="label" open>
        <button type="button">
          <img alt="" src="x.png" />
        </button>
      </Tooltip>,
    );
    await screen.findByRole('tooltip');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('when the relationship becomes "label" while the tooltip is already open', async () => {
    const warn = spy();
    const at = (relationship: 'label' | 'description') => (
      <Tooltip content="Delete" relationship={relationship} open>
        <button type="button" />
      </Tooltip>
    );
    const { rerender } = render(at('description'));
    await screen.findByRole('tooltip');
    expect(warn).not.toHaveBeenCalled();
    rerender(at('label'));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain(PREFIX);
  });

  it('not for a description tooltip on the same nameless trigger', async () => {
    const warn = spy();
    render(
      <Tooltip content="Delete" open>
        <button type="button" />
      </Tooltip>,
    );
    await screen.findByRole('tooltip');
    expect(warn).not.toHaveBeenCalled();
  });

  it('not in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const warn = spy();
    render(
      <Tooltip content="Delete" relationship="label" open>
        <button type="button" />
      </Tooltip>,
    );
    await screen.findByRole('tooltip');
    expect(warn).not.toHaveBeenCalled();
  });
});

// The gestures of a tooltip do not depend on what it is to its trigger (in StrictMode, too).
describe.each(['description', 'label'] as const)('Tooltip: same gestures, relationship="%s"', (relationship) => {
  function Pair({ delayDuration }: { delayDuration?: number }) {
    return (
      <StrictMode>
        <TooltipProvider delayDuration={delayDuration}>
          <Tooltip content="First" relationship={relationship}>
            <Button>First</Button>
          </Tooltip>
          <Tooltip content="Second" relationship={relationship}>
            <Button>Second</Button>
          </Tooltip>
        </TooltipProvider>
      </StrictMode>
    );
  }
  const first = () => screen.getByRole('button', { name: 'First' });

  it('hover waits for the delay', async () => {
    const user = userEvent.setup();
    render(<Pair delayDuration={400} />);
    await user.hover(first());
    await pause(100);
    expect(queryTooltip()).toBeNull();
    expect(await screen.findByRole('tooltip', undefined, { timeout: 1500 })).toHaveTextContent('First');
  });

  it('Tab opens it, moving on opens the next one, Escape closes it and keeps the focus', async () => {
    const user = userEvent.setup();
    render(<Pair />);
    await user.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('First');
    await user.tab();
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent('Second'));
    expect(screen.getAllByRole('tooltip')).toHaveLength(1);
    await user.keyboard('{Escape}');
    expect(queryTooltip()).toBeNull();
    expect(screen.getByRole('button', { name: 'Second' })).toHaveFocus();
  });

  it('a programmatic focus does not open it, a click closes it', async () => {
    const user = userEvent.setup();
    render(<Pair delayDuration={0} />);
    act(() => first().focus());
    await pause(50);
    expect(queryTooltip()).toBeNull();
    await user.hover(first());
    await screen.findByRole('tooltip');
    await user.click(first());
    await act(async () => undefined);
    expect(queryTooltip()).toBeNull();
  });

  it("the child's ref and handlers are kept", async () => {
    const user = userEvent.setup();
    const ref = createRef<HTMLButtonElement>();
    const handlers = { onClick: vi.fn(), onFocus: vi.fn(), onBlur: vi.fn(), onPointerMove: vi.fn() };
    render(
      <Tooltip content="Ref" relationship={relationship}>
        <Button ref={ref} {...handlers}>
          Mine
        </Button>
      </Tooltip>,
    );
    const button = screen.getByRole('button', { name: 'Mine' });
    expect(ref.current).toBe(button);
    await user.hover(button);
    await user.click(button);
    await user.tab();
    for (const handler of Object.values(handlers)) expect(handler).toHaveBeenCalled();
  });

  it("shares the one-at-a-time rule with a reason hint", async () => {
    const user = userEvent.setup();
    render(
      <>
        <Button disabled disabledReason="Archived">
          Remove
        </Button>
        <Tooltip content="Edit" relationship={relationship} delayDuration={5000}>
          <Button>Edit</Button>
        </Tooltip>
      </>,
    );
    await user.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Archived');
    // Coming from the hint it opens at once, well before its own delay, and the hint closes.
    await user.hover(screen.getByRole('button', { name: 'Edit' }));
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent('Edit'));
    expect(screen.getAllByRole('tooltip')).toHaveLength(1);
  });
});
