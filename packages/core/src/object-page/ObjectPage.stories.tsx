import { useState, type CSSProperties, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { exampleStory } from '../internal/example-story';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '../button/Button';
import { Field } from '../field/Field';
import { Input } from '../input/Input';
import { RECORD_STATUS_LABEL, RECORD_STATUS_TONE, getRecordDetail } from '../internal/demo-data';
import { StatusBadge } from '../status-badge/StatusBadge';
import { storyControl, withoutControls } from '../internal/story-docs';
import { ObjectPage } from './ObjectPage';
import { ObjectPageFooter } from './ObjectPageFooter';
import { ObjectPageHeader } from './ObjectPageHeader';
import { ObjectPageSection } from './ObjectPageSection';

// The neutral record every page of the Object Page shows (the verticals come at the bottom, as examples).
const RECORD = getRecordDetail('rec-42');

interface PlaygroundArgs {
  headingLevel: 1 | 2 | 3 | 4;
  sectionCount: number;
  title: string;
  subtitle: string;
  showActions: boolean;
  showStatus: boolean;
  showDecisions: boolean;
  /** `back.label`; empty: no way back. */
  backLabel: string;
  /** `back.href`; empty: a button. */
  backHref: string;
  onNavigate: () => void;
  onEdit: () => void;
  onApprove: () => void;
  onReject: () => void;
}

const meta: Meta<PlaygroundArgs> = {
  title: 'Floorplans/Object Page/Layout',
  component: ObjectPage,
  subcomponents: { ObjectPageHeader, ObjectPageSection, ObjectPageFooter },
  parameters: { layout: 'fullscreen' },
  argTypes: {
    headingLevel: { control: 'select', options: [1, 2, 3, 4] },
    // Set by the demo (default navigation and texts, the sections).
    ...withoutControls('sectionNavigation', 'labels', 'children'),
    title: storyControl({ control: 'text', description: 'Prop of `ObjectPageHeader` (see its tab): the record title.' }),
    subtitle: storyControl({ control: 'text', description: 'Prop of `ObjectPageHeader` (see its tab): the line under the title.' }),
    sectionCount: storyControl({ control: { type: 'range', min: 1, max: 8, step: 1 }, description: 'How many `ObjectPageSection`s the demo renders.' }),
    showActions: storyControl({ control: 'boolean', description: 'Gives the header `actions` (an "Edit" button).' }),
    showStatus: storyControl({ control: 'boolean', description: 'Gives the header a status badge.' }),
    showDecisions: storyControl({ control: 'boolean', description: 'Gives the page an `ObjectPageFooter` with the decisions on the record (Reject / Approve).' }),
    backLabel: storyControl({ control: 'text', description: 'Prop `back.label` of `ObjectPageHeader`: the name of the arrow before the title (empty: no arrow).' }),
    backHref: storyControl({ control: 'text', description: 'Prop `back.href`: with it the arrow is a link, empty it is a button.' }),
    onNavigate: storyControl({ control: false, description: 'Prop `back.onNavigate`: a plain click on the arrow.' }),
    onEdit: storyControl({ control: false, description: 'The header\'s "Edit" button.' }),
    onApprove: storyControl({ control: false, description: 'The footer\'s "Approve" button.' }),
    onReject: storyControl({ control: false, description: 'The footer\'s "Reject" button.' }),
  },
  args: {
    headingLevel: 1,
    sectionCount: 4,
    title: `Record ${RECORD.code}`,
    subtitle: RECORD.name,
    showActions: true,
    showStatus: true,
    showDecisions: true,
    backLabel: '',
    backHref: '',
    onNavigate: fn(),
    onEdit: fn(),
    onApprove: fn(),
    onReject: fn(),
  },
};

export default meta;
type Story = StoryObj<PlaygroundArgs>;

// These stories render fixed pages: no meta arg reaches the DOM.
const NO_CONTROLS = { controls: { disable: true } };

// Inline styles: the stories are not scanned by Tailwind, so a class only used here would not exist.
const FRAME: CSSProperties = { height: '100dvh', boxSizing: 'border-box', background: 'var(--color-rop-surface, #fff)' };
const BLOCK_BG = 'var(--color-rop-blue-50, #eef5fc)';

/** Placeholder content with a given height: the sections of a real page differ widely in length. */
function Filler({ height, children }: { height: number; children: ReactNode }) {
  return <div style={{ height, background: BLOCK_BG, borderRadius: 8, padding: 12, boxSizing: 'border-box' }}>{children}</div>;
}

const SECTION_TITLES = ['General', 'Details', 'Location', 'Items', 'Tags', 'Attachments', 'Notes', 'History'];

/** The sections of the demo; the last one always holds a Field, the target of the keyboard scenarios. */
function Sections({ count }: { count: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => {
        const last = i === count - 1;
        return (
          <ObjectPageSection key={SECTION_TITLES[i]} id={`section-${i + 1}`} title={SECTION_TITLES[i]}>
            <Filler height={80 + (i % 4) * 90}>Content of {SECTION_TITLES[i]}</Filler>
            {last ? (
              <div style={{ marginTop: 12 }}>
                <Field label="Internal notes" help="Visible to the team only.">
                  <Input />
                </Field>
              </div>
            ) : null}
          </ObjectPageSection>
        );
      })}
    </>
  );
}

const RECORD_STATUS = RECORD_STATUS_LABEL[RECORD.status];

const statusBadge = <StatusBadge tone={RECORD_STATUS_TONE[RECORD.status]}>{RECORD_STATUS}</StatusBadge>;

/**
 * Copy-paste example: a read-only record page (header with status and "Edit", two sections, the decisions in the
 * footer) in a parent with a bounded height.
 */
export const Example: Story = {
  tags: ['example', '!visual'],
  ...exampleStory('ObjectPage.example.tsx'),
};

/**
 * Demo code: "Show code" prints this story's demo wrapper with the live Controls, not code to paste (see
 * the example at the top of the page).
 *
 * Controls: heading level, number of sections (1-8), title, subtitle, way back, status, header action and decisions. The play
 * function checks the heading hierarchy and the name of every region, focuses the field of the last
 * section and checks that it ends up inside the visible area of the (only) scroller, then clicks the
 * action of the header and a decision of the footer (Actions panel).
 */
export const Playground: Story = {
  tags: ['playground'],
  render: ({ headingLevel, sectionCount, title, subtitle, showActions, showStatus, showDecisions, backLabel, backHref, onNavigate, onEdit, onApprove, onReject }) => (
    <div style={FRAME}>
      <ObjectPage headingLevel={headingLevel}>
        <ObjectPageHeader
          back={backLabel ? { label: backLabel, href: backHref, onNavigate } : undefined}
          title={title}
          subtitle={subtitle}
          status={showStatus ? statusBadge : undefined}
          actions={
            showActions ? (
              <Button variant="secondary" onClick={onEdit}>
                Edit
              </Button>
            ) : undefined
          }
        />
        <Sections count={sectionCount} />
        {showDecisions ? (
          <ObjectPageFooter visible label="Decision actions">
            <Button variant="secondary" onClick={onReject}>
              Reject
            </Button>
            <Button variant="primary" onClick={onApprove}>
              Approve
            </Button>
          </ObjectPageFooter>
        ) : null}
      </ObjectPage>
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { level: args.headingLevel, name: args.title })).toBeInTheDocument();
    for (let i = 0; i < args.sectionCount; i += 1) {
      const name = SECTION_TITLES[i] as string;
      await expect(canvas.getByRole('region', { name })).toBeInTheDocument();
      await expect(canvas.getByRole('heading', { level: args.headingLevel + 1, name })).toBeInTheDocument();
    }

    const scroller = canvasElement.querySelector('[data-object-page-scroller]') as HTMLElement;
    const field = canvas.getByRole('textbox', { name: 'Internal notes' });
    await userEvent.click(field);
    await expect(field).toHaveFocus();
    await waitFor(() => {
      const box = field.getBoundingClientRect();
      const area = scroller.getBoundingClientRect();
      expect(box.top).toBeGreaterThanOrEqual(area.top);
      expect(box.bottom).toBeLessThanOrEqual(area.bottom);
    });

    if (args.showActions) {
      await userEvent.click(canvas.getByRole('button', { name: 'Edit' }));
      await expect(args.onEdit).toHaveBeenCalledTimes(1);
    }
    if (args.showDecisions) {
      await userEvent.click(canvas.getByRole('button', { name: 'Approve' }));
      await expect(args.onApprove).toHaveBeenCalledTimes(1);
    }
  },
};

const LONG_TITLE = `Record ${RECORD.code}: a deliberately long name that wraps over several lines because a title is never truncated, kept by its owner for the whole group`;
const LONG_SUBTITLE = `Owner: ${RECORD.ownerName} · Due ${RECORD.dueOn}`;

/**
 * Visual matrix: a header with status, a very long title that wraps (never truncated), six sections of different
 * heights, and the decisions on the record in the footer, always in view. Photographed at mobile, tablet and desktop widths.
 */
export const Overview: Story = {
  tags: ['visual'],
  parameters: NO_CONTROLS,
  render: () => (
    <div style={FRAME}>
      <ObjectPage>
        <ObjectPageHeader
          title={LONG_TITLE}
          subtitle={LONG_SUBTITLE}
          status={statusBadge}
        />
        <Sections count={6} />
        <ObjectPageFooter visible label="Decision actions">
          <Button variant="secondary">Reject</Button>
          <Button variant="primary">Approve</Button>
        </ObjectPageFooter>
      </ObjectPage>
    </div>
  ),
};

const LONG_RECORD = `Record ${RECORD.code}: a long name that wraps over several lines of a phone, kept whole beside the arrow`;

interface WayBackArgs {
  title: string;
  subtitle: string;
  backLabel: string;
  backHref: string;
  onNavigate: () => void;
  onEdit: () => void;
}
const wayBack = {
  args: { title: `Record ${RECORD.code}`, backLabel: 'Back to list', onNavigate: fn(), onEdit: fn() },
  parameters: { controls: { include: ['title', 'subtitle', 'backLabel', 'backHref', 'onNavigate', 'onEdit'] } },
  render: ({ title, subtitle, backLabel, backHref, onNavigate, onEdit }: WayBackArgs) => (
    <div style={FRAME}>
      <ObjectPage>
        <ObjectPageHeader
          title={title}
          subtitle={subtitle}
          status={statusBadge}
          back={backLabel ? { label: backLabel, href: backHref, onNavigate } : undefined}
          actions={
            <Button variant="secondary" onClick={onEdit}>
              Edit
            </Button>
          }
        />
        <Sections count={6} />
      </ObjectPage>
    </div>
  ),
} as const;

/**
 * The way back to the list the record was opened from: an arrow before the title, at every width. It takes no room among the
 * actions. Without `href` it is a button; type a `backHref` and it is a real link, which opens in a new tab with Ctrl or
 * Cmd. The play function presses it: `onNavigate` in the Actions panel, once.
 */
export const WayBack: Story = {
  tags: ['visual'],
  ...wayBack,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const arrow = canvas.getByRole(args.backHref ? 'link' : 'button', { name: args.backLabel });
    await userEvent.click(arrow);
    await expect(args.onNavigate).toHaveBeenCalledTimes(1);
    arrow.blur();
  },
};

/**
 * The same page with a long title, scrolled: on a phone the header is one row, with the arrow always in view. A click on the
 * title (the "Scroll to top" control behind it) goes back to the top.
 */
export const WayBackScrolled: Story = {
  tags: ['visual'],
  ...wayBack,
  args: { ...wayBack.args, title: LONG_RECORD },
  play: async ({ canvasElement }) => {
    const scroller = canvasElement.querySelector('[data-object-page-scroller]') as HTMLElement;
    scroller.scrollTop = 600;
    await waitFor(() => expect(scroller.firstElementChild).toHaveAttribute('data-object-page-pinned'));
    if (window.matchMedia('(width < 40rem)').matches) {
      await waitFor(() => expect(scroller.firstElementChild).toHaveAttribute('data-object-page-condensed', ''));
    }
    await expect(within(canvasElement).getByRole('button', { name: 'Back to list' })).toBeVisible();
  },
};

/**
 * Many and long action labels, in the header and in the footer: the actions of the header wrap below the title instead of being clipped (e2e covers 640-900px). On a phone,
 * and where header and bar would take more than 40% of the height, the header is condensed once the title has scrolled
 * away: one row, with the actions in a line that scrolls sideways.
 */
export const ManyActions: Story = {
  tags: ['edge-case'],
  parameters: NO_CONTROLS,
  render: () => (
    <div style={FRAME}>
      <ObjectPage>
        <ObjectPageHeader
          title={LONG_TITLE}
          subtitle={LONG_SUBTITLE}
          status={statusBadge}
          actions={
            <>
              <Button variant="secondary">Request more information</Button>
              <Button variant="secondary">Put on hold</Button>
              <Button variant="secondary">Duplicate</Button>
              <Button variant="secondary">Print the summary sheet</Button>
            </>
          }
        />
        <Sections count={2} />
        <ObjectPageFooter visible label="Decision actions">
          <Button variant="secondary">Reject</Button>
          <Button variant="primary">Approve and schedule payment</Button>
        </ObjectPageFooter>
      </ObjectPage>
    </div>
  ),
};

/**
 * The same page scrolled to the end: the last section and its field, between the title and the status, which stay
 * pinned, and the decisions in the footer, which never cover the content. On a phone the header is condensed to one row, with the title cut
 * by an ellipsis and the status read only by assistive technology (both whole at the top of the page).
 */
export const ScrolledToEnd: Story = {
  tags: ['visual', 'edge-case'],
  parameters: NO_CONTROLS,
  render: Overview.render,
  play: async ({ canvasElement }) => {
    const scroller = canvasElement.querySelector('[data-object-page-scroller]') as HTMLElement;
    scroller.scrollTop = scroller.scrollHeight;
    await expect(scroller.scrollTop).toBeGreaterThan(0);
    const { top, bottom } = scroller.getBoundingClientRect();
    const canvas = within(canvasElement);
    // The condensed form comes a frame after the scroll.
    await waitFor(() => {
      const title = canvas.getByRole('heading', { level: 1 }).getBoundingClientRect();
      expect(title.top).toBeGreaterThanOrEqual(top);
      expect(title.bottom).toBeLessThanOrEqual(bottom);
    });
    // The footer is below the scroller, whole in the window.
    const approve = canvas.getByRole('button', { name: 'Approve' }).getBoundingClientRect();
    await expect(approve.top).toBeGreaterThanOrEqual(bottom);
    await expect(approve.bottom).toBeLessThanOrEqual(window.innerHeight);
  },
};

/** The field of the last section with the keyboard focus: its ring must not be cut by the section body (visual regression). */
export const FocusedField: Story = {
  tags: ['visual', 'edge-case'],
  parameters: NO_CONTROLS,
  render: Overview.render,
  play: async ({ canvasElement }) => {
    const scroller = canvasElement.querySelector('[data-object-page-scroller]') as HTMLElement;
    const field = within(canvasElement).getByRole('textbox', { name: 'Internal notes' });
    scroller.scrollTop = scroller.scrollHeight;
    field.focus();
    await expect(field).toHaveFocus();
  },
};

/** Header only: no sections, no crash, still one scroller. */
export const HeaderOnly: Story = {
  tags: ['edge-case'],
  parameters: NO_CONTROLS,
  render: () => (
    <div style={FRAME}>
      <ObjectPage>
        <ObjectPageHeader title={`Record ${RECORD.code}`} subtitle={RECORD.name} />
      </ObjectPage>
    </div>
  ),
};

/**
 * Keyboard-safe fixture (spec §1.10): the field is in the last section of a tall page. Exercised by
 * `e2e/object-page-layout.spec.ts` with a simulated visualViewport: the inner scroller, padded with
 * `--rop-keyboard-inset`, scrolls the focused field above the keyboard.
 */
export const KeyboardSafe: Story = {
  tags: ['edge-case'],
  parameters: NO_CONTROLS,
  render: () => (
    <div style={FRAME}>
      <ObjectPage>
        <ObjectPageHeader title={`Record ${RECORD.code}`} />
        <ObjectPageSection id="long" title="Long section">
          <Filler height={900}>Long content before the field.</Filler>
        </ObjectPageSection>
        <ObjectPageSection id="last" title="Last section">
          <Field label="Address">
            <Input />
          </Field>
        </ObjectPageSection>
      </ObjectPage>
    </div>
  ),
};

/** A section of text only (the scroller is reached with Tab) and a table wider than the page (it scrolls inside its section). */
export const TextAndWideContent: Story = {
  tags: ['edge-case'],
  parameters: NO_CONTROLS,
  render: () => (
    <div style={FRAME}>
      <ObjectPage>
        <ObjectPageHeader title={`Record ${RECORD.code}`} />
        <ObjectPageSection id="text" title="Text only">
          {Array.from({ length: 24 }, (_, i) => (
            <p key={i} style={{ margin: '0 0 12px' }}>
              Paragraph {i + 1}: text with no interactive control, to check keyboard scrolling.
            </p>
          ))}
        </ObjectPageSection>
        <ObjectPageSection id="table" title="Wide table">
          <div style={{ width: 1400, background: BLOCK_BG, padding: 12, boxSizing: 'border-box' }} data-testid="wide">
            A table wider than the page.
          </div>
        </ObjectPageSection>
      </ObjectPage>
    </div>
  ),
};

const GENERAL_FIELDS = [
  'Name',
  'Status',
  'Owner',
  'Amount',
  'Due date',
  'Reference',
  'Category',
  'Currency',
  'Quantity',
  'Created on',
];
const LOCATION_FIELDS = ['Site name', 'Registry code', 'Street', 'City', 'Postal code', 'Country'];
const CONTACT_FIELDS = ['Phone', 'Email'];
const NOTES_FIELDS = ['Internal notes', 'Notes for the owner'];

/** One labelled text field per name (the last Field of a section takes no distance to a next one by itself, #729). */
function TextFields({ names }: { names: readonly string[] }) {
  return (
    <>
      {names.map((name) => (
        <Field key={name} label={name}>
          <Input />
        </Field>
      ))}
    </>
  );
}

/** The scroller's visible strip between the pinned area (header and Anchor Bar) and its own bottom edge. */
function clearStrip(canvasElement: HTMLElement): { top: number; bottom: number } {
  const scroller = canvasElement.querySelector('[data-object-page-scroller]') as HTMLElement;
  const { top, bottom } = scroller.getBoundingClientRect();
  return { top: top + parseFloat(scroller.style.getPropertyValue('--rop-object-page-sticky-offset')), bottom };
}

/**
 * A form longer than the viewport: header actions, a long section of fields, a section with a nested
 * section, fields at the very end, and a save bar. Every control the keyboard reaches is scrolled
 * clear of the pinned header and Anchor Bar (and stays above the save bar, which sits below the scroller): WCAG
 * 2.4.12 Focus Not Obscured (Enhanced).
 *
 * The play function tabs from the first field to the last one of "General", then back up with
 * Shift+Tab, and checks that each focused field is entirely in the clear strip. "Edit" shows the save
 * bar, "Cancel" hides it: its room is always reserved, so nothing above it moves.
 */
export const LongForm: Story = {
  parameters: NO_CONTROLS,
  render: function Render() {
    const [editing, setEditing] = useState(true);
    return (
      <div style={FRAME}>
        <ObjectPage>
          <ObjectPageHeader
            title={`Record ${RECORD.code}`}
            subtitle={RECORD.name}
            actions={
              <Button variant="secondary" onClick={() => setEditing(true)}>
                Edit
              </Button>
            }
          />
          <ObjectPageSection id="general" title="General">
            <TextFields names={GENERAL_FIELDS} />
          </ObjectPageSection>
          <ObjectPageSection id="location" title="Location">
            <TextFields names={LOCATION_FIELDS} />
            <ObjectPageSection id="contact" title="Contact details">
              <TextFields names={CONTACT_FIELDS} />
            </ObjectPageSection>
          </ObjectPageSection>
          <ObjectPageSection id="notes" title="Notes">
            <TextFields names={NOTES_FIELDS} />
          </ObjectPageSection>
          <ObjectPageFooter visible={editing}>
            <Button variant="secondary" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => setEditing(false)}>
              Save
            </Button>
          </ObjectPageFooter>
        </ObjectPage>
      </div>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const fields = GENERAL_FIELDS.map((name) => canvas.getByRole('textbox', { name }));
    const expectClear = async (field: HTMLElement) => {
      await expect(field).toHaveFocus();
      await waitFor(() => {
        const strip = clearStrip(canvasElement);
        const box = field.getBoundingClientRect();
        expect(box.top).toBeGreaterThanOrEqual(strip.top);
        expect(box.bottom).toBeLessThanOrEqual(strip.bottom);
      });
    };
    await userEvent.click(fields[0] as HTMLElement);
    for (const field of fields.slice(1)) {
      await userEvent.tab();
      await expectClear(field);
    }
    for (const field of fields.slice(0, -1).reverse()) {
      await userEvent.tab({ shift: true });
      await expectClear(field);
    }
  },
};

/** No height on the parent: the page grows with its content and the document is the only scroller. */
export const NoParentHeight: Story = {
  tags: ['edge-case'],
  parameters: NO_CONTROLS,
  render: () => (
    <ObjectPage>
      <ObjectPageHeader title={`Record ${RECORD.code}`} />
      <Sections count={5} />
    </ObjectPage>
  ),
};
