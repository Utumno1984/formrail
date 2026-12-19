# Formrail — contributor guide for AI-assisted work

Formrail (until 2026-11-11 `react-object-page`: GitHub repository, npm `@react-object-page/core`,
Storybook; rebrand in ticket #428) is an **open-core** React design system: a headless,
independent implementation of two widespread enterprise UI patterns — **List Report** (a list
with filters and bulk actions) and **Object Page** (an editor with anchored sections, a sticky
save bar and a dirty guard). No third-party code, assets or CSS are touched: only generic,
freely implementable interaction and composition patterns, described in the abstract (see
`docs/planning/design-system-spec.md`).

**Business model — open-core**:
- `packages/core`: MIT, free, published on the public npm registry. Primitives and "simple"
  versions of the floorplans (see the segmentation in `docs/planning/design-system-spec.md`, §3).
- `packages/pro`: commercial licence ("to be defined"), **lives in this public monorepo**
  (maintainer decision, 2026-11-03: the source is readable, the moat is service and licence),
  with `"private": true` until the package is published on GitHub Packages (no runtime
  licensing). It is extended only through explicit tickets (MVP roadmap, §6). **Commercial plan
  (maintainer decisions, 2026-11-13, replacing "recurring subscription"; not to be renegotiated
  without a new maintainer instruction; details in `docs/planning/design-system-spec.md` §8)**:
  target: company teams (ERP, business management software, admin portals); a per-developer
  licence with a one-time payment, with 12 months of updates included and use with no time limit of the
  versions received (perpetual licence for the versions received) (maintainer decision, 2026-11-26), sold through a Merchant of Record,
  **Paddle** (maintainer decision, 2026-11-26: Lemon Squeezy does not accept new sign-ups and
  closes on 2027-03-31; source in spec §8, point 4), which handles EU VAT and invoicing. Before
  pushing sales: a landing page with a waiting list / pre-order (demand validation), ticket #490.
  Study/refactoring ticket #489 to make the Pro engines (Change Summary, Form Rebase) decouplable
  from `@formrail/core`, for teams that use React Hook Form or TanStack Form. **Distribution
  (maintainer decision, 2026-11-26)**: GitHub Packages, dedicated GitHub organisation
  `formrail-dev`, package `@formrail-dev/pro` installed through an npm alias (`@formrail/pro`);
  it replaces the private npm organisation (superseded: private npm packages are paid, and no
  fixed cost is allowed), no runtime licensing. Details in §2.4 and §8.
- The complete planning document (component inventory, general-class technical pitfalls,
  Free/Pro segmentation, MVP) is `docs/planning/design-system-spec.md`. **The planner always
  reads it before creating tickets.**

## Role of the coordinating session: coordinating the project team

The maintainer works directly with the session opened in this repository (maintainer decision,
2026-11-12). Whoever works in this repository (interactive or headless session) coordinates the
team in `.claude/agents/`; in this guide that session is called the **coordinating session**.
For every request, follow the pipeline without skipping steps:

1. **planner** → creates the GitHub tickets (or returns questions: forward them to the
   maintainer and wait). For a ticket with the pre-mortem signals of `planner.md`, the
   adversarial-reviewer first lists on the ticket the ways it can break, and those points become
   acceptance criteria before the developer starts (`multi-agent-workflow` skill (`.claude/skills/multi-agent-workflow/SKILL.md`), "Pre-mortem").
2. For each ticket, in dependency order:
   1. **developer** → branch `feat/<N>-<slug>` (or `fix/<N>-<slug>`) and **a draft PR right
      away** (`Closes #<N>`), so CI runs on every push except work-in-progress commits marked
      `[skip ci]`. Code and tests together: unit tests (Vitest), **e2e for every externally
      visible behaviour** (Playwright, against Storybook or a minimal test page). `npm run check`
      green.
   2. **Green CI** on the PR (`gh pr checks <N> --watch`): lint, types, build, unit tests, e2e.
      If it is red, the PR goes back to the developer: the tester and the adversarial reviewer
      do not start on red CI.
   3. **tester** → QA: every behaviour in the ticket from the point of view of a library user,
      smoke test on the build (static Storybook and/or the published bundle), uncovered cases.
   4. **adversarial-reviewer** → red team of the diff, last, on code that is already green and
      verified.
   5. If the tester or the adversarial reviewer report problems, go back to the **developer**
      with the complete list and restart from step 2 (CI). **Limit (maintainer decision,
      2026-11-12)**: after **2 rejections by the adversarial-reviewer**, or after **2 rejections
      by the tester**, on the same ticket, stop and ask the maintainer; work resumes only on
      their instruction. How to count:
      - the two counts are separate (2 for the adversarial reviewer, 2 for the tester) and are
        not added together;
      - rejections are counted, not returns to the developer: it is an objective measure;
      - red CI is not a rejection: the PR goes back to the developer without entering the count;
      - the count is per ticket, not per PR: closing a PR and opening another one on the same
        ticket does not reset it;
      - a rejection also counts when it comes from a round restricted to the points raised in
        the previous round, and also when the problem found is new.

      **Exception (maintainer decision, 2026-12-05): a second rejection made only of missing
      tests.** The pipeline does not stop when the adversarial-reviewer, on its second rejection
      of the ticket, gives EVERY blocking point the class `test gap` and states explicitly that
      the behaviour is correct. The classes are the adversarial-reviewer's, one per blocking
      point: `test gap` = the behaviour is correct but a test is missing (a surviving mutation or
      an uncovered case); `real defect` = the behaviour is wrong; `procedure` = a workflow,
      tooling or documentation rule was not followed. The session that merges never reclassifies
      a point to make it fit the exception. Then:
      1. the developer adds the tests, in a round that touches only test files (`*.test.*`,
         `e2e/`, `tests/`, test fixtures);
      2. the session that merges runs `git diff --stat <head of the second rejection>..<new head>`
         to check it;
      3. it re-applies every mutation the adversarial-reviewer reported (apply it, run the test,
         restore) and checks that each one is now killed by a test, and for each uncovered case
         it names the test that now covers it;
      4. it writes a PR comment with the original list of blocking points and their class, the
         `git diff --stat` output and the result (mutation → test that kills it);
      5. it merges when CI is green on the new head, without asking the maintainer and without a
         further adversarial-reviewer round.

      Non-blocking behaviour points of that rejection become a follow-up ticket: they are not
      ignored. That follow-up is an entry in the review-notes collector ticket
      (`multi-agent-workflow` skill, "Unstable tests and review notes"). An entry marked as a possible
      real defect is checked by the coordinating session when the pull request is merged; when the
      defect is confirmed, the entry leaves the collector ticket and gets its own ticket. Stop and ask the
      maintainer, as above, if even one blocking point is a behaviour
      defect (`real defect`), a `procedure` point, a product or design decision or a security
      doubt; if the class is missing or uncertain for even one blocking point, or the explicit
      statement that the behaviour is correct is missing; if the round touches any file other
      than tests (code, stories, CSS, docs); if a new test fails or reveals a defect; or if any
      reported mutation still survives. The tester's limit (2 rejections, then ask) and the
      counting rules above are unchanged.
   6. When CI is green, tester = QA PASSED and adversarial reviewer = APPROVED (or the
      missing-tests exception of step 2.5 applies): `gh pr ready <N>` and a summary (what
      changes, tests added, the adversarial reviewer's notes).
   7. **Fresh agent instead of a resume (maintainer decision, 2026-12-05)**: an agent run
      stopped at its turn cap is resumed right away when little work is left, at most twice;
      after two resumes, or when its context is about 150k tokens or more, the next continuation
      is a new agent with a compact brief, as described in the `multi-agent-workflow` skill,
      section "Fresh agent instead of a resume".
3. **Merge**: done by the coordinating session of this project, autonomously (maintainer
   delegation, 2026-11-12), only if: CI green, tester = QA PASSED, adversarial reviewer =
   APPROVED (or the missing-tests exception of step 2.5, with its PR comment), no open question
   for the maintainer. Merge commit (not squash); stacked PRs in order, with the base of the next
   one moved back to `main`. The agents (`.claude/agents/`) and
   the delegated headless sessions never merge. No direct pushes to `main` and no force pushes.
   **Only PRs that went through this pipeline are merged into `main`** (maintainer decision,
   2026-11-30: `main` is built and tested automatically downstream): no automatic merges of external
   PRs or of dependency-update bots, and automatic dependency updates stay off. Before accepting an
   external contributor or enabling a dependency-update bot, ask the maintainer first.
4. **Version and npm publishing**: the version bump of a PR that touches `package.json` is
   decided by the session coordinating the pipeline (maintainer decision, 2026-11-12), never by
   one of the agents in `.claude/agents/`. Publishing is not part of the merge delegation: no
   `npm publish` without an explicit instruction from the maintainer.

### Language of everything published on GitHub

Anything published on GitHub (issues, PRs, comments, commit messages) is written in English,
neutral and outward-facing: no personal names, no internal roles (planner, developer, tester,
adversarial reviewer, coordinating session), no round counters, no model names. The tool
attribution added automatically (the "Generated with Claude Code" line in a PR description, the
`Co-Authored-By` trailer of a commit) is allowed. Reports to the coordinating session, which are
not published, stay in Italian.

### `gh` commands

`gh` is on the `PATH`: call it as `gh ...`, at the start of the command and on its own. The
permissions in `.claude/settings.json` are per subcommand (`Bash(gh <subcommand> *)`, for example
`Bash(gh pr create *)`), and the hook `scripts/hooks/gh-command-form.mjs` refuses a `PATH=...` prefix
or a `cd ... && gh`. `"disableAllHooks": true` in `.claude/settings.local.json` turns it off per machine.

If `gh issue create`/`gh pr create` are blocked in a headless session (the auto-mode
"self-approval" classifier, not a syntax or permission problem): write the content into a local
file (e.g. `.tickets-draft/<name>.md`, already in `.gitignore`) and return it to the coordinating
session, which publishes it itself with `gh issue create --body-file`.

### Model choice by the intellectual load of the task (maintainer decision, 2026-11-01)

No strict quota constraint any more: the model is not chosen to save tokens but by the
intellectual load of the individual task. `sonnet` and `opus` remain the starting points per role
(developer/tester `sonnet`, planner/adversarial reviewer `opus`), but they are priorities, not
rigid rules:

- **Raise to opus** when the task touches focus management/accessibility, non-trivial state
  logic, real ambiguity, or a serious red team — also for the developer or the tester if the
  ticket requires it.
- **Drop to sonnet** when the task is mechanical, well specified and low risk (visual polish, a
  story, an isolated fix already diagnosed), whatever the role, with the reason stated; for
  reviews, the tier follows the list "Review tier by risk" in the `multi-agent-workflow` skill.
- Headless sessions (`claude -p`): `--model sonnet` by default (coordination/rebase/CI-watch is
  mechanical), but consider `opus` if the ticket itself is high risk.
- Document a non-obvious choice in the launch prompt (one line: model and reason). Not on the
  ticket: model names are not published on GitHub (see "Language of everything published on
  GitHub").
- **Model tiers (maintainer decision, 2026-12-05)**: rule files outside this section name tiers,
  never models. This is the only map: the most capable tier is `opus`, the standard tier is
  `sonnet`, the light tier is `haiku`. For reviews, the list "Review tier by risk" in the
  `multi-agent-workflow` skill prevails over the "Drop to sonnet" bullet above.
- Parallel work (several worktrees, several independent tickets) is fine by default — the real
  constraint is the hardware (CPU/Chromium in parallel), not the quota. Heavy
  steps (e2e, visual, build) in parallel go through the queue `scripts/heavy.sh` (CPU pressure
  below 40% and a load at most the number of cores): when there is no room the work waits, and an
  anomalous result is never ignored.
- **Maintainer decision (2026-11-27)**: machine load.
  - Locally, run only the tests touched by the change. Do not run the complete e2e and visual
    suites locally: CI is authoritative for them. The only exception is
    `npm run test:visual:update`, which may run locally solely when there are new or changed
    baselines to generate, through `scripts/heavy.sh`, shutting the containers down at the end; the
    visual comparison itself stays in CI. This does not relax `npm run check`, which stays
    mandatory before every commit, run as `scripts/heavy.sh --class build scripts/check-verdict.sh`:
    it runs `npm run check` unchanged, re-runs only the failed unit test files once in series (and,
    once, a workspace test script npm reports failed without naming a file), and
    ends with one line, `VERDICT: GREEN`, `VERDICT: GREEN-AFTER-SERIAL (<files>)` or
    `VERDICT: RED (<step or file>)`. Report the `VERDICT:` line verbatim, read the script's exit
    code (0 only for the first two), never pipe the command through `tail`, `head` or `grep`; no
    `VERDICT:` line and exit code 75 mean the step did not run, never green.
  - Heavy steps (Storybook build, full unit suite, `npm run check`, e2e, visual, Docker) run through the machine queue `scripts/heavy.sh` (`--class build` or `--class e2e`): it starts a step only with CPU pressure below 40% and a load at most the number of cores (in WSL also with at least 10 GB free on the Windows disk); exit code 75 means the step did not run and is reported, never retried in a loop.
  - Every agent always shuts down the servers and background processes it has left running.

**Priority and pace (maintainer decision, 2026-11-04, replacing "slow pace / not a
priority")**: Formrail is now a **priority** project, no longer a slow-paced side project.
Proceed ticket by ticket without stopping at every single step, unless there is a real decision
to ask the maintainer.

## Regression and tests

- Existing tests are not deleted, renamed or weakened (no `.skip`, `.only`, `.fixme`, removed
  assertions, widened thresholds or timeouts, changed expected values) to make a PR pass: if a
  test is wrong, explain it in the PR.
- Every ticket has a "## Smoke test" section in addition to the acceptance criteria.
- **Visual regression (Storybook + screenshot diff) from the first component**, not added later:
  a functional e2e test is blind to layout (centring, double scroll, a clipped focus ring can all
  be "green" with a real visual bug).

## Domain rules (general principles, see `docs/planning/design-system-spec.md` §1 for the details)

- **List Report**: a dimensionally stable footprint across loading/empty/data (no layout
  shifts); an explicit, tested contract for sorting on the first click; virtualisation explicitly
  disabled on small/empty datasets; truncated cells with a real `max-width` on the container (not
  just `text-overflow`); the truncation tooltip gated on real hover/focus, never on mount; actions
  in an overflow menu must inherit `onClick`/`disabled` from the original component.
- **Object Page / dirty-tracking (probably the core of the technical moat)**: a control that
  receives its value from outside after mount (asynchronous hydration) must never mark the form
  as "dirty" nor propagate that event as a user gesture. Prefer mounting controls already
  hydrated; if the underlying library still emits an "echo" `onChange`, there must be an explicit
  way to tell a system echo from user intent. The Change Summary (diff) is always computed
  against the real saved baseline, never against a static default. Sticky footer: always reserve
  the space, even before it appears/disappears.
- **Fields with forced/locked/disabled states**: not interactive from the keyboard either, not
  just visually dimmed; the explanation linked through a real `aria-describedby`; the API must
  offer a render-prop/hook channel to inject those properties into an arbitrary child control (a
  plain `children: ReactNode` is not enough).
- **Responsive tablet/mobile (not a blocking gate, maintainer decision, 2026-10-25)**: real
  support, not a "use a desktop" message below a threshold (see
  `docs/planning/design-system-spec.md` §1.10). In particular: the **virtual keyboard** must be
  considered explicitly when a field gets focus (`visualViewport`/`dvh`, not just width media
  queries) — the active field must not stay hidden under the keyboard. It is an acceptance
  criterion of the Field/Dialog/Sheet tickets from the moment they are created, not a polishing
  ticket at the end of the project; visual regression (ticket #4) covers mobile/tablet viewports
  as well as desktop from the start.
- **Overlays (Dialog/Select/Popover/Tooltip/Sheet)**: a disciplined, consistent z-index scale
  across the whole system (popover always above modal); a real merge of conflicting classes
  (tailwind-merge, not concatenation); overlays "controlled by external state" must still trigger
  all the internal bookkeeping (overlay stack, focus trap, ARIA announcement), verified with the
  real DOM and not only by reading the code; focus return on close captured with a stable
  reference updated only while the overlay is closed; state-control properties that are not valid
  HTML attributes must be made non-enumerable before being spread onto the DOM (tested with a
  dedicated "no leak" assertion); prefer direct prop assignment over a conditional spread when the
  target is a component (it bypasses TypeScript's "excess property" check).
- **Motion**: any transition/animation (duration, easing, which properties to animate) is
  declared as a token (`--motion-rop-*` when a shared value exists), never as a literal value
  scattered in the component. Every motion token honours `@media (prefers-reduced-motion:
  reduce)`: with the preference active, the final effect (open/closed state, updated value)
  appears without a transition, not simply "faster". On an overlay, the animation must never
  change WHEN the focus trap activates or when `useReturnFocus` reads `document.activeElement` —
  see "Overlays" above: the same `Internal/OverlayLayers` and `Internal/ReturnFocus` tests stay
  green without any tolerance/timeout change. A platform feature that is not Baseline Widely
  available follows the **Progressive-enhancement rule** (`docs/planning/design-system-spec.md`
  §1.13.6).
- **Data layer**: a runtime validation schema shared between the form and the API call (it fails
  loudly on a missing field, it does not silently propagate `undefined`); asynchronous search
  with explicit tracking of the latest request (it discards responses from superseded requests);
  a selected value outside the results of the latest search stays visible.
- **Accessibility and tests**: the accessible name of a field must not change because of a state
  marker (e.g. "modified") in a way that breaks re-querying by label in tests — if needed, keep
  the reference to the node instead of querying it again. Two "functionally identical" controls
  with the same accessible name but different effects must be distinguished by name.
- **Governance**: a per-import bundle size budget compared against a versioned baseline (not
  rewritten on every run); a changeset is mandatory on every PR that touches `packages/*`; a
  primitive that introduces a behaviour change and the companion fix in a coupled consumer are
  released in the same release. Performance gate (the `perf` CI job, `perf-budget.json`): counters
  at +1% (at least +10), time thresholds at the slowest runner median +30% or a fixed 200 ms, a
  second series of five before red; budgets are lowered in the PR that improves them and never
  raised without a written reason.

**Design principles (maintainer decision, 2026-11-28)**: [`docs/design-principles.md`](docs/design-principles.md)
is the UX/UI standard of the project. Every ticket lists the applicable principles (number and name) in its
acceptance criteria; a deviation from a principle at the `default` level needs a written rationale in the
ticket; code review checks the principles the ticket cites.

## Technical conventions

- Monorepo: `packages/core` (the only package existing at the start). `packages/pro` is created
  only when a ticket explicitly requires it (not before).
- Stack: React 18/19 + TypeScript, **headless** pattern (logic/state separated from styling,
  the same approach as react-virtual-tree-view/react-virtual-dnd-table). Build with `tsup`. Zod
  for the data-layer schemas. TanStack Query for caching/invalidation where a data layer is
  needed. Storybook for demos/documentation with visual regression active from the start. Vitest
  for unit tests, Playwright for e2e (including touch via CDP where relevant). Changesets for
  versioning/releases.
- Code, names and comments in English. **Storybook/demo text in English only (maintainer
  decision, 2026-11-01, replacing the old "Italian or English" rule)**: the product targets an
  international audience, so every string visible in a story (labels, placeholders, messages,
  fixture text) is in English, no longer mixed Italian/English. It applies from now on to new
  stories and to stories touched for other reasons; it does not require a systematic
  retroactive translation of all existing stories in one go (consider a dedicated ticket if it
  needs to be done organically).
- **Storybook: Controls/Actions/Interactions used for real, not as a formality (maintainer
  decision, 2026-10-25)**. For every component with a story that is not purely internal/fixture:
  `argTypes` that truly mirror the public API (the right control for the type — `radio`/`select`
  for a union of variants, not free text; sensible default values, not empty ones); callbacks
  (`onClick`, `onChange`, ...) wired with `fn()` so they show up in the Actions panel when the
  user interacts, not left unwired; a `play` function with the Interactions addon that scripts a
  realistic interaction (click, typing, opening an overlay) and checks the resulting state — not
  a symbolic gesture ("click once") but a case that both documents and proves a real behaviour of
  the component. The planner includes this in the acceptance criteria of every component ticket
  (from ticket #6 onwards); the adversarial reviewer checks that it was not added "just because"
  (controls that control nothing, an empty or trivial `play`).
  Demo and test controls of a story ("Simulate loading" and the like) are kept apart from the
  component's operational controls: only in the Playground or a dedicated story, inside a bar
  labelled "Demo", and never in the visual baselines of the states. Like the English-only rule, it
  applies to new stories and to stories touched for other reasons.
- Tests: `npm run check` = lint + types + build + unit tests. Before every commit: `npm run
  check`, through `scripts/heavy.sh --class build scripts/check-verdict.sh` (read its `VERDICT:`
  line and exit code, never pipe it through `tail`, `head` or `grep`). Before a ready PR: the tests touched by the change locally, and green CI, which runs
  the complete e2e suite.
- In a new git worktree the first step is `scripts/worktree-setup.sh` (never symlink `node_modules`).
- Secrets: none expected in the core (no external API, no database). If a need for
  licensing/keys arises for Pro, it is an architectural decision to bring to the maintainer
  (through the coordinating session) before implementing it, not to be invented on the spot.
