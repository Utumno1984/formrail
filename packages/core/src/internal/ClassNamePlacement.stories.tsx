// Internal fixture for `e2e/class-name-placement.spec.ts` (#1099): every component whose `className` goes on an inner
// element, rendered once per consumer class or style, each between "Before" and "After". The spec measures the host,
// its neighbours and the parts of the control in each case and compares them with the case with no class.
// Not exported from the package.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { CSSProperties, ReactNode } from 'react';
import { Checkbox } from '../checkbox/Checkbox';
import { Combobox } from '../combobox/Combobox';
import { DatePicker } from '../date-picker/DatePicker';
import { Field } from '../field/Field';
import { MultiSelect } from '../multi-select/MultiSelect';
import { NumberInput } from '../number-input/NumberInput';
import { RadioGroup, RadioGroupItem } from '../radio-group/RadioGroup';

const meta = {
  title: 'Internal/ClassNamePlacement',
  // Test fixture, not a documented component: no Docs page; `internal`: hidden from the public sidebar (#296).
  tags: ['!autodocs', 'internal'],
  parameters: { layout: 'padded', controls: { disable: true } },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

// The consumer's CSS: the utilities a Tailwind build of the app would emit, in the library's utility layer as the
// app's own build would order them, and a class of the app's own, unlayered (it wins over every layered rule that is
// not `!important`). Here so that the story shows them as the spec measures them.
const CONSUMER_CSS = `
@layer rop.utilities {
  .m-2 { margin: 8px }
  .ms-4 { margin-inline-start: 16px }
  .mt-2 { margin-top: 8px }
  .-mt-1 { margin-top: -4px }
  .\\[margin\\:4px\\] { margin: 4px }
  .m-2\\! { margin: 8px !important }
  @media (width >= 48rem) { .md\\:m-2 { margin: 8px } }
  @media (hover: hover) { .hover\\:m-2:hover { margin: 8px } }
  /* part B: width and placement */
  .w-64 { width: 16rem }
  .max-w-xs { max-width: 20rem }
  .flex-1 { flex: 1 }
  .self-end { align-self: flex-end }
  .col-span-2 { grid-column: span 2 / span 2 }
  .order-2 { order: 2 }
  @media (width >= 48rem) { .md\\:w-64 { width: 16rem } }
}
.app-margin { margin: 8px }
`;

/** What a case passes to the component. */
export interface CaseProps {
  className?: string;
  style?: CSSProperties;
}

/** The consumer classes and styles of the matrix: the first is the reference, with nothing. */
const VARIANTS: { id: string; label: string; props: CaseProps }[] = [
  { id: 'none', label: 'No class', props: {} },
  { id: 'm-2', label: 'className="m-2"', props: { className: 'm-2' } },
  { id: 'ms-4-mt-2', label: 'className="ms-4 mt-2"', props: { className: 'ms-4 mt-2' } },
  { id: 'md-m-2', label: 'className="md:m-2"', props: { className: 'md:m-2' } },
  { id: 'hover-m-2', label: 'className="hover:m-2"', props: { className: 'hover:m-2' } },
  { id: '-mt-1', label: 'className="-mt-1"', props: { className: '-mt-1' } },
  { id: 'arbitrary', label: 'className="[margin:4px]"', props: { className: '[margin:4px]' } },
  { id: 'important', label: 'className="m-2!"', props: { className: 'm-2!' } },
  { id: 'style', label: 'style={{ margin: 8 }}', props: { style: { margin: 8 } } },
  { id: 'app-class', label: 'className="app-margin" (a class of the app)', props: { className: 'app-margin' } },
];

const LONG = 'Send me a weekly digest with every invoice that changed status, grouped by supplier';

// part B: the text controls whose `className` goes on an inner element of a wrapper (the popover anchor, the steppers' row).
const OPTIONS = [
  { value: 'it', label: 'Italy' },
  { value: 'fr', label: 'France' },
  { value: 'de', label: 'Germany' },
];
/** Each text control with a reference look: a value, so its parts (chips, the text) are drawn. */
const TEXT_CONTROLS: { id: string; label: string; render: (props: CaseProps) => ReactNode }[] = [
  { id: 'number-input', label: 'NumberInput', render: (props) => <NumberInput aria-label="Quantity" defaultValue={3} {...props} /> },
  {
    id: 'date-picker',
    label: 'DatePicker',
    render: (props) => <DatePicker aria-label="Due date" locale="en-US" today="2026-03-15" defaultValue="2026-03-15" {...props} />,
  },
  { id: 'combobox', label: 'Combobox', render: (props) => <Combobox aria-label="Country" options={OPTIONS} {...props} /> },
  {
    id: 'multi-select',
    label: 'MultiSelect',
    render: (props) => <MultiSelect aria-label="Countries" options={OPTIONS} defaultValue={['it']} {...props} />,
  },
];
const FIELD_VARIANTS = ['none', 'm-2', 'ms-4-mt-2', 'style', 'app-class'];
const NARROW_VARIANTS = ['none', 'm-2', 'ms-4-mt-2'];
const InField = ({ children }: { children: ReactNode }) => (
  <Field label="Value" help="Applied at once." error="Enter a value.">
    {children}
  </Field>
);

/** One component of the matrix: its id (the spec's row) and how it renders with a case's props. */
const ROWS: { id: string; label: string; width?: number; variants?: string[]; render: (props: CaseProps) => ReactNode }[] = [
  { id: 'checkbox-bare', label: 'Checkbox, no label', render: (props) => <Checkbox aria-label="Email me" {...props} /> },
  { id: 'checkbox-labelled', label: 'Checkbox', render: (props) => <Checkbox {...props}>Email me</Checkbox> },
  { id: 'checkbox-checked', label: 'Checkbox, ticked', render: (props) => <Checkbox defaultChecked {...props}>Email me</Checkbox> },
  {
    id: 'checkbox-indeterminate',
    label: 'Checkbox, indeterminate',
    render: (props) => (
      <Checkbox checked="indeterminate" onCheckedChange={() => {}} {...props}>
        Email me
      </Checkbox>
    ),
  },
  { id: 'checkbox-narrow', label: 'Checkbox, long label in 160px', width: 160, render: (props) => <Checkbox {...props}>{LONG}</Checkbox> },
  {
    id: 'checkbox-field',
    label: 'Checkbox in a Field',
    render: (props) => (
      <Field label="Notifications" help="Applied at once." error="Choose at least one.">
        <Checkbox {...props}>Email me</Checkbox>
      </Field>
    ),
  },
  {
    id: 'radio-bare',
    label: 'RadioGroupItem, no label',
    render: (props) => (
      <RadioGroup aria-label="Plan" defaultValue="b">
        <RadioGroupItem value="a" aria-label="Basic" {...props} />
      </RadioGroup>
    ),
  },
  {
    id: 'radio-labelled',
    label: 'RadioGroupItem',
    render: (props) => (
      <RadioGroup aria-label="Plan" defaultValue="b">
        <RadioGroupItem value="a" {...props}>
          Basic
        </RadioGroupItem>
      </RadioGroup>
    ),
  },
  {
    id: 'radio-checked',
    label: 'RadioGroupItem, selected',
    render: (props) => (
      <RadioGroup aria-label="Plan" defaultValue="a">
        <RadioGroupItem value="a" {...props}>
          Basic
        </RadioGroupItem>
      </RadioGroup>
    ),
  },
  {
    id: 'radio-narrow',
    label: 'RadioGroupItem, long label in 160px',
    width: 160,
    render: (props) => (
      <RadioGroup aria-label="Digest" defaultValue="b">
        <RadioGroupItem value="a" {...props}>
          {LONG}
        </RadioGroupItem>
      </RadioGroup>
    ),
  },
  // part B: the text controls with a wrapper. The Field and narrow rows: the reference and a few variants only.
  ...TEXT_CONTROLS.flatMap(({ id, label, render }) => [
    { id, label, render },
    { id: `${id}-field`, label: `${label} in a Field`, variants: FIELD_VARIANTS, render: (props: CaseProps) => <InField>{render(props)}</InField> },
    { id: `${id}-narrow`, label: `${label} in 160px`, width: 160, variants: NARROW_VARIANTS, render },
  ]),
];

// The padding keeps the dashed border away from the control's focus line, which may reach 2px outside the host.
const caseStyle: CSSProperties = { display: 'flex', alignItems: 'start', border: '1px dashed #c4cdd6', padding: 4 };
// The neighbours touch the host where a case sets no margin on that side: their text keeps 4px inside their box, clear
// of the focus line, while the box measures the room the margin leaves.
const neighbourStyle: CSSProperties = { paddingInline: 4 };

/**
 * Each component, once per consumer class or style, between "Before" and "After" (`data-case="<row>/<variant>"`). The
 * margin classes go around the whole control, so its parts look the same in every column and only the room around it
 * changes; a margin set in another way (`style`, a class of the app) has no effect.
 */
export const Matrix: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: 24 }}>
      <style>{CONSUMER_CSS}</style>
      {ROWS.map((row) => (
        <section key={row.id} aria-label={row.label} style={{ display: 'grid', gap: 8 }}>
          <h2 style={{ margin: 0, font: 'inherit', fontWeight: 600 }}>{row.label}</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'start' }}>
            {VARIANTS.filter((variant) => !row.variants || row.variants.includes(variant.id)).map((variant) => (
              <div key={variant.id} style={{ display: 'grid', gap: 4 }}>
                <span>{variant.label}</span>
                <div data-case={`${row.id}/${variant.id}`} style={{ ...caseStyle, width: row.width }}>
                  <span data-before="" style={neighbourStyle}>
                    Before
                  </span>
                  {row.render(variant.props)}
                  <span data-after="" style={neighbourStyle}>
                    After
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  ),
};
