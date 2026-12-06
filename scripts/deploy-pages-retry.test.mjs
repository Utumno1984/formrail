import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Ticket #945: the Pages deploy is retried (bounded) because deploy-pages can run before the uploaded artifact is
// listed. The retry steps use `continue-on-error`, so the ONLY thing that keeps a deploy that failed every attempt
// red is the final step and its exact condition. This guards that structure, on the YAML without comments.

const raw = readFileSync(fileURLToPath(new URL('../.github/workflows/ci.yml', import.meta.url)), 'utf8');
const workflow = raw
  .split('\n')
  .filter((line) => !/^\s*#/.test(line))
  .join('\n');

const job = (name) => {
  const start = workflow.indexOf(`\n  ${name}:\n`);
  expect(start, `job ${name}`).toBeGreaterThan(-1);
  const next = workflow.slice(start + 1).search(/\n {2}[a-z0-9_-]+:\n/);
  return workflow.slice(start, next === -1 ? undefined : start + 1 + next);
};

/** The steps of a job, in order: each block starts at a `      - ` line. */
const steps = (text) => text.split(/\n(?= {6}- )/).slice(1);

const IDS = ['deployment', 'deployment_retry_1', 'deployment_retry_2'];
const deploy = job('deploy-pages');
const all = steps(deploy);
const attempts = all.filter((s) => s.includes('uses: actions/deploy-pages@'));
const ifOf = (s) => /^\s+if: (.*)$/m.exec(s)?.[1].replace(/\s+/g, ' ').trim();
const FAILED = (id) => `steps.${id}.outcome == 'failure'`;
const idOf = (s) => /id: (\w+)/.exec(s)?.[1];

describe('Pages deploy retry (#945)', () => {
  it('has at most 3 deploy attempts, with the ids the url fallback and the conditions rely on', () => {
    expect(attempts.length).toBeGreaterThan(0);
    expect(attempts.length).toBeLessThanOrEqual(3);
    expect(attempts.map(idOf)).toEqual(IDS);
  });

  it('continue-on-error appears on the deploy attempts only, and in no other job', () => {
    expect(all.filter((s) => /continue-on-error/.test(s))).toEqual(attempts);
    for (const a of attempts) expect(a).toMatch(/continue-on-error: true/);
    expect(workflow.match(/continue-on-error/g)?.length).toBe(attempts.length);
  });

  it('every retry runs only after the previous attempt failed, judged by `outcome`', () => {
    for (const a of attempts.slice(1)) {
      expect(a).toMatch(/if: .*steps\.deployment\.outcome == 'failure'/);
    }
    expect(attempts[2]).toMatch(/if: .*steps\.deployment_retry_1\.outcome == 'failure'/);
    for (const s of all) expect(s).not.toMatch(/steps\.deployment\w*\.conclusion/);
  });

  it('the exact `if:` of each retry and of the final step: only `outcome == failure` clauses joined by &&, no status function', () => {
    expect(ifOf(attempts[1])).toBe(FAILED('deployment'));
    expect(ifOf(attempts[2])).toBe(`${FAILED('deployment')} && ${FAILED('deployment_retry_1')}`);
    const last = all[all.length - 1];
    expect(ifOf(last)).toBe(IDS.map(FAILED).join(' && '));
  });

  it('the last step fails the job unless an attempt succeeded: after the last attempt, all three outcomes, exit 1', () => {
    const last = all[all.length - 1];
    expect(all.indexOf(last)).toBeGreaterThan(all.indexOf(attempts[2]));
    for (const id of IDS) expect(last).toContain(`steps.${id}.outcome == 'failure'`);
    expect(last).not.toMatch(/conclusion/);
    expect(last).not.toMatch(/\|\|/);
    expect(last).toMatch(/^\s+exit 1\s*$/m);
    expect(last).not.toMatch(/exit 0/);
  });

  it('the environment url falls back across the three attempts', () => {
    const url = /url: (.*)$/m.exec(deploy.slice(deploy.indexOf('environment:')))[1];
    for (const id of IDS) expect(url).toContain(`steps.${id}.outputs.page_url`);
  });
});
