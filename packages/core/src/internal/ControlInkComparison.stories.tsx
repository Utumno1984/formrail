// TEMPORARY comparison fixture of ticket #932 ("one ink and one stroke for a light bordered control"). It
// exists only so the maintainer can choose a colour and a stroke from images, and is REMOVED before merge,
// together with its font file (`control-ink-fixture/`), the capture script and the images under `docs/review/932/`.
//
// Nothing here is a fake class: every control is the real `Button`, the real filter-pill classes
// (`pillClass`), the real `Calendar` and the real fields. A colour option is applied by redefining the
// tokens (`--color-rop-border`, `--color-rop-text`) on the control itself, from the selectors at the end
// of `CSS`; the field borders are never touched, so a button is always judged next to a field that keeps
// `#7b8fa5`. A stroke variant redefines border width, label weight and padding the same way.
// Not exported from the package.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';
import { Button } from '../button/Button';
import { Calendar } from '../calendar/Calendar';
import { DatePicker } from '../date-picker/DatePicker';
import { Input } from '../input/Input';
import { pillClass, pillLabelClass } from '../list-report/list-report-filter-bar-styles';
import { Select } from '../select/Select';
import { OpticalLabel } from '../utils/OpticalLabel';
import { internalIcons } from './icons';

// Roboto (Apache 2.0), variable weight axis 100-900: a real 400, 500, 600 and 700. Loaded from a local file by
// this fixture only (the visual container resolves the sans stack to Liberation Sans, which has no 500 or 600).
const ROBOTO_URL = new URL('./control-ink-fixture/roboto-variable-latin.woff2', import.meta.url).href;

type Option = 'today' | 'a' | 'b' | 'c' | 'dnavy' | 'dteal';
type Strokes = 'all' | 's1' | 's2' | 's3';

const OPTION_LABEL: Record<Option, string> = {
  today: 'Today (reference: border #7b8fa5, label #1d2d3e)',
  a: '(a) border takes the text colour #1d2d3e',
  b: '(b) one neutral ink, text 80% on surface, about #4a5765',
  c: '(c) primary outline #0a6ed1',
  dnavy: '(d) navy ink, text 60% + primary 40%, about #154779',
  dteal: '(d) dark teal #1c5c66',
};
const STROKE_LABEL: Record<Exclude<Strokes, 'all'>, string> = {
  s1: 'S1: 1px border, label 400',
  s2: 'S2: 1px border, label 500 (today weight)',
  s3: 'S3: 2px border, label 600, padding reduced by 1px per side',
};

// The ink of each option, derived from the base tokens like the real token would be (so a consumer theme follows).
// The disabled look is the one of ticket #876 (`--color-rop-disabled-content`, #a7b4c2, no opacity).
const CSS = `
@font-face { font-family: 'FxRoboto'; src: url('${ROBOTO_URL}') format('woff2'); font-weight: 100 900; font-style: normal; }
[data-fx-root] { --font-rop-sans: 'FxRoboto', sans-serif; font-family: 'FxRoboto', sans-serif; }
[data-fx-root][data-opt="a"] { --fx-ink: var(--color-rop-text); }
[data-fx-root][data-opt="b"] { --fx-ink: color-mix(in srgb, var(--color-rop-text) 80%, var(--color-rop-surface)); }
[data-fx-root][data-opt="c"] { --fx-ink: var(--color-rop-primary); }
[data-fx-root][data-opt="dnavy"] { --fx-ink: color-mix(in srgb, var(--color-rop-text) 60%, var(--color-rop-primary) 40%); }
[data-fx-root][data-opt="dteal"] { --fx-ink: #1c5c66; }

/* Colour: one token redefined on the control, so the real classes (border-rop-border, text-rop-text, icons in currentColor) follow. */
[data-fx-root]:not([data-opt="today"]) :is([data-fx-ink], button[aria-haspopup="dialog"]) {
  --color-rop-border: var(--fx-ink);
  --color-rop-text: var(--fx-ink);
}
/* Calendar days: only the days drawn with a contour (selected read-only, today read-only). */
[data-fx-root]:not([data-opt="today"]) [data-fx-cal] td > span[class*="border-rop-readonly-indicator"] {
  --color-rop-readonly-indicator: var(--fx-ink);
  --color-rop-text: var(--fx-ink);
}
/* Disabled, the #876 look: border, label and icon in one grey, no opacity. */
[data-fx-root]:not([data-opt="today"]) :is([data-fx-ink], [aria-haspopup="dialog"]):is(:disabled, [aria-disabled="true"]) {
  --color-rop-border: #a7b4c2;
  --color-rop-text: #a7b4c2;
  opacity: 1;
}

/* Stroke variants. S2 is today's look (1px, 500). */
[data-fx-root] [data-stroke="s1"] :is([data-fx-ink], [aria-haspopup="dialog"], [data-fx-cal] td > span[class*="border-rop-readonly-indicator"]) { font-weight: 400; }
[data-fx-root] [data-stroke="s2"] :is([data-fx-ink], [aria-haspopup="dialog"], [data-fx-cal] td > span[class*="border-rop-readonly-indicator"]) { font-weight: 500; }
[data-fx-root] [data-stroke="s3"] :is([data-fx-ink], [aria-haspopup="dialog"]) { border-width: 2px; font-weight: 600; }
/* S3 keeps every outer size: padding 1px smaller per side (text sizes and pills); the squares are measured by the capture script. */
[data-fx-root] [data-stroke="s3"] [data-fx-size="sm"] { padding: 4px 9px; }
[data-fx-root] [data-stroke="s3"] [data-fx-size="md"] { padding: 6px 13px; }
[data-fx-root] [data-stroke="s3"] [data-fx-size="lg"] { padding: 10px 15px; }
[data-fx-root] [data-stroke="s3"] [data-fx-size="pill"] { padding: 4px 11px; }
[data-fx-root] [data-stroke="s3"] [data-fx-cal] td > span[class*="border-rop-readonly-indicator"] { border-width: 2px; font-weight: 600; }

/* Field variant F2: an empty field's border takes the placeholder ink, a filled one the value ink. Colour only. */
[data-fx-root] [data-fields="f2"] [data-fx-state="empty"] :is(input, [role="combobox"]) { border-color: var(--color-rop-text-muted); }
[data-fx-root] [data-fields="f2"] [data-fx-state="filled"] :is(input, [role="combobox"]) { border-color: var(--color-rop-text); }
`;

const searchIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <circle cx="11" cy="11" r="6.5" />
    <path d="m20 20-4-4" />
  </svg>
);

const STATUS_OPTIONS = [
  { value: 'open', label: 'Open' },
  { value: 'paid', label: 'Paid' },
];

function Pill({ checked, children }: { checked?: boolean; children: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked ? true : false}
      {...(checked ? {} : { 'data-fx-ink': true })}
      data-fx-size="pill"
      data-fx-hover={checked ? undefined : 'pill'}
      className={pillClass}
    >
      <OpticalLabel className={pillLabelClass}>{children}</OpticalLabel>
    </button>
  );
}

function Fields({ variant }: { variant: 'f1' | 'f2' }) {
  return (
    <div data-fields={variant} style={{ display: 'grid', gap: 8 }}>
      <div style={{ fontSize: 11, color: 'var(--color-rop-text-muted)' }}>
        {variant === 'f1' ? 'F1: field border #7b8fa5 always' : 'F2: border follows the content (empty: placeholder ink, filled: value ink)'}
      </div>
      <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        <div data-fx-state="filled">
          <Input aria-label={`Company ${variant}`} defaultValue="Acme Corp" />
        </div>
        <div data-fx-state="empty">
          <Select aria-label={`Status ${variant}`} options={STATUS_OPTIONS} placeholder="Status" />
        </div>
        <div data-fx-state="filled" style={{ minWidth: 0 }}>
          <DatePicker aria-label={`Due date ${variant}`} locale="en-US" today="2026-03-10" defaultValue="2026-03-16" />
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <div data-fx-state="empty" style={{ flex: 1, minWidth: 0 }}>
          <Input aria-label={`Search ${variant}`} placeholder="Search invoices" />
        </div>
        <Button variant="secondary" size="icon-md" aria-label={`Search ${variant}`} data-fx-ink>
          {searchIcon}
        </Button>
      </div>
    </div>
  );
}

function Controls() {
  const sizes = ['icon-xs', 'icon-sm', 'icon-md'] as const;
  return (
    <div data-fx-zone style={{ display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <Button variant="primary">Save</Button>
        <Button variant="secondary" data-fx-ink data-fx-size="md" data-fx-hover="secondary">Cancel</Button>
        <Button variant="ghost">Reset</Button>
        <Button variant="secondary" data-fx-ink data-fx-size="md" disabled>Export</Button>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-start' }}>
        <Button variant="secondary" size="sm" data-fx-ink data-fx-size="sm" leadingIcon={internalIcons.check}>Small</Button>
        <Button variant="secondary" size="lg" data-fx-ink data-fx-size="lg" trailingIcon={internalIcons['chevron-down']}>Large</Button>
        <Button variant="secondary" size="lg" data-fx-ink data-fx-size="lg" disabled leadingIcon={internalIcons.check}>Large off</Button>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        {sizes.map((size) => (
          <Button key={size} variant="secondary" size={size} aria-label={`Search ${size}`} data-fx-ink data-fx-hover={size === 'icon-md' ? 'icon' : undefined}>
            {searchIcon}
          </Button>
        ))}
        {sizes.map((size) => (
          <Button key={`${size}-off`} variant="secondary" size={size} aria-label={`Search ${size} unavailable`} data-fx-ink disabled>
            {searchIcon}
          </Button>
        ))}
      </div>
      <div role="group" aria-label="Filters" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <Pill checked>All</Pill>
        <Pill>Open</Pill>
        <Pill>Overdue</Pill>
      </div>
    </div>
  );
}

function Composition({ surface, calendar }: { surface: 'surface' | 'surface-subtle'; calendar: boolean }) {
  return (
    <section
      data-fx-surface={surface}
      style={{
        display: 'grid',
        gap: 14,
        padding: 12,
        background: surface === 'surface' ? 'var(--color-rop-surface)' : 'var(--color-rop-surface-subtle)',
      }}
    >
      <div style={{ fontSize: 11, color: 'var(--color-rop-text-muted)' }}>on {surface}</div>
      <Fields variant="f1" />
      <Fields variant="f2" />
      <Controls />
      {calendar ? (
        <div data-fx-cal>
          <Calendar readOnly value="2026-03-16" today="2026-03-10" locale="en-US" defaultMonth="2026-03" aria-label="Calendar" />
        </div>
      ) : null}
    </section>
  );
}

interface Args {
  option: Option;
  strokes: Strokes;
  calendar: boolean;
}

function Comparison({ option, strokes, calendar }: Args): ReactNode {
  const shown = strokes === 'all' ? (['s1', 's2', 's3'] as const) : ([strokes] as const);
  return (
    <div data-fx-root data-opt={option} style={{ display: 'grid', gap: 18, maxWidth: 420, color: 'var(--color-rop-text)' }}>
      <style>{CSS}</style>
      <h2 data-fx-title style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>{OPTION_LABEL[option]}</h2>
      {shown.map((stroke) => (
        <div key={stroke} data-stroke={stroke} data-fx-stroke-panel style={{ display: 'grid', gap: 6 }}>
          <h3 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>{STROKE_LABEL[stroke]}</h3>
          <div style={{ display: 'grid', gap: 0, border: '1px solid var(--color-rop-border-subtle)' }}>
            <Composition surface="surface" calendar={calendar} />
            <Composition surface="surface-subtle" calendar={calendar} />
          </div>
        </div>
      ))}
    </div>
  );
}

const meta: Meta<Args> = {
  title: 'Internal/ControlInkComparison',
  // Temporary comparison fixture, removed before merge; `internal`: hidden from the public sidebar, not tagged `visual`.
  tags: ['!autodocs', 'internal'],
  parameters: { layout: 'padded' },
  argTypes: {
    option: { control: 'select', options: ['today', 'a', 'b', 'c', 'dnavy', 'dteal'] satisfies Option[] },
    strokes: { control: 'radio', options: ['all', 's1', 's2', 's3'] satisfies Strokes[] },
    calendar: { control: 'boolean' },
  },
  args: { option: 'b', strokes: 'all', calendar: false },
  render: (args) => <Comparison {...args} />,
};

export default meta;
type Story = StoryObj<Args>;

export const Comparison_: Story = { name: 'Comparison' };
