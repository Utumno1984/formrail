/**
 * Burns `ms` of main-thread time (the function list's self-test, #1112 part 0f). A named function of its own, in a
 * module of its own: the diagnosis's self-test (e2e/perf-trace/trace.spec.ts) must find it first in the function list
 * of a trace, with this name and this file. Not in the story file that calls it: Storybook's transform of a story file
 * leaves parts of its source map without a source, so a function there may not be mapped at all, while a plain module
 * keeps an exact map.
 * Under the gestures' fixed date (`page.clock.setFixedTime`) `performance` is Playwright's fake: its `now()` still
 * advances at real speed, but each call runs the clock's own script. The work is done between two reads, so the
 * function's own time is most of the time it burns, not the clock's.
 */
export function perfProbeBusy(ms: number): number {
  const start = performance.now();
  let sink = 0;
  while (performance.now() - start < ms) {
    for (let i = 0; i < 100_000; i++) sink = (sink * 31 + i) | 0;
  }
  return sink;
}
