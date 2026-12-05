// The agent definitions in .claude/agents/ encode workflow rules (worktrees, scope, CI watching, turns, the
// heavy-step queue). This test greps each file for each rule so that a rule cannot silently disappear.
import { spawnSync } from 'node:child_process';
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

  test('CLAUDE.md closes a second rejection made only of missing tests without stopping', () => {
    expect(claude).toContain('**Exception (maintainer decision, 2026-12-05)**');
    expect(claude).toContain('ALL three conditions hold');
    expect(claude).toContain('EVERY blocking point is a missing test');
    expect(claude).toContain('re-applies every mutation the adversarial-reviewer reported (apply it, run the test, restore)');
    expect(claude).toContain('(mutation → test that kills it)');
    expect(claude).toContain('without asking the maintainer and without a further adversarial-reviewer round');
  });

  test('CLAUDE.md still stops for a behaviour defect, a product or design decision or a security doubt', () => {
    expect(claude).toContain(
      'If even one blocking point is a behaviour defect, a product or design decision, or a security doubt, stop and ask the maintainer',
    );
    expect(claude).toContain("The tester's limit and the counting rules below are unchanged");
  });

  test('the multi-agent-workflow skill states the same exception and points to CLAUDE.md step 2.5', () => {
    expect(skill).toContain('Exception (maintainer decision, 2026-12-05)');
    expect(skill).toContain('EVERY blocking point is a missing test');
    expect(skill).toContain('re-applies every reported mutation and confirms each is killed');
    expect(skill).toContain(
      'If any blocking point is a behaviour defect, a product or design decision, or a security doubt, stop and ask the maintainer',
    );
    expect(skill).toContain("The tester's limit is unchanged; see `CLAUDE.md`, step 2.5");
  });

  test('CLAUDE.md and developer.md say the verdict script also re-runs a workspace script npm reports failed without a file', () => {
    const phrase = '(and, once, a workspace test script npm reports failed without naming a file)';
    expect(claude).toContain(phrase);
    expect(agent('developer')).toContain(phrase);
  });
});

describe('the limits of the missing-tests exception (CLAUDE.md step 2.5)', () => {
  const claude = read(join(root, 'CLAUDE.md'));
  const skill = read(join(root, '.claude', 'skills', 'multi-agent-workflow.md'));

  test.each([
    ['CLAUDE.md', claude],
    ['multi-agent-workflow skill', skill],
  ])('%s stops when a reported mutation still survives', (_name, text) => {
    expect(text).toContain('if any reported mutation still survives, stop and ask the maintainer');
  });

  test.each([
    ['CLAUDE.md', claude],
    ['multi-agent-workflow skill', skill],
  ])("%s requires green CI on the head with the new tests and keeps the tester's limit", (_name, text) => {
    expect(text).toContain("CI must be green on the head with the new tests; the tester's limit still applies");
  });
});
