// A margin utility, or an arbitrary property that sets a margin, without its variants.
const MARGIN = /^!?(?:-?m(?:[xytrblse]|b[se])?-|\[margin(?:-(?!trim)[a-z-]+)?:)/;
// Variants that style another box than the element with the class: its pseudo-elements, its children.
const OTHER_BOX = /(?:^|:)(?:(?:before|after|\*\*?):|\[&[^\]]*?(?:[_>+~]|::))/;

/**
 * Splits a consumer's `className` in two: its margin classes (variants included) and all the others. For a control whose
 * `className` goes on an inner element: a margin there would move it away from the parts drawn next to it, so the margin
 * classes go on the root instead. Told by name: a margin set by a class of the app's own is not found.
 */
export function splitMarginClasses(className: string | undefined): { margin: string; rest: string } {
  const margin: string[] = [];
  const rest: string[] = [];
  for (const name of (className || '').split(/\s+/)) {
    // The utility starts after the last colon outside brackets (those can hold colons of their own).
    let depth = 0;
    let start = 0;
    for (let i = 0; i < name.length; i += 1) {
      const char = name[i]!;
      if ('[('.includes(char)) depth += 1;
      else if ('])'.includes(char)) depth -= 1;
      else if (char === ':' && depth === 0) start = i + 1;
    }
    (MARGIN.test(name.slice(start)) && !OTHER_BOX.test(name.slice(0, start)) ? margin : rest).push(name);
  }
  return { margin: margin.join(' '), rest: rest.join(' ') };
}
