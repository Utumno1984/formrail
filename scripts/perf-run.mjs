#!/usr/bin/env node
// Runs the `perf` Playwright project (#1112, e2e/perf/) the way the CI job does: in the pinned Playwright image (the
// fonts of the host would change which cells are truncated), on a Storybook built ONCE on the host and served by the
// project's webServer inside the container (VISUAL_PREBUILT=1), on the container's own network and port, so it never
// measures the build of another checkout. `npm run test:perf` calls it through the machine queue.
//
//   node scripts/perf-run.mjs          build, stamp, measure (results in test-results/perf/results.json)
//   node scripts/perf-run.mjs stamp    write storybook-static/perf-stamp.json (the commit the build comes from)
//   node scripts/perf-run.mjs trace <gesture>[,<gesture>]
//                                      build, stamp, then the `perf-trace` project on those gestures (part 0d): Chromium
//                                      traces in test-results/perf/traces/<gesture>.json (`npm run perf:trace`)
//
// The results of a local run are not CI results: `perf-budget.mjs propose` takes no time threshold from them.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installedPlaywrightVersion, playwrightImage } from './visual-docker.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** The port of the server inside the container (its own network: no other checkout can answer on it). */
export const PERF_PORT = '6107';

export const commitOf = (env = process.env) =>
  env.PERF_EXPECTED_COMMIT || execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();

export function writeStamp(dir = path.join(root, 'storybook-static'), commit = commitOf()) {
  writeFileSync(path.join(dir, 'perf-stamp.json'), `${JSON.stringify({ commit })}\n`);
}

/** @returns {string[]} the arguments of `docker run`; `project` and `env` for the trace run. */
export function perfDockerArgs({ image, cwd, uid, gid, commit, name, project = 'perf', env = {} }) {
  return [
    'run',
    '--rm',
    '--init',
    '--ipc=host',
    '--name',
    name,
    ...(uid !== undefined && gid !== undefined ? ['--user', `${uid}:${gid}`] : []),
    ...['-e', 'HOME=/tmp', '-e', 'VISUAL_PREBUILT=1', '-e', `PLAYWRIGHT_PORT=${PERF_PORT}`, '-e', `PERF_EXPECTED_COMMIT=${commit}`],
    // The results' environment names the image (a container cannot read its own digest).
    ...['-e', `PERF_IMAGE=${image}`],
    ...Object.entries(env).flatMap(([key, value]) => ['-e', `${key}=${value}`]),
    ...['-v', `${cwd}:/work`, '-w', '/work', image],
    ...['npx', 'playwright', 'test', `--project=${project}`, '--workers=1'],
  ];
}

/** The `docker run` of a local run: the image is the pinned one of the CI jobs (same version, same digest). */
export const localDockerArgs = (commit, name, run = {}) =>
  perfDockerArgs({ image: playwrightImage(installedPlaywrightVersion()), cwd: root, uid: process.getuid?.(), gid: process.getgid?.(), commit, name, ...run });

/** The gesture names of a trace run, checked against the budget lines (the gate's gesture names). */
export function traceGestures(arg, known = Object.keys(JSON.parse(readFileSync(path.join(root, 'perf-budget.json'), 'utf8')).gestures)) {
  const names = (arg ?? '').split(',').map((n) => n.trim()).filter(Boolean);
  if (names.length === 0) throw new Error(`Usage: npm run perf:trace -- <gesture>[,<gesture>]. Known gestures: ${known.join(', ')}`);
  const unknown = names.filter((n) => !known.includes(n));
  if (unknown.length) throw new Error(`unknown gesture ${unknown.join(', ')}. Known gestures: ${known.join(', ')}`);
  return names;
}

/** The `docker run` of `perf:trace`: the trace project, on the given gestures. */
export const traceRun = (names) => ({ project: 'perf-trace', env: { PERF_TRACE_GESTURES: names.join(',') } });

function main() {
  if (process.argv[2] === 'stamp') return writeStamp();
  const trace = process.argv[2] === 'trace';
  let names = [];
  if (trace) {
    try {
      names = traceGestures(process.argv[3]);
    } catch (error) {
      console.error(error.message);
      process.exit(2);
    }
  }
  const commit = commitOf();
  // Hidden source maps, as in the CI job: the function list of a trace (scripts/perf-profile.mjs) reads them.
  execFileSync('npm', ['run', 'build-storybook'], { cwd: root, stdio: 'inherit', env: { ...process.env, PERF_SOURCEMAPS: '1' } });
  writeStamp(undefined, commit);
  const name = `formrail-perf-${process.pid}`;
  const args = localDockerArgs(commit, name, trace ? traceRun(names) : {});
  let status = 1;
  try {
    status = spawnSync('docker', args, { stdio: 'inherit' }).status ?? 1;
  } finally {
    // The container takes its server with it; this only matters when the run was interrupted.
    spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
  }
  if (trace) console.log(`Traces: ${path.join(root, 'test-results/perf/traces/')} (open one in Chrome DevTools, Performance panel, "Load profile")`);
  else console.log(`Results: ${path.join(root, 'test-results/perf/results.json')} (counters comparable with CI; times are not)`);
  process.exit(status);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
