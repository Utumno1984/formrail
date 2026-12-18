import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DOCKER_MISSING_MESSAGE,
  PLAYWRIGHT_IMAGE_DIGEST,
  PLAYWRIGHT_INSTALL,
  browserJobs,
  buildDockerArgs,
  ciImageProblems,
  installedPlaywrightVersion,
  playwrightImage,
  workflowJobs,
} from './visual-docker.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('playwrightImage', () => {
  it('derives the official image tag from an exact version', () => {
    expect(playwrightImage('1.64.1')).toBe(
      `mcr.microsoft.com/playwright:v1.64.1-noble@${PLAYWRIGHT_IMAGE_DIGEST}`,
    );
  });
  it('pins the image by an immutable sha256 digest', () => {
    expect(PLAYWRIGHT_IMAGE_DIGEST).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(playwrightImage('1.64.1')).toMatch(/@sha256:[0-9a-f]{64}$/);
  });
  it('rejects ranges', () => {
    expect(() => playwrightImage('^1.64.1')).toThrow(/exact/);
  });
});

describe('image pin stays aligned', () => {
  const version = installedPlaywrightVersion();
  it('package.json pins @playwright/test exactly to the installed version', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.devDependencies['@playwright/test']).toBe(version);
  });
  it('ci.yml visual job uses the same image', () => {
    expect(read('.github/workflows/ci.yml')).toContain(`image: ${playwrightImage(version)}`);
  });
});

// Every job that starts a browser runs in the pinned image, with no `playwright install` and so no apt (#1055).
describe('ci.yml: every Playwright job runs in the pinned image', () => {
  const ci = read('.github/workflows/ci.yml');
  const image = playwrightImage(installedPlaywrightVersion());
  const jobs = workflowJobs(ci);
  const other = image.replace(/[0-9a-f]$/, (c) => (c === '0' ? '1' : '0'));
  // A job with its own container, appended at the end of the file.
  const extraJob = (container, step = 'npm run test:e2e') =>
    `${ci.trimEnd()}\n  extra:\n    runs-on: ubuntu-24.04\n${container}    steps:\n      - run: ${step}\n`;
  // Steps inserted after the first `npm ci` step of the workflow.
  const afterNpmCi = (steps) => ci.replace('      - run: npm ci\n', `      - run: npm ci\n${steps}`);

  it('e2e-shard job uses the pinned image and does not run playwright install', () => {
    expect(jobs['e2e-shard']).toContain(`    container:\n      image: ${image}\n`);
    expect(jobs['e2e-shard']).not.toMatch(PLAYWRIGHT_INSTALL);
    expect(jobs['e2e-shard']).not.toMatch(/apt-get/);
    // The job runs as root and the runner's HOME belongs to another user: Firefox refuses to start in it.
    expect(jobs['e2e-shard']).toMatch(/- run: npm run test:e2e .*\n {8}env:\n(?: {10}.*\n)* {10}HOME: \/root\n/);
  });

  it('every job that runs Playwright uses the pinned image', () => {
    // The versioned list: a job that starts browsers and is not detected here would escape the check.
    expect(browserJobs(ci)).toEqual(['e2e-shard', 'visual', 'perf', 'deploy-pages', 'site']);
    for (const key of browserJobs(ci)) {
      expect(jobs[key], key).toContain(`    container:\n      image: ${image}\n`);
      expect(jobs[key], key).not.toMatch(PLAYWRIGHT_INSTALL);
      expect(jobs[key], key).not.toMatch(/apt-get/);
    }
    expect(ciImageProblems(ci, image)).toEqual([]);
  });

  it('all image lines of ci.yml equal playwrightImage(version)', () => {
    const lines = ci.split('\n').filter((l) => /^\s*image:/.test(l));
    expect(lines).toHaveLength(5);
    for (const line of lines) expect(line.trim()).toBe(`image: ${image}`);
  });

  // Input -> verdict: each rule has at least one case that must fail and one that must pass.
  it.each([
    ['the digest changed in one job only', () => ci.replace(`image: ${image}`, `image: ${other}`), /line \d+: .* is not the pinned image/],
    ['an extra job with a different image', () => extraJob(`    container:\n      image: ${other}\n`), /is not the pinned image/],
    ['an extra job with a one-line container of another image', () => extraJob(`    container: ${other}\n`), /is not the pinned image/],
    ['a browser job in a container of another image', () => extraJob(`    container:\n      image: ${other}\n`), /job extra starts a browser outside the pinned image/],
    ['a browser job in a one-line container of another image', () => extraJob(`    container: ${other}\n`), /job extra starts a browser outside the pinned image/],
    ['an extra browser job without a container', () => extraJob(''), /job extra starts a browser outside the pinned image/],
    ['an extra job running playwright test outside the image', () => extraJob('', 'npx playwright test'), /job extra starts a browser/],
    ['an extra job with a container but no image line', () => extraJob('    container:\n      options: --ipc=host\n'), /job extra starts a browser/],
    ['a browser job whose container has no image and the pinned image under services', () => extraJob(`    container:\n      options: --ipc=host\n    services:\n      pw:\n        image: ${image}\n`), /job extra starts a browser outside the pinned image/],
    ['an install step pinned to a version with npx -y', () => ci.replace('      - run: npm ci\n', '      - run: npm ci\n      - run: npx -y playwright@1.64.1 install chromium\n'), /runs playwright install/],
    ['an install step through npm exec with two spaces', () => ci.replace('      - run: npm ci\n', '      - run: npm ci\n      - run: npm exec -- playwright  install chromium\n'), /runs playwright install/],
    ['an install-deps step', () => ci.replace('      - run: npm ci\n', '      - run: npm ci\n      - run: npx playwright install-deps\n'), /runs playwright install/],
    ['a playwright install step back in a job', () => ci.replace('      - run: npm ci\n', '      - run: npm ci\n      - run: npx playwright install chromium\n'), /runs playwright install/],
    ['the version tag changed in one job only', () => ci.replace(`image: ${image}`, `image: ${image.replace(/:v[\d.]+-/, ':v0.0.1-')}`), /is not the pinned image/],
    // Install spellings split over two lines or through another name of the same CLI.
    ['an install step split with a backslash in a literal scalar', () => afterNpmCi('      - run: |\n          npx playwright \\\n            install chromium\n'), /runs playwright install/],
    ['an install step in a folded scalar', () => afterNpmCi('      - run: >-\n          npx playwright\n          install chromium\n'), /runs playwright install/],
    ['an install step through @playwright/test', () => afterNpmCi('      - run: npx @playwright/test install --with-deps chromium\n'), /runs playwright install/],
    ['an install step through @playwright/test pinned to a version', () => afterNpmCi('      - run: npx @playwright/test@1.64.1 install chromium\n'), /runs playwright install/],
    ['an install step through playwright-core', () => afterNpmCi('      - run: npx playwright-core install chromium\n'), /runs playwright install/],
    ['an install step through the cli.js path', () => afterNpmCi('      - run: node node_modules/playwright/cli.js install chromium\n'), /runs playwright install/],
    ['an install step through playwright-chromium', () => afterNpmCi('      - run: npx playwright-chromium install chromium\n'), /runs playwright install/],
    ['an install step through playwright-firefox', () => afterNpmCi('      - run: npx playwright-firefox install firefox\n'), /runs playwright install/],
    ['an install step through playwright-webkit', () => afterNpmCi('      - run: npx playwright-webkit install webkit\n'), /runs playwright install/],
    ['an install step through another @playwright package', () => afterNpmCi('      - run: npx @playwright/experimental-ct-react install chromium\n'), /runs playwright install/],
    ['an install step through the cli.js path in single quotes', () => afterNpmCi("      - run: node 'node_modules/playwright/cli.js' install chromium\n"), /runs playwright install/],
    ['an install step through the cli.js path in double quotes', () => afterNpmCi('      - run: node "node_modules/playwright/cli.js" install chromium\n'), /runs playwright install/],
    // The one-line container counts only as a job-level key, never inside a step or a comment.
    ['a browser job whose step passes the pinned image as a with: container input', () => extraJob('', `npm run test:e2e\n      - uses: example/action@v1\n        with:\n          container: ${image}`), /job extra starts a browser outside the pinned image/],
    ['a browser job whose step names the pinned image in a trailing container: comment', () => extraJob('', `npm run test:e2e -- --reporter=line # container: ${image}`), /job extra starts a browser outside the pinned image/],
    ['a browser job under a job key with trailing spaces', () => `${ci.trimEnd()}\n  smoke:  \n    runs-on: ubuntu-24.04\n    steps:\n      - run: npm run test:e2e\n`, /job smoke starts a browser outside the pinned image/],
  ])('fails when %s', (_name, mutate, problem) => {
    expect(ciImageProblems(mutate(), image).join('\n')).toMatch(problem);
  });

  it.each([
    ['an extra job in the pinned image', () => extraJob(`    container:\n      image: ${image}\n`)],
    ['an extra job in a one-line container of the pinned image', () => extraJob(`    container: ${image}\n`)],
    ['an extra job in the pinned image running playwright test', () => extraJob(`    container:\n      image: ${image}\n`, 'npx playwright test')],
    ['an image line of the pinned image with trailing spaces', () => ci.replace(`image: ${image}\n`, `image: ${image}   \n`)],
    ['a step comment that names an install spelling', () => ci.replace('      - run: npm ci\n', '      - run: npm ci\n      # npx -y playwright@1.64.1 install chromium\n')],
    ['an extra job that only lists the tests', () => extraJob('', 'npx playwright test --list')],
    ['an extra job that only merges reports', () => extraJob('', 'npx playwright merge-reports ./blobs')],
    ['a comment that mentions playwright install and another image', () => ci.replace('jobs:\n', `jobs:\n  # npx playwright install; image: ${other}\n`)],
    ['an extra job in a one-line container of the pinned image with trailing spaces', () => extraJob(`    container: ${image}   \n`)],
    ['a step that only echoes text across two lines', () => afterNpmCi('      - run: |\n          echo "playwright browsers come from the image"\n          echo "no install step"\n')],
    ['a commented install line inside a step split with a backslash', () => afterNpmCi('      - run: |\n          npx playwright \\\n          # install chromium\n')],
  ])('passes with %s', (_name, mutate) => {
    const mutated = mutate();
    expect(mutated).not.toBe(ci);
    expect(ciImageProblems(mutated, image)).toEqual([]);
  });

  it('a commented browser step does not make a job a browser job', () => {
    const mutated = ci.replace('jobs:\n  lint:\n', 'jobs:\n  lint:\n    # npm run test:e2e\n');
    expect(mutated).not.toBe(ci);
    expect(browserJobs(mutated)).not.toContain('lint');
  });

  it('refuses a file without a jobs: section', () => {
    expect(() => workflowJobs('name: CI\n')).toThrow(/no jobs/);
  });

  // A job key it cannot read would otherwise be merged into the previous job (the last one, `site`, has the image).
  it.each([
    ['a trailing comment', '  smoke: # pull requests only'],
    ['an anchor', '  smoke: &smoke'],
    ['quotes', '  "smoke":'],
  ])('refuses a job key with %s', (_name, keyLine) => {
    const mutated = `${ci.trimEnd()}\n${keyLine}\n    runs-on: ubuntu-24.04\n    steps:\n      - run: npm run test:e2e\n`;
    expect(() => workflowJobs(mutated)).toThrow(/unreadable job key line/);
    expect(() => ciImageProblems(mutated, image)).toThrow(/unreadable job key line/);
  });

  it('PLAYWRIGHT_INSTALL tells install steps from other playwright commands', () => {
    for (const step of ['npx playwright install', 'npx -y playwright@1.64.1 install chromium', 'npm exec -- playwright  install chromium', 'npx playwright install-deps']) {
      expect(step).toMatch(PLAYWRIGHT_INSTALL);
    }
    for (const step of ['npx playwright test', 'npx playwright merge-reports ./blobs', 'npm install', 'npx playwright test --grep install']) {
      expect(step).not.toMatch(PLAYWRIGHT_INSTALL);
    }
  });

  it('reads a job key with trailing spaces as that job', () => {
    const mutated = `${ci.trimEnd()}\n  smoke:  \n    runs-on: ubuntu-24.04\n    steps:\n      - run: npm run test:e2e\n`;
    expect(workflowJobs(mutated).smoke).toBe('    runs-on: ubuntu-24.04\n    steps:\n      - run: npm run test:e2e\n');
  });

  it('reports an install split over two lines at the line of the CLI name, once per install', () => {
    const mutated = afterNpmCi('      - run: |\n          npx playwright \\\n            install chromium\n      - run: npx playwright install-deps\n');
    const lines = mutated.split('\n');
    const first = lines.indexOf('          npx playwright \\') + 1;
    const second = lines.indexOf('      - run: npx playwright install-deps') + 1;
    expect(ciImageProblems(mutated, image)).toEqual([`line ${first}: runs playwright install`, `line ${second}: runs playwright install`]);
  });

  // Input -> verdict for the install expression alone, on step text (a `\` or a newline inside the step).
  it.each([
    ['npx playwright \\\n    install chromium', true],
    ['npx playwright \\\r\n    install chromium', true],
    ['npx playwright\n    install chromium', true],
    ['npx playwright\tinstall', true],
    ['npx @playwright/test install --with-deps chromium', true],
    ['npx @playwright/test@1.64.1 install chromium', true],
    ['npx playwright-core install', true],
    ['npx playwright-core@1.64.1 install', true],
    ['node node_modules/playwright/cli.js install chromium', true],
    ['node node_modules/@playwright/test/cli.js install', true],
    ['node node_modules/playwright-core/cli.js install-deps', true],
    ['./node_modules/.bin/playwright install', true],
    ['npx playwright-chromium install chromium', true],
    ['npx playwright-firefox@1.64.1 install firefox', true],
    ['npx playwright-webkit install webkit', true],
    ['npx @playwright/experimental-ct-react install chromium', true],
    ['npx @playwright/experimental-ct-vue@1.64.1 install', true],
    ['npx @playwright/test.beta install', true],
    ["node 'node_modules/playwright/cli.js' install chromium", true],
    ['node "node_modules/playwright-core/cli.js" install-deps', true],
    ['echo "playwright browsers come from the image"\n    echo "no install step"', false],
    ['npx playwright test --grep install', false],
    ['npm install -D @playwright/test', false],
    ['npx playwright installer', false],
    ['npx myplaywright install', false],
    ['npx playwright-coreinstall', false],
    ['node node_modules/playwright/cli.jsinstall', false],
    ['ls playwright-report install', false],
    ['cat playwright/README.md install', false],
    ['cat @playwright/test/README.md install', false],
    ['npx playwright \\ install chromium', false],
    ['mcr.microsoft.com/playwright:v1.64.1-noble@sha256:47b510dd9230bf0b9bfc9b20102241e577ea7a99334ab4c3ca19f19770e9b8ea', false],
  ])('PLAYWRIGHT_INSTALL on %j -> %s', (step, installs) => {
    expect(PLAYWRIGHT_INSTALL.test(step)).toBe(installs);
  });
});

describe('buildDockerArgs', () => {
  const base = { image: 'img:1', cwd: '/repo', uid: 1000, gid: 1000 };
  it('compares only (no update flag) by default', () => {
    const args = buildDockerArgs({ ...base, update: false });
    expect(args).toContain('--project=visual-*');
    expect(args.join(' ')).not.toContain('--update-snapshots');
    expect(args).toContain('img:1');
    expect(args).toContain('/repo:/work');
  });
  it('marks the container so that visual.spec.ts accepts baseline updates', () => {
    const args = buildDockerArgs({ ...base, update: true });
    expect(args).toContain('VISUAL_DOCKER=1');
  });
  it('passes the update flag only when requested', () => {
    expect(buildDockerArgs({ ...base, update: true })).toContain('--update-snapshots=changed');
  });
});

describe('Docker missing', () => {
  it('has an explicit, actionable message', () => {
    expect(DOCKER_MISSING_MESSAGE).toMatch(/Docker is required/);
    expect(DOCKER_MISSING_MESSAGE).toMatch(/Nothing was generated/);
  });
});
