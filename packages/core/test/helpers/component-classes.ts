import controlsCss from '../../src/styles/controls.css?raw';

// The component classes of Button and Checkbox (src/styles/controls.css, #1112 part 6b), each one the `@apply` list of
// the utilities the component listed before. A test that reads an element's classes expands them back, so it states the
// same utilities it stated before the move: the classes are pinned by src/button/component-classes.test.ts, the
// computed styles by e2e/button-checkbox-style-parity.spec.ts.

/** Every component class of controls.css -> the utilities its `@apply` lists, in order. */
export const COMPONENT_CLASSES: ReadonlyMap<string, readonly string[]> = new Map(
  [...controlsCss.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/@utility ([\w-]+) \{\s*@apply ([^;]+);\s*\}/g)].map(
    (m) => [m[1]!, m[2]!.trim().split(/\s+/)] as const,
  ),
);

/** The classes of a `className`, each component class replaced by the utilities it applies. */
export function expandClasses(className: string): string[] {
  return className
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((name) => COMPONENT_CLASSES.get(name) ?? [name]);
}
