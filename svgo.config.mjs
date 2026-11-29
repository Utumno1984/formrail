// Shared SVGO configuration (ticket #813). Used in CHECK mode only by scripts/svg-check.mjs (`npm run lint`), on
// every `.svg` file of the repository and on the inline `<svg>` of the components; also by the fix command it
// prints (`npx svgo --config svgo.config.mjs <file>`), so the fix and the check agree.
//
// It never removes or rewrites what the components rely on. Those attributes are recorded before `preset-default`
// runs and put back afterwards, with their original value and in their original position (the plugins still see
// them, so their analysis is unchanged: a `stroke` that is set keeps `stroke-width` and round-cap dots alive):
//   - viewBox, pathLength, role, focusable, every aria-* and data-* attribute (the data-* also carry the JSX
//     expressions set aside by the check), and every `id` (a sprite symbol, a gradient used as `url(#g)` from a
//     class, a `<title id>` named by an `aria-labelledby` outside the SVG: none of them is visible from inside);
//   - the inheritable presentation attributes (fill, stroke and stroke-*, opacity, color, ...), whatever their
//     value: inline, an SVG inherits them from the HTML around it, so `stroke-width="1"` or `fill="#000"` is not a
//     redundant default there, and an animation may target them.
// An element that the optimiser removes altogether is not put back, so the plugins that remove or move elements
// by what they reference are off:
//   cleanupIds          drops an id referenced only from outside the SVG (and minification would rename it);
//   removeHiddenElems   drops a `<symbol>` that no `<use>` of the same file references (a sprite);
//   removeUselessDefs   drops `<defs>` content it believes unused;
//   collapseGroups      merges a `<g>` into its child, moving its transform/class/id: a `<g>` can be the target of
//                       an animation (#817);
//   inlineStyles        moves `<style>` rules onto elements (and drops the class they matched);
//   moveGroupAttrsToElems, moveElemsAttrsToGroup, convertPathData.applyTransforms
//                       move a transform (or other attributes) between a `<g>` and its children, or bake it into
//                       the path data;
//   mergePaths          joins separate paths, which can be animated or targeted on their own;
//   sortAttrs           attribute order is not an optimisation, it would flag every icon.

const ALWAYS = new Set(['viewbox', 'pathlength', 'role', 'focusable', 'id']);
const PRESENTATION = new Set([
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit',
  'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity', 'opacity', 'color', 'clip-rule', 'paint-order', 'visibility',
  'vector-effect', 'shape-rendering', 'marker-start', 'marker-mid', 'marker-end',
]);

export function isProtected(name) {
  const lower = name.toLowerCase();
  return ALWAYS.has(lower) || PRESENTATION.has(lower) || lower.startsWith('aria-') || lower.startsWith('data-');
}

// Element -> its attributes as they were before `preset-default` (one optimisation pass at a time).
const recorded = new WeakMap();

export const protectAttributes = {
  name: 'formrailProtectAttributes',
  fn: () => ({
    element: {
      enter(node) {
        const order = Object.keys(node.attributes);
        const kept = Object.fromEntries(Object.entries(node.attributes).filter(([name]) => isProtected(name)));
        if (Object.keys(kept).length) recorded.set(node, { order, kept });
      },
    },
  }),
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
          cleanupIds: false,
          removeHiddenElems: false,
          removeUselessDefs: false,
          collapseGroups: false,
          inlineStyles: false,
          moveGroupAttrsToElems: false,
          moveElemsAttrsToGroup: false,
          // A transform stays an attribute of its element (also a target for an animation), never baked into `d`.
          convertPathData: { applyTransforms: false },
        },
      },
    },
    restoreAttributes,
  ],
};
