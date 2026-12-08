import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { decide, isEntryPoint, segments } from './gh-command-form.mjs';

const script = join(import.meta.dirname, 'gh-command-form.mjs');
const START = 'run `gh` at the start of the command';

describe('gh command form', () => {
  test.each([
    ['PATH="$HOME/.local/bin:$PATH" gh pr list', 'gh pr list', START],
    ['  PATH=/x gh api user', 'gh api user', START],
    ['GH_PAGER=cat PATH=/x gh pr view 1', 'gh pr view 1', START],
    ['npm test && PATH=/x gh pr checks 1', 'gh pr checks 1', START],
    ['cd ~/projects/repo && gh pr list', 'gh pr list', '-R <owner>/<repo>'],
    ['cd x; gh pr list', 'gh pr list', '-R <owner>/<repo>'],
    ['cd x\ngh pr list', 'gh pr list', '-R <owner>/<repo>'],
    ['cd x && npm test && gh pr list', 'gh pr list', '-R <owner>/<repo>'],
    ['cd x || gh pr list', 'gh pr list', '-R <owner>/<repo>'],
  ])('refuses: %s', (command, corrected, phrase) => {
    const verdict = decide(command);
    expect(verdict.deny).toBe(true);
    expect(verdict.reason).toContain(`\`${corrected}\``);
    expect(verdict.reason.toLowerCase()).toContain(phrase.toLowerCase());
  });

  test.each([
    ['gh pr view 1', false],
    ['gh issue create --body-file x.md', false],
    ['git commit -m "cd a && gh pr view"', false],
    ['git commit -m "x; cd a && gh pr view"', false],
    ['echo "PATH=x gh"', false],
    ['echo "a && PATH=x gh pr"', false],
    ["echo 'cd a; gh pr view'", false],
    ['GH_PAGER=cat gh pr view 1', false],
    ['npm test && gh pr checks 1', false],
    ['git log -1; gh pr list', false],
    ['git log | gh pr comment 1 -F -', false],
    ['cd /tmp', false],
    ['cd /tmp && ls', false],
    ['gh pr view 1 PATH=x', false],
    ['ghost PATH=x gh', false],
    ['PATH=/x ghost run', false],
    ['cd x && ghost run', false],
    ['cdrecord x && gh pr list', false],
    ['PATH=/x ls', false],
    ["gh pr create --body-file - <<'EOF'\n## Smoke test\ncd ~/projects/formrail && gh pr list --limit 1\nEOF", false],
    ['gh pr create --body-file - <<-EOF\n\tcd x && gh pr list\n\tEOF', false],
    ['gh pr create -F - <<"EOF" && echo done\ncd x; gh pr list\nEOF', false],
    ['gh pr create --body-file - <<-EOF\n\tx\n\tEOF\ncd y && gh pr list', true],
    ['gh pr create --body-file - << EOF\ncd x && gh pr list\nEOF', false],
    ['cat <<"EOF"\nx\nEOF\ncd x && gh pr list', true],
    ['cat <<\\EOF\nx\nEOF\ncd x && gh pr list', true],
    ['cat <<EOF;\nx\nEOF\ncd x && gh pr list', true],
    ['cat <<-EOF\n  EOF\ncd x && gh pr list', false],
    ['gh pr create -F - <<EOF\nx\ncd x && gh pr list', false],
    ['cat <<cd\nx\ncd\ngh pr list', false],
    ['cat <<\'X"\'\nb\nX"\ncd x && gh pr list', true],
    ['cat <<', false],
    ['cat <<<"a"\ncd x && gh pr list', true],
    ["gh pr create --body-file - <<'EOF'\nx\nEOF\ncd x && gh pr list", true],
    ['echo "x"; cd a && gh pr list', true],
    ['PATH="/a b" gh pr list', true],
    ["PATH='/a b' gh pr list", true],
    ['cd x && gh', true],
    ['PATH=/x gh', true],
    ['GOPATH=/x gh pr list', false],
    ['', false],
    ['PATH="$HOME/.local/bin:$PATH" gh pr list', true],
    ['cd ~/projects/repo && gh pr list', true],
    ['cd x; gh pr list', true],
    ['  PATH=/x gh api user', true],
  ])('verdict for %s', (command, deny) => {
    const verdict = decide(command);
    expect(verdict.deny).toBe(deny);
    if (!deny) expect(verdict.reason).toBeUndefined();
  });

  test('a heredoc body is kept whole in the corrected command of the reason', () => {
    const verdict = decide('PATH=/x gh pr create -F - <<EOF\nb\nEOF');
    expect(verdict.deny).toBe(true);
    expect(verdict.reason).toContain('`gh pr create -F - <<EOF\nb\nEOF`');
  });

  test('a bare heredoc operator does not throw', () => {
    expect(() => decide('cat <<')).not.toThrow();
    expect(decide('cat <<').deny).toBe(false);
  });

  test('segments splits outside quotes only', () => {
    expect(segments('a && b; c | d || e\nf')).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(segments('a "b && c" \'d; e\' f\\; g & h')).toEqual(['a "b && c" \'d; e\' f\\; g & h']);
  });
});

describe('the script', () => {
  const run = (stdin) => spawnSync('node', [script], { input: stdin, encoding: 'utf8' });
  const payload = (tool_name, tool_input) => JSON.stringify({ tool_name, tool_input });

  test('the script prints a deny decision for a PATH-prefixed gh call', () => {
    const result = run(payload('Bash', { command: 'PATH=/x gh pr list --limit 1' }));
    expect(result.status).toBe(0);
    const out = JSON.parse(result.stdout).hookSpecificOutput;
    expect(out.hookEventName).toBe('PreToolUse');
    expect(out.permissionDecision).toBe('deny');
    expect(out.permissionDecisionReason).toContain('`gh pr list --limit 1`');
  });

  test('a legitimate command prints nothing', () => {
    const result = run(payload('Bash', { command: 'gh pr list' }));
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
  });

  test.each([
    ['stdin that is not JSON', 'not json {'],
    ['empty stdin', ''],
    ['a JSON without tool_input.command', payload('Bash', {})],
    ['a command that is not a string', payload('Bash', { command: 5 })],
    ['a command that is an array', payload('Bash', { command: ['PATH=/x gh pr list'] })],
    ['a tool other than Bash', payload('Write', { command: 'PATH=/x gh pr list' })],
  ])('fails open on %s', (_label, stdin) => {
    const result = run(stdin);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
  });
});

describe('the entry point guard', () => {
  const deny = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'PATH=x gh pr list' } });
  const allowed = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'gh pr list' } });
  const run = (path, stdin) => spawnSync('node', [path], { input: stdin, encoding: 'utf8' });
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'gh-form-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test('runs main() when invoked through a symlink', () => {
    const link = join(dir, 'link.mjs');
    symlinkSync(script, link);
    const viaLink = run(link, deny);
    expect(viaLink.status).toBe(0);
    expect(viaLink.stdout).toBe(run(script, deny).stdout);
    expect(JSON.parse(viaLink.stdout).hookSpecificOutput.permissionDecision).toBe('deny');
    expect(run(link, allowed).stdout).toBe('');
  });

  test('runs main() when invoked through a symlink to a directory containing the script', () => {
    const real = join(dir, 'real');
    mkdirSync(real);
    symlinkSync(script, join(real, 'hook.mjs'));
    const dirLink = join(dir, 'dirlink');
    symlinkSync(real, dirLink);
    const result = run(join(dirLink, 'hook.mjs'), deny);
    expect(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision).toBe('deny');
  });

  test('does not start when imported', () => {
    const url = pathToFileURL(script).href;
    const result = spawnSync('node', ['--input-type=module', '-e', `await import(${JSON.stringify(url)})`], {
      input: deny,
      encoding: 'utf8',
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');
  });

  test.each([
    ['the real path', () => script, true],
    ['a missing argv[1]', () => undefined, false],
    ['a path that does not exist', () => join(dir, 'nope.mjs'), false],
    ['another existing file', () => join(import.meta.dirname, 'gh-command-form.test.mjs'), false],
  ])('isEntryPoint for %s', (_label, argv1, expected) => {
    expect(isEntryPoint(argv1(), pathToFileURL(script).href)).toBe(expected);
  });

  test('isEntryPoint resolves a module path that is itself a symlink', () => {
    const link = join(dir, 'module-link.mjs');
    symlinkSync(script, link);
    expect(isEntryPoint(script, pathToFileURL(link).href)).toBe(true);
  });
});
