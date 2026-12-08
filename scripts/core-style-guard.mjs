// #990: static style guard of packages/core, a configuration of the shared engine (`scripts/style-guard/engine.mjs`,
// where the rules are described), with a shrinking per-file baseline: the core does not start at zero hand-written
// values, so `scripts/core-style-guard.baseline.json` (`{ "<file>": { "<rule>": <count> } }`) holds today's counts and
// every count can only go down. A new hand-written value fails at once; the ticket that removes one lowers its count.
//
// Runs as a vitest file (`scripts/core-style-guard.test.mjs`), so `npm run check` and the CI `unit-test` job run it.
//   node scripts/core-style-guard.mjs           the check: `core-style-guard: ok`, or the problems and exit code 1
//   node scripts/core-style-guard.mjs --lower   every count lowered to the current one, zero entries removed; refuses
//                                               (writes nothing, exit 1) when a count would rise or an entry is new
//   node scripts/core-style-guard.mjs --init    writes the baseline once; refuses when the file already exists
// A renamed file: its entry is stale and the new path unknown; move the entry by hand in the same PR.
//
// Scope: `packages/core/src/**/*.{css,ts,tsx}`, EXCEPT tests, stories (and their data), examples, test kits and the
// `showcase/`, `demo-data/` and `test/` folders. Comments are ignored. Permanent exceptions go in the allowlist
// (`scripts/core-style-guard.allowlist.json`, the engine's format); the baseline is a temporary debt.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { countViolations, createGuard, lowerBaseline } from './style-guard/engine.mjs';

// Resolved from this module, never from `process.cwd()`: the CLI works from any folder.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const CORE_STYLE_GUARD = createGuard({
  name: 'core-style-guard',
  roots: ['packages/core/src'],
  skipFile: /\.(test|stories|stories-data|example|test-kit)\.[cm]?[jt]sx?$/,
  skipDirs: ['showcase', 'demo-data', 'test', 'node_modules'],
  rules: ['color-literal', 'named-color', 'radius-literal', 'unknown-token', 'color-alpha-modifier', 'palette-scale', 'system-color'],
  allowlistPath: 'scripts/core-style-guard.allowlist.json',
  tokensPath: 'packages/core/src/styles/tokens.css',
  baselinePath: 'scripts/core-style-guard.baseline.json',
});

const NAME = CORE_STYLE_GUARD.config.name;
const USAGE = `usage: node scripts/core-style-guard.mjs [--lower | --init]`;
function write(root, baseline) {
  const abs = join(root, CORE_STYLE_GUARD.config.baselinePath);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, `${JSON.stringify(baseline, null, 2)}\n`);
}

/** The command line, without side effects other than the baseline file: `{ code, out, err }` (the lines to print). */
export function cli(argv, root = ROOT) {
  const path = CORE_STYLE_GUARD.config.baselinePath;
  if (argv.length > 1 || (argv.length === 1 && !['--lower', '--init'].includes(argv[0]))) return { code: 2, out: [], err: [USAGE] };
  try {
    if (argv[0] === '--init') {
      if (existsSync(join(root, path))) return { code: 1, out: [], err: [`${NAME}: ${path} already exists: --init runs once, use --lower`] };
      write(root, countViolations(CORE_STYLE_GUARD.scan(root).violations));
      return { code: 0, out: [`${NAME}: ${path} created`], err: [] };
    }
    if (argv[0] === '--lower') {
      const { refused, baseline } = lowerBaseline(CORE_STYLE_GUARD.readBaseline(root), countViolations(CORE_STYLE_GUARD.scan(root).violations));
      if (refused.length) return { code: 1, out: [], err: [`${NAME}: --lower never raises a count; nothing written:`, ...refused] };
      write(root, baseline);
      return { code: 0, out: [`${NAME}: ${path} lowered`], err: [] };
    }
    const messages = CORE_STYLE_GUARD.runGuard(root);
    if (messages.length) return { code: 1, out: [], err: [`${NAME}: ${messages.length} problem(s)`, ...messages] };
    return { code: 0, out: [`${NAME}: ok`], err: [] };
  } catch (error) {
    return { code: 1, out: [], err: [`${NAME}: ${error.message}`] };
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { code, out, err } = cli(process.argv.slice(2));
  if (out.length) console.log(out.join('\n'));
  if (err.length) console.error(err.join('\n'));
  process.exitCode = code;
}
