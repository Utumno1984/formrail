import { render } from '@testing-library/react';
import { Button } from '../button/Button';
import { Combobox } from '../combobox/Combobox';
import { DatePicker } from '../date-picker/DatePicker';
import { Input } from '../input/Input';
import { MultiSelect } from '../multi-select/MultiSelect';
import { NumberInput } from '../number-input/NumberInput';
import { Select } from '../select/Select';
import { Textarea } from '../textarea/Textarea';

// `max-width: 100%` limits only the content box, and the library has no box-sizing reset: a control that carries
// padding and a border must cap its width at the container MINUS both, or its border box passes a narrow container
// (#909). jsdom has no layout, so the class is asserted here; the geometry is `e2e/text-control-containment.spec.ts`.
const OPTIONS = [{ value: 'it', label: 'Italy' }];
const TEXT = 'max-w-[calc(100%-1.5rem-2px)]';

const capOf = (el: Element): string[] => [...el.classList].filter((c) => c.startsWith('max-w-'));

describe('text controls cap their width at the container minus padding and border', () => {
  const cases: [string, () => Element, string][] = [
    ['Input', () => render(<Input aria-label="x" />).getByRole('textbox'), TEXT],
    ['Input sm', () => render(<Input aria-label="x" size="sm" />).getByRole('textbox'), TEXT],
    ['Textarea', () => render(<Textarea aria-label="x" />).getByRole('textbox'), TEXT],
    ['Combobox', () => render(<Combobox aria-label="x" options={OPTIONS} />).getByRole('combobox'), TEXT],
    ['Select trigger', () => render(<Select aria-label="x" options={OPTIONS} />).getByRole('combobox'), TEXT],
    [
      'MultiSelect box',
      () => render(<MultiSelect aria-label="x" options={OPTIONS} />).container.querySelector('[data-rop-multi-select]')!,
      TEXT,
    ],
    ['NumberInput', () => render(<NumberInput aria-label="x" />).getByRole('spinbutton'), 'max-w-[calc(100%-4.5rem-2px)]'],
    ['DatePicker input', () => render(<DatePicker aria-label="x" />).getByRole('textbox'), TEXT],
    ['Button md', () => render(<Button>Save</Button>).getByRole('button'), 'max-w-[calc(100%-1.75rem-2px)]'],
    ['Button sm', () => render(<Button size="sm">Save</Button>).getByRole('button'), 'max-w-[calc(100%-1.25rem-2px)]'],
    ['Button lg', () => render(<Button size="lg">Save</Button>).getByRole('button'), 'max-w-[calc(100%-2rem-2px)]'],
  ];

  it.each(cases)('%s', (_name, build, expected) => {
    expect(capOf(build())).toEqual([expected]);
  });
});
