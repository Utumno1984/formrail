import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { exampleStory } from '../../../core/src/internal/example-story';
import { withoutControls } from '../../../core/src/internal/story-docs';
import type { ChangeEntry } from '../change-summary/types';
import { RebaseNotice, type RebaseNoticeProps } from './RebaseNotice';
import type { RebaseConflict } from './types';

const applied = (path: string, label: string, before: unknown, after: unknown): ChangeEntry => ({
  path,
  label,
  labelPath: label.split(' > '),
  kind: 'changed',
  before,
  after,
  beforeMissing: false,
  afterMissing: false,
});

const conflict = (path: string, label: string, mine: unknown, theirs: unknown, theirsMissing = false): RebaseConflict => ({
  path,
  label,
  base: undefined,
  mine,
  theirs,
  baseMissing: false,
  mineMissing: false,
  theirsMissing,
});

// Noon UTC: the same calendar day in every time zone of the controls.
const APPLIED: ChangeEntry[] = [applied('status', 'Status', 'Open', 'Approved'), applied('supplier', 'Supplier', 'Rossi', 'Rossi Ltd')];
const DUE_DATE = conflict('dueDate', 'Due date', new Date('2026-03-05T12:00:00Z'), new Date('2026-03-12T12:00:00Z'));

/** About 300 characters each: the values wrap inside the notice, never scroll it sideways. */
const LONG_MINE =
  'Approved after the second check by the finance team. The supplier confirmed by email that the amount includes the transport costs agreed in the framework contract, so no credit note is expected and payment goes out with the next batch of transfers.';
const LONG_THEIRS =
  'On hold: the purchase order number on the invoice does not match the one in the contract. Ask the supplier for a corrected copy before approving, and keep the delivery notes attached to this invoice until the yearly audit, as the auditors asked last year.';
const THREE: RebaseConflict[] = [
  DUE_DATE,
  conflict('notes', 'Notes', LONG_MINE, LONG_THEIRS),
  conflict('lineItems.1', 'Line items > Item 2 (Installation of the ventilation units on the third floor)', { description: 'Installation', quantity: 5 }, undefined, true),
];

const meta: Meta<RebaseNoticeProps> = {
  title: 'Pro/RebaseNotice',
  component: RebaseNotice,
  parameters: { layout: 'padded' },
  argTypes: {
    applied: { control: 'object' },
    conflicts: { control: 'object' },
    pending: { control: 'boolean' },
    labels: { control: 'object' },
    locale: { control: 'select', options: ['en-US', 'en-GB', 'de-DE'] },
    timeZone: { control: 'select', options: ['UTC', 'Europe/Rome', 'America/New_York'] },
    // A function: no control can build it (see the `Pro/ChangeSummary` page for a `renderValue` demo).
    ...withoutControls('renderValue'),
  },
  args: {
    applied: APPLIED,
    conflicts: [DUE_DATE, conflict('amount', 'Amount', 1200, 1350)],
    pending: false,
    labels: { title: 'This invoice was updated while you were editing.' },
    locale: 'en-US',
    timeZone: 'UTC',
    onAcceptTheirs: fn(),
    onKeepMine: fn(),
    onAcceptAllTheirs: fn(),
  },
};

export default meta;
type Story = StoryObj<RebaseNoticeProps>;

export const Example: Story = { tags: ['example', '!visual'], ...exampleStory('RebaseNotice.example.tsx') };

/**
 * The notice of a form whose choices close the conflicts, as `useFormRebase` does: every choice also reaches the
 * Actions panel. Edit `applied` and `conflicts` in the Controls. The play function resolves both conflicts: after
 * "Use server value for Due date" the focus moves to the same choice of the conflict that takes its place, then
 * "Keep mine for Amount" leaves only the count of the applied changes.
 */
export const Playground: Story = {
  tags: ['playground'],
  render: function Render(args) {
    const [conflicts, setConflicts] = useState(args.conflicts);
    const close = (path: string) => setConflicts((list) => list.filter((c) => c.path !== path));
    return (
      <RebaseNotice
        {...args}
        conflicts={conflicts}
        onAcceptTheirs={(path) => {
          args.onAcceptTheirs(path);
          close(path);
        }}
        onKeepMine={(path) => {
          args.onKeepMine(path);
          close(path);
        }}
        onAcceptAllTheirs={() => {
          args.onAcceptAllTheirs();
          setConflicts([]);
        }}
      />
    );
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const items = () => within(canvas.getByRole('list', { name: 'Conflicts' })).getAllByRole('listitem');
    await expect(items()).toHaveLength(2);
    await expect(items()[0]).toHaveTextContent('Due date Yours: Mar 5, 2026 Server: Mar 12, 2026');

    await userEvent.click(canvas.getByRole('button', { name: 'Use server value for Due date' }));
    await expect(args.onAcceptTheirs).toHaveBeenCalledWith('dueDate');
    await waitFor(() => expect(items()).toHaveLength(1));
    // The focus never falls on <body>: the same choice of the conflict that took the place of the closed one.
    await expect(canvas.getByRole('button', { name: 'Use server value for Amount' })).toHaveFocus();

    await userEvent.click(canvas.getByRole('button', { name: 'Keep mine for Amount' }));
    await expect(args.onKeepMine).toHaveBeenCalledWith('amount');
    await waitFor(() => expect(canvas.queryByRole('list', { name: 'Conflicts' })).toBeNull());
    await expect(canvasElement.querySelector('.rop-pro-rebase-notice')).toHaveTextContent('Status and Supplier were updated.');
    await expect(canvasElement.querySelector('.rop-pro-rebase-notice')).toHaveFocus();
    await expect(args.onAcceptAllTheirs).not.toHaveBeenCalled();
  },
};

const MANY_APPLIED: ChangeEntry[] = [
  ...APPLIED,
  applied('amount', 'Amount', 1200, 1350),
  applied('dueDate', 'Due date', 'Jun 1, 2026', 'Jun 15, 2026'),
  applied('notes', 'Notes', null, ''),
  applied('lineItems.0.quantity', 'Line items > Item 1 > Quantity', 2, 3),
];

/**
 * More than three server changes: the notice shows the count and a list of the fields with the value before and
 * after, closed until opened. The play function opens it and checks that the focus stays on the summary and that the
 * rows read as expected (the keyboard path, with a real Enter key, is covered by the e2e).
 */
export const ManyApplied: Story = {
  tags: ['visual'],
  args: { conflicts: [], applied: MANY_APPLIED },
  play: async ({ canvasElement }) => {
    const summary = within(canvasElement).getByText('6 fields were updated.');
    const details = summary.closest('details')!;
    await expect(details).not.toHaveAttribute('open');
    await userEvent.click(summary);
    await expect(details).toHaveAttribute('open');
    await expect(summary).toHaveFocus();
    const rows = within(within(canvasElement).getByRole('list', { name: 'Updated fields' })).getAllByRole('listitem');
    await expect(rows).toHaveLength(6);
    await expect(rows[0]).toHaveTextContent('Status Before: Open Now: Approved');
    await expect(rows[5]).toHaveTextContent('Line items > Item 1 > Quantity Before: 2 Now: 3');
    // The baseline is taken at rest: no focus ring on the summary.
    (document.activeElement as HTMLElement | null)?.blur();
    await expect(details).toHaveAttribute('open');
  },
};

/** Four fields: the smallest list behind the disclosure. It fits whatever the viewport, so nothing is cut and it is not a tab stop. */
export const FourApplied: Story = {
  args: {
    conflicts: [],
    applied: Array.from({ length: 4 }, (_, i) => applied(`field${i + 1}`, `Field ${i + 1}`, i, i + 1)),
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByText('4 fields were updated.'));
    const list = within(canvasElement).getByRole('list', { name: 'Updated fields' });
    await expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    // The tab stop is there exactly when the list overflows (a very short canvas can make even four rows scroll).
    await waitFor(() => expect(list.hasAttribute('tabindex')).toBe(list.scrollHeight > list.clientHeight + 1));
  },
};

/** Twelve fields: the height cap applies whatever the number of fields; whether the list scrolls depends on the height available (a short viewport, or the 45rem cap). */
export const TwelveApplied: Story = {
  args: {
    conflicts: [],
    applied: Array.from({ length: 12 }, (_, i) => applied(`field${i + 1}`, `Field ${i + 1}`, i, i + 1)),
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByText('12 fields were updated.'));
    const list = within(canvasElement).getByRole('list', { name: 'Updated fields' });
    await expect(within(list).getAllByRole('listitem')).toHaveLength(12);
    // What is deterministic whatever the canvas height: the tab stop is there exactly when the list overflows.
    await waitFor(() => expect(list.hasAttribute('tabindex')).toBe(list.scrollHeight > list.clientHeight + 1));
  },
};

const openAndCount = (n: number) => async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  await userEvent.click(within(canvasElement).getByText(`${n} fields were updated.`));
  const list = within(canvasElement).getByRole('list', { name: 'Updated fields' });
  await expect(within(list).getAllByRole('listitem')).toHaveLength(n);
  await waitFor(() => expect(list.hasAttribute('tabindex')).toBe(list.scrollHeight > list.clientHeight + 1));
  // Whatever the canvas height: when the list scrolls, its edge cuts a row in half (at least a third of the row on each
  // side of the edge), and at least half a row is hidden.
  if (list.scrollHeight > list.clientHeight + 1) {
    const box = list.getBoundingClientRect();
    const row = Array.from(list.querySelectorAll('li:not([aria-hidden])'))
      .map((li) => li.getBoundingClientRect())
      .find((rect) => rect.top < box.bottom && rect.bottom > box.bottom);
    await expect(row).toBeDefined();
    const height = row!.bottom - row!.top;
    await expect(box.bottom - row!.top).toBeGreaterThanOrEqual(height / 3);
    await expect(row!.bottom - box.bottom).toBeGreaterThanOrEqual(height / 3);
    await expect(list.scrollHeight - list.clientHeight).toBeGreaterThanOrEqual(height / 2 - 1);
  }
};

/** Seven fields: on a short wide screen (1366x652) the 70dvh cap would hide a few pixels of the last row; the cap moves to the middle of a row. */
export const SevenApplied: Story = {
  args: { conflicts: [], applied: Array.from({ length: 7 }, (_, i) => applied(`field${i + 1}`, `Field ${i + 1}`, i, i + 1)) },
  play: openAndCount(7),
};

/** Ten fields: at 1280x945 the 70dvh cap would hide a few pixels of the last row; the cap moves to the middle of a row. */
export const TenApplied: Story = {
  args: { conflicts: [], applied: Array.from({ length: 10 }, (_, i) => applied(`field${i + 1}`, `Field ${i + 1}`, i, i + 1)) },
  play: openAndCount(10),
};

/** Labels long enough to wrap onto two lines on a narrow screen: the rows are taller, the cut still falls in the middle of a row. */
export const WrappedLabels: Story = {
  args: {
    conflicts: [],
    applied: Array.from({ length: 9 }, (_, i) =>
      applied(`field${i + 1}`, `Section > A long descriptive label that has to wrap onto two lines, number ${i + 1}`, `before ${i}`, `after ${i + 1}`),
    ),
  },
  play: openAndCount(9),
};

/** Sixteen fields: the list is capped and scrolls, with a fade while rows are hidden. */
export const BeyondScrollThreshold: Story = {
  tags: ['visual'],
  args: {
    conflicts: [],
    applied: Array.from({ length: 16 }, (_, i) => applied(`field${i + 1}`, `Field ${i + 1}`, i, i + 1)),
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByText('16 fields were updated.'));
    await expect(within(canvasElement).getByRole('list', { name: 'Updated fields' })).toHaveAttribute('data-more', '');
    // The baseline is taken at rest: no focus ring on the summary.
    (document.activeElement as HTMLElement | null)?.blur();
  },
};

/* ------------------------------------------------------------------------------------------ */
/* Visual regression (3 viewports, via the `visual` tag).                                       */
/* ------------------------------------------------------------------------------------------ */

/** Only server changes applied: the information tone, no list. */
export const AppliedOnly: Story = { tags: ['visual'], args: { conflicts: [] } };

/** One conflict: the warning tone, both values, the two choices. */
export const OneConflict: Story = { tags: ['visual'], args: { applied: [], conflicts: [DUE_DATE] } };

/** Three conflicts with long values and a long label: everything wraps, nothing overflows sideways. */
export const ThreeConflicts: Story = { tags: ['visual'], args: { conflicts: THREE } };
