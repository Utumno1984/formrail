import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as rings from '../internal/focus-ring';
import { expandClasses } from '../../test/helpers/component-classes';
import { Button, ghostIconXsButtonClass, type ButtonSize, type ButtonVariant } from './Button';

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
