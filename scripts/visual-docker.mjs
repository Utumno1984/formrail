#!/usr/bin/env node
// Runs the visual-regression suite inside the official Playwright Docker image, so that
// baselines are generated and compared in the SAME environment locally and in CI (fonts,
// rasterizer and Chromium build all differ between hosts and make screenshots non-portable).
//
//   node scripts/visual-docker.mjs          compare against the committed baselines
//   node scripts/visual-docker.mjs --update (re)generate baselines (explicit, never implicit)
//
// The image is derived from the installed @playwright/test version plus a pinned digest;
// package.json pins that dependency exactly and every job of ci.yml that starts a browser runs in
// the same image (a unit test keeps them all aligned, see ciImageProblems).
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// The image is pinned by DIGEST, not only by tag: a tag on MCR is mutable, and a silent rebuild
// of `v<version>-noble` could change rendering with no change in this repo. The tag is kept
// in the reference for readability (Docker verifies the digest and ignores the tag).
//
// To update (e.g. bumping @playwright/test): 1) set the new exact version in package.json and
// `npm install`; 2) `docker pull mcr.microsoft.com/playwright:v<new>-noble` and read the digest
// with `docker inspect --format '{{index .RepoDigests 0}}' <image>`; 3) put it in
// PLAYWRIGHT_IMAGE_DIGEST below AND in EVERY `image:` line of ci.yml (jobs e2e-shard, visual, perf,
// deploy-pages and site; a unit test fails if one of them differs, see ciImageProblems), and in
// the PERF_IMAGE variable of the perf job (scripts/perf-budget.test.mjs checks it);
// 4) `npm run test:visual:update` and commit the regenerated baselines together with all of the
// above.
export const PLAYWRIGHT_IMAGE_DIGEST =
  'sha256:47b510dd9230bf0b9bfc9b20102241e577ea7a99334ab4c3ca19f19770e9b8ea';

export function playwrightImage(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Unexpected @playwright/test version "${version}" (expected an exact x.y.z)`);
  }
  return `mcr.microsoft.com/playwright:v${version}-noble@${PLAYWRIGHT_IMAGE_DIGEST}`;
}

// A step that starts a browser: the e2e, visual and site suites, or `playwright test` itself.
// `playwright test --list` (the e2e aggregate) only lists tests and `playwright merge-reports`
// only merges reports: neither starts a browser, so neither needs the image.
const BROWSER_STEP = /npm run test:(?:e2e|visual|site)\b|playwright test(?![^\n]*--list)/;

// A step that installs browsers or their system libraries, in any spelling of the CLI call. The CLI name is any
// package that ships the `playwright` bin: `playwright`, `playwright-core`, `playwright-chromium`,
// `playwright-firefox`, `playwright-webkit` or any `@playwright/<name>` (`@playwright/test`,
// `@playwright/experimental-ct-react`, ...), with an optional `@<version>`, or the package's `cli.js` run by path
// (quoted or not). `install` may follow on the next line, after a `\` continuation or inside a folded scalar. So
// it is matched on the text of the workflow with comment lines blanked, not line by line:
// `npx playwright install`, `npx -y playwright@1.64.1 install`, `npm exec -- playwright  install`,
// `playwright install-deps`, `npx @playwright/test install`, `npx playwright-chromium install`,
// `node 'node_modules/playwright/cli.js' install`, `npx playwright \<newline> install`.
export const PLAYWRIGHT_INSTALL =
  /(?:@playwright\/[\w.-]+|\bplaywright(?:-(?:core|chromium|firefox|webkit))?)(?:@\S+)?(?:\/cli\.js['"]?)?(?:\s|\\\r?\n)+install\b/;

/**
 * Splits the `jobs:` section of a workflow into { key: block text without comment lines }. Throws on a
 * 2-space line it cannot read as a plain job key (a trailing comment, an anchor, quotes), so that such a
 * job is never silently merged into the previous one.
 */
export function workflowJobs(text) {
  const lines = text.split('\n');
  const start = lines.indexOf('jobs:');
  if (start < 0) throw new Error('no jobs: section');
  const jobs = {};
  let key = null;
  for (const line of lines.slice(start + 1)) {
    if (/^\s*#/.test(line)) continue;
    const m = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (m) jobs[(key = m[1])] = [];
    else if (/^ {2}\S/.test(line)) throw new Error(`unreadable job key line: ${line}`);
    else if (key) jobs[key].push(line);
  }
  return Object.fromEntries(Object.entries(jobs).map(([k, v]) => [k, v.join('\n')]));
}

/** The keys of the jobs of a workflow that start a browser. */
export function browserJobs(text) {
  return Object.entries(workflowJobs(text))
    .filter(([, body]) => BROWSER_STEP.test(body))
    .map(([key]) => key);
}

/**
 * Every reason the workflow `text` is not aligned with the pinned `image` (empty when it is): an
 * `image:` (or one-line `container:`) differing from it, a `playwright install` step, or a job
 * that starts a browser without running in a container of exactly that image, written either as
 * `container:` with an `image:` key or as a one-line `container: <image>`.
 */
export function ciImageProblems(text, image) {
  const problems = [];
  // Comment lines blanked, not removed, so that a match index still maps to its line number.
  const code = text.split('\n').map((line) => (/^\s*#/.test(line) ? '' : line));
  code.forEach((line, i) => {
    const ref = /^\s*(?:image|container):\s*(\S.*?)\s*$/.exec(line);
    if (ref && ref[1] !== image) problems.push(`line ${i + 1}: ${ref[1]} is not the pinned image`);
  });
  const joined = code.join('\n');
  for (const m of joined.matchAll(new RegExp(PLAYWRIGHT_INSTALL.source, 'g'))) {
    problems.push(`line ${joined.slice(0, m.index).split('\n').length}: runs playwright install`);
  }
  const jobs = workflowJobs(text);
  for (const key of browserJobs(text)) {
    const oneLine = jobs[key].split('\n').some((l) => /^ {4}container:\s*(\S.*?)\s*$/.exec(l)?.[1] === image);
    const container = /^ {4}container:\n((?: {6}.*(?:\n|$))+)/m.exec(jobs[key]);
    const inBlock = container?.[1].split('\n').some((l) => l.trim() === `image: ${image}`);
    if (!oneLine && !inBlock) {
      problems.push(`job ${key} starts a browser outside the pinned image`);
    }
  }
  return problems;
}

export function installedPlaywrightVersion() {
  const pkg = JSON.parse(
    readFileSync(path.join(root, 'node_modules/@playwright/test/package.json'), 'utf8'),
  );
  return pkg.version;
}

export const DOCKER_MISSING_MESSAGE = [
  'Docker is required to run the visual tests, and it is not available (or the daemon is not running).',
  'Baselines must be generated and compared inside the official Playwright image, never with the',
  'local browser, otherwise they would differ from CI. Install/start Docker (on WSL: enable the',
  'Docker Desktop WSL integration) and retry. Nothing was generated.',
].join('\n');

/** @returns {string[]} arguments for `docker run` (everything after the word "docker"). */
export function buildDockerArgs({ image, cwd, update, uid, gid }) {
  const playwrightArgs = ['playwright', 'test', '--project=visual-*'];
  if (update) playwrightArgs.push('--update-snapshots=changed');
  return [
    'run',
    '--rm',
    '--init',
    '--ipc=host',
    ...(uid !== undefined && gid !== undefined ? ['--user', `${uid}:${gid}`] : []),
    '-e',
    'HOME=/tmp',
    // Storybook is built on the host beforehand (platform independent); the container only serves it.
    '-e',
    'VISUAL_PREBUILT=1',
    // Marker checked by visual.spec.ts: baselines may only be (re)written inside this container.
    '-e',
    'VISUAL_DOCKER=1',
    '-v',
    `${cwd}:/work`,
    '-w',
    '/work',
    image,
    'npx',
    ...playwrightArgs,
  ];
}

function main() {
  const update = process.argv.includes('--update');
  const probe = spawnSync('docker', ['info'], { stdio: 'ignore' });
  if (probe.error || probe.status !== 0) {
    console.error(DOCKER_MISSING_MESSAGE);
    process.exit(1);
  }
  const image = playwrightImage(installedPlaywrightVersion());
  console.log(`Using ${image}`);
  execFileSync('npm', ['run', 'build-storybook'], { cwd: root, stdio: 'inherit' });
  const args = buildDockerArgs({
    image,
    cwd: root,
    update,
    uid: process.getuid?.(),
    gid: process.getgid?.(),
  });
  const res = spawnSync('docker', args, { stdio: 'inherit' });
  process.exit(res.status ?? 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
