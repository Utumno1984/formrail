import type { CSSProperties } from 'react';

/**
 * Story layout (#610): actions placed beside a `Field` in a row. Under its input a Field keeps its reserved error line
 * (`--space-rop-field-message-offset` and one caption line), and then a bottom margin, `--space-rop-field-gap` (#729). `alignItems: 'flex-end'` aligns the Field's margin box, so alone
 * it drops the actions below the input by that much. The actions sit on the bottom edge of the INPUT: the same
 * distance as a bottom padding. Stories only: a library component never needs it.
 */
export const BESIDE_INPUT: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
  paddingBottom: 'calc(var(--space-rop-field-message-offset) + var(--text-rop-caption--line-height) + var(--space-rop-field-gap))',
};
