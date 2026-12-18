/** An enabled option as the trigger's typeahead sees it: its value and the text it matches. */
export interface TypeaheadItem {
  readonly value: string;
  readonly textValue: string;
}

/**
 * The option a typeahead search on the closed trigger lands on, by the rule of Radix Select's own
 * typeahead (`findNextItem` in `@radix-ui/react-select` 2.x), so a search made before Radix has its
 * items gives the same pick it would give with them:
 * - `items` are the enabled options, in their order;
 * - a search of one character repeated (`"ss"`) is that character, so a held or repeated key cycles;
 * - the search starts after the current option and wraps; a one-character search skips the current
 *   option, a longer one may stay on it (and then picks nothing);
 * - the match is a case-insensitive prefix of `textValue`.
 * `undefined`: nothing to pick (no match, or the match is the current option).
 */
export function findTypeaheadMatch(
  items: readonly TypeaheadItem[],
  search: string,
  currentValue: string,
): TypeaheadItem | undefined {
  const repeated = search.length > 1 && Array.from(search).every((char) => char === search[0]);
  const normalized = repeated ? search[0]! : search;
  const current = items.find((item) => item.value === currentValue);
  const start = Math.max(current ? items.indexOf(current) : -1, 0);
  let candidates = items.map((_, index) => items[(start + index) % items.length]!);
  if (normalized.length === 1) candidates = candidates.filter((item) => item !== current);
  const next = candidates.find((item) => item.textValue.toLowerCase().startsWith(normalized.toLowerCase()));
  return next !== current ? next : undefined;
}
