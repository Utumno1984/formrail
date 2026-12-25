export interface EmptyValueProps {
  /**
   * Accessible name of the dash: what is missing (e.g. `'Not assigned'`).
   * @default 'Empty'
   */
  label?: string;
}

/**
 * The dash of an absent value, announced by its `label` and not as "dash". The cell presets render it for
 * `null` and `undefined` (`numberCell` for `NaN` too); use it in a free `cell` of your own too.
 */
export function EmptyValue({ label = 'Empty' }: EmptyValueProps) {
  return (
    <span role="img" aria-label={label}>
      —
    </span>
  );
}
