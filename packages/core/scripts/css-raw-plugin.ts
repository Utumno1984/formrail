import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import type { Plugin } from 'esbuild';
import { parseTokenScale, stripComments } from '../src/utils/token-scale';

/** The importer that reads the token NAMES only: it gets them alone, so no value is published in every entry. */
const NAMES_ONLY_IMPORTER = /[/\\]utils[/\\]cn\.ts$/;

/**
 * A CSS text that `parseTokenScale` reads exactly like `css`, with the names and nothing else. Derived by that same
 * parser, so a new token enters with no further edit. Throws when a group has no name: the build must fail rather
 * than publish a `cn()` that does not know the tokens.
 */
export function tokenNamesCss(css: string): string {
  return Object.entries(parseTokenScale(css))
    .map(([group, names]) => {
      if (names.length === 0) throw new Error(`css-raw: no ${group} token name found`);
      return names.map((name) => `--${group}-${name}:`).join('');
    })
    .join('');
}

/**
 * `import css from './x.css?raw'` -> the CSS text as a string (comments stripped), the same behaviour Vite/Vitest
 * provide natively, so tokens.css stays the single source for cn(). In the build, `cn()` receives the token names
 * only (`tokenNamesCss`), which it parses to the same scale.
 */
export const cssRaw: Plugin = {
  name: 'css-raw',
  setup(build) {
    build.onResolve({ filter: /\.css\?raw$/ }, (args) => ({
      // Keep the `?raw` suffix on the virtual path so esbuild does not pick the css loader.
      // Package-relative, so no machine-specific path ends up in dist/ or in the sourcemaps.
      path: relative(process.cwd(), resolve(args.resolveDir, args.path)),
      namespace: NAMES_ONLY_IMPORTER.test(args.importer) ? 'css-token-names' : 'css-raw',
    }));
    build.onLoad({ filter: /.*/, namespace: 'css-raw' }, (args) => load(args.path, stripComments));
    build.onLoad({ filter: /.*/, namespace: 'css-token-names' }, (args) => load(args.path, tokenNamesCss));
  },
};

function load(path: string, transform: (css: string) => string) {
  const file = resolve(path.replace(/\?raw$/, ''));
  const contents = `export default ${JSON.stringify(transform(readFileSync(file, 'utf8')))};`;
  return { contents, loader: 'js' as const, resolveDir: dirname(file) };
}
