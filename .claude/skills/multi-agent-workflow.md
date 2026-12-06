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
on green CI; non-blocking behaviour points become a follow-up ticket. Stop and ask the maintainer
if any blocking point is a behaviour defect, a `procedure` point, a product or design decision or a
security doubt, if a class or the statement that the behaviour is correct is missing or uncertain,
if a point would have to be reclassified by the merging session to fit, if the round touches a file
other than tests, if a new test fails or reveals a defect, or if any reported mutation still
survives; the tester's limit and the counting rules are unchanged; see `CLAUDE.md`, step 2.5.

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
- every class added by the return rule below.

Classes added by the return rule: none yet.

The standard tier is allowed only for documentation, stories, visual polish and rounds whose diff
touches only test files. A diff that mixes classes takes the highest one (a story and a hook with
state: the most capable tier), and in doubt the tier is the most capable. The light tier is
allowed only for operations whose outcome verifies itself (watching CI, cleaning up worktrees and
processes, bookkeeping), never for a judgement (planning, implementation, QA, review, diagnosis).
The launch prompt states the tier and the reason (not the ticket: model names are not published
on GitHub, `CLAUDE.md`, "Language of everything published on GitHub").

**Return rule.** When an escaped defect (see "Quality measures") is traced to a pull request whose
review ran at the standard tier, its class joins the mandatory list from the moment the
escaped-defect issue is opened, and is written into the list by the pull request that fixes it.

## Fresh agent instead of a resume

A resume continues an existing agent run with a new message or by resuming its transcript. A run
that stops at its turn cap is resumed right away (within a few minutes, while its cached context
is still valid) when little work is left. After two resumes of the same run, or when the stopped
run's context is about 150k tokens or more, the next continuation is a new agent, never a resume:
never a third resume, and a fresh agent even at the first stop of a run above about 150k tokens.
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

## Long steps: wait for the completion notification

A step that may last more than three minutes (the `scripts/heavy.sh` queue,
`scripts/check-verdict.sh`, an e2e run, a CI watch) is started in the background, and the agent
ends its turn waiting for the completion notification: no `sleep` loop and no repeated status
check of a running step. Reason: a foreground command is moved to the background after 180
seconds anyway, and polling turns were about 11% of the agents' cost in the last periodic review.
This applies to interactive runs only: a headless run (`claude -p`) keeps the current waiting,
because its process exits when the turn ends (maintainer decision, 2026-12-06).

The session that runs the pipeline answers an agent's "waiting on its own background work" notice
without starting new work for that agent, and checks the step itself if no completion notification
arrives, so no agent is left waiting without a bound.

## Image batches for visual reviews

A visual review that reads screenshots (a periodic UX scan, a baseline review over many stories)
gives each agent at most about 45 images, grouped by component family, and a final pass merges the
findings and removes duplicates. Same images, same resolution, same checks: only the split
changes. Reason: images stay in the context, so the cost of one agent grows with the square of its
image count (maintainer decision, 2026-12-06).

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

**Rollback rule.** When the count of a window after the change exceeds the baseline (checked
provisionally at each periodic review, since the count can only grow, and final once 10 pull
requests are merged after the last one of the window), every measure in the list "Measures under
watch" returns to its previous text and the maintainer is asked before it is applied again.

Measures under watch, each with its previous text:
- the standard-tier allowance for review ("Review tier by risk"); previous text: the most capable
  tier by default, the standard tier only on an explicitly low-risk ticket;
- the fresh agent rule ("Fresh agent instead of a resume"); previous text: resumes allowed.

### First-pass rate

The first-pass rate is the share of merged pull requests of a window (10 consecutive merged pull
requests, as above) that had no QA rejection and no review rejection, counted as in `CLAUDE.md`
step 2.5: red CI is not a rejection; a pull request with a QA rejection only, or a review
rejection only, is not a first pass; a pull request merged through the missing-tests exception is
not a first pass. The baseline is the rate of the pull requests merged before this rule, recorded
outside the repository (no figure in the repository). Goal: the rate rises while escaped defects
do not.

**Review rule.** If the rate of the first full window after #941 is not above the baseline, the
periodic flow review proposes changes to the "Risk signals" of `planner.md` to the maintainer.

## QA before closing

The tester verifies **every acceptance criterion** with an explicitly named test that covers it
(not "I checked it by eye"); if Playwright does not start because of environment/permission
limits, the tester says so explicitly instead of faking a local outcome — for the e2e part CI is
authoritative. A PR must not be marked ready with incomplete QA kept quiet.
