import { createRef, StrictMode, type CSSProperties } from 'react';
import { renderToString } from 'react-dom/server';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { Spinner, type SpinnerProps } from './Spinner';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const nextFrame = () => act(() => void vi.advanceTimersByTime(20));

describe('Spinner announced mode', () => {
  it('mounts an empty status region and fills the SAME node on the next frame', () => {
    render(<Spinner />);
    const region = screen.getByRole('status');
    expect(region).toHaveTextContent('');
    nextFrame();
    expect(screen.getByRole('status')).toBe(region);
    expect(region).toHaveTextContent('Loading');
  });

  it('does not rewrite the text on a re-render with the same label', () => {
    const { rerender } = render(<Spinner label="Loading" />);
    nextFrame();
    const region = screen.getByRole('status');
    const records: MutationRecord[] = [];
    const observer = new MutationObserver((r) => records.push(...r));
    observer.observe(region, { subtree: true, childList: true, characterData: true, attributes: true });
    rerender(<Spinner label="Loading" />);
    rerender(<Spinner label="Loading" />);
    nextFrame();
    records.push(...observer.takeRecords());
    expect(records).toHaveLength(0);
  });

  it('a label change updates the text once', () => {
    const { rerender } = render(<Spinner label="Loading" />);
    nextFrame();
    const region = screen.getByRole('status');
    const records: MutationRecord[] = [];
    const observer = new MutationObserver((r) => records.push(...r));
    observer.observe(region, { subtree: true, childList: true, characterData: true });
    rerender(<Spinner label="Saving" />);
    nextFrame();
    records.push(...observer.takeRecords());
    expect(region).toHaveTextContent('Saving');
    expect(records.length).toBeGreaterThan(0);
    const after = records.length;
    rerender(<Spinner label="Saving" />);
    nextFrame();
    expect(observer.takeRecords()).toHaveLength(0);
    expect(after).toBe(records.length);
  });

  it('a label change BEFORE the frame writes only the new text, once (the stale frame is cancelled)', () => {
    const { container, rerender } = render(<Spinner label="A" />);
    const region = container.firstElementChild!;
    const records: MutationRecord[] = [];
    const observer = new MutationObserver((r) => records.push(...r));
    observer.observe(region, { subtree: true, childList: true, characterData: true });
    rerender(<Spinner label="B" />);
    nextFrame();
    records.push(...observer.takeRecords());
    expect(region).toHaveTextContent('B');
    const written = records.flatMap((r) => Array.from(r.addedNodes).map((n) => n.textContent));
    expect(written).toEqual(['B']);
  });

  it('a label change after the first frame produces exactly one text write', () => {
    const { container, rerender } = render(<Spinner label="A" />);
    nextFrame();
    const region = container.firstElementChild!;
    const observer = new MutationObserver(() => {});
    observer.observe(region, { subtree: true, childList: true, characterData: true });
    rerender(<Spinner label="B" />);
    nextFrame();
    const records = observer.takeRecords();
    expect(records.filter((r) => r.addedNodes.length > 0)).toHaveLength(1);
    expect(region).toHaveTextContent('B');
  });

  it('StrictMode writes the text exactly once', () => {
    const { container } = render(
      <StrictMode>
        <Spinner />
      </StrictMode>,
    );
    const region = container.firstElementChild!;
    const observer = new MutationObserver(() => {});
    observer.observe(region, { subtree: true, childList: true, characterData: true });
    nextFrame();
    expect(observer.takeRecords().filter((r) => r.addedNodes.length > 0)).toHaveLength(1);
  });

  it('switching from decorative to announced creates the region and writes the text', () => {
    const { container, rerender } = render(<Spinner decorative />);
    nextFrame();
    rerender(<Spinner />);
    expect(container.firstElementChild).toHaveAttribute('role', 'status');
    expect(container.firstElementChild).toHaveTextContent('');
    nextFrame();
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
  });

  it('changing the label to empty clears the region and logs the error', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender } = render(<Spinner label="Loading" />);
    nextFrame();
    rerender(<Spinner label="" />);
    nextFrame();
    expect(screen.getByRole('status')).toHaveTextContent('');
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('user-supplied aria-hidden / role / aria-live cannot break the status semantics', () => {
    const props = { 'aria-hidden': true, role: 'presentation', 'aria-live': 'off', 'aria-atomic': false } as SpinnerProps;
    render(<Spinner {...props} />);
    const region = screen.getByRole('status');
    expect(region).not.toHaveAttribute('aria-hidden');
    expect(region).not.toHaveAttribute('aria-live');
    expect(region).not.toHaveAttribute('aria-atomic');
  });

  it('decorative ignores a user-supplied role', () => {
    const { container } = render(<Spinner decorative {...({ role: 'status' } as SpinnerProps)} />);
    expect(container.firstElementChild).not.toHaveAttribute('role');
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('unmounting before the frame throws nothing and writes nothing', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container, unmount } = render(<Spinner />);
    const region = container.firstElementChild!;
    unmount();
    nextFrame();
    expect(region).toHaveTextContent('');
    expect(error).not.toHaveBeenCalled();
  });

  it('two spinners have their own region', () => {
    render(
      <>
        <Spinner label="Loading A" />
        <Spinner label="Loading B" />
      </>,
    );
    nextFrame();
    const regions = screen.getAllByRole('status');
    expect(regions).toHaveLength(2);
    expect(regions[0]).toHaveTextContent('Loading A');
    expect(regions[1]).toHaveTextContent('Loading B');
  });

  it('works under StrictMode (effect run twice)', () => {
    render(
      <StrictMode>
        <Spinner />
      </StrictMode>,
    );
    nextFrame();
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
  });

  it('an empty label leaves the region empty and logs an error', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<Spinner label="" />);
    nextFrame();
    expect(screen.getByRole('status')).toHaveTextContent('');
    expect(error).toHaveBeenCalledWith(expect.stringContaining('<Spinner> has an empty label'));
  });

  it.each([['spaces', '   '], ['tabs/newlines', ' \t\n '], ['null (JS consumer)', null]])(
    'a %s label behaves like an empty one: dev error, empty region',
    (_name, value) => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      render(<Spinner label={value as unknown as string} />);
      nextFrame();
      expect(screen.getByRole('status').textContent).toBe('');
      expect(error).toHaveBeenCalledTimes(1);
      expect(error).toHaveBeenCalledWith(expect.stringContaining('<Spinner> has an empty label'));
    },
  );

  it('SSR renders the empty region', () => {
    const html = renderToString(<Spinner />);
    expect(html).toContain('role="status"');
    expect(html).not.toContain('Loading');
  });
});

describe('Spinner decorative mode', () => {
  it('is aria-hidden with no role and no text, even after a frame', () => {
    const { container } = render(<Spinner decorative />);
    nextFrame();
    const root = container.firstElementChild!;
    expect(root).toHaveAttribute('aria-hidden', 'true');
    expect(root).not.toHaveAttribute('role');
    expect(root.textContent).toBe('');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('switching to decorative removes the role and the text', () => {
    const { container, rerender } = render(<Spinner />);
    nextFrame();
    rerender(<Spinner decorative />);
    nextFrame();
    expect(container.firstElementChild).not.toHaveAttribute('role');
    expect(container.textContent).toBe('');
  });
});

describe('Spinner props', () => {
  // The size token goes through `--rop-spinner-size`, which the box reads (the computed 12-32px are
  // measured in e2e/spinner.spec.ts).
  it.each([
    ['xs', '[--rop-spinner-size:var(--icon-rop-xs)]'],
    ['sm', '[--rop-spinner-size:var(--icon-rop-sm)]'],
    ['md', '[--rop-spinner-size:var(--icon-rop-md)]'],
    ['lg', '[--rop-spinner-size:var(--icon-rop-lg)]'],
    ['xl', '[--rop-spinner-size:var(--icon-rop-xl)]'],
  ] as const)('size %s uses its icon token', (size, cls) => {
    const { container } = render(<Spinner size={size} />);
    expect(container.firstElementChild).toHaveClass(cls, 'size-(--rop-spinner-size)');
  });

  it('defaults to md', () => {
    const { container } = render(<Spinner />);
    expect(container.firstElementChild).toHaveClass('[--rop-spinner-size:var(--icon-rop-md)]', 'size-(--rop-spinner-size)');
  });

  it('uses currentColor and animates only under motion-safe', () => {
    const { container } = render(<Spinner />);
    const svg = container.querySelector('svg')!;
    expect(svg.innerHTML).toContain('currentColor');
    expect(svg).toHaveClass('motion-safe:animate-rop-spinner');
    expect(svg).not.toHaveClass('animate-rop-spinner');
  });

  it('does not leak size/label/decorative to the DOM; className wins; ref is forwarded', () => {
    const ref = createRef<HTMLSpanElement>();
    const { container } = render(<Spinner ref={ref} size="lg" label="Wait" className="size-10 text-red-500" data-x="1" />);
    const root = container.firstElementChild!;
    expect(ref.current).toBe(root);
    for (const a of ['size', 'label', 'decorative']) expect(root).not.toHaveAttribute(a);
    expect(root).toHaveAttribute('data-x', '1');
    expect(root).toHaveClass('size-10', 'text-red-500');
    // The box class is now `size-(--rop-spinner-size)` (the token goes through the variable): the
    // consumer's `size-10` replaces it, so the box is the consumer's.
    expect(root).not.toHaveClass('size-(--rop-spinner-size)');
    expect(root.className.split(/\s+/).filter((c) => /^size-/.test(c))).toEqual(['size-10']);
  });

  // Documented choice: `--rop-spinner-size` is the only supported way to a custom size. A `size-*`
  // utility still resizes the box (className wins), but it does not touch the variable, so the
  // alignment length keeps the `size` token: pinned here, and stated in the JSDoc.
  it('a `size-*` utility resizes the box only: the variable, and so the alignment length, keep the size token', () => {
    const { container } = render(<Spinner decorative size="md" className="size-10" />);
    const root = container.firstElementChild!;
    expect(root).toHaveClass('size-10', '[--rop-spinner-size:var(--icon-rop-md)]', 'align-(--rop-spinner-align)');
    expect(root).not.toHaveClass('size-(--rop-spinner-size)');
  });

  it('a custom size through the variable: a consumer `[--rop-spinner-size:*]` class replaces the size definition, the box and the alignment keep reading it', () => {
    const { container } = render(<Spinner decorative size="md" className="[--rop-spinner-size:40px]" />);
    const classes = container.firstElementChild!.className.split(/\s+/);
    expect(classes.filter((c) => c.includes('--rop-spinner-size:'))).toEqual(['[--rop-spinner-size:40px]']);
    expect(classes).toEqual(
      expect.arrayContaining([
        'size-(--rop-spinner-size)',
        'align-(--rop-spinner-align)',
        '[--rop-spinner-align:calc(0.35em-var(--rop-spinner-size)/2)]',
        'supports-[top:1cap]:[--rop-spinner-align:calc(0.5cap-var(--rop-spinner-size)/2)]',
      ]),
    );
  });

  it('a custom size through `style` reaches the DOM and keeps every class', () => {
    const style = { '--rop-spinner-size': '40px' } as CSSProperties;
    const { container } = render(<Spinner decorative size="xs" style={style} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.style.getPropertyValue('--rop-spinner-size')).toBe('40px');
    expect(root).toHaveClass('size-(--rop-spinner-size)', '[--rop-spinner-size:var(--icon-rop-xs)]');
  });

  it('the cap-height position is a vertical-align length on the root, nothing positional on the svg; className merges cleanly', () => {
    const { container, rerender } = render(<Spinner decorative size="sm" className="top-0" />);
    let root = container.firstElementChild!;
    expect(root).toHaveClass('top-0');
    expect(root).toHaveClass(
      'align-(--rop-spinner-align)',
      '[--rop-spinner-align:calc(0.35em-var(--rop-spinner-size)/2)]',
      'supports-[top:1cap]:[--rop-spinner-align:calc(0.5cap-var(--rop-spinner-size)/2)]',
    );
    // No `top` offset any more: outside a line of text the spinner stays on the centre of its box.
    expect(root.className).not.toMatch(/top-\[/);
    const svg = root.querySelector('svg')!;
    expect(svg.getAttribute('class')).not.toMatch(/\btop-|relative/);
    expect(svg).toHaveClass('m-0!');

    rerender(<Spinner decorative className="absolute top-1/2 left-1/2" />);
    root = container.firstElementChild!;
    expect(root).toHaveClass('absolute', 'top-1/2', 'left-1/2');
    expect(root).not.toHaveClass('relative');
  });

  // Previously each size carried its own length built from its token; the length now reads
  // `--rop-spinner-size`, which each size defines from its own token (same computed value).
  it('every size defines the variable from its own token, and the alignment length is built from the variable', () => {
    for (const size of ['xs', 'sm', 'md', 'lg', 'xl'] as const) {
      const { container, unmount } = render(<Spinner decorative size={size} />);
      const classes = container.firstElementChild!.className.split(/\s+/);
      expect(classes.filter((c) => c.includes('--rop-spinner-size:'))).toEqual([`[--rop-spinner-size:var(--icon-rop-${size})]`]);
      expect(classes.filter((c) => c.includes('--rop-spinner-align:'))).toEqual([
        '[--rop-spinner-align:calc(0.35em-var(--rop-spinner-size)/2)]',
        'supports-[top:1cap]:[--rop-spinner-align:calc(0.5cap-var(--rop-spinner-size)/2)]',
      ]);
      unmount();
    }
  });

  it.each(['align-top', 'align-middle', 'align-baseline', 'align-[2px]'])(
    'a consumer `%s` replaces the default alignment: no other align-* class is left on the root',
    (align) => {
      const { container } = render(<Spinner decorative size="sm" className={align} />);
      const classes = container.firstElementChild!.className.split(/\s+/);
      // The default `align-(--rop-spinner-align)` is gone; the variable definitions are not align-* classes.
      expect(classes.filter((c) => /(^|:)align-/.test(c))).toEqual([align]);
    },
  );

  it('has no literal align-* utility class in its source comments (Tailwind scans comments and would emit a rule into styles.css)', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync('src/spinner/Spinner.tsx', 'utf8');
    const comments = source.split('\n').filter((line) => line.trim().startsWith('//'));
    expect(comments.filter((line) => /`align-[a-z[]/.test(line))).toEqual([]);
  });
});
