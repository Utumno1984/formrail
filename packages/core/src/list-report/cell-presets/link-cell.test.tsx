import { act, fireEvent, render, screen } from '@testing-library/react';
import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { isUnsafeHref, linkCell, type LinkCellOptions, type LinkCellRenderProps } from './link-cell';

interface Row {
  text: unknown;
  href?: unknown;
  external?: boolean;
}

const cell = (options: Partial<LinkCellOptions<Row>> = {}) =>
  linkCell<Row>({ value: (row) => row.text as string, href: (row) => row.href as string, ...options });
const show = (node: ReactNode) => render(<>{node}</>).container;
const warnings = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);

afterEach(() => vi.restoreAllMocks());

describe('linkCell', () => {
  it('underlined link with the cell focus style', () => {
    const container = show(cell()({ text: 'Aster', href: '/aster' }));
    const link = screen.getByRole('link', { name: 'Aster' });
    // The link is the only element of the cell: the selector of the cell's focus line (`> div > a:only-child`).
    expect(container.children).toHaveLength(1);
    expect(container.firstElementChild).toBe(link);
    expect(link.getAttribute('href')).toBe('/aster');
    expect(link.classList).toContain('underline');
    expect(link.classList).toContain('rop-focus-inset');
    // The truncation is the link's own.
    expect(link.classList).toContain('text-ellipsis');
    expect(link.classList).not.toContain('block');
    expect(link.hasAttribute('target')).toBe(false);
    expect(link.hasAttribute('rel')).toBe(false);
  });

  it('unsafe schemes', () => {
    const unsafe = [
      'javascript:alert(1)',
      'JavaScript:alert(1)',
      ' javascript:alert(1)',
      '\u0001\u001f javascript:alert(1)',
      '\n\tjavascript:alert(1)',
      'java\nscript:alert(1)',
      'ja\tva\rscript\n:alert(1)',
      'data:text/html,<b>x</b>',
      ' DATA:text/html,x',
      'vbscript:msgbox(1)',
      'VBScript:msgbox(1)',
      // The URL parser refuses these: the scheme is read from the text.
      'javascript://[/%0aalert(1)',
      'JavaScript://[/%0aalert(1)',
      '\u0001\u001f javascript://[/%0aalert(1)',
      'java\nscr\tipt\r://[/%0aalert(1)',
      'data://[/',
      'vbscript://[/',
    ];
    for (const href of unsafe) {
      expect(isUnsafeHref(href), JSON.stringify(href)).toBe(true);
      const warn = warnings();
      const renderLink = vi.fn();
      const render1 = cell({ render: renderLink });
      for (let row = 0; row < 2; row++) {
        const container = show(render1({ text: 'Aster', href }));
        expect(container.textContent).toBe('Aster');
        expect(container.querySelector('a, [href]')).toBeNull();
      }
      expect(renderLink).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]![0]).toContain('linkCell: href() returned a `javascript:`');
      warn.mockRestore();
    }
  });

  it('every other address is passed on as it is', () => {
    const warn = warnings();
    for (const href of ['orders/1', '/orders/1', '?q=data:', '#javascript:', './javascript:x', '//cdn.example/x', 'https://a.example', 'mailto:a@b.example', 'tel:+39012', 'myapp:open', 'http://[', 'http://[/javascript:', 'myjavascript://[']) {
      const link = show(cell()({ text: 'Aster', href })).querySelector('a')!;
      expect(link.getAttribute('href')).toBe(href);
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it('without an address the text is plain', () => {
    const warn = warnings();
    for (const href of [null, undefined, '', ' ']) {
      const container = show(cell()({ text: 'Aster', href }));
      expect(container.textContent).toBe('Aster');
      expect(container.querySelector('a')).toBeNull();
    }
    expect(warn).not.toHaveBeenCalled();
    const container = show(cell()({ text: 'Aster', href: 12 }));
    expect(container.textContent).toBe('Aster');
    expect(container.querySelector('a')).toBeNull();
    expect(warn.mock.calls[0]![0]).toContain('href() returned a value of type number');
  });

  it('external link', () => {
    show(cell({ external: true })({ text: 'Aster', href: '/aster' }));
    const link = screen.getByRole('link', { name: 'Aster (opens in a new tab)' });
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.querySelector('.sr-only')!.textContent).toBe('(opens in a new tab)');

    const perRow = cell({ external: (row) => row.external === true, labels: { newTab: 'nuova scheda' } });
    expect(show(perRow({ text: 'B', href: '/b', external: true })).textContent).toBe('B (nuova scheda)');
    const inside = show(perRow({ text: 'C', href: '/c', external: false }));
    expect(inside.textContent).toBe('C');
    expect(inside.querySelector('a')!.hasAttribute('target')).toBe(false);
  });

  it('a blank `labels.newTab` is replaced by the default, with a warning', () => {
    for (const newTab of ['', ' ', null as never]) {
      const warn = warnings();
      expect(show(cell({ external: true, labels: { newTab } })({ text: 'A', href: '/a' })).textContent).toBe('A (opens in a new tab)');
      expect(warn).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    }
  });

  it('render prop for router links', () => {
    const seen: LinkCellRenderProps[] = [];
    const onClick = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    const RouterLink = forwardRef<HTMLAnchorElement, ComponentPropsWithoutRef<'a'>>(({ children, href, ...props }, ref) => (
      <a data-router="" {...props} href={href} ref={ref} onClick={onClick}>
        {children}
      </a>
    ));
    RouterLink.displayName = 'RouterLink';
    const renderLink = (props: LinkCellRenderProps) => {
      seen.push(props);
      return <RouterLink {...props} />;
    };
    const container = show(cell({ render: renderLink, external: (row) => row.external === true })({ text: 'Aster', href: '/aster' }));
    const link = screen.getByRole('link', { name: 'Aster' });
    expect(container.firstElementChild).toBe(link);
    expect(link.hasAttribute('data-router')).toBe(true);
    expect(link.classList).toContain('underline');
    expect(link.classList).toContain('text-ellipsis');
    fireEvent.click(link);
    expect(onClick).toHaveBeenCalledTimes(1);
    show(cell({ render: renderLink, external: true })({ text: 'Beta', href: '/beta' }));
    expect(Object.keys(seen[0]!).sort()).toEqual(['children', 'className', 'href']);
    expect(Object.keys(seen.at(-1)!).sort()).toEqual(['children', 'className', 'href', 'rel', 'target']);
  });

  it('a render that returns no element does not leave the cell empty', () => {
    const warn = warnings();
    for (const nothing of [null, undefined, false, '', true, [], ' ']) {
      expect(show(cell({ render: () => nothing })({ text: 'Aster', href: '/aster' })).textContent).toBe('Aster');
    }
    expect(warn).toHaveBeenCalledTimes(7);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(show(cell({ render: () => 'As text' })({ text: 'Aster', href: '/aster' })).textContent).toBe('As text');
    expect(show(cell({ render: (props) => <><b>1</b><a {...props}>{props.children}</a></> })({ text: 'Aster', href: '/aster' })).textContent).toBe('1Aster');
    expect(warn).toHaveBeenCalledTimes(7);
    // A fragment takes no props: it is returned as it is, never given the ones of the tooltip.
    expect(error).not.toHaveBeenCalled();
  });

  it('absent text is the dash, with an address too', () => {
    const warn = warnings();
    for (const text of [null, undefined, '']) {
      const container = show(cell({ empty: 'No company' })({ text, href: '/aster' }));
      expect(container.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('No company');
      expect(container.querySelector('a')).toBeNull();
    }
    expect(warn).not.toHaveBeenCalled();
    expect(show(cell()({ text: 0, href: '/zero' })).querySelector('a')!.textContent).toBe('0');
    expect(warn).not.toHaveBeenCalled();
  });

  it('a value with nothing to show is the dash and a value of another type is shown, with one warning', () => {
    for (const [text, shown] of [[' ', '—'], [Number.NaN, '—'], [[], '—'], [Object.create(null), '—'], [false, 'false'], [['a'], 'a']] as const) {
      const warn = warnings();
      const render1 = cell();
      show(render1({ text, href: '/x' }));
      expect(show(render1({ text, href: '/x' })).textContent).toBe(shown);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]![0]).toContain(shown === '—' ? 'the dash is shown' : `shown as it is (${shown})`);
      warn.mockRestore();
    }
  });

  for (const mode of ['own link', 'render'] as const) {
    it(`${mode}: the keyboard focus on a cut link opens the tooltip, and nothing is there before`, () => {
      vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(300);
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100);
      show(cell({ external: true, render: mode === 'render' ? (props) => <a {...props}>{props.children}</a> : undefined })({ text: 'A long name', href: '/a' }));
      const link = screen.getByRole('link');
      expect(screen.queryByRole('tooltip')).toBeNull();
      fireEvent.keyDown(document.body, { key: 'Tab' });
      act(() => link.focus());
      expect(screen.getByRole('tooltip')).toHaveTextContent(/^A long name$/);
    });
  }
});
