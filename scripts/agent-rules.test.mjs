// The agent definitions in .claude/agents/ encode workflow rules (worktrees, scope, CI watching, turns, the
// heavy-step queue). This test greps each file for each rule so that a rule cannot silently disappear.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

const root = join(import.meta.dirname, '..');
const agentsDir = join(root, '.claude', 'agents');

/** The file with every run of whitespace collapsed, so a rule may wrap across lines. */
const read = (file) => readFileSync(file, 'utf8').replace(/\s+/g, ' ');
const agent = (name) => read(join(agentsDir, `${name}.md`));
const frontmatter = (name, key) => {
  const match = readFileSync(join(agentsDir, `${name}.md`), 'utf8').match(new RegExp(`^${key}:\\s*(.+)$`, 'm'));
  return match?.[1]?.trim();
};

describe('developer.md', () => {
  const text = agent('developer');

  test('stops and reports when closing the ticket needs another component to change', () => {
    expect(text).toContain('requires changing the behaviour of ANOTHER component');
    expect(text).toContain('stop and report instead of doing it');
  });

  test('runs scripts/worktree-setup.sh first in a worktree and forbids improvised node_modules symlinks', () => {
    expect(text).toContain('standard first step in a worktree is running `scripts/worktree-setup.sh`');
    expect(text).toContain('Never improvise `node_modules` symlinks');
  });

  test('does not watch CI to the end: pushes and reports the commit hash', () => {
    expect(text).toContain('Do not watch CI to the end with `gh pr checks --watch`');
    expect(text).toContain('report with the commit hash');
    expect(text).toContain('watching CI is done by the coordinating session');
  });

  test('rereads the diff against the CLAUDE.md domain rules before pushing', () => {
    expect(text).toContain('Before pushing, **reread your diff against the relevant domain rules in `CLAUDE.md`**');
    expect(text).toContain('tailwind-merge for conflicting classes');
  });
});

describe('tester.md and adversarial-reviewer.md', () => {
  test.each(['tester', 'adversarial-reviewer'])('%s removes only its own worktree', (name) => {
    const text = agent(name);
    expect(text).toContain('Remove ONLY the worktree you created yourself');
    expect(text).toContain('never touch other worktrees in `.claude/worktrees/`');
  });
});

describe('planner.md', () => {
  test('writes the drafts to .tickets-draft/ first, then refines and publishes', () => {
    expect(agent('planner')).toContain('Write the drafts to `.tickets-draft/<slug>.md` first, then refine and publish them');
  });
});

describe('maxTurns', () => {
  test.each([
    ['planner', '50'],
    ['adversarial-reviewer', '60'],
  ])('%s has maxTurns %s', (name, turns) => {
    expect(frontmatter(name, 'maxTurns')).toBe(turns);
  });
});

const PRESCRIBED = '`scripts/heavy.sh --class build scripts/check-verdict.sh`';
/** The step of `developer.md` that prescribes the check: the one scope both the real and the negative test use. */
const developerStep7 = (text) => between(text, '7. Run', '8. Before pushing');
const PRESCRIBED_FRAGMENT = 'scripts/heavy.sh --class build scripts/check-verdict.sh';
const FORBIDDEN = '`scripts/heavy.sh --class build npm run check`';
/** The check of the queue rule: the prescribed command is present and the direct form only appears as forbidden. */
const queueRuleProblems = (text) => {
  const problems = [];
  if (!text.includes(PRESCRIBED)) problems.push('missing the prescribed command');
  for (let i = text.indexOf(FORBIDDEN); i !== -1; i = text.indexOf(FORBIDDEN, i + 1)) {
    if (!/(?:^|[.!?]\s)Do not run\s$/.test(text.slice(0, i))) {
      problems.push('the direct form is not forbidden');
      break;
    }
  }
  return problems;
};

describe('heavy steps go through scripts/heavy.sh', () => {
  test.each(['developer', 'tester', 'adversarial-reviewer'])('%s states the queue rule', (name) => {
    const text = agent(name);
    expect(text).toContain('Heavy steps (Storybook build, full unit suite, `npm run check`, e2e, visual, Docker) run through');
    expect(text).toContain('`scripts/heavy.sh` (`--class build` or `--class e2e`)');
    expect(text).toContain('exit code 75 means the step did not run');
    expect(text).toContain('Locally run only the tests touched by the change');
    expect(text).toContain('Every agent stops the servers and containers it started');
  });

  test('the developer runs the check through check-verdict.sh in the queue', () => {
    const step7 = developerStep7(agent('developer'));
    expect(step7).not.toBe('');
    expect(queueRuleProblems(step7)).toEqual([]);
  });

  test('the queue check is scoped to step 7: a prescription in another section does not count', () => {
    const text = agent('developer');
    const without = text.replace(PRESCRIBED, '`scripts/heavy.sh --class build something-else`');
    expect(without).not.toBe(text);
    // Step 7 without its own prescription fails even though the file still prescribes the command in the section after step 9.
    expect(without).toContain(PRESCRIBED_FRAGMENT);
    expect(queueRuleProblems(developerStep7(without))).toContain('missing the prescribed command');
  });

  test.each([
    ['only before step 7', `Intro ${PRESCRIBED}. 7. Run the checks. 8. Before pushing, reread. 9. Small commits. ## When a PR comes back done.`],
    ['only in step 8', `Intro. 7. Run the checks. 8. Before pushing, run ${PRESCRIBED}. 9. Small commits. ## When a PR comes back done.`],
    ['only in the section after step 9', `Intro. 7. Run the checks. 8. Before pushing, reread. 9. Small commits. ## When a PR comes back run ${PRESCRIBED}.`],
  ])('the queue check is scoped to step 7: the prescription %s does not count', (_label, text) => {
    expect(developerStep7(text)).not.toBe('');
    expect(queueRuleProblems(developerStep7(text))).toContain('missing the prescribed command');
  });

  test.each([
    ['the prescribing and the forbidding sentence', `Run ${PRESCRIBED} (it runs the check). Do not run ${FORBIDDEN} directly.`, []],
    ['only the forbidding sentence', `Do not run ${FORBIDDEN} directly.`, ['missing the prescribed command']],
    ['the form prescribed instead of forbidden', `Run ${PRESCRIBED}. Run ${FORBIDDEN} now.`, ['the direct form is not forbidden']],
    ['a forbidding sentence that does not start with "Do not run"', `Run ${PRESCRIBED}. You may not run ${FORBIDDEN}.`, ['the direct form is not forbidden']],
    ['"Do not run" in the middle of a sentence', `Run ${PRESCRIBED}. Then say Do not run ${FORBIDDEN}.`, ['the direct form is not forbidden']],
    ['no mention at all', 'Run the checks.', ['missing the prescribed command']],
  ])('queue rule check: %s', (_label, text, expected) => {
    expect(queueRuleProblems(text)).toEqual(expected);
  });

  test('no agent definition points at a path outside the repository for the queue', () => {
    for (const name of ['developer', 'tester', 'adversarial-reviewer', 'planner']) {
      expect(agent(name)).not.toMatch(/scratchpad\/heavy\.sh|\/tmp\/claude/);
    }
  });
});

describe('the local verdict of npm run check (scripts/check-verdict.sh)', () => {
  const skill = read(join(root, '.claude', 'skills', 'verify-and-merge', 'SKILL.md'));
  const claude = read(join(root, 'CLAUDE.md'));
  const texts = [
    ['developer', agent('developer')],
    ['tester', agent('tester')],
    ['adversarial-reviewer', agent('adversarial-reviewer')],
    ['verify-and-merge skill', skill],
    ['CLAUDE.md', claude],
  ];

  test.each(texts)('%s uses the verdict script through the queue and reads the verdict', (_name, text) => {
    expect(text).toContain('scripts/heavy.sh --class build scripts/check-verdict.sh');
    expect(text).toContain('`VERDICT:` line');
    expect(text).toContain("the script's exit code");
    expect(text).toContain('never pipe the command through `tail`, `head` or `grep`');
    expect(text).toContain('exit code 75 mean the step did not run, never green');
  });

  test('the developer reports the verdict line verbatim to the coordinating session', () => {
    expect(agent('developer')).toContain('as the verbatim `VERDICT:` line of `scripts/check-verdict.sh`');
  });

  test('the script exists and is executable', () => {
    expect(statSync(join(root, 'scripts', 'check-verdict.sh')).mode & 0o111).not.toBe(0);
  });
});

describe('CLAUDE.md', () => {
  const text = read(join(root, 'CLAUDE.md'));

  test('states the heavy-step queue rule', () => {
    expect(text).toContain('run through the machine queue `scripts/heavy.sh` (`--class build` or `--class e2e`)');
    expect(text).toContain('exit code 75 means the step did not run and is reported, never retried in a loop');
  });

  test('the gh section cites the per-subcommand permissions, not Bash(gh *)', () => {
    const section = text.slice(text.indexOf('### `gh` commands'), text.indexOf('If `gh issue create`'));
    expect(section).not.toContain('`Bash(gh *)`');
    expect(section).toContain('per subcommand (`Bash(gh <subcommand> *)`');
  });

  test('the gh section points to the hook', () => {
    const section = text.slice(text.indexOf('### `gh` commands'), text.indexOf('If `gh issue create`'));
    expect(section).toContain('`scripts/hooks/gh-command-form.mjs` refuses a `PATH=...` prefix or a `cd ... && gh`');
    expect(section).toContain('`"disableAllHooks": true` in `.claude/settings.local.json`');
  });

  test('no longer gives a fixed load of 8 as the limit for heavy steps', () => {
    expect(text).not.toMatch(/\b(below|above) 8\b/);
    expect(text).not.toContain('check `uptime`');
  });

  test('states the worktree setup rule', () => {
    expect(text).toContain('In a new git worktree the first step is `scripts/worktree-setup.sh` (never symlink `node_modules`)');
  });
});

describe('rule files', () => {
  const skillFolders = existsSync(join(root, '.claude', 'skills')) ? readdirSync(join(root, '.claude', 'skills')) : [];
  const files = [
    ...skillFolders.map((name) => join(root, '.claude', 'skills', name, 'SKILL.md')).filter((f) => existsSync(f)),
    ...(existsSync(agentsDir) ? readdirSync(agentsDir).filter((f) => f.endsWith('.md')).map((f) => join(agentsDir, f)) : []),
  ];

  test('there are rule files to check', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  test.each(files)('%s gives no fixed load threshold for heavy steps', (file) => {
    const text = read(file);
    expect(text).not.toMatch(/\b(below|above) 8\b/);
    expect(text).not.toMatch(/uptime[^.]{0,40}\b8\b/);
    expect(text).not.toContain('check `uptime`');
  });
});

describe('scripts', () => {
  test('heavy.sh is the reference v2.5 implementation, executable', () => {
    const file = join(root, 'scripts', 'heavy.sh');
    const hash = spawnSync('git', ['hash-object', file], { encoding: 'utf8' }).stdout.trim();
    expect(hash).toBe('0ca8d74d82328fd3c9f7ef89d3f50814602f7e3e');
    expect(statSync(file).mode & 0o111).not.toBe(0);
  });

  test('worktree-setup.sh exists, is executable and runs npm ci --prefer-offline', () => {
    const file = join(root, 'scripts', 'worktree-setup.sh');
    expect(existsSync(file)).toBe(true);
    expect(statSync(file).mode & 0o111).not.toBe(0);
    expect(read(file)).toContain('npm ci --prefer-offline');
  });
});

describe('the second rejection by review for missing tests only (CLAUDE.md step 2.5)', () => {
  const claude = read(join(root, 'CLAUDE.md'));
  const skill = read(join(root, '.claude', 'skills', 'multi-agent-workflow', 'SKILL.md'));

  // Every fragment is an essential part of the rule: removing any of them must make a test fail.
  test.each([
    '**Exception (maintainer decision, 2026-12-05): a second rejection made only of missing tests.**',
    'The pipeline does not stop when the adversarial-reviewer, on its second rejection of the ticket,',
    'gives EVERY blocking point the class `test gap` and states explicitly that the behaviour is correct.',
  ])('CLAUDE.md states the condition of the exception: %s', (fragment) => {
    expect(claude).toContain(fragment);
  });

  test.each([
    "The classes are the adversarial-reviewer's, one per blocking point:",
    '`test gap` = the behaviour is correct but a test is missing (a surviving mutation or an uncovered case);',
    '`real defect` = the behaviour is wrong;',
    '`procedure` = a workflow, tooling or documentation rule was not followed.',
    'The session that merges never reclassifies a point to make it fit the exception.',
  ])('CLAUDE.md defines who classifies and the classes: %s', (fragment) => {
    expect(claude).toContain(fragment);
  });

  test.each([
    '1. the developer adds the tests,',
    'in a round that touches only test files (`*.test.*`, `e2e/`, `tests/`, test fixtures);',
    '2. the session that merges runs `git diff --stat <head of the second rejection>..<new head>` to check it;',
    '3. it re-applies every mutation the adversarial-reviewer reported (apply it, run the test, restore)',
    'and checks that each one is now killed by a test,',
    'and for each uncovered case it names the test that now covers it;',
    '4. it writes a PR comment with',
    'the original list of blocking points and their class,',
    'the `git diff --stat` output',
    'and the result (mutation → test that kills it);',
    '5. it merges when CI is green on the new head,',
    'without asking the maintainer and without a further adversarial-reviewer round.',
    'Non-blocking behaviour points of that rejection become a follow-up ticket: they are not ignored.',
  ])('CLAUDE.md states the steps of the exception: %s', (fragment) => {
    expect(claude).toContain(fragment);
  });

  test.each([
    'Stop and ask the maintainer, as above,',
    'if even one blocking point is a behaviour defect (`real defect`), a `procedure` point, a product or design decision or a security doubt;',
    'if the class is missing or uncertain for even one blocking point,',
    'or the explicit statement that the behaviour is correct is missing;',
    'if the round touches any file other than tests (code, stories, CSS, docs);',
    'if a new test fails or reveals a defect;',
    'or if any reported mutation still survives.',
  ])('CLAUDE.md still stops and asks: %s', (fragment) => {
    expect(claude).toContain(fragment);
  });

  test("CLAUDE.md keeps the tester's limit and the counting rules", () => {
    expect(claude).toContain("The tester's limit (2 rejections, then ask) and the counting rules above are unchanged.");
    expect(claude).toContain(
      'after **2 rejections by the adversarial-reviewer**, or after **2 rejections by the tester**, on the same ticket, stop and ask the maintainer',
    );
    expect(claude).toContain('the two counts are separate (2 for the adversarial reviewer, 2 for the tester)');
    expect(claude).toContain('red CI is not a rejection');
    expect(claude).toContain('the count is per ticket, not per PR');
    expect(claude).toContain('a rejection also counts when it comes from a round restricted to the points raised in the previous round');
  });

  test('CLAUDE.md states the exception inside step 2.5, after the limit and before step 2.6', () => {
    const limit = claude.indexOf('**Limit (maintainer decision, 2026-11-12)**');
    const exception = claude.indexOf('**Exception (maintainer decision, 2026-12-05)');
    const lastStop = claude.indexOf('or if any reported mutation still survives.');
    const stepSix = claude.indexOf('6. When CI is green, tester = QA PASSED');
    expect(limit).toBeGreaterThan(-1);
    expect(exception).toBeGreaterThan(limit);
    expect(lastStop).toBeGreaterThan(exception);
    expect(stepSix).toBeGreaterThan(lastStop);
  });

  test('CLAUDE.md lets steps 2.6 and 3 go ahead through the exception', () => {
    expect(claude).toContain('adversarial reviewer = APPROVED (or the missing-tests exception of step 2.5 applies): `gh pr ready <N>`');
    expect(claude).toContain(
      'adversarial reviewer = APPROVED (or the missing-tests exception of step 2.5, with its PR comment), no open question for the maintainer',
    );
  });

  test.each([
    'Exception (maintainer decision, 2026-12-05): the pipeline does not stop on the second rejection by the adversarial-reviewer',
    'when the reviewer gives EVERY blocking point the class `test gap`',
    '(a missing test: a surviving mutation or an uncovered case; the other classes are `real defect` and `procedure`)',
    'and states explicitly that the behaviour is correct.',
    'Then the developer adds the tests in a round that touches only test files,',
    'the merging session checks that round with `git diff --stat`,',
    're-applies every reported mutation and confirms each is killed,',
    'comments the result on the PR (the original points with their class, the diff stat, mutation → test)',
    'and merges on green CI;',
    'non-blocking behaviour points become a follow-up ticket.',
    'Stop and ask the maintainer if any blocking point is a behaviour defect, a `procedure` point, a product or design decision or a security doubt,',
    'if a class or the statement that the behaviour is correct is missing or uncertain,',
    'if a point would have to be reclassified by the merging session to fit,',
    'if the round touches a file other than tests,',
    'if a new test fails or reveals a defect,',
    'or if any reported mutation still survives;',
    "the tester's limit and the counting rules are unchanged; see `CLAUDE.md`, step 2.5.",
  ])('the multi-agent-workflow skill states the exception: %s', (fragment) => {
    expect(skill).toContain(fragment);
  });

  test('the multi-agent-workflow skill states the tester limit once', () => {
    expect(skill.match(/the tester's limit/gi)).toHaveLength(1);
  });

  test.each([
    'pipeline stops (except for the missing-tests exception below)',
    'On your second rejection of the same ticket, give every blocking point one class',
    "(`test gap`: the behaviour is correct but a test is missing; `real defect`: the behaviour is wrong; `procedure`: a workflow rule was not followed)",
    'and state explicitly whether the behaviour is correct: the missing-tests exception of `CLAUDE.md`, step 2.5, depends on it.',
  ])('adversarial-reviewer.md classifies the points of its second rejection: %s', (fragment) => {
    expect(agent('adversarial-reviewer')).toContain(fragment);
  });

  test('the verify-and-merge skill points to the exception for the merge', () => {
    expect(read(join(root, '.claude', 'skills', 'verify-and-merge', 'SKILL.md'))).toContain(
      'A second adversarial-reviewer rejection made only of missing tests is merged without APPROVED only through the exception in `CLAUDE.md`, step 2.5, and its PR comment.',
    );
  });

  test('CLAUDE.md and developer.md say the verdict script also re-runs a workspace script npm reports failed without a file', () => {
    const phrase = '(and, once, a workspace test script npm reports failed without naming a file)';
    expect(claude).toContain(phrase);
    expect(agent('developer')).toContain(phrase);
  });
});

describe('impact inventory and coupled files (#885)', () => {
  test.each([
    '## Impact inventory',
    'Mandatory when the ticket changes an existing value, token, rule or geometry; omit it otherwise.',
    'Searches run (the exact commands,',
    '(a) e2e and unit tests that assert the old value: file and line.',
    '(b) visual baselines that show it:',
    '(c) rule and documentation files that state it (`CLAUDE.md`, `.claude/agents`, `.claude/skills`, `docs/`): file and line.',
    'Numeric constraints: each one recomputed with the current token values (token, value, computation, result).',
    '**Impact inventory.** A ticket that changes an existing value, token, rule or geometry has the `## Impact inventory` section, mandatory.',
    'It is built from real searches, never from memory, and the commands are written in the ticket.',
    'It lists: (a) the e2e and unit tests that assert the old value; (b) the visual baselines that show it; (c) the rule and documentation files that state it (`CLAUDE.md`, `.claude/agents`, `.claude/skills`, `docs/`).',
    'A search that finds nothing is written with its command and "no match", not left out.',
    '**Numeric constraints.** The same section recomputes every numeric constraint of the ticket with the current token values, read from the source',
    'A contradiction between two constraints, or between a constraint and the current tokens, becomes a question for the maintainer before the ticket is ready:',
    'do not publish that ticket, return the question to the coordinating session as in step 3, with the constraints, the token values and the computation.',
  ])('planner.md states the impact inventory rule: %s', (fragment) => {
    expect(agent('planner')).toContain(fragment);
  });

  test('planner.md puts the impact inventory section inside the ticket format', () => {
    const text = agent('planner');
    const format = text.indexOf('## Ticket format');
    const section = text.indexOf('## Impact inventory Mandatory when');
    const end = text.indexOf('## Out of scope');
    expect(format).toBeGreaterThan(-1);
    expect(section).toBeGreaterThan(format);
    expect(end).toBeGreaterThan(section);
  });

  test.each([
    "**Impact inventory: the first test run after the change and before the first push covers the tests listed in the ticket's `## Impact inventory` as well as the tests the change touches**",
    '(before the change those tests still pass on the old value, so a run then proves nothing; it stays optional).',
    'e2e and visual steps run through `scripts/heavy.sh --class e2e`; a single Vitest file runs directly, as the load rules allow.',
    'Update every listed test, baseline and rule file that still encodes the old value in the same PR',
    '(a baseline only through `scripts/heavy.sh --class e2e npm run test:visual:update`, looking at each changed PNG).',
    'If a listed file does not encode the old value, or the run finds a coupled file the inventory misses, say so in the PR description.',
  ])('developer.md runs the impact inventory tests first: %s', (fragment) => {
    expect(agent('developer')).toContain(fragment);
  });

  test('developer.md runs the impact inventory tests after the change and before the first push', () => {
    const text = agent('developer');
    const setup = text.indexOf('standard first step in a worktree is running `scripts/worktree-setup.sh`');
    const implement = text.indexOf('3. Implement the minimum');
    const inventory = text.indexOf('**Impact inventory: the first test run after the change and before the first push');
    const firstPush = text.indexOf('4. On the first commit (the first working slice of the implementation, which compiles), push the branch and open the draft PR right away');
    expect(setup).toBeGreaterThan(-1);
    expect(implement).toBeGreaterThan(setup);
    expect(inventory).toBeGreaterThan(implement);
    expect(firstPush).toBeGreaterThan(inventory);
    expect(text).not.toContain('Impact inventory: after the worktree setup');
  });

  test.each([
    '**Pre-push check: run `node scripts/check-coupled-files.mjs` before every push**',
    'the same check as the `changeset` CI job',
    'It reads the committed diff against the merge base with `origin/main` (`BASE_REF` to change it), so commit first.',
    'It fails when a size the Introduction prints from a `bundle-budget*.json` changes and no `introduction--docs` baseline does:',
    'regenerate the baselines it names with `scripts/heavy.sh --class e2e npm run test:visual:update`, look at the PNGs, commit them, run it again.',
  ])('developer.md documents the coupled-files pre-push check: %s', (fragment) => {
    expect(agent('developer')).toContain(fragment);
  });

  test('the coupled-files check runs in the existing changeset CI job, after the changeset check', () => {
    const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
    const job = ci.slice(ci.indexOf('\n  changeset:\n'), ci.indexOf('\n  bundle:\n'));
    expect(job).toContain('    name: changeset\n');
    expect(job).toContain('run: node scripts/check-changeset.mjs');
    expect(job.indexOf('run: node scripts/check-coupled-files.mjs')).toBeGreaterThan(job.indexOf('run: node scripts/check-changeset.mjs'));
    expect(job).toContain(
      '      - name: Check coupled files\n        if: ${{ !cancelled() }}\n        env:\n          BASE_REF: origin/${{ github.base_ref }}\n        run: node scripts/check-coupled-files.mjs\n',
    );
    expect(ci.match(/check-coupled-files\.mjs/g)).toHaveLength(1);
  });
});

describe('anchored floating elements checklist (#886)', () => {
  const skill = read(join(root, '.claude', 'skills', 'storybook-and-wcag-review', 'SKILL.md'));
  const section = skill.slice(skill.indexOf('## Anchored floating elements'), skill.indexOf('## Tests and QA'));

  test('the skill has the checklist section, closed and required in the first round', () => {
    expect(skill).toContain('## Anchored floating elements');
    expect(section).toContain('This checklist is closed');
    expect(section).toContain('covers **every item in the first round**, each with its own e2e test');
  });

  test.each([
    '**Scroll of the window and of an ancestor container**',
    '**Scroll of a non-ancestor container**',
    '**Layout shift with no scroll**',
    'insert content above the anchor, then remove it',
    '**Window resize and device rotation**',
    '**Flipping at each viewport edge**',
    '**RTL**',
    '**Nesting in a modal Dialog or Sheet**',
    'Escape closes only the floating element',
    '**Open from keyboard, mouse and touch, close and reopen**',
    '**No listener or observer left after close and unmount**',
    '**`aria-describedby` and accessible name unchanged**',
    '**Forced colours and reduced motion**',
  ])('the checklist has the item: %s', (fragment) => {
    expect(section).toContain(fragment);
  });

  test('every item names the test it needs', () => {
    expect(section.match(/ Test: /g)).toHaveLength(11);
  });

  test('the checklist points to the Overlays and Motion rules of CLAUDE.md', () => {
    expect(section).toContain('"Overlays" domain rules in `CLAUDE.md`');
    expect(section).toContain('(Motion rule in `CLAUDE.md`)');
  });

  test('planner.md asks for the parity list when a library mechanism is replaced', () => {
    const text = agent('planner');
    expect(text).toContain('When a ticket replaces a library mechanism with an in-house one');
    expect(text).toContain('the acceptance criteria include the parity list');
    expect(text).toContain('"Anchored floating elements" checklist in the `storybook-and-wcag-review` skill');
  });

  test('tester.md checks every item and reports all defects in one round', () => {
    const text = agent('tester');
    expect(text).toContain('check **every item** of the "Anchored floating elements" checklist');
    expect(text).toContain('report **all defects in one round**');
  });

  test('developer.md requires the checklist in the first round', () => {
    const text = agent('developer');
    expect(text).toContain('"Anchored floating elements" checklist in the `storybook-and-wcag-review` skill');
    expect(text).toContain('each with its e2e test, in the first round');
  });
});

describe('targeted mutations before hand-off (#899)', () => {
  const spec = read(join(root, 'docs', 'planning', 'design-system-spec.md'));
  const section = spec.slice(spec.indexOf('#### 1.13.2 Targeted mutation testing on the engines'), spec.indexOf('#### 1.13.3'));

  test.each([
    '6. **Targeted mutations before hand-off.**',
    'On files with logic (the engines listed in `docs/planning/design-system-spec.md` §1.13.2,',
    'the `scripts/*.mjs` that take decisions such as gates, planners and guards, and the CI gate steps),',
    'run targeted mutations with `scripts/mutation-probe.mjs`:',
    '**at least one per condition or comparison introduced or modified**',
    'A full round runs through `scripts/heavy.sh --class build node scripts/mutation-probe.mjs --spec <file>`;',
    '`working tree: unchanged`.',
    '**Add a test for every surviving non-equivalent mutation before hand-off**',
    'Put the "mutation → test that kills it" table in the report.',
    '**In the PR description, list for every acceptance criterion and every new guard the test that would fail without it.**',
    'A gate that no local test can exercise (a CI-only step, for example) is listed as such, not omitted.',
    'and the "mutation → test that kills it" table of step 6 when it applies.',
  ])('developer.md states the pre-hand-off mutation step: %s', (fragment) => {
    expect(agent('developer')).toContain(fragment);
  });

  test('developer.md runs the mutations after the tests and before the verdict of npm run check', () => {
    const text = agent('developer');
    const tests = text.indexOf('5. Write the tests');
    const mutations = text.indexOf('6. **Targeted mutations before hand-off.**');
    const verdict = text.indexOf('7. Run `scripts/heavy.sh --class build scripts/check-verdict.sh`');
    const prePush = text.indexOf('8. Before pushing, **reread your diff');
    const commits = text.indexOf('9. Small, descriptive commits');
    expect(tests).toBeGreaterThan(-1);
    expect(mutations).toBeGreaterThan(tests);
    expect(verdict).toBeGreaterThan(mutations);
    expect(prePush).toBeGreaterThan(verdict);
    expect(commits).toBeGreaterThan(prePush);
  });

  test('adversarial-reviewer.md says the implementation table is not evidence, after step 5', () => {
    const text = agent('adversarial-reviewer');
    const line =
      'The "mutation → test that kills it" table from the implementation step (PR description or report, produced with `scripts/mutation-probe.mjs`) is not evidence: choose your step 5 mutations independently, without reading it first.';
    expect(text).toContain(line);
    expect(text.indexOf(line)).toBeGreaterThan(text.indexOf('5. **Targeted mutation testing**'));
    expect(text.indexOf(line)).toBeLessThan(text.indexOf('## Rounds after the first'));
  });

  test.each([
    '5. **Targeted mutation testing**: mandatory if the diff touches the logic of an engine (spec §1.13.2: diff, parsing, validation, equality, sorting, state machines); never on presentation-only components.',
    'Choose at least one mutation for every condition or comparison introduced or modified by the diff, at least 5 per engine file,',
    'Apply **one mutation at a time** to the file in the worktree (`sed -i` or a temporary patch), run only the relevant test file',
    'then restore immediately with `git checkout -- <file>`. At the end of the round `git status --porcelain` must be empty: report it in the outcome.',
    'A **surviving, non-equivalent** mutation is a missing test: severity at least MEDIUM, HIGH if it touches an acceptance criterion or the Absent-values rule.',
    'An equivalent mutation (no observable input distinguishes it) must be justified in one line, not counted.',
    'In the outcome: a table `file:line | mutation | test that kills it / SURVIVED`.',
  ])('adversarial-reviewer.md keeps the key sentences of step 5: %s', (fragment) => {
    expect(agent('adversarial-reviewer')).toContain(fragment);
  });

  test('adversarial-reviewer.md step 5 is unchanged, byte for byte', () => {
    const raw = readFileSync(join(agentsDir, 'adversarial-reviewer.md'), 'utf8');
    const start = raw.indexOf('5. **Targeted mutation testing**');
    const step = raw.slice(start, raw.indexOf('\n\n', start) + 1);
    expect(start).toBeGreaterThan(-1);
    expect(createHash('sha256').update(step).digest('hex')).toBe('f15a806e27ab1f52fa3cc0376c2415d5100a1b9fe92a54c8d599a37a35ce6980');
  });

  test('adversarial-reviewer.md gives every problem of a rejection a cause class, in the Outcome section', () => {
    const text = agent('adversarial-reviewer');
    const outcome = text.slice(text.indexOf('## Outcome'), text.indexOf('## Machine load'));
    expect(outcome).toContain(
      '- **REJECTED**: a numbered list of problems, each with severity (CRITICAL / HIGH / MEDIUM / LOW), one cause class (`test gap`, `real defect` or `procedure`,',
    );
    expect(outcome).toContain('as defined in "Rounds after the first"; on every rejection, so rejections can be tallied by cause over time)');
    // The classes are defined once, in "Rounds after the first", not duplicated in the Outcome section.
    expect(text.match(/`test gap`: the behaviour is correct but a test is missing/g)).toHaveLength(1);
  });

  test.each([
    '**Pre-hand-off round (#899).** The implementation step runs the same kind of round before hand-off,',
    'with the shared tool `scripts/mutation-probe.mjs`.',
    'That table is not evidence for review: code review still chooses its own mutations, independently.',
    '**Why manual and not Stryker (decision 2026-11-03).**',
    '`scripts/mutation-probe.mjs` (#899) does not change this decision: the mutations are still chosen by hand,',
    'and it uses Node built-ins only (no new dependency).',
  ])('spec §1.13.2 mentions the pre-hand-off round and keeps the rationale: %s', (fragment) => {
    expect(section).toContain(fragment);
  });

  test('the tool exists, is executable and is covered by the root vitest config', () => {
    const file = join(root, 'scripts', 'mutation-probe.mjs');
    expect(statSync(file).mode & 0o111).not.toBe(0);
    expect(existsSync(join(root, 'scripts', 'mutation-probe.test.mjs'))).toBe(true);
    expect(readFileSync(join(root, 'vitest.config.mjs'), 'utf8')).toContain("include: ['scripts/**/*.test.mjs']");
  });
});

// #941: ticket size, risk signals, scope growth, fresh agent instead of a resume, review tier by risk, quality
// measures, waits through the completion notification, image batches, context of the session that runs the pipeline.
const skillsDir = join(root, '.claude', 'skills');
const workflowSkill = () => read(join(skillsDir, 'multi-agent-workflow', 'SKILL.md'));
/** The text from `from` up to the next `to` after it; empty when either is missing, so every fragment test fails. */
const between = (text, from, to) => {
  const start = text.indexOf(from);
  const end = start === -1 ? -1 : text.indexOf(to, start + from.length);
  return start === -1 || end === -1 ? '' : text.slice(start, end);
};
const count = (text, fragment) => text.split(fragment).length - 1;

/** The body of a rule file: a frontmatter block (`---` ... `---`) at the very start is left out. */
const stripFrontmatter = (raw) => raw.replace(/^---\n[\s\S]*?\n---\n/, '');
/**
 * The text the identifier guard scans: a skill file in full (the criterion covers every file in `.claude/skills/`,
 * frontmatter included), any other rule file without its frontmatter.
 */
const textToScan = (path, raw = readFileSync(path, 'utf8')) =>
  path.startsWith(join(skillsDir, '/')) ? raw : stripFrontmatter(raw);
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Every occurrence of one of `ids` as a whole word, case-insensitive. */
const modelIdentifiersIn = (text, ids) =>
  text.match(new RegExp(`\\b(?:${ids.map(escapeRegExp).join('|')})\\b`, 'gi')) ?? [];

/** The tier map of the model-choice section of CLAUDE.md: the only place where tiers become model identifiers. */
const tierMap = () => {
  const match = read(join(root, 'CLAUDE.md')).match(
    /the most capable tier is `([^`]+)`, the standard tier is `([^`]+)`, the light tier is `([^`]+)`\./,
  );
  return match ? { mostCapable: match[1], standard: match[2], light: match[3] } : undefined;
};

describe('ticket size and risk signals in planner.md (#941)', () => {
  const text = agent('planner');
  const stepFour = between(text, '4. **Ticket size', '5. **Do not create');
  const signals = between(text, '## Risk signals', '## Ticket format');

  test.each([
    '4. **Ticket size: a ticket must be able to pass QA and review in one round.**',
    'Every ticket has a fixed cost (implementation, QA and review start from zero), so splitting costs more unless it removes repeated rounds.',
    '**split** when the ticket contains independent parts that are verifiable separately and can fail independently,',
    'or an open design or product choice (settled first, as a question per step 3 or as a separate ticket);',
    '**do not split** cohesive work that would pass in one round;',
    '**merge** tiny related tickets (same area, same kind of verification, for example several documentation or story touch-ups),',
    'including an open ticket of the same area that has no pull request yet, so the fixed cost is paid once.',
    'The number of components touched and the number of acceptance criteria are warning signs that prompt the question, not thresholds.',
    'The parity list of a replaced library mechanism and the design-principles line (see "Rules") belong to a ticket whatever its size:',
    'never move them to another ticket to make it smaller.',
    'state the dependencies ("Depends on #N").',
    'Check every ticket against the "Risk signals" below.',
  ])('step 4 sizes a ticket by one round: %s', (fragment) => {
    expect(stepFour).toContain(fragment);
  });

  test('"half a day" no longer appears in planner.md', () => {
    expect(readFileSync(join(agentsDir, 'planner.md'), 'utf8')).not.toMatch(/half\s+a\s+day/i);
  });

  test('the parity list and the design-principles line are still stated in the rules', () => {
    expect(text).toContain('**Parity list when a library mechanism is replaced.**');
    expect(text).toContain('Every ticket lists the applicable design principles by number and name');
  });

  test.each([
    'Checked for every ticket. Each signal found has its countermeasure written into the ticket;',
    'a ticket with several signals gets every countermeasure, none replaces another.',
    '1. **Logic, a CI gate script or an engine** (`docs/planning/design-system-spec.md` §1.13.2) → an acceptance criterion requires the pre-hand-off mutation round defined in `.claude/agents/developer.md` (step 6, "Targeted mutations before hand-off").',
    '2. **A known defect class** → the ticket cites the existing checklist for that class',
    '(for example "Anchored floating elements", "Optical QA" or "WCAG check" in the `storybook-and-wcag-review` skill (`.claude/skills/storybook-and-wcag-review/SKILL.md`), or the Absent-values rule of spec §1.13.1)',
    'and requires its coverage in the first round; when the class has no checklist yet, the ticket lists the known items in its acceptance criteria.',
    '3. **An open design or product decision, or an ambiguous scope** → it is settled first, as a question to the maintainer (step 3) or as a separate ticket;',
    'the implementation ticket starts only once the decision is taken.',
    '4. **Delicate logic** (concurrency, signals and processes, file restore, focus and accessibility) → the "Technical notes" state that the review runs at the most capable tier from the first round.',
  ])('the "Risk signals" list states: %s', (fragment) => {
    expect(signals).toContain(fragment);
  });

  test('the risk signals sit between "How you work" and the ticket format', () => {
    expect(text.indexOf('## Risk signals')).toBeGreaterThan(text.indexOf('## How you work'));
    expect(text.indexOf('## Ticket format')).toBeGreaterThan(text.indexOf('## Risk signals'));
  });

  test('signal 1 references the mutation step of developer.md instead of restating it', () => {
    expect(agent('developer')).toContain('6. **Targeted mutations before hand-off.**');
    expect(signals).not.toContain('mutation-probe');
  });

  test.each(['Anchored floating elements', 'Optical QA', 'WCAG check'])(
    'the checklist "%s" cited by signal 2 exists in the storybook-and-wcag-review skill',
    (heading) => {
      expect(read(join(skillsDir, 'storybook-and-wcag-review', 'SKILL.md'))).toContain(`## ${heading}`);
    },
  );

  test('the Absent-values rule cited by signal 2 exists in spec §1.13.1', () => {
    expect(read(join(root, 'docs', 'planning', 'design-system-spec.md'))).toContain('#### 1.13.1 Absent-values rule');
  });

  test.each([
    '**Escaped defects.** A ticket for a defect in code already merged on `main` carries the label `escaped-defect`',
    '(`gh issue create --label ticket --label escaped-defect ...`) and the line `Origin: #<PR>` in its Context,',
    'naming the pull request that introduced the defect (`Origin: unknown` when it cannot be traced to one pull request).',
  ])('planner.md labels a defect in merged code: %s', (fragment) => {
    expect(text).toContain(fragment);
  });
});

describe('scope growth stops the developer (#941)', () => {
  const text = agent('developer');
  const sentence =
    '**Scope: if closing the ticket requires changing the behaviour of ANOTHER component (not the one in the ticket), stop and report instead of doing it.**';

  test('the sentence about ANOTHER component is kept word for word, once', () => {
    expect(text).toContain(sentence);
    expect(count(text, 'ANOTHER component')).toBe(1);
    expect(count(text, 'stop and report instead of doing it')).toBe(1);
  });

  test('the sentence is extended, right after it, to any growth of scope', () => {
    expect(text).toContain(
      `${sentence} The same applies to any other growth of scope: a new acceptance criterion, a public API not in the ticket, or a design choice the ticket leaves open.`,
    );
  });

  test('the developer does not implement the extension, pushes and reports a follow-up ticket', () => {
    expect(text).toContain(
      'Do not implement the extension: push what you have, and report what grew, why, and a proposed follow-up ticket (title and one line).',
    );
  });
});

describe('fresh agent instead of a resume (#941)', () => {
  const section = between(workflowSkill(), '## Fresh agent instead of a resume', '## One report and bounded waits');

  test.each([
    'A resume continues an existing agent run with a new message or by resuming its transcript.',
    'A run that stops at its turn cap is resumed right away (within a few minutes, while its cached context is still valid) when little work is left.',
    "After two resumes of the same run, or when the stopped run's context is about 150k tokens or more, the next continuation is a new agent, never a resume:",
    'never a third resume, and a fresh agent even at the first stop of a run above about 150k tokens.',
    'Reason, with the measured figures: a prompt resume costs about 1-2k new tokens, a fresh agent about 75-125k to rebuild its context,',
    'so a fresh agent pays off only on long remaining work with a large context.',
  ])('the skill defines resume and when a fresh agent starts: %s', (fragment) => {
    expect(section).toContain(fragment);
  });

  test.each([
    "The context figure is read from the token usage reported in the agent's completion notification, or else from the context of its last response.",
    'A stopped run with fewer than two resumes and a context below about 150k tokens is resumed, even when much work is left.',
  ])('the skill says where the context figure is read and covers a long remaining job with a small context: %s', (fragment) => {
    expect(section).toContain(fragment);
  });

  test('verify-and-merge.md: the resume of a headless session that exited early counts toward the same limit', () => {
    const five = between(
      read(join(skillsDir, 'verify-and-merge', 'SKILL.md')),
      '## 5. Check that the adversarial reviewer was REALLY invoked',
      '## 6.',
    );
    const resume = five.slice(five.indexOf('resume it with `--resume <session-id>`'));
    expect(resume).toContain(
      'That resume counts toward the limit of the `multi-agent-workflow` skill, section "Fresh agent instead of a resume": never a third resume, and a fresh agent with a compact brief when the context is about 150k tokens or more.',
    );
  });

  test.each([
    'Before the new agent starts, check the fixed point: the last commit pushed on the branch and the pull request description updated to that state.',
    'Work in the old worktree that is not pushed (commits not pushed, files not committed) is listed in the brief as not done,',
    'and the old worktree is removed only after this check.',
  ])('the skill checks the fixed point first: %s', (fragment) => {
    expect(section).toContain(fragment);
  });

  test.each([
    'The brief of the new agent contains exactly:',
    '1. the fixed point (pull request, branch, commit);',
    '2. the open points, numbered (for a QA or review continuation, the points of the previous round and the commit of that round);',
    '3. the done criterion;',
    '4. the model tier chosen, with its reason written in the brief;',
    '5. the common rules.',
    'Never the history of the previous run.',
    'The rejection counts of `CLAUDE.md` step 2.5 are per ticket and unchanged by a fresh agent,',
    'and a review continuation stays a round restricted to the previous points ("Rounds after the first" in `adversarial-reviewer.md`).',
  ])('the skill fixes the brief of the new agent: %s', (fragment) => {
    expect(section).toContain(fragment);
  });

  test('the brief has exactly five parts', () => {
    const brief = between(section, 'The brief of the new agent contains exactly:', 'Never the history');
    expect(brief.match(/ \d\. /g)).toHaveLength(5);
  });

  test('adversarial-reviewer.md still has the restricted round the continuation refers to', () => {
    expect(agent('adversarial-reviewer')).toContain('## Rounds after the first');
  });

  test('CLAUDE.md step 2 points to the rule, as item 7 after item 6 and before step 3', () => {
    const claude = read(join(root, 'CLAUDE.md'));
    const item =
      '7. **Fresh agent instead of a resume (maintainer decision, 2026-12-05)**: an agent run stopped at its turn cap is resumed right away when little work is left, at most twice; after two resumes, or when its context is about 150k tokens or more, the next continuation is a new agent with a compact brief, as described in the `multi-agent-workflow` skill, section "Fresh agent instead of a resume".';
    expect(claude).toContain(item);
    expect(claude.indexOf(item)).toBeGreaterThan(claude.indexOf('6. When CI is green, tester = QA PASSED'));
    expect(claude.indexOf('3. **Merge**')).toBeGreaterThan(claude.indexOf(item));
  });
});

describe('review tier by risk (#941)', () => {
  const skill = workflowSkill();
  const section = between(skill, '## Review tier by risk', '## Fresh agent instead of a resume');

  test.each([
    'Rule files name tiers (the most capable tier, the standard tier, the light tier), never models:',
    'the only map from tiers to model identifiers is the model-choice section of `CLAUDE.md`.',
    'Review at the most capable tier is mandatory for:',
    '- code with logic or state;',
    '- concurrency (asynchronous flows, races, ordering, cancellation);',
    '- focus management and accessibility;',
    '- the Pro engines;',
    '- scripts and workflows that act as CI gates;',
    '- every class added by the return rule below.',
    'Classes added by the return rule:',
    'The standard tier is allowed only for documentation, stories, visual polish and rounds whose diff touches only test files.',
    'A diff that mixes classes takes the highest one (a story and a hook with state: the most capable tier), and in doubt the tier is the most capable.',
    'The light tier is allowed only for operations whose outcome verifies itself (watching CI, cleaning up worktrees and processes, bookkeeping),',
    'never for a judgement (planning, implementation, QA, review, diagnosis).',
    'The launch prompt states the tier and the reason',
  ])('the skill states the tier rule: %s', (fragment) => {
    expect(section).toContain(fragment);
  });

  test.each([
    '**Return rule.** When an escaped defect (see "Quality measures") is traced to a pull request whose review ran at the standard tier,',
    'its class joins the mandatory list from the moment the escaped-defect issue is opened,',
    'and is written into the list by the pull request that fixes it.',
  ])('the skill states the return rule: %s', (fragment) => {
    expect(section).toContain(fragment);
  });

  test('the return rule has its data: the internal record keeps the review tier of every merged pull request', () => {
    const returnRule = section.slice(section.indexOf('**Return rule.**'));
    expect(returnRule).toContain(
      'So that the rule can be applied, the internal pipeline record (kept outside the repository) notes, for every merged pull request, the tier its review ran at.',
    );
  });

  test.each([
    '- the files that define the pipeline (`CLAUDE.md`, `.claude/agents/`, `.claude/skills/`);',
    'Documentation here never includes the files that define the pipeline (`CLAUDE.md`, `.claude/agents/`, `.claude/skills/`) nor the scripts and workflows that act as CI gates:',
    'for those files the review runs at the most capable tier.',
  ])('the pipeline rule files and the CI gates are never documentation for the standard tier: %s', (fragment) => {
    expect(section).toContain(fragment);
  });

  test('the pipeline rule files are in the mandatory list, before the classes added by the return rule', () => {
    const mandatory = between(section, 'Review at the most capable tier is mandatory for:', 'Classes added by the return rule:');
    expect(mandatory).toContain('- the files that define the pipeline');
    expect(mandatory.indexOf('- the files that define the pipeline')).toBeLessThan(mandatory.indexOf('- every class added by the return rule below.'));
  });

  test('the section replaces the one on the model of the review agent', () => {
    expect(skill).not.toContain('## Model of the adversarial reviewer');
    expect(count(skill, '## Review tier by risk')).toBe(1);
  });

  test('"must REALLY be invoked" speaks of tiers and points to "Review tier by risk"', () => {
    const really = between(skill, '## The adversarial reviewer must REALLY be invoked', '## Review tier by risk');
    expect(really).toContain('round (actually launched, at the most capable tier) found a real blocker');
    expect(really).toContain('at the tier required by "Review tier by risk" below.');
  });

  test('the "Model:" paragraph of adversarial-reviewer.md speaks of tiers and points to "Review tier by risk"', () => {
    expect(agent('adversarial-reviewer')).toContain(
      'Model: whoever invokes you chooses your tier by risk, as listed in "Review tier by risk" in the `multi-agent-workflow` skill (`.claude/skills/multi-agent-workflow/SKILL.md`) (the most capable tier unless that list allows the standard tier for the diff); if you do not know which tier you are running on, act with the same rigour anyway.',
    );
  });

  test('verify-and-merge.md §5 speaks of tiers and points to "Review tier by risk"', () => {
    const five = between(
      read(join(skillsDir, 'verify-and-merge', 'SKILL.md')),
      '## 5. Check that the adversarial reviewer was REALLY invoked',
      '## 6.',
    );
    expect(five).toContain(
      '`adversarial-reviewer` subagent was really launched through the Agent tool at the tier that "Review tier by risk" in the `multi-agent-workflow` skill (`.claude/skills/multi-agent-workflow/SKILL.md`) requires for the diff',
    );
    expect(five).toContain('a manual review of the diff done by the session itself, at any tier, is not a review round');
  });

  test('the frontmatter model keys are unchanged: the planner and the reviewer at the most capable tier, the others at the standard tier', () => {
    const map = tierMap();
    expect(map).toBeDefined();
    expect(frontmatter('planner', 'model')).toBe(map.mostCapable);
    expect(frontmatter('adversarial-reviewer', 'model')).toBe(map.mostCapable);
    expect(frontmatter('developer', 'model')).toBe(map.standard);
    expect(frontmatter('tester', 'model')).toBe(map.standard);
  });
});

describe('model identifiers live only in the tier map of CLAUDE.md (#941)', () => {
  const claude = read(join(root, 'CLAUDE.md'));
  const map = tierMap();
  const ids = map ? [map.mostCapable, map.standard, map.light] : [];

  test('CLAUDE.md states the tier map, with the approved text, inside the model-choice section', () => {
    expect(map).toBeDefined();
    const bullet = `- **Model tiers (maintainer decision, 2026-12-05)**: rule files outside this section name tiers, never models. This is the only map: the most capable tier is \`${map.mostCapable}\`, the standard tier is \`${map.standard}\`, the light tier is \`${map.light}\`. For reviews, the list "Review tier by risk" in the \`multi-agent-workflow\` skill prevails over the "Drop to ${map.standard}" bullet above.`;
    expect(claude).toContain(bullet);
    const at = claude.indexOf(bullet);
    expect(at).toBeGreaterThan(claude.indexOf('- Document a non-obvious choice in the launch prompt'));
    expect(at).toBeGreaterThan(claude.indexOf('### Model choice by the intellectual load of the task'));
    expect(at).toBeLessThan(claude.indexOf('## Regression and tests'));
  });

  test('the map uses the identifiers already used by the section, and three distinct ones', () => {
    expect(claude).toContain(`- **Raise to ${map.mostCapable}** when the task`);
    expect(claude).toContain(`- **Drop to ${map.standard}** when the task`);
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z0-9.-]*$/);
  });

  test('the guard finds an identifier in a body, in any case, and ignores the frontmatter and longer words', () => {
    const [mostCapable, standard, light] = ids;
    expect(modelIdentifiersIn(stripFrontmatter(`---\nname: x\nmodel: ${light}\n---\n\nBody text.\n`), ids)).toEqual([]);
    expect(modelIdentifiersIn(stripFrontmatter(`---\nmodel: ${light}\n---\n\nRun it on ${standard}.\n`), ids)).toEqual([standard]);
    expect(modelIdentifiersIn(`Run it on ${mostCapable.toUpperCase()}.`, ids)).toEqual([mostCapable.toUpperCase()]);
    expect(modelIdentifiersIn(`x${light}y and ${standard}s`, ids)).toEqual([]);
    // A block that only looks like a frontmatter, after the first line, is part of the body.
    expect(modelIdentifiersIn(stripFrontmatter(`Body.\n---\nmodel: ${light}\n---\n`), ids)).toEqual([light]);
  });

  test('a word that ends with an identifier is not an identifier', () => {
    const [mostCapable, standard, light] = ids;
    expect(modelIdentifiersIn(`an x${mostCapable}, a pre${standard} and z${light}.`, ids)).toEqual([]);
    expect(modelIdentifiersIn(`an x${mostCapable} and ${light}.`, ids)).toEqual([light]);
  });

  test('the frontmatter ends at its first closing line: a body with horizontal rules is scanned in full', () => {
    const [, standard, light] = ids;
    const raw = `---\nmodel: ${light}\n---\nBody.\n\n---\n\nRun it on ${standard}.\n\n---\nEnd.\n`;
    expect(stripFrontmatter(raw)).toBe(`Body.\n\n---\n\nRun it on ${standard}.\n\n---\nEnd.\n`);
    expect(modelIdentifiersIn(stripFrontmatter(raw), ids)).toEqual([standard]);
  });

  test('a skill file is scanned in full, frontmatter included; an agent definition without its frontmatter', () => {
    const [, standard, light] = ids;
    const raw = `---\nname: x\ndescription: run it on ${light}\n---\n\nBody on ${standard}.\n`;
    expect(modelIdentifiersIn(textToScan(join(skillsDir, 'example.md'), raw), ids)).toEqual([light, standard]);
    expect(modelIdentifiersIn(textToScan(join(skillsDir, 'example', 'SKILL.md'), raw), ids)).toEqual([light, standard]);
    expect(modelIdentifiersIn(textToScan(join(agentsDir, 'example.md'), raw), ids)).toEqual([standard]);
  });

  const listFiles = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? listFiles(join(dir, entry.name)) : [join(dir, entry.name)],
    );
  const skillFiles = existsSync(skillsDir) ? listFiles(skillsDir) : [];
  const agentFiles = readdirSync(agentsDir)
    .filter((f) => f.endsWith('.md'))
    .map((f) => join(agentsDir, f));

  test('there are skills and agent definitions to check', () => {
    expect(skillFiles).toContain(join(skillsDir, 'multi-agent-workflow', 'SKILL.md'));
    expect(agentFiles).toEqual(
      expect.arrayContaining(['planner', 'developer', 'tester', 'adversarial-reviewer'].map((n) => join(agentsDir, `${n}.md`))),
    );
  });

  // Relative paths, so a failure names the file.
  test.each(skillFiles.map((file) => file.slice(root.length + 1)))('the skill %s names no model identifier', (file) => {
    expect(modelIdentifiersIn(textToScan(join(root, file)), ids)).toEqual([]);
  });

  test.each(agentFiles.map((file) => file.slice(root.length + 1)))('the body of %s names no model identifier (frontmatter excluded)', (file) => {
    const raw = readFileSync(join(root, file), 'utf8');
    const body = textToScan(join(root, file), raw);
    expect(body.length).toBeLessThan(raw.length);
    expect(modelIdentifiersIn(body, ids)).toEqual([]);
  });
});

describe('one report, bounded waits and a push at every stage (#971)', () => {
  const agentNames = ['developer', 'tester', 'adversarial-reviewer', 'planner'];
  const skill = () => workflowSkill();
  const waitSection = () => between(skill(), '## One report and bounded waits', '## Image batches for visual reviews');

  test.each(agentNames)('%s delivers one report, last, with no step in flight', (name) => {
    const text = agent(name);
    expect(text).toContain('The report is delivered once, as the last action of the run,');
    expect(text).toContain('never while a step you started is still running,');
    expect(text).toContain('and never as an interim status: an interim message replaces the final report.');
  });

  test.each([
    ['developer', () => agent('developer')],
    ['tester', () => agent('tester')],
    ['adversarial-reviewer', () => agent('adversarial-reviewer')],
    ['multi-agent-workflow skill', () => skill()],
  ])('%s has no turn-count or end-the-turn wait rule', (_name, text) => {
    const body = text();
    for (const fragment of ['about 5 turns', 'ends its turn waiting for', 'interactive runs only', 'Headless behaviour']) {
      expect(body).not.toContain(fragment);
    }
  });

  test('the bounded wait is defined once in the skill', () => {
    const form = 'timeout 150 tail --pid=';
    expect(skill().split(form)).toHaveLength(2);
    for (const name of ['developer', 'tester', 'adversarial-reviewer', 'planner']) {
      expect(agent(name)).not.toContain(form);
    }
    const section = waitSection();
    expect(section).toContain(
      'A step that may last longer than one wait slice (150 seconds) starts in the background and is waited inside the run: the `scripts/heavy.sh` queue, `scripts/check-verdict.sh`, an e2e run.',
    );
    expect(section).toContain('wait for it in slices of `timeout 150 tail --pid=<pid> -f /dev/null`,');
    expect(section).toContain('exit 124 means it is still running (wait again), exit 0 means it ended (read the `exit=` line of the log).');
    expect(section).toContain('No `sleep` loop and no status polling between slices.');
  });

  test('the wait slices end under both the call timeout and the 180 seconds of the tool, with no foreground branch', () => {
    const section = waitSection();
    expect(section).toContain(
      'The agent tool moves a foreground command to the background when the timeout of its call expires (120 seconds by default), and in any case after 180 seconds,',
    );
    expect(section).toContain('so a wait is cut into slices that end with a margin under both:');
    expect(section).toContain(
      'each slice in its own tool call with the call timeout set to 170000 ms (the default 120 seconds is shorter than the slice):',
    );
    for (const gone of ['540', '10 minutes', '600-second', 'in the foreground, with the tool timeout', 'whatever the tool timeout', 'timeout 170 tail']) {
      expect(section).not.toContain(gone);
    }
  });

  test('the slice fits the call timeout, which fits the 180-second cap', () => {
    const section = waitSection();
    const slice = Number(section.match(/`timeout (\d+) tail --pid=<pid> -f \/dev\/null`/)?.[1]);
    const call = Number(section.match(/call timeout set to (\d+) ms/)?.[1]) / 1000;
    const threshold = Number(section.match(/longer than one wait slice \((\d+) seconds\)/)?.[1]);
    expect(slice).toBeGreaterThan(0);
    expect(threshold).toBe(slice);
    expect(call - slice).toBeGreaterThanOrEqual(10);
    expect(call).toBeLessThan(180);
    expect(call).toBeGreaterThan(120);
  });

  test('one threshold for a long step, the wait slice, in every agent file and in the skill', () => {
    const threshold = 'A step that may last longer than one wait slice (150 seconds) starts in the background and is waited inside the run';
    for (const name of ['developer', 'tester', 'adversarial-reviewer']) {
      expect(agent(name)).toContain(`${threshold}, as the bounded wait of the multi-agent-workflow skill`);
    }
    expect(waitSection()).toContain(threshold);
    for (const text of [agent('developer'), agent('tester'), agent('adversarial-reviewer'), skill()]) {
      expect(text).not.toMatch(/more than (three|3) minutes/);
      expect(text).not.toContain('about 170 seconds');
    }
  });

  test('the background form keeps the exit code of the step', () => {
    const section = waitSection();
    expect(section).toContain('start it as `( <cmd>; echo "exit=$?" ) > <log> 2>&1 & echo $! > <pidfile>`');
    expect(section).toContain('and read the exit code from the `exit=` line of the log, because the wait below returns 0 whatever the step\'s exit code;');
  });

  test('a "moved to the background" answer does not end the turn', () => {
    const section = waitSection();
    expect(section).toContain('If the tool answers "moved to the background", the run does not end its turn: it keeps waiting in slices on the PID.');
  });

  test('edge cases of the wait are stated', () => {
    const section = waitSection();
    expect(section).toContain('A step that ended between two slices makes the next slice return 0 at once.');
  });

  test('a step moved to the background with no recorded PID: find the PID with ps, then wait in slices', () => {
    const section = waitSection();
    expect(section).toContain('A step started in the foreground that the tool moves to the background is not started again, and it has no recorded PID.');
    expect(section).toContain('Find its PID with `ps -eo pid,args`, in three steps:');
    expect(section).toContain('Never `pkill -f` or `pgrep -f` with a pattern that also matches the calling shell.');
    for (const gone of ['on the background task the tool reports', 'The pattern must match exactly one line.', "the step's own arguments, with one"]) {
      expect(section).not.toContain(gone);
    }
  });

  test('the fallback says ps shows a script by its interpreter, and to look before writing the pattern', () => {
    const section = waitSection();
    expect(section).toContain("1. Look at how `ps` shows the step: `ps -eo pid,args | grep -F '<script name>' | cut -c1-150`.");
    expect(section).toContain(
      '`ps` shows a script started through its shebang by its interpreter, `bash scripts/heavy.sh --class build ...`, not as it was typed (`scripts/heavy.sh --class build ...`).',
    );
    expect(section).toContain(
      'The lines that start with `grep` (or `ugrep`) or with `/bin/bash -c` are the search itself and the shells that started a command: never wait on them.',
    );
  });

  test('the fallback keeps only the line whose cwd is the run own worktree', () => {
    const section = waitSection();
    expect(section).toContain(
      "2. Write a pattern anchored at the start of the step's arguments as `ps` shows them, with one character in brackets,",
    );
    expect(section).toContain(
      "and keep only the lines whose `readlink /proc/<pid>/cwd` is the real path of the run's own worktree: other agents run the same step from their own worktrees.",
    );
    expect(section).toContain('The brackets keep the search from matching itself, and the anchor keeps it from matching the shell that started the step,');
  });

  test('the fallback says what to do with one, zero and several lines, and where the output is', () => {
    const section = waitSection();
    expect(section).toContain('3. Act on the lines printed.');
    expect(section).toContain('One line: wait on that PID with the same slices, then read the output from the file the tool named.');
    expect(section).toContain('Zero lines: the step has ended; read the output from the file the tool named.');
    expect(section).toContain(
      "More than one line: the step was started more than once in the run's own worktree; wait on each PID in turn, then read every file the tool named.",
    );
  });

  test('the background form keeps its log and pidfile outside the worktree', () => {
    expect(waitSection()).toContain(
      '`( <cmd>; echo "exit=$?" ) > <log> 2>&1 & echo $! > <pidfile>`, with `<log>` and `<pidfile>` outside the worktree (for example in the session scratchpad), so they stay out of `git status` and of a `git add`,',
    );
  });

  const psExample = () => waitSection().match(/```sh (w=\$\(cd <worktree> && pwd -P\); .*?; done) ```/)?.[1];

  test('the example ps pattern picks the step as ps shows it, not the search or the shell that started it', () => {
    const example = psExample();
    expect(example).toBeDefined();
    const pattern = example.match(/grep -E '([^']+)'/)?.[1];
    expect(pattern).toBe('^ *[0-9]+ [b]ash scripts/heavy\\.sh ');
    const cases = [
      ['4173493 bash scripts/heavy.sh --class build scripts/check-verdict.sh', true],
      ['  73493 bash scripts/heavy.sh --class build scripts/check-verdict.sh', true],
      [`4173490 /bin/bash -c source snapshot.sh && eval 'cd /w && scripts/heavy.sh --class build scripts/check-verdict.sh'`, false],
      [`4173500 grep -E ^ *[0-9]+ [b]ash scripts/heavy\\.sh `, false],
      [`4173501 /bin/bash -c w=$(cd /w && pwd -P); ps -eo pid,args | grep -E '^ *[0-9]+ [b]ash scripts/heavy\\.sh '`, false],
      ['4173502 scripts/heavy.sh --class build scripts/check-verdict.sh', false],
      ['4173503 bash scripts/heavy.shx --class build', false],
    ];
    for (const [line, expected] of cases) {
      const run = spawnSync('grep', ['-Eq', pattern], { input: `${line}\n` });
      expect([line, run.status === 0]).toEqual([line, expected]);
    }
  });

  test.runIf(process.platform === 'linux')(
    'the example command, run live with the same step in two worktrees, prints only the own one, then nothing once it ended',
    async () => {
      const example = psExample();
      expect(example).toBeDefined();
      const typed = ['--class', 'build', 'scripts/check-verdict.sh'];
      const dirs = [mkdtempSync(join(tmpdir(), 'wait-own-')), mkdtempSync(join(tmpdir(), 'wait-other-'))];
      const children = [];
      try {
        for (const dir of dirs) {
          mkdirSync(join(dir, 'scripts'));
          // The fake step waits with a bash builtin on a FIFO opened read-write (it never blocks on open and never
          // receives data): no child process, so there is no fork window in which a second row carries the same
          // command line and working directory.
          spawnSync('mkfifo', [join(dir, 'wait.fifo')]);
          writeFileSync(join(dir, 'scripts', 'heavy.sh'), '#!/usr/bin/env bash\nread -t 60 <> wait.fifo\n:\n', { mode: 0o755 });
          children.push(spawn('scripts/heavy.sh', typed, { cwd: dir, detached: true, stdio: 'ignore' }));
        }
        const cmdline = (pid) => {
          try {
            return readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').filter(Boolean).join(' ');
          } catch {
            return '';
          }
        };
        const shown = `bash scripts/heavy.sh ${typed.join(' ')}`;
        for (let i = 0; i < 100 && !children.every((child) => cmdline(child.pid) === shown); i += 1) {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        // ps shows the script by its interpreter, not as typed.
        expect(children.map((child) => cmdline(child.pid))).toEqual([shown, shown]);
        const run = () => spawnSync('bash', ['-c', example.replace('<worktree>', dirs[0])], { encoding: 'utf8' }).stdout;
        expect(run()).toBe(`${children[0].pid} ${shown}\n`);
        for (const child of children) process.kill(-child.pid, 'SIGKILL');
        await Promise.all(children.map((child) => (child.exitCode !== null || child.signalCode !== null ? null : new Promise((resolve) => child.once('exit', resolve)))));
        expect(run()).toBe('');
      } finally {
        for (const child of children) {
          try {
            process.kill(-child.pid, 'SIGKILL');
          } catch {
            // already gone
          }
        }
        for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  test('the run delivers one report and the interactive/headless distinction does not apply', () => {
    const section = waitSection();
    expect(section).toContain('An agent run (developer, tester, adversarial reviewer, planner) delivers exactly one report, as the last action of the run,');
    expect(section).toContain('written after every step it started has ended.');
    expect(section).toContain('The interactive/headless distinction does not apply to agent waits.');
    expect(section).toContain(
      "The session's own waits (the interactive session that runs the pipeline waiting for an agent's completion notification) are unchanged.",
    );
  });

  test.each(['developer', 'tester', 'adversarial-reviewer'])('%s points to the bounded wait section', (name) => {
    expect(agent(name)).toContain(
      'as the bounded wait of the multi-agent-workflow skill, section "One report and bounded waits", says.',
    );
  });

  test('an incomplete report is continued, not answered', () => {
    const section = waitSection();
    expect(section).toContain('When an agent report says a step is still running, or the report is missing, the report is incomplete:');
    expect(section).toContain(
      'the session checks the step itself, then continues the work with the rules of "Fresh agent instead of a resume".',
    );
    expect(skill()).not.toContain('waiting on its own background work');
  });

  test('the developer pushes after every stage', () => {
    const text = agent('developer');
    const stages = [
      '1. the first commit (the first working slice of the implementation), with the draft PR opened at once;',
      '2. the implementation;',
      '3. the tests;',
      '4. the mutation round;',
      '5. each point fixed when a PR comes back.',
    ].map((stage) => text.indexOf(stage));
    expect(stages[0]).toBeGreaterThan(-1);
    expect([...stages].sort((x, y) => x - y)).toEqual(stages);
    expect(new Set(stages).size).toBe(5);
    expect(text).toContain('Commit and push after each of these stages, in this order:');
    expect(text).toContain('At each push, update the PR description with what is done and what is not.');
  });

  test('work-in-progress commits skip CI, the hand-off commit does not', () => {
    const text = agent('developer');
    expect(text).toContain('A work-in-progress commit may carry `[skip ci]` in its subject.');
    expect(text).toContain('The commit you hand off never carries `[skip ci]`, so CI runs on the head that is reviewed;');
    expect(text).toContain('no `[skip ci]` commit goes on top of a head that is already reviewed.');
    expect(text).toContain('a fix of a work-in-progress commit is a normal commit,');
  });

  test('a skip-ci head at hand-off gets an empty commit, and the whole head message is checked', () => {
    const text = agent('developer');
    expect(text).toContain('If the last stage left a `[skip ci]` commit as the head');
    expect(text).toContain('add an empty hand-off commit (`git commit --allow-empty`) with no CI skip marker.');
    expect(text).toContain('Before the report, check the whole message of the head commit, not only its subject:');
    expect(text).toContain(
      'GitHub skips CI when the message contains, anywhere, `[skip ci]`, `[ci skip]`, `[no ci]`, `[skip actions]` or `[actions skip]`, or a `skip-checks: true` trailer.',
    );
    expect(text).toContain(
      'The text of these markers is never written in a commit message, not even quoted, other than as the marker of a work-in-progress commit:',
    );
    expect(text).not.toContain('--format=%s');
  });

  test('the hand-off check finds every CI skip marker anywhere in the message', () => {
    const command = agent('developer').match(/`git log -1 --format=%B \| grep -Ei '([^']+)'` prints nothing\./)?.[1];
    expect(command).toBeDefined();
    const cases = [
      ['fix: a change [skip ci]', true],
      ['fix: a change\n\nBody text [ci skip] here', true],
      ['fix: a change\n\n[no ci]', true],
      ['fix: a change [skip actions]', true],
      ['fix: a change [actions skip]', true],
      ['fix: a change [SKIP CI]', true],
      ['fix: a change\n\nskip-checks: true', true],
      ['fix: a change\n\nskip-checks:true', true],
      ['fix: a change\n\nCo-Authored-By: someone\nskip-checks: true', true],
      ['fix: a change', false],
      ['fix: name the CI skip markers in words', false],
      ['fix: skip ci in the docs job', false],
      ['fix: a change\n\nskip-checks: false', false],
      ['fix: a change\n\nNote: skip-checks: true is not set here', false],
      ['fix: a change [skip-ci]', false],
    ];
    for (const [message, expected] of cases) {
      const run = spawnSync('grep', ['-Ei', command], { input: `${message}\n` });
      expect([message, run.status === 0]).toEqual([message, expected]);
    }
  });

  test('the tester never marks its commits skip-ci, and no blank line precedes the long-steps bullet', () => {
    expect(agent('tester')).toContain('Never mark these commits `[skip ci]`: the PR head must run CI.');
    for (const name of ['tester', 'adversarial-reviewer', 'developer']) {
      // `agent()` collapses whitespace, so the blank line is checked on the raw file.
      expect(readFileSync(join(agentsDir, `${name}.md`), 'utf8')).not.toMatch(/\n\n- \*\*Long steps and the report\.\*\*/);
    }
  });

  test('a stopped run is continued from the remote branch', () => {
    expect(agent('developer')).toContain('A run stopped without a report is continued by the coordinating session from what is on the remote branch.');
  });

  test('the hand-off states a clean, pushed worktree', () => {
    const text = agent('developer');
    expect(text).toContain('`git status --porcelain` is empty (ignored files left out)');
    expect(text).toContain('`git log origin/<branch>..HEAD` is empty.');
    expect(text).toContain('The report states both, with the head commit.');
  });

  test.each([
    ['tester', 'Commit and push the tests you write after each stage (each written test, then the QA run), so a stop at the turn cap loses no test.'],
    [
      'adversarial-reviewer',
      'You write no commits: a run stopped without a report is continued by the coordinating session.',
    ],
  ])('%s saves its work at every stage', (name, fragment) => {
    expect(agent(name)).toContain(fragment);
  });

  test('the draft PR and CI wording admits work-in-progress commits without CI', () => {
    const text = agent('developer');
    expect(text).toContain('4. On the first commit (the first working slice of the implementation, which compiles), push the branch and open the draft PR right away,');
    expect(text).toContain('so CI runs on every push except work-in-progress commits marked `[skip ci]`:');
    expect(read(join(root, 'CLAUDE.md'))).toContain('so CI runs on every push except work-in-progress commits marked `[skip ci]`.');
  });
});

describe('image batches and the context of the session that runs the pipeline (#941)', () => {
  const skill = workflowSkill();

  test.each([
    'A visual review that reads screenshots (a periodic UX scan, a baseline review over many stories) gives each agent at most about 45 images, grouped by component family,',
    'and a final pass merges the findings and removes duplicates.',
    'Same images, same resolution, same checks: only the split changes.',
    'Reason: images stay in the context, so the cost of one agent grows with the square of its image count',
  ])('the skill batches the images of a visual review: %s', (fragment) => {
    expect(between(skill, '## Image batches for visual reviews', '## Context of the session')).toContain(fragment);
  });

  test.each([
    'At a merge boundary, with no agent running and a context above about 150k tokens, the session that runs the pipeline first writes its state outside the repository',
    '(pull requests in flight with their head commit, rejection counts per ticket, running agents, open questions, the queue)',
    'and then asks the maintainer to compact the conversation.',
    'It never asks for a full clear while agents are running: a clear loses them',
  ])('the skill saves the state before a compaction: %s', (fragment) => {
    expect(between(skill, '## Context of the session that runs the pipeline', '## Quality measures')).toContain(fragment);
  });
});

describe('quality measures (#941)', () => {
  const skill = workflowSkill();
  const escaped = between(skill, '### Escaped defects', '### First-pass rate');
  const firstPass = between(skill, '### First-pass rate', '## QA before closing');

  test('the section has its two subsections, in order', () => {
    expect(skill.indexOf('## Quality measures')).toBeGreaterThan(-1);
    expect(skill.indexOf('### Escaped defects')).toBeGreaterThan(skill.indexOf('## Quality measures'));
    expect(skill.indexOf('### First-pass rate')).toBeGreaterThan(skill.indexOf('### Escaped defects'));
  });

  test.each([
    'An escaped defect is a defect found after merge in code already merged on `main` (product code, scripts, tests or workflows), whoever finds it',
    "(another ticket's QA or review, a downstream consumer report, a release check), traced to the pull request that introduced it.",
    'Not counted: a limitation declared in the "Out of scope" of the origin ticket, and a requested change of behaviour.',
  ])('the skill defines an escaped defect: %s', (fragment) => {
    expect(escaped).toContain(fragment);
  });

  test.each([
    'each such issue carries the label `escaped-defect` and a line `Origin: #<PR>` in its Context.',
    'A defect counts for its origin pull request if it is reported before 10 further pull requests are merged after it (equal exposure).',
    'A window is 10 consecutive merged pull requests.',
    'The baseline is the window of the 10 pull requests merged immediately before the pull request of #941, which introduced these measures.',
    'The count is reviewed at every periodic flow review (every 10 merged pull requests) in the internal pipeline record.',
    'A defect whose origin cannot be traced to one pull request is recorded with `Origin: unknown`, not counted in a window, and listed at the periodic review.',
  ])('the skill states how escaped defects are counted: %s', (fragment) => {
    expect(escaped).toContain(fragment);
  });

  test.each([
    '**Rollback rule.** When the count of a window after the change exceeds the baseline',
    '(checked provisionally at each periodic review, since the count can only grow, and final once 10 pull requests are merged after the last one of the window),',
    'every measure in the list "Measures under watch" returns to its previous text and the maintainer is asked before it is applied again.',
    'Measures under watch, each with its previous text:',
    '- the standard-tier allowance for review ("Review tier by risk"); previous text: the most capable tier by default, the standard tier only on an explicitly low-risk ticket;',
    '- the fresh agent rule ("Fresh agent instead of a resume"); previous text: resumes allowed.',
  ])('the skill states the rollback rule: %s', (fragment) => {
    expect(escaped).toContain(fragment);
  });

  test.each([
    'The first-pass rate is the share of merged pull requests of a window (10 consecutive merged pull requests, as above) that had no QA rejection and no review rejection,',
    'counted as in `CLAUDE.md` step 2.5: red CI is not a rejection;',
    'a pull request with a QA rejection only, or a review rejection only, is not a first pass;',
    'a pull request merged through the missing-tests exception is not a first pass.',
    'The baseline is the rate of the pull requests merged before this rule, recorded outside the repository (no figure in the repository).',
    'Goal: the rate rises while escaped defects do not.',
    '**Review rule.** If the rate of the first full window after #941 is not above the baseline,',
    'the periodic flow review proposes changes to the "Risk signals" of `planner.md` to the maintainer.',
  ])('the skill defines the first-pass rate: %s', (fragment) => {
    expect(firstPass).toContain(fragment);
  });

  test.each([
    'Baseline labelling: when the pull request of #941 is merged, the issues already opened for defects in the code of the 10 pull requests of the baseline window',
    'are labelled retroactively with `escaped-defect` and given the `Origin:` line, under the same definition;',
    'later reports on those pull requests are labelled the same way.',
    'Non-blocking notes of a review, already known before the merge, are not escaped defects.',
  ])('the skill makes the escaped-defect baseline computable: %s', (fragment) => {
    expect(escaped).toContain(fragment);
  });

  test.each([
    'When a pull request is closed and another one is opened on the same ticket, rejections are counted per ticket, as in step 2.5:',
    'the merged pull request is a first pass only if no pull request of its ticket had a QA rejection or a review rejection.',
  ])('the first-pass rate counts rejections per ticket: %s', (fragment) => {
    expect(firstPass).toContain(fragment);
  });

  test('the first-pass baseline is not a figure in the repository', () => {
    expect(firstPass).not.toMatch(/\d+(\.\d+)?\s*%/);
  });
});

// #960: first-round rules (size estimate, a named test per criterion, pre-mortem, unstable tests and review notes,
// incremental UX scan, size bands and test gaps). Additions only: the #941 assertions above stay as they are.
describe('size estimate in planner.md', () => {
  const text = agent('planner');
  const stepFour = between(text, '4. **Ticket size', '5. **Do not create');
  const format = between(text, '## Ticket format', '## Rules');

  test.each([
    '**Size estimate.** The planner estimates the non-generated lines of the diff',
    '(production code, tests, stories, documentation and rule files; not lockfiles, test snapshots, visual baseline images or other generated files)',
    'and writes the estimate in the "Technical notes" of the ticket.',
    'The count is added plus removed lines, generated files left out.',
    'At 400 lines or more it splits the ticket into parts verifiable separately, or writes "More than one round expected" with the reason.',
    'it is not rewritten in bulk, the planner adds the estimate (and the named tests of "Rules") when it touches the ticket',
  ])('step 4 states the size estimate: %s', (fragment) => {
    expect(stepFour).toContain(fragment);
  });

  test('the ticket format has an "Estimated size" line in "Technical notes"', () => {
    expect(between(format, '## Technical notes', '## Edge cases')).toContain('- Estimated size:');
  });
});

describe('a named test per criterion', () => {
  const planner = agent('planner');
  const tester = agent('tester');
  const developer = agent('developer');

  test('planner.md keeps the verifiable-criterion rule and follows it with the named-test rule', () => {
    const rule = 'Every acceptance criterion must be verifiable with an automated test.';
    expect(planner).toContain(rule);
    expect(planner).toContain(
      'Two exceptions: the design-principles line ("none applicable") has no test, and a non-regression criterion names the existing suite or test that protects it.',
    );
    expect(planner).toContain(
      `${rule} Every acceptance criterion names the test that verifies it (file and test name, existing or to be written); a criterion on logic (risk signal 1) also names the mutation that test must kill.`,
    );
  });

  test('the criterion template of the ticket format shows the "Test:" part', () => {
    const criteria = between(planner, '## Acceptance criteria', '## Smoke test');
    expect(criteria).toContain('then <verifiable result> — Test: <file and test name>');
    expect(criteria).toContain('(for a criterion on logic: also the mutation that test must kill)');
  });

  test.each([
    '**Criterion → test map.** Before the QA run (before step 3), build the map criterion → test from the ticket and the pull request:',
    'check that each named test exists and asserts its criterion;',
    'a missing or non-covering test is written by the tester, as above, and marked as such in the map.',
    'When a test is missing in a path where the tester cannot write (for example `scripts/*.test.*`), the tester reports it as a QA FAILED point and the developer writes the test; the tester\'s write permissions are not widened.',
    'Report the map in both outcomes (QA PASSED and QA FAILED).',
  ])('tester.md builds the criterion → test map: %s', (fragment) => {
    expect(between(tester, '## How you work', '## Language')).toContain(fragment);
    expect(tester.indexOf(fragment)).toBeLessThan(tester.indexOf('3. Run, in this order:'));
  });

  test('tester.md reports the map in both outcomes', () => {
    const outcome = between(tester, '## Outcome', '## Machine load');
    expect(outcome).toContain('- **QA PASSED**: number of e2e tests run/passed/failed; the criterion → test map');
    expect(outcome).toContain('- **QA FAILED**: the criterion → test map, then a numbered list of problems.');
  });

  test('developer.md step 6 includes every mutation named by the ticket criteria, each in the table', () => {
    const stepSix = between(developer, '6. **Targeted mutations before hand-off.**', '7. Run');
    expect(stepSix).toContain("The round includes every mutation named by the ticket's criteria, each in the table.");
    expect(stepSix).toContain('Put the "mutation → test that kills it" table in the report.');
  });

  test('adversarial-reviewer.md step 5 still chooses its mutations independently', () => {
    expect(agent('adversarial-reviewer')).toContain(
      'choose your step 5 mutations independently, without reading it first.',
    );
  });
});

describe('pre-mortem', () => {
  const planner = agent('planner');
  const signals = between(planner, '## Risk signals', '## Ticket format');
  const skill = workflowSkill();
  const section = between(skill, '## Pre-mortem', '## The adversarial reviewer must REALLY be invoked');

  test('signal 4 keeps its sentence and adds the pre-mortem for scripts with processes, signals, locks or state', () => {
    expect(signals).toContain(
      '4. **Delicate logic** (concurrency, signals and processes, file restore, focus and accessibility) → the "Technical notes" state that the review runs at the most capable tier from the first round.',
    );
    expect(signals).toContain(
      'When the delicate logic is processes, signals, locks or state in scripts, the ticket also gets a pre-mortem before development (`multi-agent-workflow` skill (`.claude/skills/multi-agent-workflow/SKILL.md`), "Pre-mortem").',
    );
  });

  test('signal 5 is public legal or commercial text, with the pre-mortem as its countermeasure', () => {
    const five = signals.slice(signals.indexOf('5. **Public legal or commercial text**'));
    expect(five).toContain(
      '5. **Public legal or commercial text** (licence terms, terms of sale, privacy, pricing, claims about the product on the public site or in the published packages)',
    );
    expect(five).toContain(
      '→ the ticket gets a pre-mortem before development (`multi-agent-workflow` skill, "Pre-mortem").',
    );
  });

  test.each([
    'Only for tickets with the two pre-mortem signals of `planner.md`',
    'Before the developer starts, the adversarial-reviewer, at the most capable tier, reads the ticket and the code it will touch and lists the ways the change can break:',
    'a numbered list, each point with a concrete scenario and a check a test can make.',
    'published as a comment on the ticket, in neutral English (or returned for publication when `gh` is blocked).',
    'Every point becomes an acceptance criterion of the ticket, with its named test (`planner.md`, "Rules"), before the developer starts.',
    'The planner, run again on the ticket, writes the criteria and updates the "Estimated size" line; when the estimate is 400 lines or more, the splitting rule of `planner.md` step 4 applies.',
    'A point that would change the scope or needs a product decision becomes a question for the maintainer (signal 3), not a criterion.',
    'A pre-mortem is not a rejection and does not enter the counts of `CLAUDE.md` step 2.5.',
    'The first review of the pull request checks the pre-mortem criteria like any other.',
  ])('the skill section "Pre-mortem" states: %s', (fragment) => {
    expect(section).toContain(fragment);
  });

  test('the section "Order, without skipping steps" shows the pre-mortem step', () => {
    expect(between(skill, '## Order, without skipping steps', '## Pre-mortem')).toContain(
      'For a ticket with the pre-mortem signals of `planner.md`, a pre-mortem comes before the developer starts',
    );
  });

  test('adversarial-reviewer.md has a section for the run on a ticket and points to the skill', () => {
    const run = between(agent('adversarial-reviewer'), '## Pre-mortem (before implementation)', '## Outcome');
    expect(run).toContain(
      'instead of a pull request, before the developer starts. No code is written and there is no rejection outcome:',
    );
    expect(run).toContain('the outcome is a numbered list of the ways the change can break');
    expect(run).toContain('`multi-agent-workflow` skill, section "Pre-mortem"');
  });

  test('CLAUDE.md step 1 points to the pre-mortem', () => {
    expect(between(read(join(root, 'CLAUDE.md')), '1. **planner**', '2. For each ticket, in dependency order:')).toContain(
      'For a ticket with the pre-mortem signals of `planner.md`, the adversarial-reviewer first lists on the ticket the ways it can break, and those points become acceptance criteria before the developer starts (`multi-agent-workflow` skill (`.claude/skills/multi-agent-workflow/SKILL.md`), "Pre-mortem").',
    );
  });
});

describe('unstable tests and review notes', () => {
  const skill = workflowSkill();
  const section = between(skill, '## Unstable tests and review notes', '## Context of the session');

  test.each([
    'A ticket for an unstable test is opened only on evidence from CI: at least two distinct CI runs fail the same test (same file, line and title),',
    'on at least two different branches or on `main`, and the ticket links the log of each run.',
    'A run counts when the test fails at least one attempt, so a test reported "flaky" after a passing retry counts.',
    'A timeout seen only locally on files the change did not touch counts only when the same test repeats in two different deliveries (two different tickets).',
    'A test that fails in every attempt on one branch only is a defect of that branch, not an unstable test.',
    'A test that the branch adds or changes, or a test in a file the branch touches, that fails at least one attempt on that branch is a defect of that branch, whatever the count: it is fixed in that pull request, not tracked as an unstable test.',
    'The threshold is an operational rule, applied from merge.',
  ])('the skill states the unstable-test threshold: %s', (fragment) => {
    expect(section).toContain(fragment);
  });

  test.each([
    'Low-severity review notes never become individual tickets:',
    'they are added to the one open collector ticket for review notes (created when none is open),',
    'each with its pull request, file and line, and a mark when the note points to a possible real defect.',
    'The follow-up of non-blocking points in `CLAUDE.md` step 2.5 is an entry in that collector ticket.',
    'An entry marked as a possible real defect is checked by the coordinating session when the pull request is merged; when the defect is confirmed, the entry leaves the collector ticket and gets its own ticket.',
    '`planner.md` (Rules) and `.claude/skills/verify-and-merge/SKILL.md` §6 point to this section.',
  ])('the skill states the collector-ticket rule: %s', (fragment) => {
    expect(section).toContain(fragment);
  });

  test('planner.md (Rules) and verify-and-merge.md §6 point to the section', () => {
    expect(between(agent('planner'), '## Rules', 'Return to the coordinating session')).toContain(
      '"Unstable tests and review notes" section of the `multi-agent-workflow` skill',
    );
    expect(between(read(join(skillsDir, 'verify-and-merge', 'SKILL.md')), '## 6. Verification comment and merge', '```bash')).toContain(
      '(`multi-agent-workflow` skill, "Unstable tests and review notes"), never to individual tickets.',
    );
  });

  test('CLAUDE.md step 2.5 keeps its follow-up sentence and adds the collector entry', () => {
    const claude = between(read(join(root, 'CLAUDE.md')), 'Non-blocking behaviour points of that rejection', '3. **Merge**');
    expect(claude).toContain(
      'Non-blocking behaviour points of that rejection become a follow-up ticket: they are not ignored.',
    );
    expect(claude).toContain(
      'That follow-up is an entry in the review-notes collector ticket (`multi-agent-workflow` skill, "Unstable tests and review notes").',
    );
    expect(claude).toContain(
      'An entry marked as a possible real defect is checked by the coordinating session when the pull request is merged; when the defect is confirmed, the entry leaves the collector ticket and gets its own ticket.',
    );
    expect(workflowSkill()).toContain(
      'non-blocking behaviour points become a follow-up ticket. That follow-up is an entry in the review-notes collector ticket ("Unstable tests and review notes" below).',
    );
  });
});

describe('UX scan', () => {
  const skill = workflowSkill();
  const section = between(skill, '## UX scan', '## Unstable tests and review notes');

  test('the section sits next to "Image batches for visual reviews"', () => {
    expect(skill.indexOf('## UX scan')).toBeGreaterThan(skill.indexOf('## Image batches for visual reviews'));
    expect(skill.indexOf('## UX scan')).toBeLessThan(skill.indexOf('## Context of the session that runs the pipeline'));
  });

  test.each([
    'A UX scan is incremental: it covers the visual baselines changed since the last scan, plus the showcase stories, in the image batches of the section above.',
    'It runs when at least 40 distinct baselines have changed since the last scan, or in the pull request that changes more than 40',
    "(the scan then covers that pull request's baselines, and the counter restarts from its merge commit).",
    'No full scan while 15 or more tickets opened by scans are open; after that, at most one full scan every 60 merged pull requests.',
    'At most 10 tickets per scan; further improvements go into one collector ticket, not dropped.',
    'Tickets opened by a scan carry the label `ux-scan`, so the count is `gh issue list --label ux-scan --state open`.',
    'The commit of the last scan is kept in the internal pipeline record.',
    'These figures are initial values, re-checked at the next periodic flow review.',
  ])('the skill states: %s', (fragment) => {
    expect(section).toContain(fragment);
  });

  test('"Measures under watch" lists the UX scan and the unstable-test threshold, each with its previous text', () => {
    const watch = between(skill, 'Measures under watch, each with its previous text:', '### First-pass rate');
    expect(watch).toContain(
      '- the incremental UX scan with its trigger and caps ("UX scan"); previous text: a full UX scan at a fixed cadence of merged pull requests, with no cap on the tickets it opens;',
    );
    expect(watch).toContain(
      '- the threshold for opening a ticket on an unstable test ("Unstable tests and review notes"); previous text: no threshold, a ticket for any unstable test observed;',
    );
  });
});

describe('size bands and test gaps', () => {
  const skill = workflowSkill();
  const firstPass = between(skill, '### First-pass rate', '### Size bands and test gaps');
  const section = between(skill, '### Size bands and test gaps', '## QA before closing');

  test('the subsection comes after "First-pass rate", whose text is unchanged', () => {
    expect(firstPass).toContain('Goal: the rate rises while escaped defects do not.');
    expect(section).not.toBe('');
  });

  test.each([
    'the first-pass rate per size band of the diff, with the size counted as added plus removed lines, generated files left out, as in `planner.md` step 4: under 150, 150-399, 400-999, 1000 and over;',
    'the share of first review rejections of a ticket that contain at least one `test gap` point',
    'Goal: below one in four.',
    'Two measures, both compared at the next periodic flow review:',
  ])('the subsection defines: %s', (fragment) => {
    expect(section).toContain(fragment);
  });

  test('the subsection has no percentage figure', () => {
    expect(section).not.toMatch(/\d+(\.\d+)?\s*%/);
  });
});

// ---- skill layout, first citations and permissions (pipeline tooling) ----

const SKILL_NAMES = [
  'dnd-virtual-table',
  'hook-and-floorplan-architecture',
  'multi-agent-workflow',
  'storybook-and-wcag-review',
  'test-harness-spec',
  'verify-and-merge',
];
const DESCRIPTION_CAP = 1536;

/**
 * The layout check: entries are `{ path, content }` with the path relative to `.claude/skills/`. Returns the problems.
 * Every entry must be `<folder>/SKILL.md`, opening on line 1 with `---`, with `name` equal to the folder and a
 * `description` of at most DESCRIPTION_CAP characters.
 */
const skillLayoutProblems = (entries) => {
  const problems = [];
  for (const { path, content } of entries) {
    const parts = path.split('/');
    if (parts.length !== 2 || parts[1] !== 'SKILL.md') {
      problems.push(`${path}: not <name>/SKILL.md`);
      continue;
    }
    const lines = content.split('\n');
    if (lines[0] !== '---') {
      problems.push(`${path}: frontmatter not on line 1`);
      continue;
    }
    const end = lines.indexOf('---', 1);
    if (end === -1) {
      problems.push(`${path}: frontmatter not closed`);
      continue;
    }
    const field = (key) => lines.slice(1, end).find((l) => l.startsWith(`${key}:`))?.slice(key.length + 1).trim();
    if (field('name') !== parts[0]) problems.push(`${path}: name differs from the folder`);
    const description = field('description');
    if (!description) problems.push(`${path}: description missing`);
    else if (description.length > DESCRIPTION_CAP) problems.push(`${path}: description too long`);
  }
  return problems;
};

const skillEntry = (folder, { name = folder, description = 'A skill.', lead = '' } = {}) => ({
  path: `${folder}/SKILL.md`,
  content: `${lead}---\nname: ${name}\ndescription: ${description}\n---\n\n# Body\n`,
});

describe('skill layout', () => {
  const listSkillFiles = (dir, prefix = '') =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? listSkillFiles(join(dir, entry.name), `${prefix}${entry.name}/`)
        : [{ path: `${prefix}${entry.name}`, content: readFileSync(join(dir, entry.name), 'utf8') }],
    );

  test('every skill is a folder with a SKILL.md whose frontmatter names it', () => {
    const entries = listSkillFiles(join(root, '.claude', 'skills'));
    expect(entries.map((e) => e.path).sort()).toEqual(SKILL_NAMES.map((n) => `${n}/SKILL.md`));
    expect(skillLayoutProblems(entries)).toEqual([]);
  });

  test.each([
    ['a valid folder', [skillEntry('x')], 0],
    ['a flat .claude/skills/x.md', [{ path: 'x.md', content: skillEntry('x').content }], 1],
    ['a SKILL.md without frontmatter', [{ path: 'x/SKILL.md', content: '# Body\n' }], 1],
    ['frontmatter not on line 1', [skillEntry('x', { lead: '\n' })], 1],
    ['name different from the folder', [skillEntry('x', { name: 'y' })], 1],
    ['description missing', [{ path: 'x/SKILL.md', content: '---\nname: x\n---\n' }], 1],
    ['frontmatter not closed', [{ path: 'x/SKILL.md', content: '---\nname: x\ndescription: d\n' }], 1],
    ['description empty', [{ path: 'x/SKILL.md', content: '---\nname: x\ndescription:\n---\n' }], 1],
    ['description made only of spaces', [{ path: 'x/SKILL.md', content: '---\nname: x\ndescription:    \n---\n' }], 1],
    ['description over the cap', [skillEntry('x', { description: 'a'.repeat(DESCRIPTION_CAP + 1) })], 1],
    ['description exactly at the cap', [skillEntry('x', { description: 'a'.repeat(DESCRIPTION_CAP) })], 0],
    ['a folder with a file not named SKILL.md', [{ path: 'x/readme.md', content: skillEntry('x').content }], 1],
    ['a nested folder', [{ path: 'x/y/SKILL.md', content: skillEntry('x').content }], 1],
  ])('skill layout check: %s', (_label, entries, count) => {
    expect(skillLayoutProblems(entries)).toHaveLength(count);
  });
});

/** The first citation of each skill (``the `<name>` skill``) in the text must carry its path in parentheses. */
const citationProblems = (text, names = SKILL_NAMES) => {
  const problems = [];
  for (const name of names) {
    const match = new RegExp(`\`${name}\`\\s+skill\\b`).exec(text);
    if (!match) continue;
    const after = text.slice(match.index + match[0].length);
    const path = `.claude/skills/${name}/SKILL.md`;
    if (!after.startsWith(` (\`${path}\`)`)) problems.push(`${name}: first citation without its path`);
    if (!existsSync(join(root, path))) problems.push(`${name}: cited path does not exist`);
  }
  return problems;
};

describe('skill citations', () => {
  const ruleFiles = [
    'CLAUDE.md',
    ...readdirSync(agentsDir).filter((f) => f.endsWith('.md')).map((f) => `.claude/agents/${f}`),
    ...SKILL_NAMES.map((n) => `.claude/skills/${n}/SKILL.md`),
  ];

  test('the rule files include CLAUDE.md and the six SKILL.md', () => {
    expect(ruleFiles).toContain('CLAUDE.md');
    expect(SKILL_NAMES).toHaveLength(6);
    for (const n of SKILL_NAMES) expect(ruleFiles).toContain(`.claude/skills/${n}/SKILL.md`);
  });

  test.each(ruleFiles)('%s cites each skill with its path at its first mention', (file) => {
    expect(citationProblems(readFileSync(join(root, file), 'utf8'))).toEqual([]);
  });

  const withPath = '`multi-agent-workflow` skill (`.claude/skills/multi-agent-workflow/SKILL.md`)';
  test.each([
    ['the first citation carries the path', `See the ${withPath}.`, 0],
    ['the first citation has no path', 'See the `multi-agent-workflow` skill.', 1],
    ['the first citation wraps across lines', 'See the `multi-agent-workflow`\nskill (`.claude/skills/multi-agent-workflow/SKILL.md`).', 0],
    ['a later citation keeps the short form', `See the ${withPath}, and the \`multi-agent-workflow\` skill again.`, 0],
    ['only a later citation has the path', `See the \`multi-agent-workflow\` skill, then the ${withPath}.`, 1],
    ['no citation at all', 'Nothing here.', 0],
  ])('citation check: %s', (_label, text, count) => {
    expect(citationProblems(text)).toHaveLength(count);
  });

  test('a cited skill whose file is missing is reported', () => {
    expect(citationProblems('See the `ghost` skill (`.claude/skills/ghost/SKILL.md`).', ['ghost'])).toEqual([
      'ghost: cited path does not exist',
    ]);
  });
});

describe('.claude/settings.json', () => {
  const settings = JSON.parse(readFileSync(join(root, '.claude', 'settings.json'), 'utf8'));

  test('does not allow the commands the rules forbid', () => {
    expect(settings.permissions.allow).not.toContain('Bash(npm run check)');
    expect(settings.permissions.allow).not.toContain('Bash(npm run test:e2e)');
  });

  test('registers the gh command-form hook', () => {
    const entries = settings.hooks.PreToolUse;
    expect(entries).toHaveLength(1);
    expect(entries[0].matcher).toBe('Bash');
    const [hook] = entries[0].hooks;
    expect(entries[0].hooks).toHaveLength(1);
    expect(hook.type).toBe('command');
    expect(hook.if).toBe('Bash(gh *)');
    expect(hook.command).toBe('node');
    expect(hook.args).toEqual(['${CLAUDE_PROJECT_DIR}/scripts/hooks/gh-command-form.mjs']);
    expect(hook.timeout).toBeGreaterThan(0);
    expect(hook.timeout).toBeLessThanOrEqual(10);
    expect(existsSync(join(root, 'scripts', 'hooks', 'gh-command-form.mjs'))).toBe(true);
  });
});
