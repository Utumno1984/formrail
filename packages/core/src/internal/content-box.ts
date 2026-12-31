/**
 * For a box whose declared size leaves its padding and border out (a smallest height plus padding, a width plus a border).
 * It is the browser's default, but an application's `*, *::before, *::after { box-sizing: border-box }` would take the
 * padding inside the size and shrink the box (#1218). That rule is in no cascade layer, so it wins over every class of the
 * library: the declaration is inline, which wins over it with nothing marked as important. The consumer's `style` comes after it.
 */
export const contentBox = { boxSizing: 'content-box' } as const;
