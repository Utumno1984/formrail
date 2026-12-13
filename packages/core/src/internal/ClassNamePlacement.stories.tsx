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
// part C
import { useState } from 'react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../accordion/Accordion';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../accordion/Collapsible';
import { AppShell, AppShellMain, AppShellNav, AppShellNavLink } from '../app-shell/AppShell';
import { ProgressBar } from '../progress-bar/ProgressBar';
import { Tabs, TabsList, TabsTrigger } from '../tabs/Tabs';
import { Textarea } from '../textarea/Textarea';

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
  .col-3 { grid-column: 3 }
  .row-2 { grid-row: 2 }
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

const LONG = 'Send me a weekly digest with every item that changed status, grouped by team';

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
    // Alone in a 160px column (`data-column`): the control fills it, and with a margin it shrinks to leave the margin room.
    {
      id: `${id}-narrow`,
      label: `${label} in a 160px column`,
      variants: NARROW_VARIANTS,
      render: (props: CaseProps) => (
        <div data-column="" style={{ width: 160 }}>
          {render(props)}
        </div>
      ),
    },
  ]),
  // part C
  { id: 'progress-labelled', label: 'ProgressBar with a label', render: (props) => <ProgressBar label="Upload" value={40} {...props} /> },
  {
    id: 'progress-indeterminate',
    label: 'ProgressBar with a label, indeterminate',
    render: (props) => <ProgressBar label="Upload" {...props} />,
  },
  {
    id: 'tabs-horizontal',
    label: 'TabsList, horizontal',
    render: (props) => (
      <Tabs defaultValue="a">
        <TabsList aria-label="Sections" {...props}>
          <TabsTrigger value="a">General</TabsTrigger>
          <TabsTrigger value="b">Lines</TabsTrigger>
        </TabsList>
      </Tabs>
    ),
  },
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

// part C
/** A measured case: `data-measure="<row>/<variant>"`, Before and After around the component. */
function Measure({ id, width, children }: { id: string; width?: number; children: ReactNode }) {
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <span>{id}</span>
      <div data-measure={id} style={{ border: '1px dashed #c4cdd6', padding: 4, width }}>
        <span data-before="" style={{ display: 'block' }}>
          Before
        </span>
        {children}
        <span data-after="" style={{ display: 'block' }}>
          After
        </span>
      </div>
    </div>
  );
}

const SECTIONS = ['General', 'Lines', 'Taxes', 'Payments', 'Shipping', 'Notes', 'History', 'Files'];

/** A disclosure open at first, with the consumer's `mt-2` on its content, and a button that toggles it. */
function Disclosure({ kind, className }: { kind: 'collapsible' | 'accordion'; className?: string }) {
  const [open, setOpen] = useState(true);
  if (kind === 'collapsible') {
    return (
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger>Details</CollapsibleTrigger>
        <CollapsibleContent className={className}><span data-body="">The details of the record.</span></CollapsibleContent>
      </Collapsible>
    );
  }
  return (
    <Accordion type="single" collapsible value={open ? 'a' : ''} onValueChange={(value) => setOpen(value === 'a')}>
      <AccordionItem value="a">
        <AccordionTrigger>Details</AccordionTrigger>
        <AccordionContent className={className}><span data-body="">The details of the record.</span></AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}

/**
 * The rows of #1099 measured in the browser, each with no class and with the consumer's classes: a transparent wrapper
 * (AccordionTrigger, AppShellNavLink), the vertical TabsList (its scroll box is `contents`), the horizontal TabsList
 * that overflows (its edge indicators), Textarea with `autoResize` and a height of the consumer's, and the content of a
 * disclosure with a top margin while it closes. The spec reads each case by `data-measure`.
 */
export const Measured: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: 24 }}>
      <style>{CONSUMER_CSS + '@layer rop.utilities { .h-40 { height: 160px } }'}</style>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'start' }}>
        {(['none', 'ms-4', 'm-2'] as const).map((variant) => (
          <Measure key={variant} id={`accordion-trigger/${variant}`} width={240}>
            <Accordion type="single" collapsible>
              <AccordionItem value="a">
                <AccordionTrigger className={variant === 'none' ? undefined : variant}>Details</AccordionTrigger>
                <AccordionContent>Body</AccordionContent>
              </AccordionItem>
            </Accordion>
          </Measure>
        ))}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'start' }}>
        {([
          ['none', undefined],
          ['m-2', 'm-2'],
          ['ms-4-mt-2', 'ms-4 mt-2'],
        ] as const).map(([variant, className]) => (
          <Measure key={variant} id={`nav-link/${variant}`} width={240}>
            <div style={{ height: 160 }}>
              <AppShell fill="parent">
                <AppShellNav aria-label={`Sections ${variant}`}>
                  <AppShellNavLink href="#a" active className={className}>
                    Invoices
                  </AppShellNavLink>
                  <AppShellNavLink href="#b">Suppliers</AppShellNavLink>
                </AppShellNav>
                <AppShellMain>Body</AppShellMain>
              </AppShell>
            </div>
          </Measure>
        ))}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'start' }}>
        {([
          ['none', undefined],
          ['m-2', 'm-2'],
          ['ms-4-mt-2', 'ms-4 mt-2'],
        ] as const).map(([variant, className]) => (
          <Measure key={variant} id={`tabs-vertical/${variant}`} width={240}>
            <Tabs defaultValue="General" orientation="vertical">
              <TabsList aria-label={`Vertical ${variant}`} className={className}>
                {SECTIONS.slice(0, 3).map((section) => (
                  <TabsTrigger key={section} value={section}>
                    {section}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </Measure>
        ))}
        {([
          ['none', undefined],
          ['m-2', 'm-2'],
          ['ms-4-mt-2', 'ms-4 mt-2'],
        ] as const).map(([variant, className]) => (
          <Measure key={variant} id={`tabs-overflow/${variant}`} width={240}>
            <Tabs defaultValue="General">
              <TabsList aria-label={`Overflowing ${variant}`} className={className}>
                {SECTIONS.map((section) => (
                  <TabsTrigger key={section} value={section}>
                    {section}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </Measure>
        ))}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'start' }}>
        {([
          ['auto', true, {}],
          ['auto-style-height', true, { style: { height: 160 } }],
          ['auto-h-40', true, { className: 'h-40' }],
          ['style-height', false, { style: { height: 160 } }],
        ] as const).map(([variant, autoResize, props]) => (
          <Measure key={variant} id={`textarea/${variant}`} width={240}>
            <Textarea aria-label={`Notes ${variant}`} autoResize={autoResize} defaultValue="One line" {...props} />
          </Measure>
        ))}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'start' }}>
        {(['collapsible', 'accordion'] as const).map((kind) =>
          (['none', 'mt-2'] as const).map((variant) => (
            <Measure key={`${kind}/${variant}`} id={`${kind}-content/${variant}`} width={240}>
              <Disclosure kind={kind} className={variant === 'none' ? undefined : variant} />
            </Measure>
          )),
        )}
      </div>
    </div>
  ),
};

// part B: width and placement classes, and the anchored panels near the viewport's edge.

/** The width and placement classes of the matrix below: the first is the reference, with nothing. */
const PLACEMENT_CLASSES = ['none', 'w-64', 'max-w-xs', 'flex-1', 'self-end', 'col-span-2', 'col-3', 'row-2', 'order-2', 'md:w-64'];
/** A flex row and a grid of three 360px columns, both aligned at the start, so a stretch or a move shows. */
const LAYOUTS: Record<string, CSSProperties> = {
  flex: { display: 'flex', alignItems: 'start', gap: 8, width: 720 },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(3, 360px)', alignItems: 'start', gap: 8 },
};

/**
 * Each text control, in a flex row and in a grid, once per width or placement class (`data-case="<control>/<layout>/<class>"`),
 * between "First" (80px tall, so `self-end` shows) and "Last" (`order: 1`, so `order-2` moves the control after it); in
 * the grid `col-3` puts the control in the third column and `row-2` in the second row, under "First". The
 * classes go on the control's root, so the whole control takes the width and the place, and the field fills it; on
 * NumberInput the width classes stay on the input, its steppers on the input's end edge.
 */
export const WidthAndPlacement: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: 24 }}>
      <style>{CONSUMER_CSS}</style>
      {TEXT_CONTROLS.map((control) => (
        <section key={control.id} aria-label={control.label} style={{ display: 'grid', gap: 8 }}>
          <h2 style={{ margin: 0, font: 'inherit', fontWeight: 600 }}>{control.label}</h2>
          {Object.entries(LAYOUTS).map(([layout, layoutStyle]) =>
            PLACEMENT_CLASSES.map((name) => (
              <div key={`${layout}/${name}`} style={{ display: 'grid', gap: 4 }}>
                <span>
                  {layout}, {name === 'none' ? 'no class' : `className="${name}"`}
                </span>
                <div data-case={`${control.id}/${layout}/${name}`} style={{ ...layoutStyle, border: '1px dashed #c4cdd6', padding: 4 }}>
                  <span data-first="" style={{ height: 80 }}>
                    First
                  </span>
                  {control.render(name === 'none' ? {} : { className: name })}
                  <span data-last="" style={{ order: 1 }}>
                    Last
                  </span>
                </div>
              </div>
            )),
          )}
        </section>
      ))}
    </div>
  ),
};

/**
 * The controls with a panel, without a class and with `ms-4 mt-2`, in a row fixed at the bottom of the viewport
 * (`data-case="<control>/<variant>"`): there is no room below, so the panel opens above the field, and the last one (a
 * DatePicker, whose calendar is wider than the field) is at the end edge, so its panel is pushed back inside the
 * viewport. The margin changes neither.
 */
const EDGE_VARIANTS = VARIANTS.filter((variant) => variant.id === 'none' || variant.id === 'ms-4-mt-2');

export const ViewportEdge: Story = {
  render: () => (
    <>
      <style>{CONSUMER_CSS}</style>
      <div
        style={{
          position: 'fixed',
          insetInline: 0,
          bottom: 0,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'end',
          gap: 8,
        }}
      >
        {['combobox', 'multi-select', 'date-picker'].flatMap((id) =>
          EDGE_VARIANTS.map((variant) => (
            <div key={`${id}/${variant.id}`} data-case={`${id}/${variant.id}`} style={{ display: 'flex', minWidth: 0 }}>
              {TEXT_CONTROLS.find((control) => control.id === id)!.render(variant.props)}
            </div>
          )),
        )}
      </div>
    </>
  ),
};
