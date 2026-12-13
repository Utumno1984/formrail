// @vitest-environment node
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// The same helper as the production-diagnostics gate of the repository (#687): esbuild, minified, NODE_ENV=production.
import { bundleWithEsbuild } from '../../../../scripts/production-diagnostics.mjs';

// #1099: the placement pattern is built at module level from strings. A bundler cannot prove a `new RegExp(...)` of a
// template literal free of side effects, so without its pure wrapper it would stay in every import that shares the
// helper's chunk (Accordion, AppShell: about 260 B gzip), even where no class is ever split. Needs `dist/` (`npm run
// build`), like the budget.
const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../../dist/index.js');
/** A consumer's production bundle of one named export of the built package. */
const bundleExport = (name: string) =>
  bundleWithEsbuild(`import { ${name} } from ${JSON.stringify(dist)};\nglobalThis.__export = ${name};`);
// Text only the placement pattern carries: it survives minification as the source of the template literal.
const PATTERN = '(?:col|row)-auto';

describe('placement pattern: only in the imports that split classes (#1099)', () => {
  it('absent from an import that never splits classes, present in one that does', async () => {
    if (!existsSync(dist)) throw new Error(`${dist} not found. Run \`npm run build\` first.`);
    expect(await bundleExport('Combobox')).toContain(PATTERN);
    expect(await bundleExport('Accordion')).not.toContain(PATTERN);
  }, 60_000);
});
