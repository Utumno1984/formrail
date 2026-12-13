import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guard (#1085): `NumberInput` and `DatePicker` keep a committed text that was not accepted by the same rules, and say
// so in the same words. Reads the sources (no build needed): the JSDoc is what reaches the published types.

/** The text of every JSDoc block of `source` (`/** … *\/`), line prefixes removed, white space collapsed: one line each. */
export function jsdocText(source: string): string {
  const blocks = source.match(/\/\*\*(?!\/)[\s\S]*?\*\//g) ?? [];
  return blocks
    .map((block) =>
      block
        .slice(3, -2)
        .split('\n')
        .map((line) => line.replace(/^\s*\*(?: |$)/, ''))
        .join(' '),
    )
    .map((text) => text.replace(/\s+/g, ' ').trim())
    .join('\n');
}

const source = (file: string) => readFileSync(join(import.meta.dirname, '..', file), 'utf8');
const DOCS = {
  NumberInput: jsdocText(source('number-input/NumberInput.tsx')),
  DatePicker: jsdocText(source('date-picker/DatePicker.tsx')),
};

/** Decisions 1–3 of #1085 and the consumer's message, word for word on both controls. */
const SHARED = [
  'A committed text that was not accepted (the same rules on `NumberInput` and `DatePicker`):',
  'It stays on screen until the value changes to something other than the empty value it gave.',
  'A render that still carries the value from before the commit keeps it: a parent may apply `onValueChange` in `startTransition`, or not apply it at all.',
  'A value from outside replaces it and calls nothing.',
  'A parent that keeps its value and refuses the empty one leaves the text on screen, as `onInvalidInput` reported it.',
  'A valid text is never kept: until the parent applies its value, the field shows the value it has (for one render under `startTransition`), and a parent that refuses it brings its own value back.',
  // A commit compares with the value shown, not with the last value emitted alone: a value the parent refused is reported again.
  'A commit is compared with the value shown: the same text committed again calls `onValueChange` again (a parent that refused it may accept it now), and a commit of the value shown calls it only when the field emitted another value since then.',
  "When the field becomes blocked (a Field `forced`, `locked` or `disabled`, or the control's own `readOnly` or `disabled`), the text that was not accepted and any text being typed are dropped in the same render, and the field shows its value.",
  'Nothing is called, and the dropped text does not come back when the field is editable again.',
  'When `min` or `max` change, nothing is committed and the text stays as it is.',
  'The next focus loss or Enter checks it again against the new limits: if it is accepted, `onValueChange` is called with its value; if it is still refused, nothing is reported again.',
  "No callback tells that a kept text was dropped (a value from outside, a block, a reset): a message set from `onInvalidInput` is cleared by the consumer where it sets the value or blocks the field (see the example of `onInvalidInput`).",
  // onInvalidInput: the consumer's message (#1080, #1089) and the example that clears it.
  'emptying a text that was not accepted calls nothing',
  'clear it in `onBlur`, and in `onKeyDown` on Enter, when `event.currentTarget.value` is blank.',
  'Blocking the field, or setting its value from outside. The text goes and nothing is called: clear the message there too.',
  'const lock = () => { setLocked(true); setError(undefined); };',
  'if (!event.currentTarget.value.trim()) setError(undefined);',
];

/** #1094: what a native form receives from both controls, and when it is blocked, in the same words. */
const NATIVE_FORM = [
  "With a `name` (own or the Field's), a hidden native input carries",
  'the visible input has no `name`.',
  'A native form reset restores `defaultValue` without calling `onValueChange`',
  'With a `name`, a committed text that was not accepted blocks the submit of a native form, which would otherwise send an empty value in silence: the browser moves the focus to the field and shows `labels.unparsable`',
  'until the user types an acceptable text.',
  'Not when the field is `disabled` or read-only, nor in a form with `noValidate` (the way out of one that shows its own errors).',
  'a field out of sight blocks too, with nothing shown: in a hidden panel that stays mounted or a closed `<details>`, show it before the submit, or use `noValidate`.',
  'A message set with `setCustomValidity` through the `ref` is kept, unless the field becomes disabled or read-only in the same step.',
  'Typed text not committed yet does not block: a submit from code while the user types sends the last committed value.',
];

/** What only one of the two says, because only it has the behaviour. */
const OWN = {
  NumberInput: [
    // #1093: the re-check is not only for a field with a `name`.
    'Focus loss and Enter check a text that was not accepted again, on every field, with a `name` or without: if `min`, `max` or `locale` changed so that it is acceptable, it is committed (see below).',
    // The message of a native form for a text the new limits accept, as the test of #1084 measures it.
    'After a change of `min`, `max` or `locale` that makes the text acceptable, a submit is blocked with `labels.unparsable` until the text is committed again.',
    'a draft pending when the Field becomes blocked is dropped at once',
  ],
  DatePicker: [
    // #1094: the message of a kept text the new limits accept, as `DatePicker.native-form.test.tsx` measures it.
    'After a change of `min`, `max` or `isDateDisabled` that makes the text acceptable, a submit is blocked with `labels.outOfRange` and the limits of now (`labels.disabledDate` when the field has no limit), never with a message saying the text is not a date, until the text is committed again.',
    'The reset applies on the next task, as the browser resets the controls after the `reset` event: a submit in the same task as `form.reset()` still finds the field as it was.',
    '`""` when empty) for `FormData`, the same in every locale',
    'Focus loss and Enter check a text that was not accepted again: if `min`, `max` or `isDateDisabled` changed so that it is acceptable, it is committed (see below).',
    'An accepted date clears it from `onValueChange`, but emptying a text that was not accepted calls nothing (the value already is `null`)',
  ],
};

describe('commit contract docs (#1085)', () => {
  it.each(Object.keys(DOCS) as (keyof typeof DOCS)[])('NumberInput and DatePicker state the same kept-text rules: %s', (control) => {
    for (const sentence of SHARED) expect(DOCS[control], sentence).toContain(sentence);
    for (const sentence of NATIVE_FORM) expect(DOCS[control], sentence).toContain(sentence);
    for (const sentence of OWN[control]) expect(DOCS[control], sentence).toContain(sentence);
  });

  it('the old wording that decision 2 replaces is gone', () => {
    expect(DOCS.NumberInput).not.toContain('dropped on focus loss');
  });

  describe('jsdocText', () => {
    const SENTENCE = 'A value from outside replaces it and calls nothing.';
    it.each<[string, string, boolean]>([
      ['one line of a JSDoc', `/** ${SENTENCE} */`, true],
      ['split over the lines of a JSDoc', '/**\n * A value from outside\n *   replaces it and calls nothing.\n */', true],
      ['in an indented member JSDoc', '  /**\n   * A value from outside replaces it\n   * and calls nothing.\n   */\n  value?: number;', true],
      ['in a line comment', `// ${SENTENCE}`, false],
      ['in a block comment that is not a JSDoc', `/* ${SENTENCE} */`, false],
      ['in a string', `const s = '${SENTENCE}';`, false],
      ['across two JSDoc blocks', '/** A value from outside */\nconst a = 1;\n/** replaces it and calls nothing. */', false],
    ])('%s: found = %s', (_name, text, found) => {
      expect(jsdocText(text).includes(SENTENCE)).toBe(found);
    });
  });
});
