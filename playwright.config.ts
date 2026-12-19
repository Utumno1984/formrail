import { defineConfig, devices } from '@playwright/test';
import { VIEWPORTS } from './e2e/helpers/viewports';
import { GESTURE_CAP_MS, TRACE_LIMIT } from './scripts/perf-trace.mjs';

// Overridable so parallel git worktrees can each serve their own build (default 6007).
const PORT = Number(process.env.PLAYWRIGHT_PORT) || 6007;
const isCI = !!process.env.CI;

// The page of the performance gate (#1112), ONE object shared by the `perf` and `perf-trace` projects: a trace is
// recorded on the page a measure sees. Nothing that runs JavaScript in the page while a gesture is measured (trace,
// video, screenshot), and a fixed viewport, locale and time zone.
const PERF_USE = {
  ...devices['Desktop Chrome'],
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
  locale: 'en-US',
  timezoneId: 'UTC',
  trace: 'off' as const,
  video: 'off' as const,
  screenshot: 'off' as const,
};
/** The folders of the projects that run in their own CI job, never in the browser projects of test:e2e. */
const OWN_JOB = /(visual|site|perf|perf-trace)\//;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  // E2E_BLOB=1 (the CI shards): one blob per shard, merged into a single HTML report afterwards.
  reporter: process.env.E2E_BLOB
    ? [['list'], ['blob']]
    : isCI
      ? [['list'], ['html', { open: 'never' }]]
      : [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  // Policy on stale/missing builds: the server command ALWAYS rebuilds Storybook
  // before serving it, so tests never run against an old or absent `storybook-static/`
  // (a failing build makes the command, and therefore `test:e2e`, fail loudly).
  // `reuseExistingServer` is enabled only outside CI, for fast local iteration: in that
  // case whatever already listens on the port is used as-is (e.g. a server you started
  // yourself); stop it if you need a fresh build. In CI a busy port is an error.
  // `VISUAL_PREBUILT=1` (set by scripts/visual-docker.mjs, which builds Storybook on the host
  // before starting the container) skips the rebuild: the container only serves the static files.
  webServer: {
    command: `${process.env.VISUAL_PREBUILT ? '' : 'npm run build-storybook && '}npx http-server storybook-static -p ${PORT} -s -c-1`,
    url: `http://localhost:${PORT}/index.json`,
    reuseExistingServer: !isCI,
    timeout: 300_000,
  },
  // Visual regression: tolerance is declared here, once. Baselines are produced and compared
  // only inside the pinned Playwright Docker image, so the comparison is near-exact: at most
  // 10 differing pixels (sub-pixel noise guard) and a per-pixel YIQ threshold of 0.1.
  // A missing baseline is NEVER created implicitly ('none' => the test fails); baselines are
  // written only by `npm run test:visual:update`, which passes --update-snapshots explicitly.
  updateSnapshots: 'none',
  expect: { toHaveScreenshot: { maxDiffPixels: 10, threshold: 0.1 } },
  // `E2E_EXCLUDE_VISUAL=1` (set by `npm run test:e2e`) drops every `visual-*` project by name
  // pattern, so a project added later is part of test:e2e without touching the script.
  projects: [
    {
      name: 'chromium',
      testIgnore: OWN_JOB,
      grepInvert: /@touch/,
      use: { ...devices['Desktop Chrome'] },
    },
    // Touch emulation, for tickets that need it. Opt-in by tag so that it does not
    // duplicate every test: tag tests with `@touch` to run them in this project.
    {
      name: 'chromium-touch',
      testIgnore: OWN_JOB,
      grep: /@touch/,
      use: { ...devices['Desktop Chrome'], hasTouch: true },
    },
    // Other engines, for the tests that must hold in all three (e.g. the declared 200,000-row ceiling of
    // the virtualized List Report: the maximum element height differs per engine). Opt-in by tag: tag a
    // test `@engines` to run it here too (it also runs in `chromium`).
    {
      name: 'firefox',
      testIgnore: OWN_JOB,
      grep: /@engines/,
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      testIgnore: OWN_JOB,
      grep: /@engines/,
      use: { ...devices['Desktop Safari'] },
    },
    // Viewport grid (spec §1.10): one baseline per story per viewport, viewport fixed.
    ...VIEWPORTS.map(([name, width, height]) => ({
      name: `visual-${name}`,
      testDir: './e2e/visual',
      // No retries: a screenshot that fails once and passes on retry would be reported "flaky"
      // with a green job, so "two consecutive runs both pass" would never be verified in CI.
      retries: 0,
      snapshotPathTemplate: '{testDir}/__screenshots__/{projectName}/{arg}{ext}',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width, height },
        deviceScaleFactor: 1,
      },
    })),
    // The performance gate (#1112, e2e/helpers/perf.ts): its own CI job, never part of test:e2e or of the shard plan
    // (E2E_EXCLUDE_VISUAL drops it with the visual projects). No retries (a time is judged on a second series, never
    // re-run), one worker, and the page of PERF_USE.
    {
      name: 'perf',
      testDir: './e2e/perf',
      retries: 0,
      workers: 1,
      fullyParallel: false,
      timeout: 300_000,
      use: PERF_USE,
    },
    // The diagnosis of a red gate (#1112, part 0d): Chromium traces of the gestures over budget, AFTER the budget check,
    // in the same job and on the same page (PERF_USE). No retries (a self-test that passes on a retry would hide a
    // broken diagnosis), one worker (one recording per browser), and a timeout that covers five capped gestures.
    {
      name: 'perf-trace',
      testDir: './e2e/perf-trace',
      retries: 0,
      workers: 1,
      fullyParallel: false,
      timeout: TRACE_LIMIT * GESTURE_CAP_MS + 20_000,
      use: PERF_USE,
    },
  ].filter((p) => !(process.env.E2E_EXCLUDE_VISUAL && (p.name.startsWith('visual-') || p.name === 'perf' || p.name === 'perf-trace'))),
});
