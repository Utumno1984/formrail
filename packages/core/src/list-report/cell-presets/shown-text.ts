/**
 * The text of a value from untyped data, as `statusCell` and `booleanCell` write it: `''` when there is nothing
 * to show (`NaN`, a text of spaces only, a value that `String()` cannot convert), so that the cell shows the dash.
 */
export function shownText(value: unknown): string {
  if (Number.isNaN(value)) return '';
  try {
    const text = String(value);
    return text.trim() ? text : '';
  } catch {
    return '';
  }
}
