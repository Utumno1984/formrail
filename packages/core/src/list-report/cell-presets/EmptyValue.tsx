export interface EmptyValueProps {
  /**
   * Accessible name of the dash: what is missing (e.g. `'Not assigned'`).
   * @default 'Empty'
   */
  label?: string;
}

/**
 * The dash of an absent value, announced by its `label` and not as "dash". The cell presets render it for
 * `null` and `undefined` (`numberCell` for `NaN` and for a value without text, such as `''` or `[]`, too; `statusCell`
 * and `booleanCell` for a value they do not know that has nothing to show; the date presets for a date they cannot
 * read; `linkCell` for a text, and `tagsCell` for a list, with nothing to show); use it in a free `cell` of your own too.
 */
export function EmptyValue({ label = 'Empty' }: EmptyValueProps) {
  return (
    <span role="img" aria-label={label}>
      —
    </span>
  );
}
