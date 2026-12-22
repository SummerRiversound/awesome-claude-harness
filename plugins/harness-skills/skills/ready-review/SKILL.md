---
name: ready-review
description: Review gate before a draft PR is flipped to ready. Use when the user asks to mark a PR ready, asks for the pre-ready review, or the PR flow reaches that step. Three read-only reviews run in parallel (defects, standards, spec), then one fix agent commits every finding it cannot refute with evidence, and the fix commits are reviewed again before the PR goes ready; only open questions come back to the user.
---

# Ready review

A draft PR is flipped to ready only through this gate. The human reviewer sees a finished result, not a list of findings to act on. The review agents carry the coding standards; the implementation context does not need to.

## 1. Preconditions (main session)

- Working tree clean, every change committed on the PR branch.
- Fresh base: `git fetch`. When HEAD does not contain `origin/$base` (or, for a stacked PR, the default branch the base should already hold), rebase first; decisions merged in between are part of the review. Review the lower PR of a stack before the upper one, then rebase the upper.
- Fixed point: `base=$(gh pr view --json baseRefName -q .baseRefName)`, then `git merge-base origin/$base HEAD`. The diff under review is `git diff <merge-base>...HEAD`.
- Spec source, all that exist, in this order: the user's request and decisions from this conversation quoted verbatim (in an unattended run, the brief that started it), never the main session's own plan; the linked issue (`gh pr view --json closingIssuesReferences`); the text of a ticket the PR names outside GitHub (an Azure Boards `AB#` item, a Jira key: its acceptance criteria, or its repro steps when it has none), fetched with the tracker's CLI or MCP; a spec file the repo keeps for this feature. The PR body comes last and only when nothing above exists: the implementer wrote it, so it describes the change and does not specify it.
- Standards sources: every agent instruction file the repo has (`AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md`, `CONTRIBUTING.md`, `docs/design-system/` when present), plus the repo's decision record when it has one (`docs/DECISIONS.md` and the ADRs under `docs/ADR/` whose topic the diff touches). A change that contradicts an accepted ADR is a finding.
- Layer 1 first: run the repo's own check scripts (lint, type-check, unit tests). A failure is implementation work, not review: fix, commit, then start.
- **Round packet, once per HEAD sha**: write `<session scratchpad>/rr-pr<N>/<short sha>/` with the diff (`git diff <merge-base>...HEAD`), the PR body and spec source, the open PRs of any paired repo, and each Layer 1 command with its output. Every agent of that sha reads the packet instead of rebuilding it, and nobody reruns a Layer 1 check on that sha.
- **Brief prompts**: each prompt carries the instructions its agent needs, so agents do not open this skill. They search the repo's instruction files and project memory for the sections the diff touches instead of reading them whole. If project memory holds a subagent-operations note for this repo (git-guard quirks, scratchpad collisions, test flags), paste only this repo's part into every agent prompt below.

## 2. Review (parallel, read-only)

Spawn all of these in one turn. Reviewers do not edit or commit; each writes its full report to `<session scratchpad>/review-pr<N>-<axis>.md` (`defects`, `standards`, `spec`) and returns one line: the blocking count and the report path. Put that absolute path in every reviewer prompt, the code-review skill's two sub-agents included, so compaction cannot lose a report. The main session opens a report only when it needs a finding's detail. Each reviewer keeps its scratch files under `<session scratchpad>/rr-pr<N>/<axis>/`, and the main session commits and pushes nothing to the PR branch until every reviewer has returned, so no file is overwritten and each report matches the sha it read.

**Small diff**: Markdown, config or manifests only under about 100 changed lines; tests only (no product code) under about 100; or product code under about 150. Run Defects and Spec only, Spec as one `Agent` with `model: opus` that also checks the diff against the repo's documented standards and the conventions of the file it lands in, and apply step 3 in the main session instead of a fix agent. The outcome rules stay the same.

**Who runs Defects**: an `Agent` with `model: opus`. Codex runs it only when the user's own instructions ask for a second model family (it catches blind spots the Claude reviewers share); never when they forbid it. Then run `command -v codex && codex login status`; when both succeed:

1. Create the throwaway copy yourself: `git worktree add --detach <session scratchpad>/rr-pr<N>/defects/mut HEAD` from the PR checkout, after noting its `git status --porcelain` and HEAD. The Codex sandbox cannot write `.git`, so Codex cannot create it.
2. Write the Defects prompt below to `<session scratchpad>/rr-pr<N>/defects/prompt.md`, with the PR checkout path, the round packet path and the report path in it. In place of the bullet's steps for making and removing a throwaway copy, tell it the copy from step 1 is its working directory and the only place to mutate. Run in the background:

   ```
   codex exec -C <scratchpad>/rr-pr<N>/defects/mut -s workspace-write --add-dir <scratchpad> \
     -c sandbox_workspace_write.network_access=true \
     -c sandbox_workspace_write.exclude_slash_tmp=true -c sandbox_workspace_write.exclude_tmpdir_env_var=true \
     --skip-git-repo-check --ephemeral -o <scratchpad>/rr-pr<N>/defects/last.txt - < <scratchpad>/rr-pr<N>/defects/prompt.md
   ```

   Codex can then write only in the copy and the scratchpad; the PR checkout is read-only to it. The two `exclude_*` settings matter because the sandbox otherwise lets it write anywhere under `/tmp`.
3. When it returns, remove the copy (`git worktree remove --force`) and confirm the PR checkout's status and HEAD still match.

After step 3, fall back to the `Agent` with the same prompt (it makes its own copy as the Defects bullet says) when `codex` is missing or signed out, when the run exits non-zero (usage limit, auth, network), or when it ends without writing the report. The report's first line names the reviewer (`Reviewer: codex` or `Reviewer: opus`), and the main session says in one line which one ran. The same rule picks the reviewer for the pass in step 4.

- **Defects**: Opus, or Codex when the user opted in (above), adversarial. Try to break the change: wrong output for concrete inputs, races, missing error paths, regressions in callers, security. Every finding carries a failure scenario (inputs/state → wrong result) plus file and line; a replacement it suggests (a locator, an API call, a command) is one it ran and saw work, or is marked untried. Also report test gaps: tautological tests (the expected value restates the code or a constant), structure-coupled tests, tests whose mocks make them unable to fail, tests whose fake DOM (happy-dom, jsdom) asserts a layout or scroll value no real browser would produce — those emulators never clamp or lay out, so the value is whatever the test set. When the change branches on a value another service sends (a message string, an error code, a status), check that the **deployed** version of that service, not only an unmerged branch, produces a value the tests cover — a branch written against the unmerged wording never runs in production. Run a mutation check on each guard, limit or branch the diff adds: remove the line, run the nearest tests, and report it when they still pass. **Mutate a throwaway copy only**: the PR's own checkout belongs to its owner, who may be running tests in it at the same moment. Note its `git status --porcelain` and HEAD, then `git worktree add --detach <session scratchpad>/rr-pr<N>/<axis>/mut HEAD` from it (dependencies set up as the repo's worktree note says) and mutate there; finish with `git worktree remove --force` on that copy and confirm the PR checkout's status and HEAD still match the noted ones. Record each result in `<session scratchpad>/rr-pr<N>/mutations.md` (guard file:line, tests run, killed or survived, sha); a later pass re-mutates only guards in files changed since that sha and carries the rest over. Search for the same cause outside the diff (sibling call sites, the other code path that computes the same value) and report every copy the change left. Then look past the edited path: name the other features that read a value or stored shape the diff changes (paired repo included), the other entry points to the same action, and the permission checks, filters or masks the existing path enforces, and report each one the change breaks, skips or leaves untested. Read the PR body claim by claim: a sentence the diff, a test or a measurement does not back ("also blocks X", "all N paths") is a finding. A claim that rests on another service or module (its ordering, limits, permission gate, who reads a stored value) is checked in that service's code on its fetched default branch, and the reviewer prompt lists the open PRs the change depends on. Finally, when the body carries a `Door: one-way|two-way` line, check it: a destructive migration, data deletion, external send, API-contract, auth, or shared URL/storage-format change labelled `two-way` is a finding. Confirm in a real browser only when a finding may be P0/P1; for P2/P3 a code read and a unit test are enough.

  Human reviewers find what a read-only pass misses by running things. The Defects agent does the same; a path it only read counts as unreviewed:
  - **Run what the diff adds.** Every script, CLI path or workflow step, with real inputs and the network stubbed: non-ASCII paths, partial success, one failing item before a good one.
  - **Plant what a removed check caught.** For every assertion, test or fixture the diff removes or loosens, name the defect it used to catch, plant it in the throwaway copy, and report it when no remaining test fails.
  - **Differential check for translations.** When the diff translates between two representations it claims are equivalent (a query and its rewrite, an old and a new reader, a port of a rule from another language), run both on generated edge inputs (shadowed names, aliases, nesting, null against empty, wrapped queries) and report every input whose results differ.
  - **Values already stored.** For each new rejection, limit or changed meaning, state what happens to values already stored and to clients that resend them unchanged, and whether they must be counted before deploy.
  - **Pinned references.** Every commit SHA, submodule, git dependency or image tag the diff pins must be reachable from its source repo's default branch; a SHA that exists only on an open PR is blocking.
  - **The real flow of the paired service.** Trace each shape the diff sends to or reads from another service through that service's fetched default branch and its open PRs. A step that works only because a test seeds state the real flow never creates is a finding; state what breaks if this PR deploys before or after its pair.
  - **Modes PR CI does not run.** For every renamed or newly required fixture, export or env var, search every importer, including integration-only, nightly and sample suites, and report those that break. For every repository variable or secret a workflow reads, check that it is set (`gh variable list`, `gh secret list`) and state what the workflow does when it is empty.
  - **Docs against docs.** Check each edited doc against the docs it cites as well as the code (requirements against test cases, a report against the changes it summarises, a decision record against its index), and report any sentence a reader would act on wrongly. A claim about where something sits on screen ("under the X tab") is checked against the component that lays out those tabs or sections, since the label existing somewhere proves nothing about its place.
  - **Severity is the cost of merging as-is**: data loss, an out-of-order deploy, a removed guard, unbounded work, a decision doc left contradicted, not only wrong output.
- **Standards + Spec**: call the Skill tool with `mattpocock-skills:code-review` (from [mattpocock/skills](https://github.com/mattpocock/skills)), passing the fixed point, the spec source, and the standards sources. It spawns its own two sub-agents, run with `model: opus`: Standards (documented rules plus the Fowler smell baseline) and Spec (missing, extra, or wrong requirements). Keep its two reports separate; do not rerank across axes. A Standards finding cites the documented rule by file and line; one without such a rule is a suggestion and does not block. A formatting finding is reported only after the repo's formatter or linter fails on that line; what the pre-commit formatter produced is not a finding.

## 3. Fix (one agent, after all reviews return; the main session for a small diff)

`Agent` with `model: opus` (fixing is implementation, not review), in the main checkout, after every reviewer has returned (never concurrently with them). Prompt = the three report file paths (read each in full before acting), the spec source, the fixed point, and any decision the user made in this conversation that bears on a finding, each quoting the user's words. The main session's own plans go in a separate list and are not refutation evidence.

Every finding gets exactly one outcome:

- **Fix and commit**: a defect, a documented-standard breach, or a spec gap. Apply the smallest fix, run the tests nearest to it, commit (conventional, English, imperative; one commit per logical fix). Never widen scope beyond the finding. After the last fix, run the repo checks once; a failure goes back to the fix that caused it.
- **Refute with evidence**: a test that proves the behaviour, a spec line, a documented repo standard that overrides a baseline smell, or a user decision. "Judgement call" alone is not evidence.
- **Open**: needs a decision the user has not made (two valid designs, spec ambiguity, one-way-door risk). State the question and a recommendation. Before marking one open, count how the rest of the codebase handles the same case: when one convention clearly dominates, follow it and cite the count as the evidence.

It writes one table, finding → outcome (commit sha, the evidence, or the open question), to `<session scratchpad>/review-pr<N>-fix.md` and returns one line: commits made, open items, and that path.

## 4. Review the fixes (main session)

Skip this step when step 3 committed nothing. Otherwise the fix commits are code no reviewer has seen.

- **One more pass**: a fresh Defects reviewer (whoever ran Defects in step 2) over `git diff <sha before the fixes>..HEAD`, with the whole diff as context. Its prompt carries the user's decisions and nothing from step 2: no report, no finding list, no fix table. A reviewer that has seen the first round confirms it.
- **It reports blocking findings only**: wrong behaviour with a failure scenario, a breach of a documented standard, or a spec gap that a fix introduced or left. The reviewer sets the class; step 3 may refute a finding with evidence but never reclassifies one to get to zero.
- **A blocking finding** goes back through step 3 and its fix is reviewed the same way, three passes at most. When the third still has one, stop: the PR stays draft and the user gets what keeps coming back.
- **Not converging**: when a pass finds as many as the one before, the same place again, or a defect inside a fix, stop fixing and name the reason first.
  - The same cause shows up in new places: fix the cause once instead of each finding.
  - Each fix breaks something else: the change is too tangled. Add the missing tests first, or split the PR.
  - Reviewers contradict each other, or the spec reads two ways: it is a decision, not a fix.
  - Findings are scattered over unrelated areas: the PR is too large. Split it.

  A root-cause fix inside the PR's scope you make and report. A redesign, a split or a spec decision is an open item for the user, with what recurs and a recommendation.
- **After ready too**: commits pushed in answer to a human review get the same pass before the reviewer is asked to look again. A fix made under review is as unreviewed as one made before it.
- **One full round per scope**: step 2 runs once for the agreed scope. A later change (a review answer, a bot-thread or CI fix, a rebase) gets this step's single pass over that change alone, never a new step 2 round, however many times it happens. A new round is due only when the change adds behaviour the reviewed diff did not have.
- **A rebase is reviewed as a delta**: bring in the base (step 1) before the pass you expect to be clean when you can. A later rebase (a conflict, a moved base) is compared with `git range-diff <old merge-base>..<old head> <new merge-base>..HEAD`. Every commit unchanged (`=`): run Layer 1 only, no reviewer. A changed commit (a resolved conflict): one pass as above over what the range-diff shows changed.
- **Tidy after**: once the pass is clean, history may be tidied: fold each fixup into the commit it fixes and keep the commits that mean something on their own. `git diff <clean sha> HEAD` must print nothing, and then no new pass is needed.

## 5. Close (main session)

- Each report opens with the HEAD sha it reviewed. If the tree changed after the last clean pass (anything but a history tidy whose diff is empty), review the new commits (step 4's single pass, or the rebase delta) before going on.
- Push. Re-check the whole PR body against what was actually committed and the current base: `Door:` / `Blast radius:`, evidence and test counts, stacking notes.
- Open items: present them to the user with the recommendation. The PR stays draft until they decide; write the open question and the next step (ready or close) as a "Held from ready" line in the PR body, and in the project's task ledger when it keeps one, so a later session does not rediscover them.
- Review-bot threads (Codex, Copilot): each one has a reply or is resolved before the PR goes ready; a human reviewer who has to repeat a bot finding has been handed unfinished work.
- Nothing open: `gh pr ready`. Then call the Skill tool with `session-retro`.
