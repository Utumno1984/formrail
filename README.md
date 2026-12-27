# Formrail

_Formerly `react-object-page` (npm: `@react-object-page/core`)._

An **open-core** React design system: an independent, headless implementation of two widespread
enterprise UI patterns — the **List Report** (a list with filters, selection and bulk actions) and the
**Object Page** (a sectioned editor with an anchor bar, a sticky save bar and dirty-tracking) — for
teams that want that UX without a proprietary stack.

- **Home page**: https://formrail.dev/
- **Live demo and documentation (Free)**: https://formrail.dev/storybook/
- **Pro demo**: https://formrail.dev/pro/

The old project-site address (`https://utumno1984.github.io/formrail/`) redirects to `formrail.dev`.

## Install

```bash
npm install @formrail/core
```

Peer dependencies: `react` and `react-dom` (18 or 19). See
[`packages/core/README.md`](packages/core/README.md) for the quick start and the styling options.

## Free and Pro

- **Free** (`@formrail/core`, [MIT](LICENSE)): typography and icons, `Button`, `Field` and the
  form controls (`Input`, `Checkbox`, `Switch`, `RadioGroup`, `Select`, `Combobox`, `Calendar`,
  `DatePicker`), overlays (`Dialog`, `Sheet`, `Menu`, `Tooltip`, `Toast`),
  `Tabs`/`Accordion`/`Breadcrumb`/`Pagination`, feedback (`MessageStrip`, `Spinner`, `Skeleton`...) and
  the simple versions of the **List Report** and **Object Page** floorplans (with `useObjectPageForm`
  and `useDirtyGuard`).
- **Pro** (`@formrail/pro`): components with a real technical moat (virtualization, advanced
  dirty-tracking, Change Summary, a dialog with an embedded grid). The package is private
  (`"private": true`, not published on npm) and has a **separate commercial license**
  ([`packages/pro/LICENSE`](packages/pro/LICENSE)); the source is readable in this repository, but the
  MIT license of the root covers `packages/core` only. See [`packages/pro/README.md`](packages/pro/README.md).

## Status

- The Free package is complete for the Free batch and is being prepared for its first npm release as
  `0.x`: the API may still settle after the first real-world feedback.
- Pro is in development and not published. Today it contains the Change Summary engine and component
  and the virtualized List Report; the rest of the Pro batch has not started and has no date.

The full plan (component inventory, Free/Pro split, architecture, roadmap) is in
[`docs/planning/design-system-spec.md`](docs/planning/design-system-spec.md).

## License

`packages/core` is [MIT](LICENSE) © Daniele Ingusci. `packages/pro` is under a separate commercial
license.

## Contributing

Development notes (workflow, running Storybook and the end-to-end tests locally) are in
[`CONTRIBUTING.md`](CONTRIBUTING.md).

Performance: the `perf` CI job measures real gestures on the production Storybook and writes a table to its job
summary, one row per gesture (counters measured/budget with their limit, ×1 median, threshold, verdict, CPU 4×
median), then the raised and lowered budget lines. The counters are the React components rendered and the
DOM nodes (the elements inside `body`: the head, where Storybook adds a preload link per chunk, is not counted); the list gestures (those that open a list) also count `firstFrame`, the components rendered between the event that
starts a list gesture and the first animation frame after it (the work before the first frame the user sees). A counter measured without a
budget fails. Counters pass up to the budget +1% (at least +10); a time
passes under its threshold (the median of the slowest runner run +30%, or a fixed 200 ms once a gesture is under 200 ms), judged on a
second series of five before it is red. To lower a budget after a change that makes a gesture cheaper, copy the
lines of `perf-budget.proposed.json` from the job's `perf-results-*` artefact into `perf-budget.json` in the same
pull request; never raise a line without saying why in the pull request. `npm run test:perf` runs the same
measure locally in the CI image (counters equal the CI ones; local times never become thresholds). When the job is
red on a gesture over budget, it also records a Chromium trace of that gesture (at most five, the largest overruns
first) in the `perf-traces-*` artefact, listed in the "Traces" section of the summary: download it and open the
`.json` file in Chrome DevTools, Performance panel, "Load profile". The times inside a trace are inflated by the
recording; the verdict is always the measure. `npm run perf:trace -- <gesture>[,<gesture>]` records the same traces
locally in `test-results/perf/traces/`. Under each traced gesture the summary lists the 10 functions and the 5 source
files or packages with the most sampled self time (the JS samples between two marks around the gesture, each given to
the function on top of its stack, with its share of the non-idle time), with their original names read from hidden
source maps that only the `perf` build writes and no served script points to. Each sample owns the time until the next
sample, as in the DevTools flame chart; the last one of the window stops at the end mark.
It is a sample, not a measure: a function that V8 inlined shows its time under its caller, and no list is printed with
fewer than 20 non-idle samples or with less than half of the time in scripts mapped (the line says why). The VM's own
frames, such as `(program)` and `(garbage collector)`, and native code are listed with their time but have no script to map: they count
on neither side of that share. An `(injected script)` is a script with no URL, one that the page or the test tool
evaluated (Playwright's init scripts and `evaluate` calls): it has no file and no map, so it counts as unmapped, as
does a script of the build without a map. The line of a function is
the one the build's map gives: exact for the packages' sources; in a `*.stories.tsx` file, whose map Storybook's story
transform makes coarser, it can be approximate, or missing (the function then counts as unmapped). The "Browser console" section of the summary lists what the browser reported on
the measured pages of each gesture (types `error`, `warning` and `pageerror`, phase `load` or `gesture`, grouped with a
count, text cut at 500 characters, at most 20 groups per gesture): a `pageerror` (except a "ResizeObserver loop"
notification) or an `error` that carries "Minified React error #" fails the gesture in either phase, because a render
that stopped can measure cheaper than the product; every other entry is listed and never fails. An exception thrown in
a timer callback is a `pageerror` too: the Playwright clock that fixes the date reports it as a console error, which the
harness recognises by the location of that console call, the clock's own script (an error the page logs itself stays an
`error`).
