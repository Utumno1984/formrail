// Story-only (not exported by the package): the Controls and the play check shared by the FocusState stories of the
// text fields (Input, Textarea, DatePicker, #1032; NumberInput, #1047), of the selection fields (Select, Combobox,
// MultiSelect, #1034) and of the choice controls (Checkbox, RadioGroup, #1035; Switch, #1091).
import type { InputType } from 'storybook/internal/csf';
import { expect, userEvent } from 'storybook/test';
import { storyControl } from './story-docs';

export interface FieldFocusArgs {
  invalid: boolean;
  size: 'sm' | 'md';
  label: string;
}

export const FIELD_FOCUS_ARGS: FieldFocusArgs = { invalid: false, size: 'md', label: 'Name' };

export const FIELD_FOCUS_ARG_TYPES = {
  invalid: storyControl({
    control: 'boolean',
    description: 'The surrounding `Field` gets an `error`: the control is `aria-invalid` and its focus line takes the error colour.',
  }),
  size: { control: 'select', options: ['sm', 'md'] },
  label: storyControl({ control: 'text', description: '`label` of the surrounding `Field`.' }),
} satisfies Record<string, InputType>;

/** A colour token as the browser computes a colour (`rgb(...)`), to compare it with the computed colour of the focus line. */
function tokenColour(name: string): string {
  const probe = document.createElement('span');
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return value;
}

/**
 * Tabs to the next control and checks that it is `control`, matches `:focus-visible` and draws the line of a
 * field: 2px solid on its border (offset -2px), in the focus colour, or in the error colour when `invalid`. Where a
 * box around the control draws the line (the MultiSelect), pass it as `owner`: the control itself then draws none.
 */
export async function tabToFocusLine(control: HTMLElement, invalid: boolean, owner: HTMLElement = control): Promise<void> {
  await userEvent.tab();
  await expect(control).toHaveFocus();
  await expectFocusLine(control, invalid, owner);
}

/** The line of a field that has the keyboard focus, as described in `tabToFocusLine`. */
export async function expectFocusLine(control: HTMLElement, invalid: boolean, owner: HTMLElement = control): Promise<void> {
  await expect(control.matches(':focus-visible')).toBe(true);
  if (owner !== control) await expect(getComputedStyle(control).outlineStyle).toBe('none');
  const style = getComputedStyle(owner);
  await expect([style.outlineStyle, style.outlineWidth, style.outlineOffset]).toEqual(['solid', '2px', '-2px']);
  await expect(style.outlineColor).toBe(tokenColour(invalid ? '--color-rop-error' : '--color-rop-focus'));
}

export const CHOICE_FOCUS_ARGS = { label: 'Include archived records', checked: false, invalid: false };

export const CHOICE_FOCUS_ARG_TYPES = {
  label: storyControl({ control: 'text', description: 'The inline label; empty: an unlabelled control, with its line 2px outside the box.' }),
  checked: storyControl({ control: 'boolean', description: 'Initial state (of the first item, in a group).' }),
  invalid: storyControl({ control: 'boolean', description: 'The surrounding `Field` gets an `error`: the box turns red, the line keeps the focus colour.' }),
} satisfies Record<string, InputType>;

/**
 * Tabs to a choice control and checks its line, in the focus colour: around box and text, on the `label` element (or
 * on its `pseudo`-element, 2px outside that: the Switch) and not on the box, or, without an inline label, 2px outside the box.
 */
export async function tabToChoiceFocus(control: HTMLElement, label: string, pseudo?: '::after'): Promise<void> {
  const row = control.closest('label')!;
  if (label && !pseudo) return tabToFocusLine(control, false, row);
  await userEvent.tab();
  await expect(control).toHaveFocus();
  const { outlineStyle, outlineOffset, outlineColor } = label ? getComputedStyle(row, pseudo) : getComputedStyle(control);
  await expect([outlineStyle, outlineOffset, outlineColor]).toEqual(['solid', '2px', tokenColour('--color-rop-focus')]);
  for (const none of label ? [row, control] : [row]) await expect(getComputedStyle(none).outlineStyle).toBe('none');
}
