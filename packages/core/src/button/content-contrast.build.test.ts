// @vitest-environment node
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// The same helpers as the production-diagnostics gate of the repository (#687).
import { bundleWithEsbuild, namespaceEntry } from '../../../../scripts/production-diagnostics.mjs';

// #1039: the contrast warning is a development aid. A consumer's production build (esbuild, NODE_ENV=production, minified)
// of the built package contains neither its message nor its colour maths. Needs `dist/` (`npm run build`), like the gate.
const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../../dist/index.js');
const MESSAGE = 'draws its focus line and its pressed plate';
// The warnings about `pressed` (#1116): one text of each message.
const TOGGLE_MESSAGES = ['a filled button is the action of its block', 'for it to take the place of', 'The state is already announced', '`pressed` is ignored'];
// Names that only the contrast helper has: they survive minification as strings only, so they are looked for as the text
// that the helper carries (the source of a regular expression and a constant of the luminance formula), plus the number
// pattern its module declares at the top level: a module-level value a bundler cannot prove pure (a `String.raw` tag)
// would survive in every import of the package, production included.
const HELPER = ['color\\(\\s*srgb', '.03928', '(?:e[+-]?'];

describe('content contrast and toggle warnings: absent from the production build (#1039, #1116)', () => {
  it('absent from the production build, present in the development one', async () => {
    if (!existsSync(dist)) throw new Error(`${dist} not found. Run \`npm run build\` first.`);
    const production = await bundleWithEsbuild(namespaceEntry(dist), { nodeEnv: 'production' });
    const development = await bundleWithEsbuild(namespaceEntry(dist), { nodeEnv: 'development' });
    expect(development).toContain(MESSAGE);
    expect(production).not.toContain(MESSAGE);
    for (const needle of [...HELPER, ...TOGGLE_MESSAGES]) {
      expect(development, needle).toContain(needle);
      expect(production, needle).not.toContain(needle);
    }
  }, 60_000);
});
