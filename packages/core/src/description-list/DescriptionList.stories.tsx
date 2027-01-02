import { useState, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { exampleStory } from '../internal/example-story';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '../button/Button';
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '../sheet/Sheet';
import { Text } from '../typography/Text';
import { TruncatedText } from '../truncated-text/TruncatedText';
import { internalIcons } from '../internal/icons';
import { storyControl } from '../internal/story-docs';
import { Divider } from '../divider/Divider';
import { ProgressBar } from '../progress-bar/ProgressBar';
import { Skeleton } from '../skeleton/Skeleton';
import { StatusBadge,type StatusBadgeTone } from '../status-badge/StatusBadge';
import { DescriptionList, DescriptionListItem, type DescriptionListLayout } from './DescriptionList';
import { DescriptionListStatus } from './DescriptionListStatus';

type ValueKind = 'strings' | 'mixed' | 'with-empties';

const BORDER = '1px dashed var(--color-rop-border)';
const LONG_WORD = 'A'.repeat(200);

function Items({ kind, onOpen }: { kind: ValueKind; onOpen?: () => void }): ReactNode {
  if (kind === 'strings') {
    return (
      <>
        <DescriptionListItem label="Supplier">Acme S.r.l.</DescriptionListItem>
        <DescriptionListItem label="Number">INV-2026-0142</DescriptionListItem>
        <DescriptionListItem label="Total amount">€1,240.00</DescriptionListItem>
        <DescriptionListItem label="Due date">30/11/2026</DescriptionListItem>
      </>
    );
  }
  if (kind === 'with-empties') {
    return (
      <>
        <DescriptionListItem label="Supplier">Acme S.r.l.</DescriptionListItem>
        <DescriptionListItem label="Notes">{null}</DescriptionListItem>
        <DescriptionListItem label="Reference">{''}</DescriptionListItem>
        <DescriptionListItem label="Attachments">{0}</DescriptionListItem>
        <DescriptionListItem label="Approved">{false}</DescriptionListItem>
      </>
    );
  }
  return (
    <>
      <DescriptionListItem label="Supplier">Acme S.r.l.</DescriptionListItem>
      <DescriptionListItem label="Website">
        <a href="#acme">acme.example</a>
      </DescriptionListItem>
      <DescriptionListItem label="Code">
        <Text as="span" mono>
          INV-2026-0142
        </Text>
      </DescriptionListItem>
      <DescriptionListItem label="Action">
        <Button size="inline" variant="ghost" onClick={onOpen}>
          Open invoice
        </Button>
      </DescriptionListItem>
      <DescriptionListItem label="Address">
        <div>
          1 Rome Street<br />
          20100 Milan
          <br />
          Italy
        </div>
      </DescriptionListItem>
      <DescriptionListItem label="Status">To approve</DescriptionListItem>
    </>
  );
}

interface DemoProps {
  layout: DescriptionListLayout;
  /** Width of the demo container in px (the list reacts to it, not to the window). */
  width: number;
  valueKind: ValueKind;
  emptyLabel: string;
  onOpen?: () => void;
}

function Demo({ layout, width, valueKind, emptyLabel, onOpen }: DemoProps) {
  return (
    <div
      data-testid="container"
      style={{ width, maxWidth: 'calc(100% - 34px)', border: BORDER, padding: 16, boxSizing: 'content-box' }}
    >
      <DescriptionList layout={layout} emptyLabel={emptyLabel} data-testid="list">
        <Items kind={valueKind} onOpen={onOpen} />
      </DescriptionList>
    </div>
  );
}

const meta = {
  title: 'Data/DescriptionList',
  // The stories drive the list through a small demo wrapper (`render`); the cast keeps the props table of
  // the real component while the stories stay typed by the wrapper's args.
  component: DescriptionList as unknown as typeof Demo,
  subcomponents: { DescriptionListItem, DescriptionListStatus },
  parameters: {
    layout: 'padded',
    docs: { story: { inline: false, height: '360px' }, description: { component: "`DescriptionList` / `DescriptionListItem`: a read-only list of term/value pairs that lays itself out from the width of its own container (one column of values when wide; when narrow, a short value ends the row of its term and a long one goes below it), with a placeholder for empty values. `DescriptionListStatus` puts a status badge in a value." } },
  },
  argTypes: {
    layout: { control: 'radio', options: ['auto', 'inline', 'stacked'] satisfies DescriptionListLayout[] },
    emptyLabel: { control: 'text' },
    width: storyControl({ control: { type: 'range', min: 200, max: 800, step: 10 }, description: 'Width of the demo container (px): the list reacts to it, not to the window.' }),
    valueKind: storyControl({
      control: 'select',
      options: ['strings', 'mixed', 'with-empties'] satisfies ValueKind[],
      description: 'Which items the demo renders: plain strings, mixed content (link, code, button, address), or empty values (`emptyLabel`).',
    }),
    onOpen: storyControl({ control: false, description: 'The "Open invoice" button inside a value (mixed content).' }),
  },
  args: { layout: 'auto', width: 600, valueKind: 'mixed', emptyLabel: 'Not specified', onOpen: fn() },
  render: (args) => <Demo {...args} />,
} satisfies Meta<typeof Demo>;

export default meta;
type Story = StoryObj<typeof meta>;

const rect = (el: Element) => el.getBoundingClientRect();

/**
 * Copy-paste example: a status above a description list whose layout follows the width of its own container; an empty value shows `emptyLabel`.
 */
export const Example: Story = {
  tags: ['example', '!visual'],
  ...exampleStory('DescriptionList.example.tsx'),
};

/**
 * Demo code: "Show code" prints this story's demo wrapper with the live Controls, not code to paste (see
 * the example at the top of the page).
 *
 * Controls: layout, container width (a range), kind of values, empty label. `onOpen` shows in
 * Actions. With `auto` the play function narrows the container under the threshold, checks a short
 * value ends the row of its label, and narrows it again until the value drops under its label. With
 * every layout it then widens the container, checks the values start on a single vertical line (a
 * string row and a custom-node row alike), beside the labels or, with `stacked`, under them, and
 * restores the width of the Controls. With the `mixed` values it also
 * clicks the "Open invoice" button, which only that kind of value contains.
 */
export const Playground: Story = {
  tags: ['playground'],
  args: { layout: 'auto', width: 600, valueKind: 'mixed' },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const container = canvas.getByTestId('container');
    const original = container.style.width;
    const dds = Array.from(canvasElement.querySelectorAll('dd'));
    const first = dds[0]!.closest('div')!;
    const dt = first.querySelector('dt')!;
    const dd = first.querySelector('dd')!;

    try {
      if (args.layout === 'auto') {
        // Below the threshold: a short value ends the row of its label.
        container.style.width = '250px';
        await waitFor(() => expect(Math.abs(rect(dd).right - rect(first).right)).toBeLessThanOrEqual(1));
        await expect(rect(dd).left).toBeGreaterThanOrEqual(rect(dt).right);

        // Too narrow for both: the value goes under its label, at the start.
        container.style.width = '128px';
        await waitFor(() => expect(rect(dd).top).toBeGreaterThanOrEqual(rect(dt).bottom - 1));
        await expect(Math.abs(rect(dd).left - rect(dt).left)).toBeLessThanOrEqual(1);
      }

      container.style.width = '600px';
      if (args.layout === 'stacked') {
        await waitFor(() => expect(rect(dd).top).toBeGreaterThanOrEqual(rect(dt).bottom - 1));
      } else {
        await waitFor(() => expect(rect(dd).left).toBeGreaterThanOrEqual(rect(dt).right));
        await expect(Math.abs(rect(dd).top - rect(dt).top)).toBeLessThanOrEqual(1);
      }
      const lefts = dds.map((d) => Math.round(rect(d).left));
      await expect(new Set(lefts).size).toBe(1);
    } finally {
      // Whatever happened, the list goes back to the width of the Controls.
      container.style.width = original;
    }

    // The button is part of the `mixed` values only: with `strings` / `with-empties` there is nothing to click.
    if (args.valueKind === 'mixed') {
      await userEvent.click(canvas.getByRole('button', { name: 'Open invoice' }));
      await expect(args.onOpen).toHaveBeenCalledTimes(1);
    }
  },
};

/** Inline with mixed values: every value, string or node, starts on the same vertical line. */
export const InlineMixed: Story = {
  tags: ['visual'],
  args: { layout: 'inline', width: 600, valueKind: 'mixed' },
};

/** Stacked with mixed values: the value sits under its label, flush with it. */
export const StackedMixed: Story = {
  tags: ['visual'],
  args: { layout: 'stacked', width: 280, valueKind: 'mixed' },
};

/** `auto` in two containers side by side in the same viewport: the wide one has one column of values, in the narrow one each value ends the row of its label. */
export const AutoSideBySide: Story = {
  tags: ['visual'],
  argTypes: { width: { table: { disable: true } }, layout: { table: { disable: true } } },
  render: ({ valueKind, emptyLabel }) => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'flex-start' }}>
      {[600, 280].map((w) => (
        <div key={w} data-testid={`box-${w}`} style={{ width: w, maxWidth: 'calc(100% - 34px)', border: BORDER, padding: 16, boxSizing: 'content-box' }}>
          <DescriptionList emptyLabel={emptyLabel} data-testid={`list-${w}`}>
            <Items kind={valueKind} />
          </DescriptionList>
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    // Each list follows ITS container: inline from 24rem (384px) up, value at the end of the row below. The boxes
    // shrink on a narrow viewport (max-width: 100%), so the expectation is read from their width.
    const canvas = within(canvasElement);
    const modes: string[] = [];
    for (const id of ['list-600', 'list-280']) {
      const list = canvas.getByTestId(id);
      const item = list.querySelector('div')!;
      const dt = item.querySelector('dt')!;
      const dd = item.querySelector('dd')!;
      const inline = list.getBoundingClientRect().width >= 384;
      modes.push(inline ? 'inline' : 'row');
      await expect(rect(dd).left).toBeGreaterThanOrEqual(rect(dt).right);
      if (!inline) await expect(Math.abs(rect(dd).right - rect(item).right)).toBeLessThanOrEqual(1);
    }
    // At a desktop width the two containers really differ; that is the point of the story.
    if (window.innerWidth >= 1000) await expect(modes).toEqual(['inline', 'row']);
  },
};

function LongAndEmptyList({ width, layout }: { width: number; layout: DescriptionListLayout }) {
  return (
    <div data-testid={`box-${width}`} style={{ width, maxWidth: 'calc(100% - 34px)', border: BORDER, padding: 16, boxSizing: 'content-box' }}>
      <DescriptionList layout={layout} data-testid={`list-${width}`}>
        <DescriptionListItem label={LONG_WORD}>Value with a very long label</DescriptionListItem>
        <DescriptionListItem label="String without spaces">{LONG_WORD}</DescriptionListItem>
        <DescriptionListItem label="Truncated">
          <TruncatedText>{'A very long text that must be truncated with an ellipsis '.repeat(3)}</TruncatedText>
        </DescriptionListItem>
        <DescriptionListItem label="Empty">{null}</DescriptionListItem>
        <DescriptionListItem label="Zero">{0}</DescriptionListItem>
      </DescriptionList>
    </div>
  );
}

/** Long values and long labels wrap in their own column; empty values show the placeholder. */
export const LongAndEmpty: Story = {
  tags: ['visual'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'flex-start' }}>
      <LongAndEmptyList width={600} layout="inline" />
      <LongAndEmptyList width={280} layout="inline" />
      <LongAndEmptyList width={280} layout="stacked" />
    </div>
  ),
};

/** Right-to-left: in inline the labels sit on the right (start side). */
export const Rtl: Story = {
  tags: ['visual'],
  args: { layout: 'inline', width: 600, valueKind: 'mixed' },
  render: (args) => (
    <div dir="rtl">
      <Demo {...args} />
    </div>
  ),
};

const VALUE_STEPS: { name: string; value: ReactNode }[] = [
  { name: 'string', value: 'Acme S.r.l.' },
  { name: 'node', value: <a href="#acme">acme.example</a> },
  { name: 'empty', value: null },
  { name: 'multi-line', value: <div>1 Rome Street<br />20100 Milan</div> },
];

function ChangingValueDemo() {
  const [step, setStep] = useState(0);
  return (
    <div data-testid="container" style={{ width: 600, border: BORDER, padding: 16, boxSizing: 'content-box' }}>
      <Button size="sm" onClick={() => setStep((s) => (s + 1) % VALUE_STEPS.length)}>
        Change value
      </Button>
      <p data-testid="step">{VALUE_STEPS[step]!.name}</p>
      <DescriptionList data-testid="list">
        <DescriptionListItem label="Variable">{VALUE_STEPS[step]!.value}</DescriptionListItem>
        <DescriptionListItem label="Fixed">Always the same</DescriptionListItem>
      </DescriptionList>
    </div>
  );
}

/** A value that changes after mount (string, node, empty, multi-line) keeps the value column. */
export const ChangingValue: Story = {
  parameters: { controls: { disable: true } },
  render: () => <ChangingValueDemo />,
};

/** In a narrow Sheet the list follows the Sheet's width, not the window's. */
export const InNarrowSheet: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <Sheet defaultOpen>
      <SheetTrigger asChild>
        <Button variant="primary">Open</Button>
      </SheetTrigger>
      <SheetContent size="sm">
        <SheetHeader>
          <SheetTitle>Supplier details</SheetTitle>
          <SheetDescription>Read-only preview</SheetDescription>
          <SheetClose />
        </SheetHeader>
        <SheetBody>
          <DescriptionList data-testid="sheet-list">
            <Items kind="mixed" />
          </DescriptionList>
        </SheetBody>
      </SheetContent>
    </Sheet>
  ),
};

/**
 * Edge cases for the e2e suite (not photographed): inside a flex row without width, in a table
 * cell, one item, zero items.
 */
export const EdgeCases: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div style={{ display: 'grid', gap: 24 }}>
      <div data-testid="flex-row" style={{ display: 'flex', width: 700, border: BORDER }}>
        <DescriptionList data-testid="flex-list">
          <DescriptionListItem label="Supplier">Acme S.r.l.</DescriptionListItem>
        </DescriptionList>
      </div>
      <table>
        <tbody>
          <tr>
            <td data-testid="cell" style={{ width: 500 }}>
              <DescriptionList data-testid="cell-list">
                <DescriptionListItem label="Supplier">Acme S.r.l.</DescriptionListItem>
              </DescriptionList>
            </td>
          </tr>
        </tbody>
      </table>
      {/* Shrink-to-fit parents (the extra block `div` keeps the grid from stretching them). */}
      <div>
        <table>
          <tbody>
            <tr>
              <td data-testid="auto-cell">
                <DescriptionList data-testid="auto-cell-list">
                  <DescriptionListItem label="Supplier">Acme S.r.l.</DescriptionListItem>
                </DescriptionList>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div>
        <div data-testid="shrink-wrap" style={{ display: 'inline-block' }}>
          <DescriptionList data-testid="shrink-list">
            <DescriptionListItem label="Supplier">Acme S.r.l.</DescriptionListItem>
          </DescriptionList>
        </div>
      </div>
      <div style={{ width: 500 }}>
        <DescriptionList data-testid="empty-list" />
      </div>
    </div>
  ),
};

const NARROW_TEXT = 'Related notes are kept in the attachments and in the shared folder, next to the main text.';

/**
 * `auto` below the threshold, one decision per item: a short value (text, badge, link, button, empty)
 * ends the row of its label; a value that does not fit goes under it and uses the whole width. The
 * box follows the window up to 343px.
 */
export const NarrowContainer: Story = {
  tags: ['visual'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'flex-start' }}>
      {(['ltr', 'rtl'] as const).map((dir) => (
        <div key={dir} dir={dir} data-testid={`box-${dir}`} style={{ width: 343, maxWidth: '100%', borderBlock: BORDER, paddingBlock: 16 }}>
          <DescriptionList data-testid={`list-${dir}`}>
            <DescriptionListItem label="Owner">Antoine Fontaine</DescriptionListItem>
            <DescriptionListItem label="Status">
              <StatusBadge tone="warning">To approve</StatusBadge>
            </DescriptionListItem>
            <DescriptionListItem label="Description">{NARROW_TEXT}</DescriptionListItem>
            <DescriptionListItem label="Website">
              <a href="#record">docs.example</a>
            </DescriptionListItem>
            <DescriptionListItem label="Action">
              <Button size="inline" variant="ghost">
                Open record
              </Button>
            </DescriptionListItem>
            <DescriptionListItem label="Address">
              <div>1 Rome Street</div>
              <div>20100 Milan</div>
            </DescriptionListItem>
            <DescriptionListItem label="Due date">{null}</DescriptionListItem>
            <DescriptionListItem label="Reference of the original purchase request">REF-135716-2026</DescriptionListItem>
            <DescriptionListItem label="Net amount">€1,016.39</DescriptionListItem>
            <DescriptionListItem label="VAT 22%" variant="summary">
              €223.61
            </DescriptionListItem>
            <DescriptionListItem label="Total" variant="summary">
              €1,240.00
            </DescriptionListItem>
          </DescriptionList>
        </div>
      ))}
    </div>
  ),
};

/**
 * Edge cases of the narrow list for the e2e suite (not photographed): unbroken words, values with no
 * width of their own (bar, skeletons, nested list), a pair resized by the test, a hidden item.
 */
export const NarrowEdgeCases: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div data-testid="container" style={{ width: 320, maxWidth: '100%' }}>
      <DescriptionList data-testid="list">
        <DescriptionListItem label="Pair">
          <span style={{ display: 'block', width: 100 }}>Fits</span>
        </DescriptionListItem>
        <DescriptionListItem label="Long value">{LONG_WORD}</DescriptionListItem>
        <DescriptionListItem label={LONG_WORD}>Long label</DescriptionListItem>
        <DescriptionListItem label={LONG_WORD}>{LONG_WORD}</DescriptionListItem>
        <DescriptionListItem label="Truncated">
          <TruncatedText>{NARROW_TEXT}</TruncatedText>
        </DescriptionListItem>
        <DescriptionListItem label="Progress" data-testid="fluid">
          <ProgressBar aria-label="Progress" value={40} />
        </DescriptionListItem>
        <DescriptionListItem label="Loading" data-testid="fluid">
          <Skeleton />
        </DescriptionListItem>
        <DescriptionListItem label="Loading block" data-testid="fluid">
          <Skeleton variant="rect" height={20} />
        </DescriptionListItem>
        <DescriptionListItem label="Nested" data-testid="nested">
          <DescriptionList>
            <DescriptionListItem label="City">Milan</DescriptionListItem>
          </DescriptionList>
        </DescriptionListItem>
        <DescriptionListItem label="Loading, sized" data-testid="sized">
          <Skeleton width={80} />
        </DescriptionListItem>
        <DescriptionListItem label="Hidden" className="hidden" data-testid="hidden">
          Never shown
        </DescriptionListItem>
      </DescriptionList>
    </div>
  ),
};

const LONG_LABEL = 'Purchase request reference';
const nestedList = (value: ReactNode) => (
  <DescriptionList>
    <DescriptionListItem label="City">{value}</DescriptionListItem>
  </DescriptionList>
);

const flexValue = (value: ReactNode) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 8, width: 160 }}>
    <span style={{ flex: 'none' }}>40%</span>
    {value}
  </div>
);

/** [test id, label, value] of the pairs of `NarrowOwnWidth`. */
const OWN_WIDTH_CASES: [string, ReactNode, ReactNode][] = [
  ['nested-text', 'Label', nestedList('Milan')],
  ['nested-skeleton', 'Label', nestedList(<Skeleton />)],
  ['nested-bar', 'Label', nestedList(<ProgressBar aria-label="Progress" value={40} />)],
  ['nested-skeleton-long', LONG_LABEL, nestedList(<Skeleton />)],
  ['nested-bar-long', LONG_LABEL, nestedList(<ProgressBar aria-label="Progress" value={40} />)],
  ['nested-narrow-skeleton', 'Label', <div key="v" style={{ width: 200 }}>{nestedList(<Skeleton />)}</div>],
  ['nested-narrow-text', 'Label', <div key="v" style={{ width: 200 }}>{nestedList('Milan')}</div>],
  ['label-skeleton', <Skeleton key="s" />, 'Value'],
  ['label-skeleton-percent', <Skeleton key="s" width="40%" />, 'Value'],
  ['both-skeleton', <Skeleton key="s" />, <Skeleton key="v" />],
  ['skeleton-max-width', 'Label', <Skeleton key="v" style={{ maxWidth: 120 }} />],
  ['skeleton-min-width', 'Label', <Skeleton key="v" style={{ minWidth: 40 }} />],
  ['skeleton-min-width-long', LONG_LABEL, <Skeleton key="v" style={{ minWidth: 120 }} />],
  ['skeleton-percent', 'Label', <Skeleton key="v" width="40%" />],
  ['skeleton-style-percent', 'Label', <Skeleton key="v" style={{ width: '40%' }} />],
  ['skeleton-style-width', 'Label', <Skeleton key="v" style={{ width: 80 }} />],
  ['skeleton-class', 'Label', <Skeleton key="v" className="story-own-width" />],
  ['skeleton-radius', 'Label', <Skeleton key="v" variant="rect" width={80} height={20} style={{ borderRadius: '50%' }} />],
  ['skeleton-circle', 'Label', <Skeleton key="v" variant="circle" />],
  ['skeleton-circle-percent', 'Label', <Skeleton key="v" variant="circle" width="40%" />],
  ['bar-width', 'Label', <ProgressBar key="v" aria-label="Progress" value={40} style={{ width: 60 }} />],
  ['bar-percent', 'Label', <ProgressBar key="v" aria-label="Progress" value={40} style={{ width: '50%' }} />],
  ['divider', 'Label', <Divider key="v" />],
  ['divider-decorative', 'Label', <Divider key="v" decorative />],
  // The fluid element is deeper than the value: `-skeleton` / `-bar` and `-text` are the same box before and after.
  ['wrapper-skeleton', 'Label', <div key="v" style={{ width: 120 }}><Skeleton /></div>],
  ['wrapper-text', 'Label', <div key="v" style={{ width: 120 }}>Milan</div>],
  ['flex-bar', 'Label', flexValue(<ProgressBar aria-label="Progress" value={40} />)],
  ['flex-text', 'Label', flexValue('done')],
  ['wrapper-max-width', 'Label', <div key="v" style={{ maxWidth: 120 }}><ProgressBar aria-label="Progress" value={40} /></div>],
  ['wrapper-full', 'Label', <div key="v"><Skeleton /></div>],
  ['bar-label', 'Label', <ProgressBar key="v" label="Done" value={40} />],
  ['link-skeleton', 'Label', <a key="v" href="#record" aria-label="Record"><Skeleton /></a>],
  ['badge-skeleton', 'Label', <StatusBadge key="v"><Skeleton /></StatusBadge>],
  ['badge-skeleton-width', 'Label', <StatusBadge key="v"><Skeleton width={48} /></StatusBadge>],
  ['wrapper-skeleton-long', LONG_LABEL, <div key="v" style={{ width: 160 }}><Skeleton /></div>],
  ['blocks-divider', 'Label', <><div>One</div><Divider /><div>Two</div></>],
  ['text-divider', 'Label', <>One<Divider />Two</>],
  ['fluid-exact', <span key="s" style={{ display: 'block', width: 'calc(100cqi - 80px)' }}>Label</span>, <Skeleton key="v" />],
  ['fluid-under', <span key="s" style={{ display: 'block', width: 'calc(100cqi - 79px)' }}>Label</span>, <Skeleton key="v" />],
  ['fluid-deeper-under', <span key="s" style={{ display: 'block', width: 'calc(100cqi - 79px)' }}>Label</span>, <div key="v"><Skeleton /></div>],
];

/**
 * Values and labels with and without a width of their own, for the e2e suite (not photographed): loading
 * placeholders, bars, dividers and nested lists, each in a pair of its own.
 */
export const NarrowOwnWidth: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div data-testid="container" style={{ width: 320, maxWidth: '100%' }}>
      {/* A class of the page: the utilities of the library are there only while one of its components uses them. */}
      <style>{'.story-own-width { width: 48px; }'}</style>
      <DescriptionList data-testid="list">
        {OWN_WIDTH_CASES.map(([id, label, value]) => (
          <DescriptionListItem key={id} label={label} data-testid={id}>
            {value}
          </DescriptionListItem>
        ))}
      </DescriptionList>
    </div>
  ),
};

type Entity = 'archived with audit' | 'archived without audit' | 'active, no status' | 'detail only';
const ENTITIES: Entity[] = ['archived with audit', 'archived without audit', 'active, no status', 'detail only'];
const TONES: StatusBadgeTone[] = ['neutral', 'info', 'success', 'warning', 'error'];
const AUDIT = 'Archived on 12/10/2026 by Maria Rossi (purchasing office)';
const AUDIT_ONLY = 'Last checked on 03/11/2026 by Luca Bianchi (accounting)';

interface StatusDemoProps {
  entity: Entity;
  tone: StatusBadgeTone;
  /** Width of the demo container in px. */
  width: number;
  showSummary: boolean;
  layout: DescriptionListLayout;
  onSelect?: (entity: Entity) => void;
}

function StatusDemo({ entity: initial, tone, width, showSummary, layout, onSelect }: StatusDemoProps) {
  const [entity, setEntity] = useState<Entity>(initial);
  const [prev, setPrev] = useState(initial);
  if (prev !== initial) {
    // The `entity` control drives the demo too.
    setPrev(initial);
    setEntity(initial);
  }
  const hasBadge = entity === 'archived with audit' || entity === 'archived without audit';
  const hasDetail = entity === 'archived with audit' || entity === 'detail only';
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {ENTITIES.map((e) => (
          <Button
            key={e}
            size="sm"
            variant={e === entity ? 'primary' : 'secondary'}
            aria-pressed={e === entity}
            onClick={() => {
              setEntity(e);
              onSelect?.(e);
            }}
          >
            {e}
          </Button>
        ))}
      </div>
      <div data-testid="container" style={{ width, maxWidth: 'calc(100% - 34px)', border: BORDER, padding: 16, boxSizing: 'content-box' }}>
        <DescriptionListStatus
          data-testid="status"
          status={hasBadge ? <StatusBadge tone={tone}>Archived</StatusBadge> : undefined}
          detail={hasDetail ? (hasBadge ? AUDIT : AUDIT_ONLY) : undefined}
        />
        <div style={{ height: 12 }} />
        <DescriptionList layout={layout} data-testid="list">
          <DescriptionListItem label="Supplier">Acme S.r.l.</DescriptionListItem>
          <DescriptionListItem label="Number">INV-2026-0142</DescriptionListItem>
          <DescriptionListItem label="Taxable amount">€1,016.39</DescriptionListItem>
          {showSummary ? (
            <>
              <DescriptionListItem label="VAT 22%" variant="summary">
                €223.61
              </DescriptionListItem>
              <DescriptionListItem label="Total" variant="summary">
                €1,240.00
              </DescriptionListItem>
            </>
          ) : null}
        </DescriptionList>
      </div>
    </div>
  );
}

/**
 * `DescriptionListStatus`: a row with a status badge and a detail line, inside a `DescriptionList`.
 * Controls: `entity` (which kind of record is shown), badge `tone`, container width, `showSummary`,
 * `layout`; `onSelect` shows in Actions. The play function selects each of the four entities in
 * turn through the demo buttons and checks after every switch that the `<dl>` did not move and that
 * the row of an entity with no status exposes no text.
 */
export const StatusAndSummary: Story = {
  name: 'Status and summary',
  render: (args) => <StatusDemo {...(args as unknown as StatusDemoProps)} />,
  argTypes: {
    entity: { control: 'radio', options: ENTITIES },
    tone: { control: 'radio', options: TONES },
    width: { control: { type: 'range', min: 200, max: 800, step: 10 } },
    showSummary: { control: 'boolean' },
    layout: { control: 'radio', options: ['auto', 'inline', 'stacked'] satisfies DescriptionListLayout[] },
    onSelect: { control: false },
    valueKind: { table: { disable: true } },
    emptyLabel: { table: { disable: true } },
    onOpen: { table: { disable: true } },
  } as Story['argTypes'],
  args: {
    entity: 'archived with audit',
    tone: 'warning',
    width: 600,
    showSummary: true,
    layout: 'auto',
    onSelect: fn(),
  } as unknown as Story['args'],
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const list = canvas.getByTestId('list');
    const status = canvas.getByTestId('status');
    const top = rect(list).top;
    const height = rect(status).height;
    for (const entity of [...ENTITIES, ENTITIES[0]!]) {
      await userEvent.click(canvas.getByRole('button', { name: entity }));
      await expect(Math.abs(rect(list).top - top)).toBeLessThanOrEqual(0.5);
      await expect(Math.abs(rect(status).height - height)).toBeLessThanOrEqual(0.5);
      if (entity === 'active, no status') {
        await expect(status.textContent).toBe('');
        await expect(status.childElementCount).toBe(0);
      }
    }
    await expect((args as unknown as StatusDemoProps).onSelect).toHaveBeenCalledTimes(ENTITIES.length + 1);
    // A summary value sits where the normal ones do: one column, or the end of the row in a narrow `auto` list.
    const { layout } = args as unknown as StatusDemoProps;
    const edge = layout === 'auto' && rect(list).width < 384 ? 'right' : 'left';
    const dds = Array.from(list.querySelectorAll('dd'));
    await expect(new Set(dds.map((d) => Math.round(rect(d)[edge]))).size).toBe(1);
  },
};

function SummaryRows({ layout, width }: { layout: DescriptionListLayout; width: number }) {
  return (
    <div data-testid={`summary-${layout}`} style={{ width, maxWidth: 'calc(100% - 34px)', border: BORDER, padding: 16, boxSizing: 'content-box' }}>
      <DescriptionList layout={layout}>
        <DescriptionListItem label="Taxable amount">€1,016.39</DescriptionListItem>
        <DescriptionListItem label="VAT 22%" variant="summary">
          €223.61
        </DescriptionListItem>
        <DescriptionListItem label="Total" variant="summary">
          €1,240.00
        </DescriptionListItem>
        <DescriptionListItem label="Paid">€0.00</DescriptionListItem>
        <DescriptionListItem label="Balance" variant="summary">
          €1,240.00
        </DescriptionListItem>
      </DescriptionList>
    </div>
  );
}

const NullBadge = () => null;

/**
 * Edge cases for the e2e suite (not photographed): a badge with an icon (the tallest variant), a
 * `status` node that renders nothing, a long badge next to a detail in a narrow box, and a summary
 * whose `className` removes the separator.
 */
export const StatusEdgeCases: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div style={{ display: 'grid', gap: 16, width: 280 }}>
      <div data-testid="edge-plain">
        <DescriptionListStatus data-testid="row-plain" detail={AUDIT} />
      </div>
      <div data-testid="edge-icon">
        <DescriptionListStatus
          data-testid="row-icon"
          status={
            <StatusBadge tone="warning" icon={internalIcons.warning}>
              Archived
            </StatusBadge>
          }
          detail={AUDIT}
        />
      </div>
      <div data-testid="edge-null">
        <DescriptionListStatus data-testid="row-null" status={<NullBadge />} detail={AUDIT} />
      </div>
      <div data-testid="edge-long">
        <DescriptionListStatus
          data-testid="row-long"
          status={<StatusBadge tone="info">Awaiting approval from the department manager</StatusBadge>}
          detail={AUDIT}
        />
      </div>
      <DescriptionList data-testid="override-list" layout="inline">
        <DescriptionListItem label="Taxable amount">€1,016.39</DescriptionListItem>
        <DescriptionListItem label="Total" variant="summary" className="border-0! pt-0!">
          €1,240.00
        </DescriptionListItem>
      </DescriptionList>
    </div>
  ),
};

/** Visual: status with detail, empty status (reserved space shown as absence), truncated detail, summaries inline and stacked. */
export const StatusAndSummaryVisual: Story = {
  name: 'Status and summary (visual)',
  tags: ['visual'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'flex-start' }}>
      {[
        { id: 'full', status: <StatusBadge tone="warning">Archived</StatusBadge>, detail: AUDIT, width: 420 },
        { id: 'empty', status: undefined, detail: undefined, width: 420 },
        { id: 'truncated', status: <StatusBadge tone="warning">Archived</StatusBadge>, detail: AUDIT, width: 250 },
      ].map(({ id, status, detail, width }) => (
        <div key={id} data-testid={`box-${id}`} style={{ width, maxWidth: 'calc(100% - 34px)', border: BORDER, padding: 16, boxSizing: 'content-box' }}>
          <DescriptionListStatus data-testid={`status-${id}`} status={status} detail={detail} />
          <div style={{ height: 12 }} />
          <DescriptionList data-testid={`list-${id}`}>
            <DescriptionListItem label="Supplier">Acme S.r.l.</DescriptionListItem>
            <DescriptionListItem label="Number">INV-2026-0142</DescriptionListItem>
          </DescriptionList>
        </div>
      ))}
      <SummaryRows layout="inline" width={420} />
      <SummaryRows layout="stacked" width={250} />
    </div>
  ),
};
