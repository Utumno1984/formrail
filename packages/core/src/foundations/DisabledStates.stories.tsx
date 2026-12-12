import type { CSSProperties, ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../accordion/Accordion';
import { Button } from '../button/Button';
import { Calendar } from '../calendar/Calendar';
import { Checkbox } from '../checkbox/Checkbox';
import { Combobox } from '../combobox/Combobox';
import { DatePicker } from '../date-picker/DatePicker';
import { Field } from '../field/Field';
import { Input } from '../input/Input';
import { internalIcons, stepperIcons } from '../internal/icons';
import { storyControls } from '../internal/story-docs';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../menu/Menu';
import { MultiSelect } from '../multi-select/MultiSelect';
import { NumberInput } from '../number-input/NumberInput';
import { RadioGroup, RadioGroupItem } from '../radio-group/RadioGroup';
import { Select } from '../select/Select';
import { Switch } from '../switch/Switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../tabs/Tabs';
import { Textarea } from '../textarea/Textarea';

// The disabled look of every family (#876), the available control beside the disabled one: a neutral grey from the
// tokens `--color-rop-disabled-content` and `--color-rop-disabled-surface`, never the control at a reduced opacity.
// Filled controls (primary, danger, a checked choice, the selected day) take the grey fill and grey content; bordered
// ones (secondary, fields, the boxes of the choices) a grey border and grey content, a field on the grey fill;
// transparent ones (ghost, icon buttons, items, tabs, section triggers) grey content only. A disabled control that stays
// focusable (`aria-disabled`, with a reason) draws its focus line in the same grey. The computed styles of every family
// are asserted by `e2e/disabled-contract.spec.ts`.

type Surface = 'surface' | 'surface-subtle' | 'selected-row';

interface StoryArgs {
  /** The background the controls sit on. */
  surface: Surface;
  /** Unavailable with a reason (`aria-disabled`, a focus stop), or natively `disabled` (skipped by Tab). */
  focusableDisabled: boolean;
  onClick: () => void;
  onSelect: () => void;
  onValueChange: (value: unknown) => void;
}

const BACKGROUND: Record<Surface, string> = {
  surface: 'var(--color-rop-surface)',
  'surface-subtle': 'var(--color-rop-surface-subtle)',
  'selected-row': 'var(--color-rop-primary-subtle)',
};

const REASON = 'Select at least one record';
const OPTIONS = [
  { value: 'it', label: 'Italy' },
  { value: 'fr', label: 'France' },
  { value: 'de', label: 'Germany (not served)', disabled: true },
];
const LOCKED = { state: 'locked', stateReason: 'Decided by the framework agreement' } as const;
const DISABLED = { state: 'disabled' } as const;

const PAGE: CSSProperties = { display: 'grid', gap: 24, padding: 16, maxWidth: 760, fontFamily: 'var(--font-rop-sans)', color: 'var(--color-rop-text)' };
const ROW: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 };
const PAIR: CSSProperties = { display: 'grid', columnGap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' };
// The column of the menu: the trigger (32px), the 4px offset, the open panel (about 140px) and room to spare.
const MENU_ROOM: CSSProperties = { width: 'min(20rem, 100%)', minHeight: 200 };
const HEADING: CSSProperties = { margin: '0 0 8px', fontSize: 'var(--text-rop-label)', color: 'var(--color-rop-text-muted)' };

function Family({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section data-testid={id} aria-label={title}>
      <h3 style={HEADING}>{title}</h3>
      {children}
    </section>
  );
}

/** The two columns of a family: the available control, then the disabled one. */
function Side({ id, children }: { id: 'enabled' | 'disabled'; children: ReactNode }) {
  return (
    <div data-testid={id} style={ROW}>
      {children}
    </div>
  );
}

function DisabledFamilies({ surface, focusableDisabled, onClick, onSelect, onValueChange }: StoryArgs) {
  // A focus stop with its reason, or a native `disabled` control.
  const off = focusableDisabled ? { disabledReason: REASON } : { disabled: true };
  const tab = focusableDisabled ? { disabledReason: 'Available once the record is saved' } : { disabled: true };
  const item = focusableDisabled ? { disabledReason: 'Only completed records can be archived' } : { disabled: true };
  return (
    <div data-testid="disabled-states" style={{ ...PAGE, background: BACKGROUND[surface] }}>
      <Family id="buttons" title="Buttons">
        <div style={{ display: 'grid', gap: 12 }}>
          <Side id="enabled">
            <Button variant="primary" onClick={onClick}>Submit</Button>
            <Button variant="secondary" onClick={onClick}>Print</Button>
            <Button variant="ghost" onClick={onClick}>Preview</Button>
            <Button variant="danger" onClick={onClick}>Discard</Button>
            <Button variant="ghost" size="icon-md" aria-label="Add line" onClick={onClick}>{stepperIcons.plus}</Button>
            <Button variant="danger" size="icon-md" aria-label="Clear lines" onClick={onClick}>{internalIcons.close}</Button>
          </Side>
          <Side id="disabled">
            <Button variant="primary" {...off} onClick={onClick}>Approve</Button>
            {/* Pending (#844): `aria-busy` and `aria-disabled`, it keeps the look of its variant, never the grey. */}
            <Button variant="primary" aria-busy aria-disabled onClick={onClick}>Saving…</Button>
            <Button variant="secondary" {...off} onClick={onClick}>Export</Button>
            <Button variant="ghost" {...off} onClick={onClick}>Reset</Button>
            <Button variant="danger" {...off} onClick={onClick}>Delete</Button>
            <Button variant="ghost" size="icon-md" aria-label="Remove line" {...off} onClick={onClick}>{stepperIcons.minus}</Button>
            <Button variant="danger" size="icon-md" aria-label="Delete lines" {...off} onClick={onClick}>{internalIcons.close}</Button>
            <Button variant="secondary" asChild>
              <a href="#archive" aria-disabled="true" onClick={(event) => event.preventDefault()}>Archive link</a>
            </Button>
          </Side>
        </div>
      </Family>

      <Family id="items" title="Menu and listbox items">
        <div style={{ ...ROW, alignItems: 'flex-start' }}>
          {/* The open menu of the play hangs under its trigger in the room this column keeps (as wide as the panel's 20rem
              and as tall as the trigger and the panel): it covers no other control, on any viewport. */}
          <div style={MENU_ROOM}>
            <Menu>
              <MenuTrigger asChild>
                <Button variant="secondary">Record actions</Button>
              </MenuTrigger>
              <MenuContent title="Record actions" side="bottom" align="start">
                <MenuItem onSelect={onSelect}>Duplicate</MenuItem>
                <MenuItem {...item} onSelect={onSelect}>Archive</MenuItem>
                <MenuItem tone="danger" {...item} onSelect={onSelect}>Delete record</MenuItem>
              </MenuContent>
            </Menu>
          </div>
          {/* Available fields, each with a disabled option in its list. */}
          <div style={{ width: 200 }}>
            <Field label="Destination">
              <Select options={OPTIONS} defaultValue="it" onValueChange={onValueChange} />
            </Field>
          </div>
          <div style={{ width: 200 }}>
            <Field label="Ship to market">
              <Combobox options={OPTIONS} onValueChange={onValueChange} />
            </Field>
          </div>
          <div style={{ width: 200 }}>
            <Field label="Ship to regions">
              <MultiSelect options={OPTIONS} onValueChange={onValueChange} />
            </Field>
          </div>
        </div>
      </Family>

      <Family id="fields" title="Fields: disabled, beside a locked one">
        <div style={PAIR}>
          <Field label="Customer (disabled)" {...DISABLED}><Input defaultValue="Harbour Lights" placeholder="Name" /></Field>
          <Field label="Customer (locked)" {...LOCKED}><Input defaultValue="Harbour Lights" /></Field>
          <Field label="Notes (disabled)" {...DISABLED}><Textarea placeholder="No notes" rows={2} /></Field>
          <Field label="Notes (locked)" {...LOCKED}><Textarea defaultValue="Deliver before noon" rows={2} /></Field>
          <Field label="Country (disabled)" {...DISABLED}><Select options={OPTIONS} defaultValue="it" onValueChange={onValueChange} /></Field>
          <Field label="Country (locked)" {...LOCKED}><Select options={OPTIONS} defaultValue="it" onValueChange={onValueChange} /></Field>
          <Field label="Market (disabled)" {...DISABLED}><Combobox options={OPTIONS} defaultValue="fr" onValueChange={onValueChange} /></Field>
          <Field label="Market (locked)" {...LOCKED}><Combobox options={OPTIONS} defaultValue="fr" onValueChange={onValueChange} /></Field>
          <Field label="Regions (disabled)" {...DISABLED}><MultiSelect options={OPTIONS} defaultValue={['it', 'fr']} onValueChange={onValueChange} /></Field>
          <Field label="Regions (locked)" {...LOCKED}><MultiSelect options={OPTIONS} defaultValue={['it', 'fr']} onValueChange={onValueChange} /></Field>
          <Field label="Quantity (disabled)" {...DISABLED}><NumberInput defaultValue={12} min={0} max={100} onValueChange={onValueChange} /></Field>
          <Field label="Quantity (locked)" {...LOCKED}><NumberInput defaultValue={12} min={0} max={100} onValueChange={onValueChange} /></Field>
          <Field label="Delivery (disabled)" {...DISABLED}><DatePicker defaultValue="2026-03-18" onValueChange={onValueChange} /></Field>
          <Field label="Delivery (locked)" {...LOCKED}><DatePicker defaultValue="2026-03-18" onValueChange={onValueChange} /></Field>
        </div>
      </Family>

      <Family id="choices" title="Checkbox, Radio, Switch">
        <div style={{ display: 'grid', gap: 12 }}>
          <Side id="enabled">
            <Checkbox defaultChecked onCheckedChange={onValueChange}>Invoiced</Checkbox>
            <Checkbox onCheckedChange={onValueChange}>Paid</Checkbox>
            <Switch defaultChecked onCheckedChange={onValueChange}>Reminders</Switch>
            <Switch onCheckedChange={onValueChange}>Digest</Switch>
            <RadioGroup aria-label="Billing" defaultValue="monthly" onValueChange={onValueChange} style={ROW}>
              <RadioGroupItem value="monthly">Monthly</RadioGroupItem>
              <RadioGroupItem value="yearly">Yearly</RadioGroupItem>
            </RadioGroup>
          </Side>
          <Side id="disabled">
            <Checkbox defaultChecked disabled>Shipped</Checkbox>
            <Checkbox disabled>Returned</Checkbox>
            <Switch defaultChecked disabled>Alerts</Switch>
            <Switch disabled>Summary</Switch>
            <RadioGroup aria-label="Delivery" defaultValue="express" disabled style={ROW}>
              <RadioGroupItem value="express">Express</RadioGroupItem>
              <RadioGroupItem value="standard">Standard</RadioGroupItem>
            </RadioGroup>
          </Side>
        </div>
      </Family>

      <Family id="sections" title="Tabs and Accordion">
        <div style={{ display: 'grid', gap: 16 }}>
          <Tabs defaultValue="overview">
            <TabsList aria-label="Record">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="history" {...tab}>History</TabsTrigger>
            </TabsList>
            <TabsContent value="overview">The order summary.</TabsContent>
            <TabsContent value="history">The changes.</TabsContent>
          </Tabs>
          <Accordion type="single" collapsible>
            <AccordionItem value="billing">
              <AccordionTrigger>Billing</AccordionTrigger>
              <AccordionContent>Billed monthly.</AccordionContent>
            </AccordionItem>
            <AccordionItem value="shipping" {...tab}>
              <AccordionTrigger>Shipping</AccordionTrigger>
              <AccordionContent>Shipped by courier.</AccordionContent>
            </AccordionItem>
          </Accordion>
        </div>
      </Family>

      <Family id="calendars" title="Calendar: disabled, and with unavailable days">
        <div style={ROW}>
          <Calendar aria-label="Disabled calendar" disabled defaultValue="2026-03-18" today="2026-03-10" />
          <Calendar
            aria-label="Calendar with unavailable days"
            defaultValue="2026-03-18"
            today="2026-03-10"
            isDateDisabled={(date) => [6, 0].includes(new Date(`${date}T12:00:00`).getDay())}
            onValueChange={onValueChange}
          />
        </div>
      </Family>
    </div>
  );
}

const meta = {
  title: 'Foundations/Disabled states',
  // A verification and visual story of the disabled look, not a documented component: no Docs page (the rule is in
  // design principles 6 and 8, the tokens in the core README's token table).
  tags: ['!autodocs'],
  parameters: { layout: 'fullscreen' },
  argTypes: {
    ...storyControls({
      surface: {
        control: 'radio',
        options: ['surface', 'surface-subtle', 'selected-row'],
        description: 'The background the controls sit on: the grey stays visible on each of them.',
      },
      focusableDisabled: {
        control: 'boolean',
        description: 'On: unavailable with a reason (`aria-disabled`, reached by Tab, grey focus line). Off: native `disabled`, skipped by Tab.',
      },
    }),
    onClick: { control: false },
    onSelect: { control: false },
    onValueChange: { control: false },
  },
  args: { surface: 'surface', focusableDisabled: true, onClick: fn(), onSelect: fn(), onValueChange: fn() },
  render: (args) => <DisabledFamilies {...args} />,
} satisfies Meta<StoryArgs>;

export default meta;
type Story = StoryObj<typeof meta>;

/** What a colour (a token through `var()`, or a system colour) computes to, read on a probe painted with it. */
function colourValue(value: string, property: 'backgroundColor' | 'color' | 'outlineColor'): string {
  const probe = document.createElement('span');
  probe.style.cssText = `background-color: ${value}; color: ${value}; outline: 2px solid ${value}`;
  document.body.append(probe);
  const computed = getComputedStyle(probe)[property];
  probe.remove();
  return computed;
}

/**
 * Controls: `surface` (the background behind the controls) and `focusableDisabled`. The play function reaches the
 * disabled "Approve" button: with a reason it is a Tab stop, and its background, text and focus line compute to the
 * disabled tokens; Enter and Space call nothing (Actions stay empty). Natively disabled, Tab skips it and its colours are
 * the same. With forced colours the system colours replace the tokens (`GrayText`, a system fill, `Highlight`). Then
 * it checks the pending "Saving…" button (`aria-busy`, `aria-disabled`, the colours of its variant) and opens the menu
 * with the pointer, so the picture shows its disabled items too.
 */
export const Families: Story = {
  tags: ['visual', 'visual-forced-colors'],
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const approve = canvas.getByRole('button', { name: 'Approve' });
    // With forced colours (the visual-forced-colors picture) the system replaces the tokens: content `GrayText`, a
    // system fill, the focus line `Highlight`.
    const forced = window.matchMedia('(forced-colors: active)').matches;
    const content = forced ? 'GrayText' : 'var(--color-rop-disabled-content)';
    if (forced) await expect([colourValue('Canvas', 'backgroundColor'), colourValue('ButtonFace', 'backgroundColor')]).toContain(getComputedStyle(approve).backgroundColor);
    else await expect(getComputedStyle(approve).backgroundColor).toBe(colourValue('var(--color-rop-disabled-surface)', 'backgroundColor'));
    await expect(getComputedStyle(approve).color).toBe(colourValue(content, 'color'));
    await expect(getComputedStyle(approve).opacity).toBe('1');
    if (args.focusableDisabled) {
      await expect(approve).toHaveAttribute('aria-disabled', 'true');
      await expect(approve).toHaveAccessibleDescription(REASON);
      // Tab from the start of the page, through the available buttons, to "Approve".
      for (let i = 0; i < 12 && document.activeElement !== approve; i++) await userEvent.tab();
      await expect(approve).toHaveFocus();
      await expect(approve.matches(':focus-visible')).toBe(true);
      await expect(getComputedStyle(approve).outlineColor).toBe(colourValue(forced ? 'Highlight' : content, 'outlineColor'));
      await userEvent.keyboard('{Enter}');
      await userEvent.keyboard(' ');
      await expect(args.onClick).not.toHaveBeenCalled();
      approve.blur();
    } else {
      await expect(approve).toBeDisabled();
      // From "Clear lines", the last available button, Tab skips every disabled one: the pending "Saving…" stays a stop
      // (it is `aria-disabled`, never `disabled`), then "Archive link".
      canvas.getByRole('button', { name: 'Clear lines' }).focus();
      await userEvent.tab();
      await expect(canvas.getByRole('button', { name: 'Saving…' })).toHaveFocus();
      await userEvent.tab();
      await expect(canvas.getByRole('link', { name: 'Archive link' })).toHaveFocus();
      (document.activeElement as HTMLElement | null)?.blur();
    }
    // Pending (#844): `aria-busy` and `aria-disabled`, in the colours of its variant (the primary fill), never the grey.
    const saving = canvas.getByRole('button', { name: 'Saving…' });
    await expect(saving).toHaveAttribute('aria-busy', 'true');
    await expect(saving).toHaveAttribute('aria-disabled', 'true');
    if (!forced) {
      await expect(getComputedStyle(saving).backgroundColor).toBe(colourValue('var(--color-rop-primary)', 'backgroundColor'));
      await expect(getComputedStyle(saving).color).toBe(colourValue('var(--color-rop-primary-contrast)', 'color'));
    }
    // The open menu, for the picture: a disabled item and a disabled danger item.
    await userEvent.click(canvas.getByRole('button', { name: 'Record actions' }));
    const body = within(canvasElement.ownerDocument.body);
    await waitFor(() => expect(body.getByRole('menuitem', { name: 'Delete record' })).toBeVisible());
  },
};
