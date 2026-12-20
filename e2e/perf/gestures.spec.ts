import { expect, test } from '@playwright/test';
import { CDP_RATES, ConsoleLog, FIXED_DATE, budgetThreshold, measureGesture, measureOnce, recordResult } from '../helpers/perf';
import { DATA_ROWS, GESTURES, MEASURED_STORIES, SHOWCASE } from './gestures';

// #1112, part 0b: one test per gesture of the gate. Every measure asserts the gesture's end state (false before it,
// true after it) before it reads anything, so a selector that stopped matching fails here instead of measuring an
// idle page. The results go to PERF_OUT (scripts/perf-budget.mjs judges them).

for (const gesture of GESTURES) {
  test(gesture.name, async ({ context }) => {
    const log = new ConsoleLog();
    const chromium = context.browser()?.version();
    const result = await measureGesture(context, gesture, budgetThreshold(gesture.name), CDP_RATES, log).catch((error: unknown) => {
      // A measure that failed keeps what the browser reported (part 0e): the check lists it next to "not measured".
      recordResult(gesture.name, { console: log.grouped() }, process.env, chromium);
      throw error;
    });
    expect(result.counters.components.every((n) => n > 0)).toBe(true);
    if (gesture.rows) expect(result.extra.rowCount).toBeGreaterThan(0);
    recordResult(gesture.name, result, process.env, chromium);
  });
}

test('showcase gestures run with zero simulated delay', async ({ page }) => {
  await page.goto(`/iframe.html?id=${SHOWCASE}&viewMode=story`);
  // Read from what the story rendered (the props given to the app), not from a URL this test built.
  const delays = JSON.parse((await page.locator('[data-perf-showcase]').getAttribute('data-perf-showcase')) ?? 'null');
  expect(delays).toEqual({ list: 0, record: 0, save: 0 });
  expect(GESTURES.filter((g) => g.story === SHOWCASE).every((g) => !g.args)).toBe(true);
});

test('measured stories have no play function, no action spies and no simulated timers', async ({ page, request }) => {
  const index = (await (await request.get('/index.json')).json()) as { entries: Record<string, { tags?: string[] }> };
  for (const id of MEASURED_STORIES) {
    expect(index.entries[id], id).toBeDefined();
    expect(index.entries[id]?.tags, id).not.toContain('play-fn');
  }
  // An action spy reports on the Storybook channel: count what the app emits during a module switch.
  await page.goto(`/iframe.html?id=${SHOWCASE}&viewMode=story&module=sales-orders`);
  await page.locator(DATA_ROWS).nth(10).waitFor();
  await page.evaluate(() => {
    const w = window as unknown as { __STORYBOOK_ADDONS_CHANNEL__: { emit: (...a: unknown[]) => void }; __perfActions: number };
    w.__perfActions = 0;
    const emit = w.__STORYBOOK_ADDONS_CHANNEL__.emit.bind(w.__STORYBOOK_ADDONS_CHANNEL__);
    w.__STORYBOOK_ADDONS_CHANNEL__.emit = (event: unknown, ...rest: unknown[]) => {
      if (String(event).includes('action')) w.__perfActions++;
      emit(event, ...rest);
    };
  });
  await page.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'Customers', exact: true }).click();
  await page.locator(DATA_ROWS).nth(10).waitFor();
  expect(await page.evaluate(() => (window as unknown as { __perfActions: number }).__perfActions)).toBe(0);
});

test('two runs on different fixed dates give the same counters', async ({ context }) => {
  const gesture = GESTURES.find((g) => g.name === 'showcase-open-order');
  if (!gesture) throw new Error('no open-order gesture');
  const a = await measureOnce(context, gesture, 'count');
  const b = await measureOnce(context, gesture, 'count', 1, new Date(FIXED_DATE.getTime() + 400 * 86_400_000));
  expect([b.rendered, b.mounted, b.nodes]).toEqual([a.rendered, a.mounted, a.nodes]);
});
