// The agent definitions in .claude/agents/ encode workflow rules (worktrees, scope, CI watching, turns, the
// heavy-step queue). This test greps each file for each rule so that a rule cannot silently disappear.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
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

  test('about 5 turns left: push and deliver the report', () => {
    expect(text).toContain('When about 5 turns are left, push what you have and deliver the full report');
  });
});

describe('tester.md and adversarial-reviewer.md', () => {
  test.each(['tester', 'adversarial-reviewer'])('%s removes only its own worktree', (name) => {
    const text = agent(name);
    expect(text).toContain('Remove ONLY the worktree you created yourself');
    expect(text).toContain('never touch other worktrees in `.claude/worktrees/`');
  });

  test.each(['tester', 'adversarial-reviewer'])('%s delivers the report when about 5 turns are left', (name) => {
    expect(agent(name)).toContain(
      'When about 5 turns are left, stop checking and deliver the report with what was verified and what was not',
    );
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

describe('heavy steps go through scripts/heavy.sh', () => {
  test.each(['developer', 'tester', 'adversarial-reviewer'])('%s states the queue rule', (name) => {
    const text = agent(name);
    expect(text).toContain('Heavy steps (Storybook build, full unit suite, `npm run check`, e2e, visual, Docker) run through');
    expect(text).toContain('`scripts/heavy.sh` (`--class build` or `--class e2e`)');
    expect(text).toContain('exit code 75 means the step did not run');
    expect(text).toContain('Locally run only the tests touched by the change');
    expect(text).toContain('Every agent stops the servers and containers it started');
  });

  test('the developer runs npm run check through the queue', () => {
    expect(agent('developer')).toContain('`scripts/heavy.sh --class build npm run check`');
  });

  test('no agent definition points at a path outside the repository for the queue', () => {
    for (const name of ['developer', 'tester', 'adversarial-reviewer', 'planner']) {
      expect(agent(name)).not.toMatch(/scratchpad\/heavy\.sh|\/tmp\/claude/);
    }
  });
});

describe('the local verdict of npm run check (scripts/check-verdict.sh)', () => {
  const skill = read(join(root, '.claude', 'skills', 'verify-and-merge.md'));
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

  test('no longer gives a fixed load of 8 as the limit for heavy steps', () => {
    expect(text).not.toMatch(/\b(below|above) 8\b/);
    expect(text).not.toContain('check `uptime`');
  });

  test('states the worktree setup rule', () => {
    expect(text).toContain('In a new git worktree the first step is `scripts/worktree-setup.sh` (never symlink `node_modules`)');
  });
});

describe('rule files', () => {
  const dirs = [join(root, '.claude', 'skills'), agentsDir];
  const files = dirs.flatMap((dir) =>
    existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => join(dir, f)) : [],
  );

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
  const skill = read(join(root, '.claude', 'skills', 'multi-agent-workflow.md'));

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
    expect(read(join(root, '.claude', 'skills', 'verify-and-merge.md'))).toContain(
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
    const firstPush = text.indexOf('4. On the first commit, push the branch and open the draft PR right away');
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
  const skill = read(join(root, '.claude', 'skills', 'storybook-and-wcag-review.md'));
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
