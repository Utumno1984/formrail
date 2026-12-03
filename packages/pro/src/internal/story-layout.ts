import type { CSSProperties } from 'react';

/**
 * Story layout (#610): actions placed beside a `Field` in a row. Under its input a Field keeps one caption line plus
 * the 0.5rem gap of its message (its error slot), and then a bottom margin up to the distance to the next Field: the
 * two together are `--space-rop-field-gap` (#729). `alignItems: 'flex-end'` aligns the Field's margin box, so alone
 * it drops the actions below the input by that much. The actions sit on the bottom edge of the INPUT: the same
 * distance as a bottom padding. Stories only: a library component never needs it.
 */
export const BESIDE_INPUT: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
  paddingBottom: 'var(--space-rop-field-gap)',
};
