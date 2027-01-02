import { NO_REASONS, withStableIds } from '../../test/helpers/no-reason';
import { createRef, StrictMode, useState, type ReactElement } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { cleanup, act, createEvent, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '../dialog/Dialog';
import { resetDesignWarnings } from '../internal/design-warn';
import * as rings from '../internal/focus-ring';
import { statusIcons } from '../internal/icons';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../menu/Menu';
import { expandClasses } from '../../test/helpers/component-classes';
import { Button, ghostIconXsButtonClass, type ButtonProps, type ButtonSize, type ButtonVariant } from './Button';

const svg = <svg data-testid="i" viewBox="0 0 10 10" />;

describe('Button', () => {
  afterEach(() => vi.restoreAllMocks());

  describe('type', () => {
    it('renders <button type="button"> by default', () => {
      render(<Button>Salva</Button>);
      expect(screen.getByRole('button', { name: 'Salva' })).toHaveAttribute('type', 'button');
    });

    it('does not submit the enclosing form without an explicit type', async () => {
      const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
      render(
        <form onSubmit={onSubmit}>
          <Button>Salva</Button>
        </form>,
      );
      await userEvent.click(screen.getByRole('button'));
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it('passes an explicit type="submit" to the DOM, which submits', async () => {
      const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
      render(
        <form onSubmit={onSubmit}>
          <Button type="submit">Salva</Button>
        </form>,
      );
      expect(screen.getByRole('button')).toHaveAttribute('type', 'submit');
      await userEvent.click(screen.getByRole('button'));
      expect(onSubmit).toHaveBeenCalledOnce();
    });
  });

  describe('variants and sizes', () => {
    const variants = ['primary', 'secondary', 'ghost', 'danger'] as const;
    const sizes = ['sm', 'md', 'lg', 'inline'] as const;
    const iconSizes = ['icon-xs', 'icon-sm', 'icon-md'] as const;

    it('each variant and each size applies a distinct class set', () => {
      const seen = new Set<string>();
      for (const variant of variants) {
        const { unmount } = render(<Button variant={variant}>x</Button>);
        seen.add(screen.getByRole('button').className);
        unmount();
      }
      expect(seen.size).toBe(variants.length);
      seen.clear();
      for (const size of sizes) {
        const { unmount } = render(<Button size={size}>x</Button>);
        seen.add(screen.getByRole('button').className);
        unmount();
      }
      for (const size of iconSizes) {
        const { unmount } = render(
          <Button size={size} aria-label="x">
            {svg}
          </Button>,
        );
        seen.add(screen.getByRole('button').className);
        unmount();
      }
      expect(seen.size).toBe(sizes.length + iconSizes.length);
    });

    it('defaults to secondary / md', () => {
      const { rerender } = render(<Button>x</Button>);
      const defaults = screen.getByRole('button').className;
      rerender(
        <Button variant="secondary" size="md">
          x
        </Button>,
      );
      expect(screen.getByRole('button').className).toBe(defaults);
    });

    it('inline is underlined (the only non-color cue it is a link, inside running text); other sizes are not', () => {
      const inline = render(<Button size="inline">x</Button>);
      expect(screen.getByRole('button')).toHaveClass('underline');
      expect(screen.getByRole('button')).not.toHaveClass('no-underline');
      inline.unmount();
      for (const size of ['sm', 'md', 'lg'] as const) {
        const { unmount } = render(<Button size={size}>x</Button>);
        expect(screen.getByRole('button')).toHaveClass('no-underline');
        expect(screen.getByRole('button')).not.toHaveClass('underline');
        unmount();
      }
    });
  });

  describe('focus indicator (#1031)', () => {
    type Ring = 'INSET' | 'FILLED' | 'FILLED_XS' | 'CONTENT' | 'LINK';
    const RINGS: Ring[] = ['INSET', 'FILLED', 'FILLED_XS', 'CONTENT', 'LINK'];
    /** The focus constants whose every class the element carries (exactly one is expected). */
    const ringsOf = (className: string): Ring[] => {
      const own = new Set(className.split(' '));
      return RINGS.filter((r) => (rings as Record<string, string>)[r === 'LINK' ? 'FOCUS_FILL_LINK' : `FOCUS_RING_${r}`]!.split(' ').every((c) => own.has(c)));
    };
    const filled = { sm: 'FILLED', md: 'FILLED', lg: 'FILLED', inline: 'LINK', 'icon-xs': 'FILLED_XS', 'icon-sm': 'FILLED', 'icon-md': 'FILLED' } as const;
    const EXPECTED: Record<ButtonVariant, Record<ButtonSize, Ring>> = {
      primary: filled,
      danger: filled,
      secondary: { sm: 'INSET', md: 'INSET', lg: 'INSET', inline: 'LINK', 'icon-xs': 'CONTENT', 'icon-sm': 'CONTENT', 'icon-md': 'CONTENT' },
      ghost: { sm: 'CONTENT', md: 'CONTENT', lg: 'CONTENT', inline: 'LINK', 'icon-xs': 'CONTENT', 'icon-sm': 'CONTENT', 'icon-md': 'CONTENT' },
    };
    const cases = Object.entries(EXPECTED).flatMap(([variant, bySize]) =>
      Object.entries(bySize).map(([size, ring]) => [variant as ButtonVariant, size as ButtonSize, ring] as const),
    );
    const classOf = (variant: ButtonVariant, size: ButtonSize, reason?: string) => {
      const { unmount } = render(
        <Button variant={variant} size={size as 'md'} aria-label="x" disabledReason={reason}>
          x
        </Button>,
      );
      const className = screen.getByRole('button').className;
      unmount();
      return className;
    };

    it('focus constant per variant and size', () => {
      for (const [variant, size, ring] of cases) expect(ringsOf(classOf(variant, size)), `${variant} ${size}`).toEqual([ring]);
    });

    it('unavailable with a reason: the inset line on every variant and size, the filled focus of links on inline', () => {
      for (const [variant, size] of cases) {
        expect(ringsOf(classOf(variant, size, 'Not now')), `${variant} ${size}`).toEqual([size === 'inline' ? 'LINK' : 'INSET']);
      }
    });

    it('inline carries the mark of a control filled while focused, on a link too, and no other size does', () => {
      const { container } = render(<><Button size="inline">A</Button><Button asChild size="inline"><a href="#b">B</a></Button><Button>C</Button></>);
      expect([...container.children].map((el) => el.hasAttribute('data-rop-focus-fill'))).toEqual([true, true, false]);
    });

    it('pressed or open: the plate on transparent and icon-only buttons, never on a filled one or on inline', () => {
      for (const [variant, size] of cases) {
        const plate = size !== 'inline' && (variant === 'ghost' || (variant === 'secondary' && size.startsWith('icon-')));
        expect(expandClasses(classOf(variant, size)).includes('rop-pressed:bg-current'), `${variant} ${size}`).toBe(plate);
      }
      expect(expandClasses(ghostIconXsButtonClass())).toContain('rop-pressed:bg-current');
    });

    it('inline: only the ghost keeps its own pressed look, as a component class', () => {
      expect(classOf('ghost', 'inline').split(' ')).toContain('rop-btn-ghost-inline-pressed');
      for (const variant of ['primary', 'secondary', 'danger'] as const) {
        expect(classOf(variant, 'inline').split(' '), variant).not.toContain('rop-btn-ghost-inline-pressed');
      }
      expect(classOf('ghost', 'md').split(' ')).not.toContain('rop-btn-ghost-inline-pressed');
    });

    it('an asChild link takes the rule of its variant; the own close of the panels the ghost icon-xs line', () => {
      render(
        <Button asChild variant="primary">
          <a href="#x">Go</a>
        </Button>,
      );
      expect(ringsOf(screen.getByRole('link').className)).toEqual(['FILLED']);
      expect(ringsOf(ghostIconXsButtonClass())).toEqual(['CONTENT']);
    });

    it('a reason that comes while the button has the focus changes the line, on the same node, and keeps the focus', () => {
      const { rerender } = render(
        <Button variant="primary" disabledReason={undefined}>
          Save
        </Button>,
      );
      const button = screen.getByRole('button');
      button.focus();
      expect(ringsOf(button.className)).toEqual(['FILLED']);
      rerender(
        <Button variant="primary" disabledReason="Saving">
          Save
        </Button>,
      );
      expect(screen.getByRole('button')).toBe(button);
      expect(button).toHaveFocus();
      expect(ringsOf(button.className)).toEqual(['INSET']);
    });
  });

  describe('icon-only accessible name', () => {
    it('console.errors in development when icon-* has no name', () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      // @ts-expect-error icon-only sizes require aria-label or aria-labelledby
      render(<Button size="icon-sm">{svg}</Button>);
      expect(error).toHaveBeenCalledWith(expect.stringContaining('accessible name'));
    });

    it('stays silent in production (NODE_ENV replaced by the bundler)', () => {
      vi.stubEnv('NODE_ENV', 'production');
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      // @ts-expect-error icon-only sizes require aria-label or aria-labelledby
      render(<Button size="icon-sm">{svg}</Button>);
      expect(error).not.toHaveBeenCalled();
      vi.unstubAllEnvs();
    });

    it('treats a blank aria-label as missing', () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      render(
        <Button size="icon-sm" aria-label="  ">
          {svg}
        </Button>,
      );
      expect(error).toHaveBeenCalledOnce();
    });

    it('with aria-label the accessible name is that label, no error', () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      render(
        <Button size="icon-md" aria-label="Chiudi">
          {svg}
        </Button>,
      );
      expect(screen.getByRole('button', { name: 'Chiudi' })).toBeInTheDocument();
      expect(error).not.toHaveBeenCalled();
    });

    it('aria-labelledby is accepted instead of aria-label, no error', () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      render(
        <>
          <span id="lbl">Chiudi</span>
          <Button size="icon-xs" aria-labelledby="lbl">
            {svg}
          </Button>
        </>,
      );
      expect(screen.getByRole('button', { name: 'Chiudi' })).toBeInTheDocument();
      expect(error).not.toHaveBeenCalled();
    });

    it('text sizes never warn', () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      render(<Button size="sm">Ok</Button>);
      expect(error).not.toHaveBeenCalled();
    });

    it('a lone svg child of an icon-only button is put on the icon scale', () => {
      render(
        <Button size="icon-md" aria-label="Chiudi">
          {svg}
        </Button>,
      );
      expect(screen.getByTestId('i')).toHaveClass('size-(--icon-rop-lg)');
      expect(screen.getByTestId('i')).toHaveAttribute('aria-hidden', 'true');
    });
  });

  describe('leading / trailing icons', () => {
    it('are Icons at the size matching the button, decorative, outside the accessible name', () => {
      render(
        <Button size="lg" leadingIcon={<svg data-testid="lead" />} trailingIcon={<svg data-testid="trail" />}>
          Salva
        </Button>,
      );
      for (const id of ['lead', 'trail']) {
        expect(screen.getByTestId(id)).toHaveClass('size-(--icon-rop-md)');
        expect(screen.getByTestId(id)).toHaveAttribute('aria-hidden', 'true');
      }
      expect(screen.getByRole('button', { name: 'Salva' })).toBeInTheDocument();
      const [first, last] = [screen.getByRole('button').firstElementChild, screen.getByRole('button').lastElementChild];
      expect(first).toBe(screen.getByTestId('lead'));
      expect(last).toBe(screen.getByTestId('trail'));
    });

    it('size follows the button size', () => {
      render(
        <Button size="inline" leadingIcon={<svg data-testid="lead" />}>
          x
        </Button>,
      );
      expect(screen.getByTestId('lead')).toHaveClass('size-(--icon-rop-xs)');
    });
  });

  describe('disabled', () => {
    it('sets the native attribute and does not call onClick', async () => {
      const onClick = vi.fn();
      render(
        <Button disabled onClick={onClick}>
          x
        </Button>,
      );
      const button = screen.getByRole('button');
      expect(button).toBeDisabled();
      await userEvent.click(button);
      expect(onClick).not.toHaveBeenCalled();
    });
  });

  describe('className and ref', () => {
    it('a conflicting consumer class replaces the default (merge via cn)', () => {
      render(
        <Button size="inline" className="h-12 px-8">
          x
        </Button>,
      );
      const button = screen.getByRole('button');
      expect(button).toHaveClass('h-12', 'px-8');
      expect(button).not.toHaveClass('h-[1lh]');
      expect(button).not.toHaveClass('px-1');
    });

    // One ink (#932): the border of a secondary is `currentColor`, so a consumer text colour recolours the border too,
    // and a consumer border colour replaces `border-current` (its class wins over the variant's).
    it('secondary: a consumer text colour replaces the ink and keeps the border on currentColor', () => {
      render(
        <Button variant="secondary" className="text-rop-error">
          x
        </Button>,
      );
      const button = screen.getByRole('button');
      expect(button).toHaveClass('text-rop-error', 'border-current');
      expect(button).not.toHaveClass('text-rop-control-ink');
      expect(button).not.toHaveClass('border-transparent');
    });

    it('secondary: a consumer border colour wins over currentColor, and the ink stays', () => {
      render(
        <Button variant="secondary" className="border-rop-error">
          x
        </Button>,
      );
      const button = screen.getByRole('button');
      expect(button).toHaveClass('border-rop-error', 'text-rop-control-ink');
      expect(button).not.toHaveClass('border-current');
      expect(button).not.toHaveClass('border-transparent');
    });

    it('secondary, untouched: one ink and a currentColor border, with a 400 label', () => {
      render(<Button variant="secondary">x</Button>);
      const button = screen.getByRole('button');
      expect(button).toHaveClass('border-current', 'text-rop-control-ink', 'font-[400]');
      expect(button).not.toHaveClass('border-transparent');
      expect(button).not.toHaveClass('font-[500]');
    });

    // Disabled look (#876): unavailable with a reason, a button takes the grey of its family (a grey fill on primary and
    // danger, grey content on all) and a grey focus line; pending (`aria-busy`, #844), it is `aria-disabled` too but
    // keeps its look, its colours and its focus line.
    const VARIANTS: readonly ButtonVariant[] = ['primary', 'secondary', 'ghost', 'danger'];
    const GREY_FILL = 'aria-disabled:bg-rop-disabled-surface';
    const GREY_CONTENT = 'aria-disabled:text-rop-disabled-content';
    const classesOf = (variant: ButtonVariant, props: Record<string, unknown>) => {
      const { unmount } = render(
        <Button variant={variant} {...props}>
          x
        </Button>,
      );
      const button = screen.getByRole('button');
      // The component classes (styles/controls.css) expanded to the utilities they apply.
      const result = { list: expandClasses(button.className), ariaDisabled: button.getAttribute('aria-disabled') };
      unmount();
      return result;
    };

    it('unavailable with a reason: the grey of its family and a grey focus line', () => {
      for (const variant of VARIANTS) {
        const { list, ariaDisabled } = classesOf(variant, { disabledReason: 'Select a record first.' });
        expect(ariaDisabled, variant).toBe('true');
        expect(list.includes(GREY_FILL), `${variant}: grey fill`).toBe(variant === 'primary' || variant === 'danger');
        expect(list, variant).toContain(GREY_CONTENT);
        for (const cls of rings.FOCUS_RING_DISABLED.split(' ')) expect(list, variant).toContain(cls);
      }
    });

    it('pending (aria-busy): aria-disabled, and never grey, on every variant', () => {
      for (const variant of VARIANTS) {
        const { list, ariaDisabled } = classesOf(variant, { 'aria-busy': true, 'aria-disabled': true });
        expect(ariaDisabled, variant).toBe('true');
        expect(list, `${variant}: no grey fill`).not.toContain(GREY_FILL);
        expect(list, `${variant}: no grey content`).not.toContain(GREY_CONTENT);
        for (const cls of rings.FOCUS_RING_DISABLED.split(' ')) expect(list, `${variant}: no grey focus line`).not.toContain(cls);
      }
      // The string form of the attribute is pending too.
      expect(classesOf('primary', { 'aria-busy': 'true', 'aria-disabled': 'true' }).list).not.toContain(GREY_FILL);
    });

    it('text sizes carry no min-height: a smaller consumer h-* is a plain override', () => {
      render(
        <Button size="md" className="h-8">
          x
        </Button>,
      );
      expect(screen.getByRole('button').className).not.toMatch(/(^|\s)min-h-/);
    });

    it('forwards the ref to the DOM node', () => {
      const ref = createRef<HTMLButtonElement>();
      render(<Button ref={ref}>x</Button>);
      expect(ref.current).toBe(screen.getByRole('button'));
    });
  });

  describe('onClick', () => {
    it('is invoked with the event', async () => {
      const onClick = vi.fn();
      render(<Button onClick={onClick}>x</Button>);
      await userEvent.click(screen.getByRole('button'));
      expect(onClick).toHaveBeenCalledOnce();
    });

    it('an exception thrown by onClick is not swallowed', () => {
      const failure = new Error('boom');
      const seen: unknown[] = [];
      const onError = (e: ErrorEvent) => {
        seen.push(e.error);
        e.preventDefault();
      };
      window.addEventListener('error', onError);
      vi.spyOn(console, 'error').mockImplementation(() => {});
      render(
        <Button
          onClick={() => {
            throw failure;
          }}
        >
          x
        </Button>,
      );
      fireEvent.click(screen.getByRole('button'));
      window.removeEventListener('error', onError);
      expect(seen).toContain(failure);
    });
  });

  describe('asChild', () => {
    it('renders the <a> with Button and own classes, composed onClick, ref on the <a>, no <button>', async () => {
      const own = vi.fn((e: React.MouseEvent) => e.preventDefault());
      const outer = vi.fn();
      const ref = createRef<HTMLAnchorElement>();
      render(
        <Button asChild variant="primary" className="mine" onClick={outer} ref={ref}>
          <a href="/x" className="own" onClick={own}>
            Vai
          </a>
        </Button>,
      );
      const link = screen.getByRole('link', { name: 'Vai' });
      expect(link).toHaveAttribute('href', '/x');
      expect(link).toHaveClass('own', 'mine', 'bg-rop-primary');
      expect(link).not.toHaveAttribute('type');
      expect(ref.current).toBe(link);
      expect(screen.queryByRole('button')).toBeNull();
      await userEvent.click(link);
      expect(own).toHaveBeenCalledOnce();
      expect(outer).toHaveBeenCalledOnce();
    });

    it("the child's conflicting classes are merged, not concatenated (child wins)", () => {
      render(
        <Button asChild className="mine">
          <a href="/x" className="px-8 bg-red-600">
            Vai
          </a>
        </Button>,
      );
      const link = screen.getByRole('link');
      expect(link).toHaveClass('px-8', 'bg-red-600', 'mine');
      expect(link).not.toHaveClass('px-3.5');
      expect(link).not.toHaveClass('bg-rop-surface');
    });

    it('disabled wins over tabIndex/aria-disabled declared by the child; explicit type is passed on', () => {
      render(
        <Button asChild disabled type="submit">
          <a href="/x" tabIndex={0} aria-disabled={false}>
            Vai
          </a>
        </Button>,
      );
      const link = screen.getByRole('link');
      expect(link).toHaveAttribute('aria-disabled', 'true');
      expect(link).toHaveAttribute('tabindex', '-1');
      expect(link).toHaveAttribute('type', 'submit');
    });

    it('puts the icons inside the child', () => {
      render(
        <Button asChild leadingIcon={<svg data-testid="lead" />}>
          <a href="/x">Vai</a>
        </Button>,
      );
      const link = screen.getByRole('link', { name: 'Vai' });
      expect(link.firstElementChild).toBe(screen.getByTestId('lead'));
    });

    it('disabled on an <a>: aria-disabled, tabIndex -1, click blocked (neither handler runs)', async () => {
      const own = vi.fn();
      const outer = vi.fn();
      render(
        <Button asChild disabled onClick={outer}>
          <a href="/x" onClick={own}>
            Vai
          </a>
        </Button>,
      );
      const link = screen.getByRole('link', { name: 'Vai' });
      expect(link).toHaveAttribute('aria-disabled', 'true');
      expect(link).toHaveAttribute('tabindex', '-1');
      expect(link).not.toHaveAttribute('disabled');
      const notPrevented = fireEvent.click(link);
      expect(notPrevented).toBe(false);
      expect(own).not.toHaveBeenCalled();
      expect(outer).not.toHaveBeenCalled();
    });

    it.each([
      ['two children', (<><a href="/a">a</a><a href="/b">b</a></>) as React.ReactNode],
      ['text', 'Vai'],
      ['a Fragment', (<><a href="/a">a</a></>) as React.ReactNode],
      ['nothing', undefined],
    ])('throws a clear error for %s', (_name, children) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      expect(() => render(<Button asChild>{children}</Button>)).toThrow(/asChild.*exactly one React element/);
    });
  });

  describe('label wrapper', () => {
    it.each(['sm', 'md', 'lg'] as const)('size=%s wraps a text label in a span, with line-height 1 on the button', (size) => {
      render(<Button size={size}>Salva</Button>);
      const button = screen.getByRole('button', { name: 'Salva' });
      const label = button.querySelector(':scope > span');
      expect(label).toHaveTextContent('Salva');
      expect(label).toHaveClass('-top-px');
      expect(button).toHaveClass('leading-none');
      expect(button).not.toHaveClass('text-rop-label');
    });

    it('the label span takes the label line height back, so a wrapped label keeps its lines apart (#729)', () => {
      render(<Button>A long label that wraps</Button>);
      const label = screen.getByRole('button').querySelector(':scope > span');
      expect(label).toHaveClass('leading-[var(--text-rop-label--line-height)]', 'min-h-5');
    });

    it('applies the optical offset to the label only, never to the button or an icon', () => {
      render(
        <Button leadingIcon={svg} trailingIcon={<svg data-testid="t" />}>
          Salva
        </Button>,
      );
      const button = screen.getByRole('button');
      expect(button.className).not.toMatch(/-?top-px/);
      expect(screen.getByTestId('i').closest('.-top-px')).toBeNull();
      expect(screen.getByTestId('t').closest('.-top-px')).toBeNull();
      expect(button.querySelectorAll('.-top-px')).toHaveLength(1);
    });

    it('does not wrap inline, icon-only, asChild or element children', () => {
      render(
        <>
          <Button size="inline">inline</Button>
          <Button size="icon-md" aria-label="x">
            {svg}
          </Button>
          <Button asChild>
            <a href="#a">link</a>
          </Button>
          <Button>
            <b>bold</b>
          </Button>
        </>,
      );
      for (const el of [
        screen.getByRole('button', { name: 'inline' }),
        screen.getByRole('button', { name: 'x' }),
        screen.getByRole('link', { name: 'link' }),
        screen.getByRole('button', { name: 'bold' }),
      ]) {
        expect(el.querySelector('.-top-px')).toBeNull();
        expect(el).not.toHaveClass('leading-none');
      }
      expect(screen.getByRole('button', { name: 'bold' })).toHaveClass('text-rop-label');
    });
  });

  it('the primary variant darkens on :active only for an enabled control', () => {
    render(<Button variant="primary">Ok</Button>);
    expect(expandClasses(screen.getByRole('button').className)).toContain('not-disabled:not-aria-disabled:active:bg-rop-primary-active');
  });

  describe('a consumer focus class wins over the focus line', () => {
    const consumer = 'focus-visible:outline-offset-[3px] focus-visible:[outline:3px_solid_#123456]';
    const cases: Array<[string, ButtonVariant, string | undefined, string]> = [
      ['ghost', 'ghost', undefined, rings.FOCUS_RING_CONTENT],
      ['primary', 'primary', undefined, rings.FOCUS_RING_FILLED],
      ['ghost, unavailable', 'ghost', 'Saving', rings.FOCUS_RING_INSET],
      ['primary, unavailable', 'primary', 'Saving', rings.FOCUS_RING_INSET],
    ];
    it.each(cases)('%s', (_name, variant, reason, ring) => {
      render(
        <Button variant={variant} className={consumer} {...(reason ? { disabledReason: reason } : {})}>
          Ok
        </Button>,
      );
      const cls = screen.getByRole('button').className.split(/\s+/);
      for (const c of consumer.split(' ')) expect(cls).toContain(c);
      expect(cls).not.toContain('focus-visible:[outline:var(--focus-rop-width)_solid_currentColor]');
      for (const c of ring.split(' ').filter((x) => /outline-offset|\[outline:/.test(x) && x.startsWith('focus-visible:'))) {
        expect(cls).not.toContain(c);
      }
    });
  });
});

describe('Button: action status (#844)', () => {
  const STATUSES = ['idle', 'pending', 'success', 'error', 'partial'] as const;
  type Status = (typeof STATUSES)[number];
  const icon = <svg data-testid="own" viewBox="0 0 10 10" className="size-6 -ms-1" style={{ width: 30, opacity: 0.5 }} />;
  const button = () => screen.getByRole('button');
  const slots = () => [...button().children].filter((el) => el.tagName === 'svg');
  /** The paths of a shape, as they are in the DOM. */
  const shapeOf = (status: Exclude<Status, 'idle'>) => {
    const host = document.createElement('div');
    host.innerHTML = renderToString(statusIcons[status]);
    return host.querySelector('svg')!.innerHTML;
  };
  /** What the leading slot shows. */
  const drawn = () => {
    const [first] = slots();
    if (first?.getAttribute('data-testid') === 'own') return 'idle';
    return STATUSES.slice(1).find((s) => shapeOf(s as Exclude<Status, 'idle'>) === first?.innerHTML) ?? (first?.innerHTML === '' ? 'empty' : 'none');
  };
  let warn: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    resetDesignWarnings();
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each([['without the key', {}], ['with disabledReason: undefined', { disabledReason: undefined }]])(
    'action status: the slot changes, the button and the label nodes do not (%s)',
    (_, extra) => {
      const ui = (status?: Status) => (
        <Button {...extra} leadingIcon={icon} trailingIcon={svg} actionStatus={status}>
          Save
        </Button>
      );
      const { rerender } = render(ui());
      const node = button();
      const label = screen.getByText('Save');
      node.focus();
      for (const status of [...STATUSES, undefined, 'pending'] as const) {
        rerender(ui(status));
        expect(button()).toBe(node);
        expect(node).toHaveFocus();
        expect(screen.getByText('Save')).toBe(label);
        expect(node).toHaveAccessibleName('Save');
        expect(drawn()).toBe(status ?? 'idle');
        expect(slots().map((el) => el.getAttribute('aria-hidden'))).toEqual(['true', 'true']); // one shape, and the trailing icon
        expect(node.hasAttribute('actionstatus') || node.hasAttribute('actionStatus'), 'no leak').toBe(false);
        expect(node.getAttribute('aria-busy')).toBe(status === 'pending' ? 'true' : null);
        expect(node.getAttribute('aria-disabled')).toBe(status === 'pending' ? 'true' : null);
        expect(node).not.toHaveAttribute('disabled');
      }
      expect(warn).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
    },
  );

  it('the size of the button wins over the one of the icon, in every state, and the slot ignores the pointer', () => {
    const { rerender } = render(<Button leadingIcon={icon}>Save</Button>);
    expect(slots()[0]).toHaveClass('size-6');
    expect(slots()[0]).toHaveStyle({ width: '30px' });
    for (const [size, token] of [['inline', 'xs'], ['md', 'sm'], ['lg', 'md']] as const)
      for (const status of STATUSES) {
        rerender(
          <Button leadingIcon={icon} size={size} actionStatus={status}>
            Save
          </Button>,
        );
        expect(slots()[0]).toHaveClass(`size-(--icon-rop-${token})`, 'pointer-events-none', 'm-0');
        expect(slots()[0]).not.toHaveClass('size-6');
        expect(slots()[0]).not.toHaveClass('-ms-1');
        expect((slots()[0] as SVGElement).style.width).toBe('');
        expect((slots()[0] as SVGElement).style.opacity).toBe(status === 'idle' ? '0.5' : '');
      }
  });

  it.each([['no icon', undefined], ['an icon that is not an svg', <i key="i" />]])('%s: the space is kept in every state, with one warning', (_, wrong) => {
    const ui = (status: unknown) => (
      <StrictMode>
        <Button leadingIcon={wrong as never} actionStatus={status as Status}>
          Save
        </Button>
      </StrictMode>
    );
    const { rerender } = render(ui(undefined));
    // `null` and an unknown word count as absent too.
    for (const absent of [undefined, null, 'loading', 'toString', 'not-pending', 'successful']) {
      rerender(ui(absent));
      expect(slots()).toHaveLength(0);
      expect(button()).not.toHaveAttribute('aria-busy');
    }
    warn.mockClear(); // Icon's own message about an invalid child
    for (const status of STATUSES) {
      rerender(ui(status));
      expect(drawn()).toBe(status === 'idle' ? 'empty' : status);
      expect(slots()).toHaveLength(1);
    }
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toMatch(/^\[formrail\] design: action-icon: <Button> "Save"/);
  });

  it('icon-only: one shape in place of leadingIcon and of all the children, with the same name and no warning', () => {
    const Own = (props: object) => <svg {...props} data-testid="own" />;
    const contents: Partial<ButtonProps>[] = [{ children: icon }, { children: <Own /> }, { leadingIcon: icon }, { children: <Own />, leadingIcon: icon }];
    for (const content of contents)
      for (const status of STATUSES) {
        const { unmount } = render(<Button {...(content as object)} size="icon-md" aria-label="Delete" actionStatus={status} />);
        expect(button()).toHaveAccessibleName('Delete');
        expect(drawn()).toBe(status);
        expect(button().children).toHaveLength(status === 'idle' ? Object.keys(content).length : 1);
        for (const el of slots()) expect(el).toHaveClass('size-(--icon-rop-lg)', 'pointer-events-none');
        unmount();
      }
    expect(warn).not.toHaveBeenCalled();
  });

  it('precedence: five statuses by enabled, disabled and with a reason', () => {
    const GREY = 'aria-disabled:text-rop-disabled-content';
    for (const status of STATUSES)
      for (const [state, extra] of [['enabled', {}], ['disabled', { disabled: true }], ['reason', { disabledReason: 'No changes to save' }]] as const) {
        const onClick = vi.fn();
        // The attributes of the consumer do not count while a status is given.
        const { unmount } = render(
          <Button {...extra} variant="primary" leadingIcon={icon} actionStatus={status} onClick={onClick} aria-busy={status !== 'pending'} aria-disabled={false}>
            Save
          </Button>,
        );
        const what = `${status}, ${state}`;
        const pending = status === 'pending' && state === 'enabled';
        expect(drawn(), what).toBe(status === 'pending' && !pending ? 'idle' : status);
        expect(button().getAttribute('aria-busy'), what).toBe(pending ? 'true' : null);
        expect(button().getAttribute('aria-disabled'), what).toBe(pending || state === 'reason' ? 'true' : 'false');
        expect(button().hasAttribute('disabled'), what).toBe(state === 'disabled');
        expect(expandClasses(button().className).includes(GREY), `${what}: grey`).toBe(!pending);
        expect(screen.queryByText('No changes to save') !== null, what).toBe(state === 'reason');
        fireEvent.click(button());
        expect(onClick, what).toHaveBeenCalledTimes(state === 'enabled' && !pending ? 1 : 0);
        unmount();
      }
    // `disabled` with `pending` is a mistake: one message, whatever the number of buttons.
    expect(warn.mock.calls.map((call: unknown[]) => call[0])).toEqual([expect.stringContaining('`disabled` with `actionStatus="pending"`')]);
  });

  it('pending ignores every activation, its ancestors do not get the click, and other keys pass', async () => {
    const user = userEvent.setup();
    const spies = { onClick: vi.fn(), onPointerDown: vi.fn(), onMouseDown: vi.fn(), onKeyDown: vi.fn(), onKeyUp: vi.fn() };
    const outer = vi.fn();
    const submit = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- a clickable card
      <div onClick={outer}>
        <form onSubmit={submit}>
          <input aria-label="Name" />
          <Button {...spies} type="submit" leadingIcon={icon} actionStatus="pending">
            Save
          </Button>
          <Button type="reset" leadingIcon={icon} actionStatus="pending">
            Reset
          </Button>
        </form>
      </div>,
    );
    const save = screen.getByRole('button', { name: 'Save' });
    await user.type(screen.getByLabelText('Name'), 'Ada{Enter}');
    outer.mockClear(); // the click into the field
    await user.dblClick(save);
    await user.keyboard('{Enter} ');
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByLabelText('Name')).toHaveValue('Ada');
    for (const spy of [...Object.values(spies), outer, submit]) expect(spy).not.toHaveBeenCalled();
    save.focus();
    await user.keyboard('{ArrowRight}');
    expect(spies.onKeyDown).toHaveBeenCalledTimes(1);
    await user.tab();
    expect(screen.getByRole('button', { name: 'Reset' })).toHaveFocus();
  });

  it('pending: a menu, dialog or close trigger around it does nothing', async () => {
    const user = userEvent.setup();
    const busy = (name: string) => (
      <Button leadingIcon={icon} actionStatus="pending">
        {name}
      </Button>
    );
    render(
      <>
        <Menu>
          <MenuTrigger asChild>{busy('Menu')}</MenuTrigger>
          <MenuContent>
            <MenuItem>Item</MenuItem>
          </MenuContent>
        </Menu>
        <Dialog>
          <DialogTrigger asChild>{busy('Open')}</DialogTrigger>
          <DialogContent>
            <DialogTitle>Opened</DialogTitle>
          </DialogContent>
        </Dialog>
      </>,
    );
    for (const name of ['Menu', 'Open']) {
      await user.click(screen.getByRole('button', { name }));
      await user.keyboard('{Enter} {ArrowDown}{ArrowUp}');
      expect(screen.queryByRole('menu')).toBeNull();
      expect(screen.queryByRole('dialog')).toBeNull();
    }
    render(
      <Dialog defaultOpen>
        <DialogContent>
          <DialogTitle>Shown</DialogTitle>
          <DialogClose asChild>{busy('Done')}</DialogClose>
        </DialogContent>
      </Dialog>,
    );
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await user.keyboard('{Enter} ');
    expect(screen.getByRole('dialog', { name: 'Shown' })).toBeInTheDocument();
  });

  it('a repeated keydown starts nothing with a status, and works as ever without one', () => {
    const onKeyDown = vi.fn();
    const ui = (status?: Status) => (
      <Button leadingIcon={icon} actionStatus={status} onKeyDown={onKeyDown}>
        Save
      </Button>
    );
    const press = (key: string, repeat: boolean) => {
      onKeyDown.mockClear();
      const event = createEvent.keyDown(button(), { key, repeat });
      fireEvent(button(), event);
      return [event.defaultPrevented, onKeyDown.mock.calls.length];
    };
    const { rerender } = render(ui());
    expect(press('Enter', true)).toEqual([false, 1]);
    for (const status of STATUSES) {
      rerender(ui(status));
      expect(press('Enter', true), status).toEqual([true, 0]);
      expect(press(' ', true), status).toEqual([false, 0]); // a prevented keydown could cancel the click on release
      expect(press('Enter', false), status).toEqual([false, status === 'pending' ? 0 : 1]);
      expect(press('ArrowRight', true), status).toEqual([false, 1]);
    }
  });

  it.each([
    ['margin', { marginInlineEnd: 8, margin: 4 }],
    ['min and max sizes', { minWidth: 24, minHeight: 24, maxWidth: 8, maxHeight: 8 }],
    ['flex', { flex: '0 0 24px', flexBasis: 24 }],
    ['logical sizes', { inlineSize: 24, blockSize: 24 }],
    ['width and height', { width: 30, height: 30 }],
    ['size token', { '--icon-rop-sm': '40px', '--icon-rop-lg': '40px' }],
    ['box', { padding: 4, border: '2px solid', boxSizing: 'content-box', position: 'absolute', display: 'none', textTransform: 'uppercase' }],
  ] as const)('with a status, the inline %s of the icon is dropped and its look stays', (_, occupies) => {
    const look = { '--card-color': 'red', '--icon-color': 'blue', filter: 'blur(1px)', color: 'red', opacity: 0.5, fill: 'red', strokeWidth: 3, transform: 'rotate(45deg)', animationDelay: '1s', transitionDelay: '2s', translate: '1px', rotate: '10deg', scale: '2' };
    const styled = <svg data-testid="own" style={{ ...look, ...occupies }} />;
    const read = () => (slots()[0] as SVGElement).getAttribute('style');
    const host = document.createElement('svg');
    host.style.setProperty('--card-color', 'red');
    host.style.setProperty('--icon-color', 'blue');
    Object.assign(host.style, { filter: 'blur(1px)', opacity: '0.5', color: 'red', fill: 'red', strokeWidth: '3', transform: 'rotate(45deg)', animationDelay: '1s', transitionDelay: '2s', translate: '1px', rotate: '10deg', scale: '2' });
    const { rerender } = render(<Button leadingIcon={styled}>Save</Button>);
    const untouched = read();
    expect(untouched).not.toBe(host.getAttribute('style')); // without the prop, the whole style
    rerender(
      <Button leadingIcon={styled} actionStatus="idle">
        Save
      </Button>,
    );
    const kept = (slots()[0] as SVGElement).style;
    expect([...kept].sort()).toEqual([...host.style].sort());
    rerender(<Button leadingIcon={styled}>Save</Button>);
    expect(read()).toBe(untouched);
  });

  it('with a status, the classes of the icon that take space are cleared', () => {
    const classes = ['min-w-6', 'min-h-6', 'max-w-2', 'max-h-2', 'flex-1', 'basis-6', 'grow', 'p-2', 'border-2'];
    const styled = <svg data-testid="own" className={classes.join(' ')} />;
    const { rerender } = render(<Button leadingIcon={styled}>Save</Button>);
    for (const name of classes) expect(slots()[0]).toHaveClass(name);
    rerender(
      <Button leadingIcon={styled} actionStatus="idle">
        Save
      </Button>,
    );
    for (const name of classes) expect(slots()[0]).not.toHaveClass(name);
    expect(slots()[0]).toHaveClass('min-w-0', 'min-h-0', 'max-w-none', 'max-h-none', 'flex-none', 'p-0', 'border-0');
  });

  describe('keys held back do not reach the containers', () => {
    const reached: string[] = [];
    const log = (e: React.KeyboardEvent) => reached.push(`${e.type} ${e.key}`);
    const inCard = (button: ReactElement) => (
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- a container with shortcuts
      <div onKeyDown={log} onKeyUp={log}>
        {button}
      </div>
    );
    const press = (key: string, repeat = false) => {
      reached.length = 0;
      fireEvent.keyDown(screen.getByRole('button'), { key, repeat });
      fireEvent.keyUp(screen.getByRole('button'), { key });
      return [...reached];
    };
    const both = (key: string) => [`keydown ${key}`, `keyup ${key}`];

    it.each([['without handlers of its own', {}], ['with handlers of its own', { onKeyDown: () => {}, onKeyUp: () => {} }]])(
      'pending, %s',
      (_, handlers) => {
        const ui = (popup: boolean) =>
          inCard(
            <Button {...handlers} leadingIcon={icon} actionStatus="pending" aria-haspopup={popup}>
              Save
            </Button>,
          );
        const { rerender } = render(ui(false));
        for (const key of ['Enter', ' ']) {
          expect(press(key)).toEqual([]);
          // A repeat alone (the key was already down): held back, but its release is not.
          expect(press(key, true)).toEqual([`keyup ${key}`]);
        }
        for (const key of ['Tab', 'Escape', 'ArrowDown', 'ArrowUp', 'ArrowRight']) expect(press(key)).toEqual(both(key));
        rerender(ui(true));
        for (const key of ['ArrowDown', 'ArrowUp']) expect(press(key)).toEqual([]);
        expect(press('Escape')).toEqual(both('Escape'));
      },
    );

    it('a repeated keydown with any other status; without the prop, and with a reason alone, nothing changes', () => {
      const ui = (status?: Status, disabledReason?: string) =>
        inCard(
          <Button leadingIcon={icon} actionStatus={status} {...(disabledReason ? { disabledReason } : {})}>
            Save
          </Button>,
        );
      const { rerender, unmount } = render(ui());
      for (const key of ['Enter', ' ']) expect(press(key, true)).toEqual(both(key));
      for (const status of ['idle', 'success', 'error', 'partial'] as const) {
        rerender(ui(status));
        for (const key of ['Enter', ' ']) {
          expect(press(key, true), status).toEqual([`keyup ${key}`]);
          expect(press(key), status).toEqual(both(key));
        }
        expect(press('ArrowRight', true), status).toEqual(both('ArrowRight'));
      }
      unmount();
      render(ui(undefined, 'Not now'));
      for (const key of ['Enter', ' ']) expect(press(key)).toEqual(both(key));
    });
  });

  describe.each(['Enter', ' '])('the keyup follows its own keydown: "%s"', (key) => {
    const seen: string[] = [];
    const log = (e: React.KeyboardEvent) => seen.push(e.type === 'keyup' ? 'up' : 'down');
    const own = vi.fn();
    const onBlur = vi.fn();
    const ui = (status: Status) => (
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- a container that tracks the keys held
      <div onKeyDown={log} onKeyUp={log}>
        <Button leadingIcon={icon} actionStatus={status} onKeyUp={own} onBlur={onBlur}>
          Save
        </Button>
      </div>
    );
    const setup = (status: Status) => {
      seen.length = 0;
      own.mockClear();
      onBlur.mockClear();
      const { rerender } = render(ui(status));
      return {
        set: (next: Status) => rerender(ui(next)),
        down: (repeat = false) => fireEvent.keyDown(button(), { key, repeat }),
        up: () => fireEvent.keyUp(button(), { key }),
      };
    };

    it('pressed before pending, released while pending: the container sees both, your onKeyUp does not run', () => {
      const { set, down, up } = setup('idle');
      down();
      set('pending');
      down(true);
      up();
      expect(seen).toEqual(['down', 'up']);
      expect(own).not.toHaveBeenCalled();
    });

    it('pressed while pending, released after the outcome: the container sees neither; the next press is whole', () => {
      const { set, down, up } = setup('pending');
      down();
      down(true);
      set('success');
      down(true);
      up();
      expect(seen).toEqual([]);
      expect(own).not.toHaveBeenCalled();
      down();
      up();
      expect(seen).toEqual(['down', 'up']);
      expect(own).toHaveBeenCalledTimes(1);
    });

    it('a repeat held back does not hold the keyup back', () => {
      const { down, up } = setup('pending');
      down(true); // the focus arrived with the key already down
      up();
      expect(seen).toEqual(['up']);
    });

    it('a keyup that never came is forgotten, on blur and at the next press', () => {
      const { set, down, up } = setup('pending');
      down();
      fireEvent.blur(button());
      expect(onBlur).toHaveBeenCalledTimes(1);
      set('success');
      up();
      expect(seen).toEqual(['up']);
      seen.length = 0;
      set('pending');
      down(); // its keyup is lost
      set('success');
      down();
      up();
      expect(seen).toEqual(['down', 'up']);
    });
  });

  it('two keys held at once are paired each on its own', () => {
    const seen: string[] = [];
    const log = (e: React.KeyboardEvent) => seen.push(`${e.type} ${e.key}`);
    const ui = (status: Status) => (
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- a container that tracks the keys held
      <div onKeyDown={log} onKeyUp={log}>
        <Button leadingIcon={icon} actionStatus={status}>
          Save
        </Button>
      </div>
    );
    const { rerender } = render(ui('idle'));
    fireEvent.keyDown(button(), { key: 'Enter' });
    rerender(ui('pending'));
    fireEvent.keyDown(button(), { key: ' ' });
    fireEvent.keyUp(button(), { key: 'Enter' });
    fireEvent.keyUp(button(), { key: ' ' });
    expect(seen).toEqual(['keydown Enter', 'keyup Enter']);

    // The first held back, the second not: its press does not release the first.
    seen.length = 0;
    fireEvent.keyDown(button(), { key: 'Enter' });
    rerender(ui('success'));
    fireEvent.keyDown(button(), { key: ' ' });
    fireEvent.keyUp(button(), { key: ' ' });
    fireEvent.keyUp(button(), { key: 'Enter' });
    expect(seen).toEqual(['keydown  ', 'keyup  ']);
  });

  it('blocks from the render that has pending: an activation before it still runs', () => {
    const run = vi.fn();
    function Demo() {
      const [status, setStatus] = useState<Status>('idle');
      return (
        <Button
          leadingIcon={icon}
          actionStatus={status}
          onClick={() => {
            run();
            setStatus('pending');
          }}
        >
          Save
        </Button>
      );
    }
    render(<Demo />);
    act(() => {
      button().click();
      button().click(); // same task: not rendered yet
    });
    expect(run).toHaveBeenCalledTimes(2);
    fireEvent.click(button());
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('asChild: ignored, with one error, also in StrictMode', () => {
    const ui = (
      <StrictMode>
        <Button asChild actionStatus="pending" leadingIcon={icon}>
          <a href="#x">Open</a>
        </Button>
      </StrictMode>
    );
    render(ui);
    render(ui);
    const [link] = screen.getAllByRole('link');
    expect(link!.querySelector('svg')).toHaveAttribute('data-testid', 'own');
    expect(link).not.toHaveAttribute('aria-busy');
    expect(link).not.toHaveAttribute('aria-disabled');
    expect(error.mock.calls).toEqual([[expect.stringContaining('`actionStatus` is ignored')]]);
  });

  it('action status: each message comes only with its own mistake', () => {
    const link = <a href="#x">Open</a>;
    const IGNORED = '`actionStatus` is ignored';
    const CONFLICT = '`disabled` with `actionStatus="pending"`';
    const cases: [Partial<ButtonProps>, string[]][] = [
      [{ actionStatus: 'pending', disabled: true }, [CONFLICT]],
      [{ actionStatus: 'success', disabled: true }, []],
      [{ actionStatus: 'pending' }, []],
      // The reason wins over `disabled`, so the focus stays: Button has its own message about the two.
      [{ actionStatus: 'pending', disabled: true, disabledReason: 'Not now' }, ['both `disabled` and `disabledReason`']],
      [{ asChild: true, children: link }, []],
      [{ asChild: true, children: link, disabled: true, actionStatus: 'pending', leadingIcon: undefined }, [IGNORED]],
    ];
    for (const [props, expected] of cases) {
      resetDesignWarnings();
      warn.mockClear();
      error.mockClear();
      const { unmount } = render(<Button {...({ children: 'Save', leadingIcon: icon, ...props } as ButtonProps)} />);
      const messages = [...warn.mock.calls, ...error.mock.calls].map((call: unknown[]) => call[0]);
      expect(messages, JSON.stringify({ ...props, children: undefined })).toEqual(expected.map((text) => expect.stringContaining(text)));
      unmount();
    }
  });

  it('production: no message', () => {
    vi.stubEnv('NODE_ENV', 'production');
    render(
      <>
        <Button actionStatus="pending" disabled>
          Save
        </Button>
        <Button asChild actionStatus="idle">
          <a href="#x">Open</a>
        </Button>
      </>,
    );
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('server rendering: the status is in the HTML and hydrates with no error', async () => {
    for (const status of STATUSES) {
      const ui: ReactElement = (
        <Button leadingIcon={icon} actionStatus={status}>
          Save
        </Button>
      );
      const host = document.body.appendChild(document.createElement('div'));
      host.innerHTML = renderToString(ui);
      expect(drawn()).toBe(status);
      const node = button();
      const root = hydrateRoot(host, ui);
      await act(async () => {});
      expect(button()).toBe(node);
      act(() => root.unmount());
      host.remove();
    }
    expect(error).not.toHaveBeenCalled();
  });
});

describe('Button: pressed (#1116)', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    resetDesignWarnings();
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  const off = <svg data-testid="off" />;
  const on = <svg data-testid="on" />;
  const button = () => screen.getByRole('button');
  const icons = () => [...button().querySelectorAll('svg')].map((el) => el.getAttribute('data-testid'));
  const messages = () => [...warn.mock.calls, ...error.mock.calls].map((call: unknown[]) => String(call[0]));
  const toggle = (props: object) => <Button {...({ children: 'Follow', ...props } as ButtonProps)} />;

  it('renders aria-pressed for true and false, none without it, and no attribute of its own', () => {
    const { rerender } = render(toggle({}));
    const names = button().getAttributeNames();
    const classes = button().className;
    expect(names).not.toContain('aria-pressed');
    for (const pressed of [true, false]) {
      rerender(toggle({ pressed, pressedIcon: on, leadingIcon: off }));
      expect(button()).toHaveAttribute('aria-pressed', String(pressed));
      expect(button().getAttributeNames().sort()).toEqual([...names, 'aria-pressed'].sort());
    }
    rerender(toggle({ pressed: undefined, pressedIcon: on }));
    expect(button()).not.toHaveAttribute('aria-pressed');
    expect(button().className).toBe(classes);
    expect(icons()).toEqual([]);
  });

  it('without pressed, a pressedIcon changes nothing in the markup, with an icon, a status or asChild', () => {
    const own = <svg data-testid="off" className="size-7 m-1" style={{ margin: 3 }} />;
    const link = <a href="#x">Open</a>;
    for (const props of [
      { leadingIcon: own },
      { leadingIcon: own, trailingIcon: on },
      { leadingIcon: own, pressed: undefined },
      { leadingIcon: own, 'aria-pressed': true },
      { leadingIcon: own, actionStatus: 'idle' },
      { size: 'icon-md', 'aria-label': 'Follow', children: own },
      { leadingIcon: own, asChild: true, children: link },
      { leadingIcon: own, asChild: true, children: link, pressed: true },
      {},
    ]) {
      const html = (extra: object) => {
        const { container, unmount } = render(toggle({ ...props, ...extra }));
        const text = container.innerHTML;
        unmount();
        return text;
      };
      expect(html({ pressedIcon: on }), JSON.stringify(Object.keys(props))).toBe(html({}));
    }
  });

  it('off, it keeps the class that carries the transition of the plate, so it fades out as it fades in', () => {
    const { rerender } = render(toggle({ pressed: false }));
    for (const size of ['md', 'inline', 'icon-md'] as const) {
      rerender(toggle({ size, 'aria-label': 'Follow', pressed: false }));
      expect(button(), size).toHaveClass('rop-btn-toggle');
    }
    for (const variant of ['primary', 'danger'] as const) {
      rerender(toggle({ variant, pressed: false }));
      expect(button()).toHaveClass(`rop-btn-toggle-${variant}`);
    }
  });

  it('a pressedIcon that is not an icon is as none: leadingIcon stays', () => {
    for (const pressedIcon of ['on', <span key="on">on</span>, [on, off], true]) {
      const { unmount } = render(toggle({ pressed: true, leadingIcon: off, pressedIcon }));
      expect(icons()).toEqual(['off']);
      expect(button()).toHaveTextContent(/^Follow$/);
      unmount();
    }
  });

  it('an aria-pressed of your own keeps the look of today; pressed wins over it', () => {
    const { rerender } = render(toggle({}));
    const classes = button().className;
    rerender(toggle({ 'aria-pressed': true }));
    expect(button()).toHaveAttribute('aria-pressed', 'true');
    expect(button().className).toBe(classes);
    rerender(toggle({ 'aria-pressed': true, pressed: false }));
    expect(button()).toHaveAttribute('aria-pressed', 'false');
  });

  it('on: the plate in the control ink on every light variant, the filled ones their held fill; a text colour of yours replaces the ink', () => {
    const { rerender } = render(toggle({}));
    for (const size of ['sm', 'md', 'lg', 'inline', 'icon-xs', 'icon-md'] as const) {
      for (const variant of ['secondary', 'ghost'] as const) {
        rerender(toggle({ variant, size, 'aria-label': 'Follow', pressed: true }));
        expect(button(), `${variant} ${size}`).toHaveClass('rop-btn-toggle', 'text-rop-control-ink');
        for (const name of ['text-rop-primary-text', 'rop-btn-plate', 'rop-btn-ghost-inline-pressed']) expect(button(), `${variant} ${size}`).not.toHaveClass(name);
        // The line is inside the plate, not on its edge.
        expect(button()).toHaveClass(size === 'icon-xs' || size === 'inline' ? rings.FOCUS_RING_FILLED_XS : rings.FOCUS_RING_FILLED);
      }
    }
    for (const variant of ['primary', 'danger'] as const) {
      rerender(toggle({ variant, pressed: true }));
      expect(button()).toHaveClass(`rop-btn-toggle-${variant}`, 'text-rop-primary-contrast');
      expect(button()).not.toHaveClass('text-rop-control-ink');
      rerender(toggle({ variant, size: 'inline', pressed: true }));
      expect(button()).not.toHaveClass(rings.FOCUS_RING_FILLED_XS);
    }
    rerender(toggle({ variant: 'ghost', pressed: true, className: 'text-rop-error' }));
    expect(button()).toHaveClass('text-rop-error');
    expect(button()).not.toHaveClass('text-rop-control-ink');
    rerender(toggle({ variant: 'ghost', pressed: false }));
    expect(button()).toHaveClass('text-rop-primary-text', 'rop-btn-plate', rings.FOCUS_RING_CONTENT);
    rerender(toggle({ pressed: true, disabledReason: 'Not now' }));
    expect(button()).toHaveClass(rings.FOCUS_RING_INSET);
  });

  it('one icon in the slot: the status, then pressedIcon, then leadingIcon, each at the size of the button', () => {
    const slot = { leadingIcon: off, pressedIcon: on };
    const { rerender } = render(toggle({ ...slot, pressed: false }));
    expect(icons()).toEqual(['off']);
    const classes = button().querySelector('svg')!.getAttribute('class');
    rerender(toggle({ ...slot, pressed: true }));
    expect(icons()).toEqual(['on']);
    expect(button().querySelector('svg')!.getAttribute('class')).toBe(classes);
    rerender(toggle({ ...slot, pressed: true, actionStatus: 'idle' }));
    expect(icons()).toEqual(['on']);
    rerender(toggle({ ...slot, pressed: true, actionStatus: 'pending' }));
    expect(icons()).toEqual([null]);
    // Disabled or unavailable: no spinner, and the icon of the state stays.
    for (const props of [{ disabled: true }, { disabledReason: 'Not now' }]) {
      rerender(toggle({ ...slot, ...props, pressed: true, actionStatus: 'pending' }));
      expect(icons()).toEqual(['on']);
      expect(button()).toHaveAttribute('aria-pressed', 'true');
    }
    rerender(toggle({ leadingIcon: off, pressed: true }));
    expect(icons()).toEqual(['off']);
    expect(messages().filter((text) => text.includes('pressedIcon'))).toEqual([]);
  });

  it('icon-only: pressedIcon replaces the content, with the same name and no warning', () => {
    const of = { size: 'icon-md', 'aria-label': 'Follow', children: off, pressedIcon: on };
    const { rerender } = render(toggle({ ...of, pressed: false }));
    expect(icons()).toEqual(['off']);
    const classes = button().querySelector('svg')!.getAttribute('class');
    rerender(toggle({ ...of, pressed: true }));
    expect(icons()).toEqual(['on']);
    expect(button().querySelector('svg')!.getAttribute('class')).toBe(classes);
    expect(button()).toHaveAccessibleName('Follow');
    expect(messages()).toEqual([]);
  });

  it('warnings: each comes only with its own mistake, also in StrictMode', () => {
    const link = <a href="#x">Open</a>;
    const cases: [object, string[]][] = [
      [{ pressed: false }, []],
      [{ pressed: true, variant: 'ghost', leadingIcon: off, pressedIcon: on }, []],
      [{ variant: 'primary' }, []],
      [{ pressedIcon: on }, []],
      [{ pressed: false, pressedIcon: on }, ['no `leadingIcon`']],
      // Something that is not an icon leaves the slot empty too.
      [{ pressed: false, pressedIcon: on, leadingIcon: 'bell' }, ['no `leadingIcon`']],
      [{ pressed: false, variant: 'primary' }, ['<Button variant="primary"> "Follow" has `pressed`']],
      [{ pressed: true, variant: 'danger' }, ['<Button variant="danger"> "Follow" has `pressed`']],
      [{ asChild: true, children: link }, []],
      [{ asChild: true, children: link, pressed: true, variant: 'primary', pressedIcon: on }, ['<Button asChild>: `pressed` is ignored']],
      [{ asChild: true, children: link, pressed: false }, ['<Button asChild>: `pressed` is ignored']],
    ];
    for (const [props, expected] of cases) {
      resetDesignWarnings();
      warn.mockClear();
      error.mockClear();
      const { unmount } = render(<StrictMode>{toggle(props)}</StrictMode>);
      expect(messages(), JSON.stringify(Object.keys(props))).toEqual(expected.map((text) => expect.stringContaining(text)));
      unmount();
    }
  });

  it('asChild: the link has no aria-pressed, no plate and no icon of the state', () => {
    render(
      <Button asChild pressed leadingIcon={off} pressedIcon={on}>
        <a href="#x">Open</a>
      </Button>,
    );
    const link = screen.getByRole('link');
    expect(link).not.toHaveAttribute('aria-pressed');
    expect(link).not.toHaveClass('rop-btn-toggle');
    expect(link.querySelector('svg')).toHaveAttribute('data-testid', 'off');
  });

  it('a label that changes together with pressed: one warning per button, text or aria-label', () => {
    for (const of of [
      (name: string) => ({ children: name }),
      (name: string) => ({ size: 'icon-md', children: off, 'aria-label': name }),
      // The `aria-label` is the name, whatever the text.
      (name: string) => ({ children: 'Sound', 'aria-label': name }),
    ]) {
      resetDesignWarnings();
      warn.mockClear();
      const ui = (name: string, pressed: boolean) => <StrictMode>{toggle({ ...of(name), pressed })}</StrictMode>;
      const { rerender, unmount } = render(ui('Mute', false));
      rerender(ui('Unmute', true));
      rerender(ui('Mute', false));
      rerender(ui('Unmute', true));
      expect(messages()).toEqual([expect.stringContaining('"Mute" became "Unmute" as `pressed` changed')]);
      expect(messages()[0]).toContain('give it a `key` of its own');
      unmount();
    }
  });

  it('a label changed alone, or pressed changed alone, or a button that becomes a toggle: no warning', () => {
    const { rerender } = render(toggle({ children: 'Mute', pressed: false }));
    rerender(toggle({ children: 'Silenzia', pressed: false }));
    rerender(toggle({ children: 'Silenzia', pressed: true }));
    rerender(toggle({ children: 'Mute', pressed: true }));
    rerender(toggle({ children: 'Mute' }));
    rerender(toggle({ children: 'Unmute', pressed: false }));
    // And one that becomes a toggle already on.
    rerender(toggle({ children: 'Unmute' }));
    rerender(toggle({ children: 'Mute', pressed: true }));
    expect(messages()).toEqual([]);
  });

  it('production: no message', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const { rerender } = render(toggle({ children: 'Mute', variant: 'primary', pressed: false, pressedIcon: on }));
    rerender(toggle({ children: 'Unmute', variant: 'primary', pressed: true, pressedIcon: on }));
    expect(messages()).toEqual([]);
  });

  it('server rendering: attribute, icon and look are in the HTML, and hydrate with no error', async () => {
    const ui = toggle({ pressed: true, leadingIcon: off, pressedIcon: on });
    const host = document.body.appendChild(document.createElement('div'));
    host.innerHTML = renderToString(ui);
    expect(button()).toHaveAttribute('aria-pressed', 'true');
    expect(button()).toHaveClass('rop-btn-toggle');
    expect(icons()).toEqual(['on']);
    const node = button();
    const root = hydrateRoot(host, ui);
    await act(async () => {});
    expect(button()).toBe(node);
    act(() => root.unmount());
    host.remove();
    expect(error).not.toHaveBeenCalled();
  });
});

describe('Button: a disabledReason that counts as none', () => {
  it.each(NO_REASONS)('$name gives the markup of no reason, and the button works', ({ value }) => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);
    const expected = withStableIds(document.body.innerHTML);
    cleanup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(
      <Button onClick={onClick} disabledReason={value}>
        Save
      </Button>,
    );
    expect(withStableIds(document.body.innerHTML)).toBe(expected);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    cleanup();

    // With `disabled` too: plainly disabled, and no "both are set" warning.
    render(
      <Button disabled disabledReason={value}>
        Save
      </Button>,
    );
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a reason that comes and goes from false keeps the DOM node and the focus', () => {
    const { rerender } = render(<Button disabledReason={false}>Save</Button>);
    const button = screen.getByRole('button', { name: 'Save' });
    act(() => button.focus());
    rerender(<Button disabledReason="Saving…">Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toBe(button);
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveFocus();
    rerender(<Button disabledReason={false}>Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toBe(button);
    expect(button).not.toHaveAttribute('aria-disabled');
    expect(button).toHaveFocus();
  });
});
