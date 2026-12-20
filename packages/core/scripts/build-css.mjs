// Builds styles.css (compiled Tailwind v4, no preflight) and theme.css into `dist/` or into the directory given as
// first argument (used by the determinism test). theme.css is the token source as is, followed by the component classes
// the sources name (#1112, parts 6 and 6b): the focus line of the table cells (focus-ring-cells.css) and the states of
// Button and Checkbox (controls.css). A Tailwind v4 consumer generates a class the sources name only from a definition
// it reads, so each of them is shipped there.
// Deterministic: same inputs -> same bytes.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = process.argv[2] ? resolve(process.argv[2]) : join(pkgDir, 'dist');
mkdirSync(outDir, { recursive: true });

const local = join(pkgDir, 'node_modules/.bin/tailwindcss');
const hoisted = resolve(pkgDir, '../../node_modules/.bin/tailwindcss');
const bin = existsSync(local) ? local : hoisted;

execFileSync(bin, ['-i', join(pkgDir, 'src/styles/index.css'), '-o', join(outDir, 'styles.css')], {
  cwd: pkgDir,
  stdio: 'inherit',
});
// The parts and the separator live in theme-parts.json: scripts/css-baseline.mjs reads the same file to tell theme.css
// (a concatenation of sources, linted as sources) from compiled CSS, so the two cannot drift apart.
const theme = JSON.parse(readFileSync(join(pkgDir, 'scripts/theme-parts.json'), 'utf8'));
const source = (name) => readFileSync(join(pkgDir, theme.dir, name), 'utf8');
writeFileSync(join(outDir, 'theme.css'), theme.parts.map(source).join(theme.separator));
