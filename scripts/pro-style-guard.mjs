// #486: static guard on the styles of packages/pro. The Pro patterns must look like the same family as the
// core: colours, radii and the focus ring come from the core tokens, never from a literal typed in a component.
//
// Since #989 this file is the Pro configuration of the shared engine (`scripts/style-guard/engine.mjs`, where the
// rules are described) plus its command-line entry point; the behaviour is the one of #486, unchanged.
//
// Runs as a vitest file (`scripts/pro-style-guard.test.mjs`), so `npm run check` and the CI `unit-test` job
// (`npm run test:unit` -> `test:scripts`) run it; no extra job. Also runnable alone: `node scripts/pro-style-guard.mjs`.
//
// Scope: `packages/pro/src/**/*.{css,ts,tsx}`, EXCEPT tests, stories, examples, test-kits, the story-only
// `showcase/` and `test/` folders (those are demos, not what the package ships). Comments are ignored.
//
// An exception lives in `scripts/pro-style-guard.allowlist.json`: one entry per exception, `{ file, rule, value, context, count?, reason }`
// (`context`: exact fragment of the source line, whitespace-normalised; `count` defaults to 1).
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGuard } from './style-guard/engine.mjs';

export { NAMED_COLOR_LIST, declaredTokens, stripComments } from './style-guard/engine.mjs';

// Resolved from this module, never from `process.cwd()`: the CLI works from any folder.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const PRO_STYLE_GUARD = createGuard({
  name: 'pro-style-guard',
  roots: ['packages/pro/src'],
  skipFile: /\.(test|stories|example|test-kit)\.[cm]?[jt]sx?$/,
  skipDirs: ['showcase', 'test', 'node_modules'],
  // Listed one by one, not `RULE_IDS`: a rule added to the engine later is not enabled for Pro by accident.
  rules: ['color-literal', 'radius-literal', 'outline-ring', 'outline-primary', 'outline-none', 'outline-color', 'named-color', 'spacing-literal', 'unknown-token'],
  allowlistPath: 'scripts/pro-style-guard.allowlist.json',
  tokensPath: 'packages/core/src/styles/tokens.css',
});

/** Violations of one source: `[{ file, line, rule, value, message }]` (before the allowlist). `tokens`: omit to skip `unknown-token`. */
export const checkSource = (file, source, tokens) => PRO_STYLE_GUARD.checkSource(file, source, tokens);

/** Apply the Pro allowlist entries: returns `{ violations, problems }` (problems: bad or stale allowlist entries). */
export const applyAllowlist = (violations, allowlist) => PRO_STYLE_GUARD.applyAllowlist(violations, allowlist);

/** The whole check on the repo; returns the messages (empty: all good). */
export const runGuard = (root = ROOT) => PRO_STYLE_GUARD.runGuard(root);

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) PRO_STYLE_GUARD.main(ROOT);
