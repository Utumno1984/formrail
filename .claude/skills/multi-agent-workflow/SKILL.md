---
name: multi-agent-workflow
description: Standard for the pre-merge review and the QA validation of a ticket before marking it ready — use it as a quick reference for the developer/tester/adversarial-reviewer pipeline described in full in CLAUDE.md and in the agents in .claude/agents/.
---

# Multi-agent workflow

A quick reference to the complete pipeline (the source of truth remains `CLAUDE.md` and the
individual agents in `.claude/agents/`: this skill distils only the rules that are easy to forget
or get around under pressure).

## Order, without skipping steps

`planner` → `developer` (branch + draft PR) → green CI → `tester` (QA) →
`adversarial-reviewer` (red team) → `gh pr ready`. If the tester or the adversarial reviewer
reject, the PR goes back to the developer and the pipeline restarts from the CI check. **After 2
rejections by the adversarial-reviewer, or after 2 rejections by the tester, on the same ticket,
stop and ask the maintainer**; work resumes only on the maintainer's instruction (maintainer
decision, 2026-11-12). The two counts are separate, and rejections are counted, not returns to
the developer. Red CI does not count. The count is per ticket, not per PR. A rejection also
counts when it comes from a round restricted to the points of the previous round, and also when
the problem found is new (not one of the points already approved). The details are in
`CLAUDE.md`, step 2.5.

Exception (maintainer decision, 2026-12-05): the pipeline does not stop on the second rejection
by the adversarial-reviewer when the reviewer gives EVERY blocking point the class `test gap` (a
missing test: a surviving mutation or an uncovered case; the other classes are `real defect` and
`procedure`) and states explicitly that the behaviour is correct. Then the developer adds the
tests in a round that touches only test files, and the merging session checks that round with
`git diff --stat`, re-applies every reported mutation and confirms each is killed, comments the
result on the PR (the original points with their class, the diff stat, mutation → test) and merges
on green CI; non-blocking behaviour points become a follow-up ticket. That follow-up is an entry in the
review-notes collector ticket ("Unstable tests and review notes" below). Stop and ask the maintainer
if any blocking point is a behaviour defect, a `procedure` point, a product or design decision or a
security doubt, if a class or the statement that the behaviour is correct is missing or uncertain,
if a point would have to be reclassified by the merging session to fit, if the round touches a file
other than tests, if a new test fails or reveals a defect, or if any reported mutation still
survives; the tester's limit and the counting rules are unchanged; see `CLAUDE.md`, step 2.5.

For a ticket with the pre-mortem signals of `planner.md`, a pre-mortem comes before the developer
starts (section "Pre-mortem" below).

## Pre-mortem

Only for tickets with the two pre-mortem signals of `planner.md`: processes, signals, locks or
state in scripts (signal 4), and public legal or commercial text (signal 5).

Before the developer starts, the adversarial-reviewer, at the most capable tier, reads the ticket
and the code it will touch and lists the ways the change can break: a numbered list, each point
with a concrete scenario and a check a test can make. The list is published as a comment on the
ticket, in neutral English (or returned for publication when `gh` is blocked).

- Every point becomes an acceptance criterion of the ticket, with its named test (`planner.md`,
  "Rules"), before the developer starts. The planner, run again on the ticket, writes the criteria
  and updates the "Estimated size" line; when the estimate is 400 lines or more, the splitting
  rule of `planner.md` step 4 applies.
- A point that would change the scope or needs a product decision becomes a question for the
  maintainer (signal 3), not a criterion.
- A pre-mortem is not a rejection and does not enter the counts of `CLAUDE.md` step 2.5.
- The first review of the pull request checks the pre-mortem criteria like any other.

## The adversarial reviewer must REALLY be invoked

The easiest way to cheat, even unintentionally: declaring "adversarial reviewer: APPROVED" after
a manual review of the diff done by the session itself, without ever launching the
`adversarial-reviewer` subagent through the Agent tool. It has already happened in this project
(ticket #10): the final report said "approved" but the subagent had never started, and the real
round (actually launched, at the most capable tier) found a real blocker that the manual review
had missed.

**Before accepting an "APPROVED"**, check that the report explicitly states that the subagent
was invoked through the Agent tool (not "I reviewed the diff myself"), at the tier required by
"Review tier by risk" below. A missed round is worse than no round: it gives false confidence.

## Review tier by risk

Rule files name tiers (the most capable tier, the standard tier, the light tier), never models:
the only map from tiers to model identifiers is the model-choice section of `CLAUDE.md`.

Review at the most capable tier is mandatory for:
- code with logic or state;
- concurrency (asynchronous flows, races, ordering, cancellation);
- focus management and accessibility;
- the Pro engines;
- scripts and workflows that act as CI gates;
- the files that define the pipeline (`CLAUDE.md`, `.claude/agents/`, `.claude/skills/`);
- every class added by the return rule below.

Classes added by the return rule: none yet.

The standard tier is allowed only for documentation, stories, visual polish and rounds whose diff
touches only test files. Documentation here never includes the files that define the pipeline
(`CLAUDE.md`, `.claude/agents/`, `.claude/skills/`) nor the scripts and workflows that act as CI
gates: for those files the review runs at the most capable tier. A diff that mixes classes takes the
highest one (a story and a hook with state: the most capable tier), and in doubt the tier is the
most capable. The light tier is allowed only for operations whose outcome verifies itself (watching
CI, cleaning up worktrees and processes, bookkeeping), never for a judgement (planning,
implementation, QA, review, diagnosis). The launch prompt states the tier and the reason (not the
ticket: model names are not published on GitHub, `CLAUDE.md`, "Language of everything published on
GitHub").

**Return rule.** When an escaped defect (see "Quality measures") is traced to a pull request whose
review ran at the standard tier, its class joins the mandatory list from the moment the
escaped-defect issue is opened, and is written into the list by the pull request that fixes it.
So that the rule can be applied, the internal pipeline record (kept outside the repository) notes,
for every merged pull request, the tier its review ran at.

## Fresh agent instead of a resume

A resume continues an existing agent run with a new message or by resuming its transcript. A run
that stops at its turn cap is resumed right away (within a few minutes, while its cached context
is still valid) when little work is left. After two resumes of the same run, or when the stopped
run's context is about 150k tokens or more, the next continuation is a new agent, never a resume:
never a third resume, and a fresh agent even at the first stop of a run above about 150k tokens.
The context figure is read from the token usage reported in the agent's completion notification,
or else from the context of its last response. A stopped run with fewer than two resumes and a
context below about 150k tokens is resumed, even when much work is left.
Reason, with the measured figures: a prompt resume costs about 1-2k new tokens, a fresh agent about
75-125k to rebuild its context, so a fresh agent pays off only on long remaining work with a large
context.

Before the new agent starts, check the fixed point: the last commit pushed on the branch and the
pull request description updated to that state. Work in the old worktree that is not pushed
(commits not pushed, files not committed) is listed in the brief as not done, and the old
worktree is removed only after this check.

The brief of the new agent contains exactly:
1. the fixed point (pull request, branch, commit);
2. the open points, numbered (for a QA or review continuation, the points of the previous round
   and the commit of that round);
3. the done criterion;
4. the model tier chosen, with its reason written in the brief;
5. the common rules.

Never the history of the previous run. The rejection counts of `CLAUDE.md` step 2.5 are per
ticket and unchanged by a fresh agent, and a review continuation stays a round restricted to the
previous points ("Rounds after the first" in `adversarial-reviewer.md`).

## One report and bounded waits

An agent run (developer, tester, adversarial reviewer, planner) delivers exactly one report, as
the last action of the run, written after every step it started has ended. A run that ends its
turn while a step is in flight delivers its report at that point, and the later, real report is
lost; an interim message replaces the final report (maintainer decision, 2026-12-07). The
interactive/headless distinction does not apply to agent waits.

A step that may last longer than one wait slice (150 seconds) starts in the background and is
waited inside the run: the `scripts/heavy.sh` queue, `scripts/check-verdict.sh`, an e2e run. The
agent tool moves a foreground command to the background when the timeout of its call expires (120
seconds by default), and in any case after 180 seconds, so a wait is cut into slices that end with
a margin under both:
- start it as `( <cmd>; echo "exit=$?" ) > <log> 2>&1 & echo $! > <pidfile>`, with `<log>` and
  `<pidfile>` outside the worktree (for example in the session scratchpad), so they stay out of
  `git status` and of a `git add`, and read the exit code from the `exit=` line of the log, because
  the wait below returns 0 whatever the step's exit code;
- wait for it in slices of `timeout 150 tail --pid=<pid> -f /dev/null`, each slice in its own tool
  call with the call timeout set to 170000 ms (the default 120 seconds is shorter than the slice):
  exit 124 means it is still running (wait again), exit 0 means it ended (read the `exit=` line of
  the log). No `sleep` loop and no status polling between slices.

If the tool answers "moved to the background", the run does not end its turn: it keeps waiting in
slices on the PID. A step that ended between two slices makes the next slice return 0 at once.

A step started in the foreground that the tool moves to the background is not started again, and
it has no recorded PID. Find its PID with `ps -eo pid,args`, in three steps:
1. Look at how `ps` shows the step: `ps -eo pid,args | grep -F '<script name>' | cut -c1-150`. `ps`
   shows a script started through its shebang by its interpreter, `bash scripts/heavy.sh --class
   build ...`, not as it was typed (`scripts/heavy.sh --class build ...`). The lines that start
   with `grep` (or `ugrep`) or with `/bin/bash -c` are the search itself and the shells that started
   a command: never wait on them.
2. Write a pattern anchored at the start of the step's arguments as `ps` shows them, with one
   character in brackets, and keep only the lines whose `readlink /proc/<pid>/cwd` is the real path
   of the run's own worktree: other agents run the same step from their own worktrees. For
   example, for `scripts/heavy.sh --class build scripts/check-verdict.sh`:
   ```sh
   w=$(cd <worktree> && pwd -P); ps -eo pid,args | grep -E '^ *[0-9]+ [b]ash scripts/heavy\.sh ' | while read -r pid args; do [ "$(readlink /proc/$pid/cwd)" = "$w" ] && echo "$pid $args"; done
   ```
   The brackets keep the search from matching itself, and the anchor keeps it from matching the
   shell that started the step, whose arguments contain the same text further along.
3. Act on the lines printed. One line: wait on that PID with the same slices, then read the output
   from the file the tool named. Zero lines: the step has ended; read the output from the file the
   tool named. More than one line: the step was started more than once in the run's own worktree;
   wait on each PID in turn, then read every file the tool named.

Never `pkill -f` or `pgrep -f` with a pattern that also matches the calling shell.

When an agent report says a step is still running, or the report is missing, the report is
incomplete: the session checks the step itself, then continues the work with the rules of "Fresh
agent instead of a resume". The session's own waits (the interactive session that runs the
pipeline waiting for an agent's completion notification) are unchanged.

## Image batches for visual reviews

A visual review that reads screenshots (a periodic UX scan, a baseline review over many stories)
gives each agent at most about 45 images, grouped by component family, and a final pass merges the
findings and removes duplicates. Same images, same resolution, same checks: only the split
changes. Reason: images stay in the context, so the cost of one agent grows with the square of its
image count (maintainer decision, 2026-12-06).

## UX scan

A UX scan is incremental: it covers the visual baselines changed since the last scan, plus the
showcase stories, in the image batches of the section above.

- It runs when at least 40 distinct baselines have changed since the last scan, or in the pull
  request that changes more than 40 (the scan then covers that pull request's baselines, and the
  counter restarts from its merge commit).
- No full scan while 15 or more tickets opened by scans are open; after that, at most one full
  scan every 60 merged pull requests.
- At most 10 tickets per scan; further improvements go into one collector ticket, not dropped.
- Tickets opened by a scan carry the label `ux-scan`, so the count is
  `gh issue list --label ux-scan --state open`.
- The commit of the last scan is kept in the internal pipeline record.

These figures are initial values, re-checked at the next periodic flow review.

## Unstable tests and review notes

A ticket for an unstable test is opened only on evidence from CI: at least two distinct CI runs
fail the same test (same file, line and title), on at least two different branches or on `main`,
and the ticket links the log of each run. A run counts when the test fails at least one attempt,
so a test reported "flaky" after a passing retry counts.

- A timeout seen only locally on files the change did not touch counts only when the same test
  repeats in two different deliveries (two different tickets).
- A test that fails in every attempt on one branch only is a defect of that branch, not an
  unstable test.
- A test that the branch adds or changes, or a test in a file the branch touches, that fails at
  least one attempt on that branch is a defect of that branch, whatever the count: it is fixed in
  that pull request, not tracked as an unstable test.

Low-severity review notes never become individual tickets: they are added to the one open
collector ticket for review notes (created when none is open), each with its pull request, file
and line, and a mark when the note points to a possible real defect. The follow-up of non-blocking
points in `CLAUDE.md` step 2.5 is an entry in that collector ticket. An entry marked as a possible
real defect is checked by the coordinating session when the pull request is merged; when the defect
is confirmed, the entry leaves the collector ticket and gets its own ticket. `planner.md` (Rules) and
`.claude/skills/verify-and-merge/SKILL.md` §6 point to this section.

The threshold is an operational rule, applied from merge.

## Context of the session that runs the pipeline

At a merge boundary, with no agent running and a context above about 150k tokens, the session that
runs the pipeline first writes its state outside the repository (pull requests in flight with
their head commit, rejection counts per ticket, running agents, open questions, the queue) and
then asks the maintainer to compact the conversation. It never asks for a full clear while agents
are running: a clear loses them (maintainer decision, 2026-12-06).

## Quality measures

Two measures, compared over time at the periodic flow review (every 10 merged pull requests).

### Escaped defects

An escaped defect is a defect found after merge in code already merged on `main` (product code,
scripts, tests or workflows), whoever finds it (another ticket's QA or review, a downstream
consumer report, a release check), traced to the pull request that introduced it. Not counted: a
limitation declared in the "Out of scope" of the origin ticket, and a requested change of
behaviour.

How it is counted: each such issue carries the label `escaped-defect` and a line `Origin: #<PR>`
in its Context. A defect counts for its origin pull request if it is reported before 10 further
pull requests are merged after it (equal exposure). A window is 10 consecutive merged pull
requests. The baseline is the window of the 10 pull requests merged immediately before the pull
request of #941, which introduced these measures. The count is reviewed at every periodic flow
review (every 10 merged pull requests) in the internal pipeline record. A defect whose origin
cannot be traced to one pull request is recorded with `Origin: unknown`, not counted in a window,
and listed at the periodic review.

Baseline labelling: when the pull request of #941 is merged, the issues already opened for defects
in the code of the 10 pull requests of the baseline window are labelled retroactively with
`escaped-defect` and given the `Origin:` line, under the same definition; later reports on those
pull requests are labelled the same way. Non-blocking notes of a review, already known before the
merge, are not escaped defects.

**Rollback rule.** When the count of a window after the change exceeds the baseline (checked
provisionally at each periodic review, since the count can only grow, and final once 10 pull
requests are merged after the last one of the window), every measure in the list "Measures under
watch" returns to its previous text and the maintainer is asked before it is applied again.

Measures under watch, each with its previous text:
- the standard-tier allowance for review ("Review tier by risk"); previous text: the most capable
  tier by default, the standard tier only on an explicitly low-risk ticket;
- the incremental UX scan with its trigger and caps ("UX scan"); previous text: a full UX scan at
  a fixed cadence of merged pull requests, with no cap on the tickets it opens;
- the threshold for opening a ticket on an unstable test ("Unstable tests and review notes");
  previous text: no threshold, a ticket for any unstable test observed;
- the fresh agent rule ("Fresh agent instead of a resume"); previous text: resumes allowed.

### First-pass rate

The first-pass rate is the share of merged pull requests of a window (10 consecutive merged pull
requests, as above) that had no QA rejection and no review rejection, counted as in `CLAUDE.md` step
2.5: red CI is not a rejection; a pull request with a QA rejection only, or a review rejection only,
is not a first pass; a pull request merged through the missing-tests exception is not a first pass.
When a pull request is closed and another one is opened on the same ticket, rejections are counted
per ticket, as in step 2.5: the merged pull request is a first pass only if no pull request of its
ticket had a QA rejection or a review rejection. The baseline is the rate of the pull requests
merged before this rule, recorded outside the repository (no figure in the repository). Goal: the
rate rises while escaped defects do not.

**Review rule.** If the rate of the first full window after #941 is not above the baseline, the
periodic flow review proposes changes to the "Risk signals" of `planner.md` to the maintainer.

### Size bands and test gaps

Two measures, both compared at the next periodic flow review:
- the first-pass rate per size band of the diff, with the size counted as added plus removed
  lines, generated files left out, as in `planner.md` step 4: under 150, 150-399, 400-999,
  1000 and over;
- the share of first review rejections of a ticket that contain at least one `test gap` point
  (cause classes in `adversarial-reviewer.md`). Goal: below one in four.

## QA before closing

The tester verifies **every acceptance criterion** with an explicitly named test that covers it
(not "I checked it by eye"); if Playwright does not start because of environment/permission
limits, the tester says so explicitly instead of faking a local outcome — for the e2e part CI is
authoritative. A PR must not be marked ready with incomplete QA kept quiet.
