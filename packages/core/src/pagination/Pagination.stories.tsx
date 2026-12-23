import { useEffect, useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { exampleStory } from '../internal/example-story';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { CLASS_NAME_ARG } from '../internal/story-docs';
import { Pagination, type PaginationProps } from './Pagination';

interface DemoArgs extends Omit<PaginationProps, 'onPageChange'> {
  onPageChange: (page: number) => void;
}

/** Local state that follows the controlled `page`; `onPageChange` is the Actions-panel spy. */
function Demo({ page: initial, onPageChange, ...args }: DemoArgs) {
  const [page, setPage] = useState(initial);
  // Follow the Controls panel when `page` is edited there (render-time adjustment, no effect).
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setPage(initial);
  }
  return (
    <div style={{ padding: 8 }}>
      <Pagination
        {...args}
        data-testid="pagination"
        page={page}
        onPageChange={(next) => {
          onPageChange(next);
          setPage(next);
        }}
      />
    </div>
  );
}

const meta = {
  title: 'Navigation/Pagination',
  component: Pagination,
  parameters: { layout: 'padded' },
  argTypes: {
    page: { control: { type: 'number', min: 1 } },
    pageCount: { control: { type: 'number', min: 0 } },
    // Read only with an unknown total. No `if`: a conditional argType also drops the row from the Docs props table.
    hasNextPage: { control: 'boolean' },
    siblingCount: { control: { type: 'number', min: 0, max: 4 } },
    boundaryCount: { control: { type: 'number', min: 0, max: 4 } },
    disabled: { control: 'boolean' },
    labels: { control: 'object' },
    className: CLASS_NAME_ARG,
    onPageChange: { control: false },
  },
  args: { page: 1, pageCount: 120, siblingCount: 1, boundaryCount: 1, disabled: false, onPageChange: fn() },
  render: (args) => <Demo {...(args as DemoArgs)} />,
} satisfies Meta<typeof Pagination>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Example: Story = { tags: ['example', '!visual'], ...exampleStory('Pagination.example.tsx') };

/** Next from page 1 to the last of 120: the focus follows and the width never changes. */
export const Playground: Story = {
  tags: ['playground'],
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const nav = canvas.getByRole('navigation', { name: 'Pagination' });
    const width = nav.getBoundingClientRect().width;
    const next = canvas.getByRole('button', { name: 'Next page' });
    await userEvent.click(next);
    const last = Number(args.pageCount); // a known total here (120 by default)
    for (let page = 2; page <= last; page++) {
      if (page > 2) await userEvent.keyboard('{Enter}');
      // cheap synchronous checks per step: the current page and a constant width
      const current = canvasElement.querySelector('[aria-current="page"]');
      await expect(current?.getAttribute('aria-label')).toBe(`Page ${page}`);
      await expect(Math.abs(nav.getBoundingClientRect().width - width)).toBeLessThanOrEqual(0.5);
    }
    await expect(args.onPageChange).toHaveBeenCalledTimes(last - 1);
    await expect(args.onPageChange).toHaveBeenLastCalledWith(last);
    await expect(canvas.getByRole('button', { name: 'Next page' })).toBeDisabled();
    // the disabled "Next" had the focus: it moved to the current page, not to <body>
    await expect(canvas.getByRole('button', { name: `Page ${last}` })).toHaveFocus();
  },
};

/** The same control without the `play` function: for manual use and for the e2e tests that set `page` via args. */
export const Manual: Story = {};

const stack = { display: 'grid', gap: 16, color: 'var(--color-rop-text)' } as const;

// `tags` are written inline in each story: Storybook reads them statically, a spread is not seen.
const noControls = { controls: { disable: true } };

/** Visual: first page of 120. */
export const FirstPage: Story = { tags: ['visual'], parameters: noControls, args: { page: 1, pageCount: 120 } };
/** Visual: a page in the middle of 120. */
export const MiddlePage: Story = { tags: ['visual'], parameters: noControls, args: { page: 60, pageCount: 120 } };
/** Visual: the last page of 120. */
export const LastPage: Story = { tags: ['visual'], parameters: noControls, args: { page: 120, pageCount: 120 } };
/** Visual: a single page (also what pageCount 0 renders). */
export const SinglePage: Story = { tags: ['visual'], parameters: noControls, args: { page: 1, pageCount: 1 } };
/** Visual: the whole control disabled (e.g. while loading); same size as the enabled one. */
export const Disabled: Story = {
  tags: ['visual'],
  parameters: noControls,
  args: { page: 60, pageCount: 120, disabled: true },
};

/** The parent disables the whole control while the new page "loads" (300 ms): the focus is not lost. */
function LoadingDemo({ onPageChange, ...args }: DemoArgs) {
  const [page, setPage] = useState(args.page);
  const [loading, setLoading] = useState(false);
  return (
    <div style={{ padding: 8 }}>
      <Pagination
        {...args}
        data-testid="pagination"
        page={page}
        disabled={loading}
        onPageChange={(next) => {
          onPageChange(next);
          setPage(next);
          setLoading(true);
          window.setTimeout(() => setLoading(false), 300);
        }}
      />
    </div>
  );
}

/**
 * Click "Next page" (or focus it and press Enter): the control is disabled for 300 ms, as a parent would while
 * fetching the page. When it is enabled again the focus is on the new current page, not lost on `<body>`.
 */
export const LoadingOnChange: Story = {
  parameters: noControls,
  args: { page: 5, pageCount: 10 },
  render: (args) => <LoadingDemo {...(args as DemoArgs)} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const next = canvas.getByRole('button', { name: 'Next page' });
    next.focus();
    await userEvent.keyboard('{Enter}');
    await expect(args.onPageChange).toHaveBeenCalledWith(6);
    // once loading ends the focus is on the current page, not on <body>, and Enter keeps working
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Page 6' })).toBeEnabled(), { timeout: 2000 });
    await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Page 6'));
    await userEvent.keyboard('{Tab}{Enter}');
    await expect(args.onPageChange).toHaveBeenLastCalledWith(7);
  },
};

/** Visual: right-to-left; the arrows are mirrored. */
export const RightToLeft: Story = {
  tags: ['visual'],
  parameters: noControls,
  args: { page: 60, pageCount: 120 },
  render: (args) => (
    <div dir="rtl" style={stack}>
      <Demo {...(args as DemoArgs)} />
    </div>
  ),
};

/** Pages of the simulated cursor server of the "Unknown total" stories. */
const CURSOR_SERVER_PAGES = 4;
/** Latency of its answer: `hasNextPage` turns false a moment after the click, as with a real server. */
const CURSOR_SERVER_LATENCY_MS = 150;

/**
 * A parent paging a server that gives no total: the page changes at once, and the simulated server
 * answers `CURSOR_SERVER_LATENCY_MS` later whether a next page exists (the last request wins). While a
 * request is pending the frame carries `data-pending`, which the play function and the e2e wait on.
 */
function UnknownTotalDemo({ page: initialPage, hasNextPage: initialHasNext = false, onPageChange, ...args }: DemoArgs) {
  const [page, setPage] = useState(initialPage);
  const [hasNextPage, setHasNextPage] = useState(initialHasNext);
  const [pending, setPending] = useState(false);
  // Follow the Controls panel when `page` or `hasNextPage` is edited there (render-time adjustment, no effect).
  const [seen, setSeen] = useState({ page: initialPage, hasNextPage: initialHasNext });
  // Only the edited one is realigned: editing `hasNextPage` must not send the demo back to its first page.
  if (seen.page !== initialPage || seen.hasNextPage !== initialHasNext) {
    setSeen({ page: initialPage, hasNextPage: initialHasNext });
    if (seen.page !== initialPage) setPage(initialPage);
    if (seen.hasNextPage !== initialHasNext) setHasNextPage(initialHasNext);
  }
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <div style={{ padding: 8 }} data-pending={pending ? 'true' : undefined}>
      <Pagination
        {...args}
        data-testid="pagination"
        page={page}
        hasNextPage={hasNextPage}
        onPageChange={(next) => {
          onPageChange(next);
          setPage(next);
          setPending(true);
          // A newer request replaces the one in flight: only its answer is applied.
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => {
            setPending(false);
            setHasNextPage(next < CURSOR_SERVER_PAGES);
          }, CURSOR_SERVER_LATENCY_MS);
        }}
      />
    </div>
  );
}

const UNKNOWN_TOTAL_ARGS = { page: 1, pageCount: null, hasNextPage: true };

/**
 * Unknown total (`pageCount={null}`), as with a server that pages with a cursor and gives no count:
 * Previous, the current page and Next, enabled while the server says `hasNextPage`. The simulated
 * server has 4 pages and answers 150 ms after each click. The play presses Next from the keyboard
 * until the server says there is no next page: the width never changes, Next ends disabled and the
 * focus is on the current page, not on `<body>`.
 */
export const UnknownTotal: Story = {
  tags: ['visual'],
  args: UNKNOWN_TOTAL_ARGS,
  render: (args) => <UnknownTotalDemo {...(args as DemoArgs)} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const nav = canvas.getByRole('navigation', { name: 'Pagination' });
    const frame = nav.parentElement!;
    const width = nav.getBoundingClientRect().width;
    const next = canvas.getByRole<HTMLButtonElement>('button', { name: 'Next page' });
    const first = args.page;
    let page = first;
    next.focus();
    while (!next.disabled) {
      if (page - first > 10) throw new Error('the simulated server never said there is no next page');
      await userEvent.keyboard('{Enter}');
      page += 1;
      await expect(canvasElement.querySelector('[aria-current="page"]')?.getAttribute('aria-label')).toBe(`Page ${page}`);
      await waitFor(() => expect(frame).not.toHaveAttribute('data-pending'));
      await expect(Math.abs(nav.getBoundingClientRect().width - width)).toBeLessThanOrEqual(0.5);
    }
    await expect(page).toBe(CURSOR_SERVER_PAGES);
    await expect(args.onPageChange).toHaveBeenCalledTimes(page - first);
    await expect(args.onPageChange).toHaveBeenLastCalledWith(page);
    await expect(next).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Previous page' })).toBeEnabled();
    // Next was disabled while it had the focus: the focus moved to the current page, not to <body>
    await expect(canvas.getByRole('button', { name: `Page ${page}` })).toHaveFocus();
  },
};

/** The "Unknown total" control without the play function: for manual use and for the e2e tests. */
export const UnknownTotalManual: Story = {
  args: UNKNOWN_TOTAL_ARGS,
  render: (args) => <UnknownTotalDemo {...(args as DemoArgs)} />,
};
