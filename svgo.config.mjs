// Shared SVGO configuration (ticket #813). Used in CHECK mode only by scripts/svg-check.mjs (`npm run lint`), on
// every `.svg` file of the repository and on the inline `<svg>` of the components; also by the fix command it
// prints (`npx svgo --config svgo.config.mjs <file>`), so the fix and the check agree.
//
// It never removes or rewrites what the components rely on. Those attributes are recorded before `preset-default`
// runs and put back afterwards, with their original value and in their original position (the plugins still see
// them, so their analysis is unchanged: a `stroke` that is set keeps `stroke-width` and round-cap dots alive):
//   viewBox, pathLength, role, focusable, every aria-* and data-* attribute (the data-* also carry the JSX
//   expressions set aside by the check), `fill`/`stroke` equal to `none` or `currentColor` (inline, an SVG
//   inherits paint from the HTML around it, so a "default" value is not redundant there), and an `id` referenced
//   by an aria-* attribute of the same SVG. An element that the optimiser removes altogether is not put back.
// Off in `preset-default`: `sortAttrs` (attribute order is not an optimisation, it would flag every icon),
// `mergePaths` (separate paths can be animated or targeted on their own), id minification (an id can be
// referenced from outside the SVG).

const ALWAYS = new Set(['viewbox', 'pathlength', 'role', 'focusable']);
const PAINT = new Set(['fill', 'stroke']);
const PAINT_VALUES = new Set(['none', 'currentcolor']);
const ID_REFERENCES = /^aria-(labelledby|describedby|details|controls|owns|activedescendant|flowto|errormessage)$/i;

function referencedIds(node, ids = new Set()) {
  for (const [name, value] of Object.entries(node.attributes ?? {})) {
    if (ID_REFERENCES.test(name)) for (const id of String(value).split(/\s+/)) if (id) ids.add(id);
  }
  for (const child of node.children ?? []) referencedIds(child, ids);
  return ids;
}

export function isProtected(name, value, ids = new Set()) {
  const lower = name.toLowerCase();
  return (
    ALWAYS.has(lower) ||
    lower.startsWith('aria-') ||
    lower.startsWith('data-') ||
    (PAINT.has(lower) && PAINT_VALUES.has(String(value).toLowerCase())) ||
    (lower === 'id' && ids.has(value))
  );
}

// Element -> its attributes as they were before `preset-default` (one optimisation pass at a time).
const recorded = new WeakMap();

export const protectAttributes = {
  name: 'formrailProtectAttributes',
  fn: (root) => {
    const ids = referencedIds(root);
    return {
      element: {
        enter(node) {
          const order = Object.keys(node.attributes);
          const kept = Object.fromEntries(Object.entries(node.attributes).filter(([name, value]) => isProtected(name, value, ids)));
          if (Object.keys(kept).length) recorded.set(node, { order, kept });
        },
      },
    };
  },
};

export const restoreAttributes = {
  name: 'formrailRestoreAttributes',
  fn: () => ({
    element: {
      enter(node) {
        const record = recorded.get(node);
        if (!record) return;
        recorded.delete(node);
        const current = { ...node.attributes };
        for (const name of Object.keys(node.attributes)) delete node.attributes[name];
        for (const name of record.order) {
          if (name in record.kept) node.attributes[name] = record.kept[name];
          else if (name in current) node.attributes[name] = current[name];
        }
        for (const [name, value] of Object.entries(current)) if (!(name in node.attributes)) node.attributes[name] = value;
      },
    },
  }),
};

export default {
  multipass: true,
  // Path data, transforms and numeric values keep at most this many decimals.
  floatPrecision: 3,
  js2svg: { pretty: false, eol: 'lf', finalNewline: true },
  plugins: [
    protectAttributes,
    {
      name: 'preset-default',
      params: {
        overrides: {
          sortAttrs: false,
          mergePaths: false,
          cleanupIds: { minify: false },
        },
      },
    },
    restoreAttributes,
  ],
};
