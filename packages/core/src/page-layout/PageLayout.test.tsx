import { createRef, Fragment, useState, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { act, render, screen } from '@testing-library/react';
import { PageLayout } from './PageLayout';
import { rootClass, titleRowClass } from './page-layout-styles';

const SLOTS = ['breadcrumbs', 'title', 'actions', 'info', 'filters', 'footer'] as const;

function Null() {
  return null;
}

describe('PageLayout', () => {
  it('renders every slot in the fixed order, whatever the order of the props', () => {
    render(
      <PageLayout
        footer={<p>footer</p>}
        filters={<p>filters</p>}
        info={<p>info</p>}
        actions={<p>actions</p>}
        title={<p>title</p>}
        breadcrumbs={<p>breadcrumbs</p>}
      >
        <p>body</p>
      </PageLayout>,
    );
    const order = ['breadcrumbs', 'title', 'actions', 'info', 'filters', 'body', 'footer'];
    const nodes = order.map((t) => screen.getByText(t));
    nodes.slice(1).forEach((node, i) => {
      expect(nodes[i]!.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  it('uses no CSS reordering and no clipping', () => {
    expect(`${rootClass} ${titleRowClass}`).not.toMatch(/order-|row-reverse|flex-col-reverse|overflow-/);
  });

  it('title and body only: exactly two rows and no element for the other slots', () => {
    const { container } = render(<PageLayout title="T">body</PageLayout>);
    const root = container.firstElementChild as HTMLElement;
    expect(root.children).toHaveLength(2);
    expect(root.children[0]).toHaveTextContent('T');
    expect(root.children[1]).toHaveTextContent('body');
  });

  it('the body alone: a single row', () => {
    const { container } = render(<PageLayout>body</PageLayout>);
    expect((container.firstElementChild as HTMLElement).children).toHaveLength(1);
  });

  // Empty values: no wrapper at all for any slot.
  const EMPTY: [string, ReactNode][] = [
    ['undefined', undefined],
    ['null', null],
    ['false', false],
    ['an empty string', ''],
    ['a blank string', '   '],
    ['an empty array', []],
    [
      'a fragment of nulls',
      <Fragment key="f">
        {null}
        {false}
      </Fragment>,
    ],
    ['an array of nulls', [null, false]],
  ];
  describe.each(SLOTS)('slot %s', (slot) => {
    it.each(EMPTY)('given %s: no row', (_name, value) => {
      const { container } = render(<PageLayout {...{ [slot]: value }}>body</PageLayout>);
      const root = container.firstElementChild as HTMLElement;
      expect(root.children).toHaveLength(1);
      expect(root.firstElementChild).toHaveTextContent('body');
    });

    it('given content: a row that carries it', () => {
      const { container } = render(<PageLayout {...{ [slot]: <i data-testid="x" /> }}>body</PageLayout>);
      expect(screen.getByTestId('x')).toBeInTheDocument();
      expect((container.firstElementChild as HTMLElement).children).toHaveLength(2);
    });
  });

  describe.each(EMPTY)('an empty or whitespace-only slot (%s) next to a filled one', (_name, value) => {
    it('actions: the title row holds only the title wrapper', () => {
      const { container } = render(
        <PageLayout title="T" actions={value}>
          body
        </PageLayout>,
      );
      const area = (container.firstElementChild as HTMLElement).firstElementChild as HTMLElement;
      const row = area.firstElementChild as HTMLElement;
      expect(row.children).toHaveLength(1);
      expect(row.firstElementChild).toHaveTextContent('T');
    });

    it('title: next to actions, the title row holds only the actions wrapper', () => {
      const { container } = render(
        <PageLayout title={value} actions={<button>Go</button>}>
          body
        </PageLayout>,
      );
      const area = (container.firstElementChild as HTMLElement).firstElementChild as HTMLElement;
      const row = area.firstElementChild as HTMLElement;
      expect(row.children).toHaveLength(1);
      expect(row.firstElementChild).toContainElement(screen.getByRole('button', { name: 'Go' }));
    });

    it('title: no title row at all, the area holds only the breadcrumbs', () => {
      const { container } = render(
        <PageLayout breadcrumbs="b" title={value}>
          body
        </PageLayout>,
      );
      const area = (container.firstElementChild as HTMLElement).firstElementChild as HTMLElement;
      expect(area.children).toHaveLength(1);
      expect(area.firstElementChild).toHaveTextContent('b');
    });
  });

  it('breadcrumbs alone make a title area without an empty title row', () => {
    const { container } = render(<PageLayout breadcrumbs={<p>crumbs</p>}>body</PageLayout>);
    const area = (container.firstElementChild as HTMLElement).firstElementChild as HTMLElement;
    expect(area.children).toHaveLength(1);
    expect(area).toHaveTextContent('crumbs');
  });

  it('actions without a title: only the actions in the title row', () => {
    const { container } = render(<PageLayout actions={<button>Go</button>}>body</PageLayout>);
    const row = ((container.firstElementChild as HTMLElement).firstElementChild as HTMLElement)
      .firstElementChild as HTMLElement;
    expect(row.children).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Go' })).toBeInTheDocument();
  });

  describe('a slot whose component renders null', () => {
    it.each(['info', 'filters', 'footer'] as const)('%s: its wrapper is empty and hidden by :empty', (slot) => {
      const { container } = render(<PageLayout {...{ [slot]: <Null /> }}>body</PageLayout>);
      // A component is a node: hasContent counts it, so the wrapper exists and is empty.
      const root = container.firstElementChild as HTMLElement;
      const wrapper = (slot === 'footer' ? root.lastElementChild : root.firstElementChild) as HTMLElement;
      expect(wrapper).toBeEmptyDOMElement();
      expect(wrapper.className).toContain('empty:hidden');
    });

    it.each(['breadcrumbs', 'title', 'actions'] as const)('%s: its wrapper is empty and hidden by :empty', (slot) => {
      const extra = slot === 'breadcrumbs' ? {} : { breadcrumbs: 'b' };
      const { container } = render(<PageLayout {...extra} {...{ [slot]: <Null /> }}>body</PageLayout>);
      const area = (container.firstElementChild as HTMLElement).firstElementChild as HTMLElement;
      const wrapper = (
        slot === 'breadcrumbs' ? area.firstElementChild : area.lastElementChild!.firstElementChild
      ) as HTMLElement;
      expect(wrapper).toBeEmptyDOMElement();
      expect(wrapper.className).toContain('empty:hidden');
    });

    it('after mount (data loaded): the wrapper stays, empty and hidden, with no content left', () => {
      function Pill({ show }: { show: boolean }) {
        return show ? <span>3 items</span> : null;
      }
      function Harness() {
        const [show, setShow] = useState(true);
        return (
          <PageLayout info={<Pill show={show} />}>
            <button onClick={() => setShow(false)}>load</button>
          </PageLayout>
        );
      }
      const { container } = render(<Harness />);
      const root = container.firstElementChild as HTMLElement;
      expect(root.children).toHaveLength(2);
      act(() => screen.getByText('load').click());
      expect(screen.queryByText('3 items')).toBeNull();
      expect(root.children[0]).toBeEmptyDOMElement();
      expect(root.children[0]!.className).toContain('empty:hidden');
    });
  });

  it('is a plain div tree: no landmark element and no landmark role', () => {
    const { container } = render(
      <PageLayout breadcrumbs="b" title="t" actions="a" info="i" filters="f" footer="ft">
        body
      </PageLayout>,
    );
    expect(container.querySelectorAll('header, footer, main, section, nav, aside')).toHaveLength(0);
    expect(container.querySelectorAll('[role]')).toHaveLength(0);
    expect(screen.queryByRole('banner')).toBeNull();
    expect(screen.queryByRole('contentinfo')).toBeNull();
    expect(screen.queryByRole('main')).toBeNull();
  });

  it('a nested PageLayout adds no landmark and no padding', () => {
    const { container } = render(
      <PageLayout title="Outer">
        <PageLayout title="Inner" footer="end">
          inner body
        </PageLayout>
      </PageLayout>,
    );
    expect(container.querySelectorAll('header, footer, main, section')).toHaveLength(0);
    expect(rootClass).not.toMatch(/(^|\s)(p|px|py|ps|pe|pt|pb|border)(-|\s|$)/);
  });

  it('gap between rows is the List Report one (0.75rem), declared once, with the same classes', () => {
    expect(rootClass).toBe(
      'flex h-full min-h-0 min-w-0 max-w-full flex-col gap-3 font-rop-sans text-rop-body text-rop-text',
    );
    expect(titleRowClass).toBe('flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4');
  });

  it('merges className through cn (a conflicting class wins), forwards ref and other attributes to the root', () => {
    const ref = createRef<HTMLDivElement>();
    const { container } = render(
      <PageLayout ref={ref} className="gap-6 custom" data-testid="root" id="page" aria-label="x">
        body
      </PageLayout>,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(ref.current).toBe(root);
    expect(root).toHaveAttribute('id', 'page');
    expect(root).toHaveAttribute('data-testid', 'root');
    expect(root).toHaveClass('gap-6', 'custom');
    expect(root).not.toHaveClass('gap-3');
  });

  it('the slot props never reach the DOM', () => {
    const { container } = render(
      <PageLayout breadcrumbs="b" title="t" actions="a" info="i" filters="f" footer="ft">
        body
      </PageLayout>,
    );
    const root = container.firstElementChild as HTMLElement;
    for (const el of [root, ...Array.from(root.querySelectorAll('*'))]) {
      for (const name of [...SLOTS, 'children']) expect(el.hasAttribute(name)).toBe(false);
    }
    expect(root.getAttributeNames()).toEqual(['class']);
  });

  it('a very long title without spaces can wrap', () => {
    render(<PageLayout title={'x'.repeat(200)}>body</PageLayout>);
    expect(screen.getByText('x'.repeat(200)).className).toContain('[overflow-wrap:anywhere]');
  });

  describe('SSR', () => {
    it.each([
      ['every slot', { breadcrumbs: 'b', title: 't', actions: 'a', info: 'i', filters: 'f', footer: 'ft' }],
      ['only the title', { title: 't' }],
    ])('renderToString with %s does not throw and hydrates without a mismatch', async (_name, slots) => {
      const tree = <PageLayout {...slots}>body</PageLayout>;
      const host = document.createElement('div');
      host.innerHTML = renderToString(tree);
      document.body.appendChild(host);
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { hydrateRoot } = await import('react-dom/client');
      await act(async () => {
        hydrateRoot(host, tree);
      });
      expect(errors).not.toHaveBeenCalled();
      errors.mockRestore();
      host.remove();
    });
  });
});
