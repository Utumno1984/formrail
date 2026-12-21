// @vitest-environment node
import { describe, expect, it } from 'vitest';
import controlsCss from '../styles/controls.css?raw';
import buttonSource from './Button.tsx?raw';
import checkboxSource from '../checkbox/Checkbox.tsx?raw';
import listStylesSource from '../list-report/list-report-table-styles.ts?raw';

// The component classes of Button and Checkbox (#1112, part 6b) hold, through `@apply`, exactly the state and variant
// utilities the two components listed before: a change of one of them is a change of the look, made here on purpose.
// The computed styles are compared by e2e/button-checkbox-style-parity.spec.ts.

const css = controlsCss.replace(/\/\*[\s\S]*?\*\//g, '');
const classes = new Map([...css.matchAll(/@utility ([\w-]+) \{\s*@apply ([^;]+);\s*\}/g)].map((m) => [m[1]!, m[2]!.trim().split(/\s+/)]));

const HOVER = 'not-disabled:not-aria-disabled:rop-hover';
const ACTIVE = 'not-disabled:not-aria-disabled:active';
const ON = 'not-forced-colors:not-disabled:not-aria-readonly';
const expected: Record<string, string> = {
  'rop-btn':
    'supports-[max-width:-webkit-fill-available]:[--rop-fill-max-w:-webkit-fill-available] supports-[max-width:-moz-available]:[--rop-fill-max-w:-moz-available] ' +
    'supports-[max-width:stretch]:[--rop-fill-max-w:stretch] disabled:cursor-not-allowed aria-disabled:cursor-not-allowed ' +
    'disabled:text-rop-disabled-content forced-colors:disabled:text-[GrayText]',
  'rop-btn-primary': `${HOVER}:bg-rop-primary-hover ${ACTIVE}:bg-rop-primary-active disabled:bg-rop-disabled-surface`,
  'rop-btn-secondary': `${HOVER}:bg-rop-surface-subtle ${ACTIVE}:bg-rop-surface-pressed`,
  'rop-btn-ghost': `${HOVER}:bg-rop-surface-subtle`,
  'rop-btn-danger': `${HOVER}:bg-rop-error-hover ${ACTIVE}:bg-rop-error-active disabled:bg-rop-disabled-surface`,
  // Part 6c: the focus line of the pressed plate is `!important` in forced colours, as in the focus classes, so that
  // `Highlight` wins over a consumer focus colour.
  'rop-btn-plate':
    'rop-pressed:bg-current rop-pressed:[-webkit-text-fill-color:var(--color-rop-surface)] rop-pressed:[&_svg]:text-rop-surface ' +
    'rop-pressed:focus-visible:[outline-color:var(--color-rop-surface)] ' +
    'supports-[forced-color-adjust:none]:forced-colors:rop-pressed:forced-color-adjust-none forced-colors:rop-pressed:bg-[ButtonText] forced-colors:rop-pressed:[-webkit-text-fill-color:ButtonFace] ' +
    'forced-colors:rop-pressed:[&_svg]:text-[ButtonFace] forced-colors:rop-pressed:focus-visible:[outline-color:Highlight]! ' +
    'motion-safe:[transition-property:background-color] motion-safe:duration-[var(--motion-rop-feedback-duration)] motion-safe:ease-[var(--motion-rop-feedback-easing)]',
  'rop-btn-ghost-inline-pressed': `${ACTIVE}:bg-rop-surface-pressed ${ACTIVE}:text-rop-primary-active`,
  'rop-btn-unavailable': 'aria-disabled:text-rop-disabled-content forced-colors:aria-disabled:text-[GrayText] forced-colors:aria-disabled:border-[GrayText]',
  'rop-btn-unavailable-fill': 'aria-disabled:bg-rop-disabled-surface',
  'rop-checkbox-row':
    'inline-flex max-w-full min-w-0 cursor-pointer items-start gap-1 font-rop-sans text-rop-body text-rop-text ' +
    'has-[:disabled]:cursor-not-allowed has-[:disabled]:text-rop-disabled-content forced-colors:has-[:disabled]:text-[GrayText] ' +
    'has-[[aria-readonly=true]]:cursor-not-allowed',
  'rop-checkbox-cell': 'w-6 py-0.5 text-center',
  'rop-checkbox':
    `${ON}:not-aria-invalid:checked:bg-rop-primary ${ON}:not-aria-invalid:indeterminate:bg-rop-primary ` +
    `${ON}:aria-invalid:checked:bg-rop-error ${ON}:aria-invalid:indeterminate:bg-rop-error ` +
    'not-forced-colors:disabled:border-rop-disabled-content not-forced-colors:disabled:bg-rop-disabled-surface ' +
    'aria-readonly:border-dashed not-forced-colors:aria-readonly:bg-rop-readonly-surface ' +
    'disabled:cursor-not-allowed aria-readonly:cursor-not-allowed ' +
    'not-checked:not-indeterminate:not-disabled:not-aria-readonly:group-rop-hover/row:bg-rop-surface-subtle ' +
    'not-checked:not-indeterminate:not-disabled:not-aria-readonly:group-active/row:bg-rop-surface-pressed ' +
    `${ON}:not-aria-invalid:checked:group-rop-hover/row:bg-rop-primary-hover ${ON}:not-aria-invalid:indeterminate:group-rop-hover/row:bg-rop-primary-hover ` +
    `${ON}:not-aria-invalid:checked:group-active/row:bg-rop-primary-active ${ON}:not-aria-invalid:indeterminate:group-active/row:bg-rop-primary-active ` +
    `${ON}:aria-invalid:checked:group-rop-hover/row:bg-rop-error-hover ${ON}:aria-invalid:indeterminate:group-rop-hover/row:bg-rop-error-hover ` +
    `${ON}:aria-invalid:checked:group-active/row:bg-rop-error-active ${ON}:aria-invalid:indeterminate:group-active/row:bg-rop-error-active ` +
    'motion-safe:[transition-property:background-color] motion-safe:duration-[var(--motion-rop-feedback-duration)] motion-safe:ease-[var(--motion-rop-feedback-easing)] ' +
    'forced-colors:not-disabled:checked:bg-[Highlight] forced-colors:not-disabled:indeterminate:bg-[Highlight] ' +
    'forced-colors:disabled:border-[GrayText]',
  'rop-checkbox-mark':
    'pointer-events-none absolute inset-0 m-auto hidden h-3 w-3 text-rop-primary-contrast ' +
    'not-forced-colors:peer-aria-readonly:text-rop-readonly-indicator not-forced-colors:peer-disabled:text-rop-disabled-content ' +
    'forced-colors:text-[HighlightText] forced-colors:peer-disabled:text-[GrayText]',
  'rop-checkbox-check': 'peer-[:checked:not(:indeterminate)]:block',
  'rop-checkbox-dash': 'peer-indeterminate:block',
  // The List Report cells (#1112, part 6c): the state utilities of a selectable row and a node cell (a sort button is in the head, not in a row,
  // and its tints keep their core-style-guard baseline in list-report-table-styles.ts).
  'rop-list-row-select':
    'rop-hover:bg-rop-surface-subtle active:bg-rop-surface-subtle ' +
    'data-selected:bg-rop-primary-subtle data-selected:rop-hover:bg-rop-primary-subtle-hover data-selected:active:bg-rop-primary-subtle-hover',
  'rop-list-node': 'has-[label>:only-child_input:focus-visible]:overflow-visible',
};

describe('the component classes of Button and Checkbox (styles/controls.css)', () => {
  it.each(Object.entries(expected))('%s applies the utilities the component listed', (name, utilities) => {
    expect(classes.get(name)).toEqual(utilities.split(' '));
  });

  it('every class of the stylesheet is pinned above, each one a single @apply', () => {
    expect([...classes.keys()].sort()).toEqual(Object.keys(expected).sort());
    expect([...css.matchAll(/@utility /g)]).toHaveLength(classes.size);
  });

  it('the components name every class, and only classes the stylesheet defines', () => {
    const used = new Set([
      ...[...buttonSource.matchAll(/(?<![\w-])(rop-btn[\w-]*)/g)].map((m) => m[1]!),
      ...[...checkboxSource.matchAll(/(?<![\w-])(rop-checkbox[\w-]*)/g)].map((m) => m[1]!),
      // Its code only: a comment that names a class is not a use of it.
      ...[...listStylesSource.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').matchAll(/(?<![\w-])(rop-list-(?!report)[\w-]*)/g)].map((m) => m[1]!),
    ]);
    expect([...used].sort()).toEqual(Object.keys(expected).sort());
  });
});
