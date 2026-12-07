---
name: verify-and-merge
description: Procedure the Formrail coordinating session follows to verify a PR live and merge it — use it before every gh pr ready/merge. Agents and delegated headless sessions never merge.
---

# Verifying and merging a PR (coordinating session of the project only)

The merge is done by the coordinating session of this project (maintainer delegation,
2026-11-12, see CLAUDE.md, step 3 "Merge"); the agents in `.claude/agents/` and the delegated
headless sessions never merge. Follow this procedure when a PR is ready for the final review,
before `gh pr ready`/`gh pr merge`.

## 1. Isolated worktree, never the shared checkout

`<verify-dir>` is a scratch directory outside the repository, one per PR (for example
`<scratch>/formrail-verify-<N>`). From the main checkout of the repository:

```bash
git fetch origin <branch> --quiet
rm -rf <verify-dir>
git worktree add --detach <verify-dir> origin/<branch>
```

Never in the shared main checkout: it may have a headless session active on the same or another
branch.

## 2. `node_modules` via hardlinks

From the main checkout:

```bash
for d in node_modules packages/core/node_modules tests/react-18/node_modules; do
  rm -rf "<verify-dir>/$d"
  mkdir -p "$(dirname "<verify-dir>/$d")"
  cp -al "$d" "<verify-dir>/$d"
done
```

**Gotcha**: the `rm -rf` of the destination BEFORE the copy is mandatory — if the destination
already exists, `cp -al src dst` creates a nested `dst/basename(src)` instead of merging the
content (it happened twice on the `tests/react-18` sub-workspaces).

## 3. Static checks

```bash
cd <verify-dir>
scripts/heavy.sh --class build scripts/check-verdict.sh   # npm run check (lint + types + build + unit) + verdict
npm run bundle:check
npm run changeset:check
```

All green before going on. For `npm run check` the outcome is the `VERDICT:` line of
`scripts/check-verdict.sh`: report the `VERDICT:` line verbatim and read the script's exit code (0 only for `GREEN` and `GREEN-AFTER-SERIAL`); never pipe the command through `tail`, `head` or `grep`; no `VERDICT:` line and exit code 75 mean the step did not run, never green. `VERDICT: GREEN-AFTER-SERIAL (<files>)` is green: the
failed unit test files passed when re-run once in series.

## 4. e2e and visual

The complete e2e and visual suites are run by CI, which must be green (`gh pr checks <N>`): do
not run them in full locally (maintainer decision, 2026-11-27). Locally, run only the tests
touched by the PR (`npm run check` stays mandatory before every commit). The only local visual
run allowed is `npm run test:visual:update`, solely when there are new or changed baselines to
generate, run through `scripts/heavy.sh` (`--class e2e`), shutting the containers down at the end;
the comparison stays in CI. Heavy steps (`npm run check`, Storybook build, e2e, visual) always go
through the machine queue `scripts/heavy.sh` (`--class build` or `--class e2e`): it starts a step
only with CPU pressure (`some avg10`) below 40% and a load at most the number of cores; exit code
75 means the step did not run and is reported, never retried in a loop:

```bash
npx playwright test <file> -g "<name>"   # only the e2e tests touched by the PR
```

Visual snapshots need Docker; if Docker has just been started (manually or by a local
SessionStart hook), the actual start takes 30-60s — wait first.

**Alongside other heavy work on the same machine**, go through `scripts/heavy.sh`: two
complete Playwright suites (726 tests each) in parallel took ~7x the normal time out of pure
CPU/Chromium contention, not because of a code problem. When there is no room the queue waits
(exit 75 = not run, reported, not retried in a loop), and never discard an anomalous result (too
slow, a number of tests much lower than usual) without checking the machine pressure.

**A single failed timing/animation test** (e.g. a CSS transition with a short-timeout
`waitForFunction`) under high load is often a false negative: run it again in isolation
(`npx playwright test <file> -g "<name>"`) once the machine pressure has dropped, before judging whether it
is a real bug.

**Known flake, not blocking**: any `*-inside-dialog` story in the visual suite (listbox/combobox/
select inside a Dialog) can fail with a ~1% pixel diff (text/border rendering) and pass on the
next attempt without any code change — it never blocks a merge on its own, but it must be
ticketed if it recurs (see issues #90, #111).

## 5. Check that the adversarial reviewer was REALLY invoked

"APPROVED" in the report is not enough. Check in the log/transcript of the headless session (or
in the full Claude Code transcript, `<session-id>.jsonl` in the local transcript directory of
this project — for sessions before 2026-11-12, the directory of the former `react-object-page`
checkout — if the worktree that produced it has already been removed) that the
`adversarial-reviewer` subagent was really launched through the Agent tool at the tier that
"Review tier by risk" in the `multi-agent-workflow` skill (`.claude/skills/multi-agent-workflow/SKILL.md`) requires for the diff — a manual review
of the diff done by the session itself, at any tier, is not a review round, even if the reported
verdict is correct.

If a headless session ended halfway right after starting a subagent in the background without
waiting for it (the parent process exits with `end_turn`, the subagent is killed): resume it
with `--resume <session-id>`, instructing it to invoke the adversarial reviewer on the existing
code/PR, without redoing the development or opening a new PR. That resume counts toward the
limit of the `multi-agent-workflow` skill, section "Fresh agent instead of a resume": never a third
resume, and a fresh agent with a compact brief when the context is about 150k tokens or more.

## 6. Verification comment and merge

A second adversarial-reviewer rejection made only of missing tests is merged without APPROVED only
through the exception in `CLAUDE.md`, step 2.5, and its PR comment.

A comment on the issue (not on the PR) in the standard style: what was verified, the numeric
results (unit/e2e/visual), the low-severity review notes reported in full (not summarised) — if
a note points to a possible real bug (not just style/wording), say so explicitly, do not bury it
among the minor notes. The comment follows the "Language of everything published on GitHub" rule
in `CLAUDE.md`. The low-severity notes are also added to the one collector ticket for review
notes (`multi-agent-workflow` skill, "Unstable tests and review notes"), never to individual tickets.

```bash
gh pr ready <N>
gh pr merge <N> --merge --delete-branch   # merge commit, never squash
```

Try it directly: it often goes through without the `!` prefix. If the auto-mode classifier
blocks it as "Merge Without Review", ask the maintainer to run the same command with `!` in
front.

## 7. Clean-up

```bash
git worktree remove <verify-dir> --force
```

If the path no longer exists (e.g. the scratch directory is on a tmpfs that is cleared when the
machine restarts): run `git worktree prune -v` from the main checkout to clean up the leftover
administrative references.
