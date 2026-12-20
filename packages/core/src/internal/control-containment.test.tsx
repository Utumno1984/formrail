import { render } from '@testing-library/react';
import { expandClasses } from '../../test/helpers/component-classes';
import { Button } from '../button/Button';
import { Combobox } from '../combobox/Combobox';
import { DatePicker } from '../date-picker/DatePicker';
import { Input } from '../input/Input';
import { MultiSelect } from '../multi-select/MultiSelect';
import { NumberInput } from '../number-input/NumberInput';
import { Select } from '../select/Select';
import { Textarea } from '../textarea/Textarea';

// `max-width: 100%` limits the box `box-sizing` names, the content box on a text `<input>`, a `<textarea>` or a
// `<div>`: in a narrow container their padding and border went past it (#909). Every text-like control and Button
// caps its width at the container's stretch size instead (the size that makes the margin box fill the container,
// whatever the box-sizing and the padding), under `@supports` of that same value, with `100%` as the fallback.
// jsdom has no layout, so the classes are asserted here; the geometry is `e2e/text-control-containment.spec.ts`.
const OPTIONS = [{ value: 'it', label: 'Italy' }];
const CAP = [
  'max-w-[var(--rop-fill-max-w,100%)]',
  'supports-[max-width:-webkit-fill-available]:[--rop-fill-max-w:-webkit-fill-available]',
  'supports-[max-width:-moz-available]:[--rop-fill-max-w:-moz-available]',
  'supports-[max-width:stretch]:[--rop-fill-max-w:stretch]',
];

/** The classes that set the width cap: `max-w-*` and the custom property that feeds it (not a `w-*` that reads it). A
 * component class (Button's `rop-btn`, styles/controls.css) counts as the utilities it applies. */
const capOf = (el: Element): string[] =>
  expandClasses(el.getAttribute('class') ?? '').filter((c) => c.startsWith('max-w-') || c.includes('[--rop-fill-max-w:'));

const cases: [string, (className?: string) => Element][] = [
  ['Input', (className) => render(<Input aria-label="x" className={className} />).getByRole('textbox')],
  ['Input sm', (className) => render(<Input aria-label="x" size="sm" className={className} />).getByRole('textbox')],
  ['Input type="search"', (className) => render(<Input aria-label="x" type="search" className={className} />).getByRole('searchbox')],
  ['Textarea', (className) => render(<Textarea aria-label="x" className={className} />).getByRole('textbox')],
  ['Combobox', (className) => render(<Combobox aria-label="x" options={OPTIONS} className={className} />).getByRole('combobox')],
  ['Select trigger', (className) => render(<Select aria-label="x" options={OPTIONS} className={className} />).getByRole('combobox')],
  [
    'MultiSelect box',
    (className) =>
      render(<MultiSelect aria-label="x" options={OPTIONS} className={className} />).container.querySelector('[data-rop-multi-select]')!,
  ],
  ['NumberInput', (className) => render(<NumberInput aria-label="x" className={className} />).getByRole('spinbutton')],
  ['DatePicker input', (className) => render(<DatePicker aria-label="x" className={className} />).getByRole('textbox')],
  ['Button sm', (className) => render(<Button size="sm" className={className}>Save</Button>).getByRole('button')],
  ['Button md', (className) => render(<Button className={className}>Save</Button>).getByRole('button')],
  ['Button lg', (className) => render(<Button size="lg" className={className}>Save</Button>).getByRole('button')],
  ['Button inline', (className) => render(<Button size="inline" className={className}>Save</Button>).getByRole('button')],
  [
    'Button asChild link',
    (className) =>
      render(
        <Button asChild className={className}>
          <a href="#x">Open</a>
        </Button>,
      ).getByRole('link'),
  ],
];

/** The controls whose width classes go on a root around the field (#1099), and how to reach it from the field. */
const ROOT_WIDTH: Record<string, (field: Element) => Element> = {
  Combobox: (field) => field.parentElement!,
  'MultiSelect box': (field) => field.parentElement!,
  'DatePicker input': (field) => field.parentElement!,
};

describe('text controls and Button cap their width at the container stretch size', () => {
  it.each(cases)('%s', (_name, build) => {
    expect(capOf(build())).toEqual(CAP);
  });

  // A single `max-w-*` class carries the cap: a consumer `max-w-*` replaces it in cn() instead of losing to a later
  // `@supports` rule, and only the inert custom property stays.
  it.each(cases.filter(([name]) => !(name in ROOT_WIDTH)))('%s: a consumer max-w-* replaces the cap', (_name, build) => {
    const el = build('max-w-40');
    expect(capOf(el).filter((c) => c.startsWith('max-w-'))).toEqual(['max-w-40']);
  });

  // #1099: on the controls drawn with a wrapper, a consumer width class is the whole control's, so it goes on the root
  // (the popover anchor, the row with the calendar button) and replaces the root's own `max-w-full` there; the field
  // keeps its cap, the root's stretch size, so it fills the root and the consumer's limit holds for what is seen.
  it.each(cases.filter(([name]) => name in ROOT_WIDTH))('%s: a consumer max-w-* replaces the cap of the root', (name, build) => {
    const el = build('max-w-40');
    const root = ROOT_WIDTH[name]!(el);
    expect([...root.classList].filter((c) => c.startsWith('max-w-'))).toEqual(['max-w-40']);
    expect(capOf(el)).toEqual(CAP);
  });
});
