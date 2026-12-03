// The failure paths of scripts/worktree-setup.sh (the successful path runs `npm ci` and is the ticket's smoke test).
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';

const source = join(import.meta.dirname, 'worktree-setup.sh');
const created = [];

afterAll(() => {
  for (const dir of created) rmSync(dir, { recursive: true, force: true });
});

/** A directory holding a copy of the script at scripts/worktree-setup.sh. */
function sandbox({ repo }) {
  const dir = mkdtempSync(join(tmpdir(), 'worktree-setup-'));
  created.push(dir);
  mkdirSync(join(dir, 'scripts'));
  copyFileSync(source, join(dir, 'scripts', 'worktree-setup.sh'));
  if (repo) spawnSync('git', ['init', '--quiet', dir]);
  return dir;
}

const runIn = (dir, cwd = dir) => spawnSync('bash', [join(dir, 'scripts', 'worktree-setup.sh')], { cwd, encoding: 'utf8' });

describe('scripts/worktree-setup.sh failures', () => {
  test('outside a git repository: exit 64 with a clear message', () => {
    const result = runIn(sandbox({ repo: false }));
    expect(result.status).toBe(64);
    expect(result.stderr).toContain('worktree-setup: not inside a git repository');
  });

  test('without a lockfile: non-zero exit naming the lockfile, run from a subdirectory too', () => {
    const dir = sandbox({ repo: true });
    writeFileSync(join(dir, 'package.json'), '{}');
    mkdirSync(join(dir, 'sub'));
    for (const cwd of [dir, join(dir, 'sub')]) {
      const result = runIn(dir, cwd);
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain('package-lock.json not found');
    }
  });

  test('without package.json: non-zero exit naming it', () => {
    const result = runIn(sandbox({ repo: true }));
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('package.json not found');
  });
});
