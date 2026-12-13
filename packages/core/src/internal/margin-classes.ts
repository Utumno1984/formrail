// A whole number as Tailwind writes it (no leading zero), and an arbitrary value: `[...]` or `(...)`.
const INT = '(?:0|[1-9]\\d*)';
const ARBITRARY = '(?:\\[.+\\]|\\(.+\\))';

// The utility families a control can send to its root instead of its inner element. Each matches the utility without
// its variants; a leading `!` (Tailwind 3 important) is allowed, a trailing one needs nothing.
const FAMILIES = {
  // A margin utility, or an arbitrary property that sets a margin.
  margin: /^!?(?:-?m(?:[xytrblse]|b[se])?-|\[margin(?:-(?!trim)[a-z-]+)?:)/,
  // The width of the control: `w-*`, `min-w-*`, `max-w-*`.
  width: /^!?(?:min-|max-)?w-/,
  // Its place in the parent: flex item, grid item, self alignment and order. Where a short name could be a class of the
  // app's own (`flex-center`, `flex-column`, `grow-animation`, `order-summary`, `col-main`), only the values Tailwind
  // v4 accepts count: a whole number (`flex-1`, `grow-0`, `order-2`, `col-3`; with a `-` for `order`, `col` and `row`),
  // a fraction for `flex` (`flex-1/2`), a keyword (`flex-auto`, `flex-initial`, `flex-none`, `order-first`,
  // `order-last`, `order-none`, `col-auto`, `row-auto`), an arbitrary value (`flex-[2_2_0%]`, `col-(--x)`), `grow`,
  // `shrink`, `flex-grow` and `flex-shrink` alone. So `flex-row`, `flex-col`, `flex-wrap`, which lay out the element's
  // own children, stay on the element. A value from the app's theme (`order-<name>` from `--order-<name>`) is not
  // read. `basis-*` (theme sizes such as `basis-xs`), `*-self-*`, the grid spans and lines keep any value. An
  // arbitrary property (`[width:4px]`, `[order:2]`) is not read: it stays on the inner element. Built inside a pure
  // function, so a bundle that never splits classes drops it, as it drops the literal patterns.
  placement: /* @__PURE__ */ (() =>
    new RegExp(
      `^!?(?:(?:flex-(?:${INT}(?:/${INT})?|auto|initial|none|${ARBITRARY}|(?:grow|shrink)(?:-(?:${INT}|${ARBITRARY}))?)` +
        `|(?:grow|shrink)(?:-(?:${INT}|${ARBITRARY}))?|-?order-(?:${INT}|${ARBITRARY})|order-(?:first|last|none)` +
        `|-?(?:col|row)-(?:${INT}|${ARBITRARY})|(?:col|row)-auto)!?$` +
        '|basis-|(?:place-|justify-)?self-|(?:col|row)-span-|-?(?:col|row)-(?:start|end)-)',
    ))(),
} as const;

/** A family of utilities that goes on a control's root: its margin, its width, its place in the parent. */
export type HostClassFamily = keyof typeof FAMILIES;

// Variants for a pseudo-element of the element: another box than the element itself.
const PSEUDO_ELEMENT =
  /^(?:before|after|placeholder|file|marker|selection|first-letter|first-line|backdrop|details-content|\*\*?)$/;

/**
 * Whether an arbitrary variant (`[...]`, brackets included) selects another box than the element with the class. The
 * selector is read at the top level of the brackets only: after the `&`, a combinator (`_`, the space Tailwind writes for
 * it, `>`, `+`, `~`) or a pseudo-element (`::`) moves to another box; inside parentheses or a nested bracket
 * (`:nth-child(2n+1)`, `:has(+p)`, `[data-my_x]`) none of them does, and before the `&` they name an ancestor. The `&`
 * counts wherever it is: after `:where(&)` or `:is(&)`, a combinator moves to another box too (`[:where(&)_p]`).
 */
function otherBoxSelector(variant: string): boolean {
  let depth = 0;
  let afterSelf = false;
  for (let i = 1; i < variant.length - 1; i += 1) {
    const char = variant[i]!;
    if ('[('.includes(char)) depth += 1;
    else if ('])'.includes(char)) depth -= 1;
    else if (char === '&') afterSelf = true;
    else if (depth === 0 && afterSelf && ('_>+~'.includes(char) || (char === ':' && variant[i + 1] === ':'))) return true;
  }
  return false;
}

/** The variants of a class (its parts before the last colon outside brackets), and the utility after them. */
function parse(name: string): { variants: string[]; utility: string } {
  const variants: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < name.length; i += 1) {
    const char = name[i]!;
    // Brackets and parentheses can hold colons of their own.
    if ('[('.includes(char)) depth += 1;
    else if ('])'.includes(char)) depth -= 1;
    else if (char === ':' && depth === 0) {
      variants.push(name.slice(start, i));
      start = i + 1;
    }
  }
  return { variants, utility: name.slice(start) };
}

/** Whether a variant styles another box than the element with the class: a pseudo-element, its children. */
const otherBox = (variant: string) =>
  PSEUDO_ELEMENT.test(variant) || (variant.startsWith('[') && variant.endsWith(']') && otherBoxSelector(variant));

/**
 * Splits a consumer's `className` in two: the classes of the given families (variants included) and all the others, both
 * in their order. For a control whose `className` goes on an inner element drawn together with other parts: a margin
 * there would move it away from them, a width or a place in the parent would size or place it without them, so those
 * classes go on the root instead. A variant that styles another box (`after:`, `*:`, `[&>span]:`) keeps its class on
 * the inner element. Told by name: a margin set by a class of the app's own is not found.
 */
export function splitHostClasses(
  className: string | undefined,
  families: readonly HostClassFamily[],
): { host: string; rest: string } {
  const host: string[] = [];
  const rest: string[] = [];
  for (const name of (className || '').split(/\s+/)) {
    const { variants, utility } = parse(name);
    const own = families.some((family) => FAMILIES[family].test(utility)) && !variants.some(otherBox);
    (own ? host : rest).push(name);
  }
  return { host: host.join(' '), rest: rest.join(' ') };
}
