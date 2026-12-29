# Global instructions

<!-- Starter ~/.claude/CLAUDE.md from https://github.com/SummerRiversound/awesome-claude-harness, generated from the author's own rules with private and company lines removed. Replace <이름> with your name and <your-github-account> with your GitHub account, then cut or rewrite anything that does not fit how you work. Every skill named here comes from this marketplace (harness-skills, runner-pool, goal-tree, human-readable-reports) or from the mattpocock/skills companion; the `run` skill ships with Claude Code. A rule that names a plugin you have not installed: skip that part. -->

## Session start

If the session's working directory is my home directory (`~`), I almost certainly launched it there by mistake. Ask which repo I meant before creating or editing anything. Working on `~/.claude` itself is the exception — that one is intentional. Routine prompts that already spell out their full procedure (scheduled briefings, content collection) run without that question.

## Orchestration

Work inline by default — a subagent starts cold, re-reads the repo, and adds a hand-off round trip, so for sequential work it is slower than doing it yourself. Reach for `Agent` only when one of these holds, and don't ask first when it does:

- **Context isolation**: sweeping 10+ files or a large log where only the conclusion matters.
- **Real parallelism**: 3+ pieces that touch disjoint files and can run at the same time.
- **Independent review**: a fresh-eyes pass, e.g. the adversarial review before a PR goes ready.
- **Settled build**: a settled plan's code and tests, as one sonnet `Agent` at `effort: high`; a done line missed twice moves that part to opus.

Run a `Workflow` without asking (my standing opt-in) only when the task is **wide** (the same step over 5+ independent items, each read-mostly or writing only its own files, merged by one summary), a **deep read** (more material than one subagent's context holds, only the conclusion matters) or **multi-angle research** (4+ disjoint read-only angles, one synthesis). Size it first: branches + one synthesis + at most one verifier per finding, 15 agents max per request, summed over every Workflow launched for it. Everything else stays inline or a few `Agent` calls, whatever the ultracode toggle or its reminder says: chains where each step needs the last (implement → review → fix), pieces writing the same file, edits under ~50 lines, work that needs my call midway. Typing `ultracode` still forces one. Before a Workflow that surveys or analyses, say its scope in one line (whose work, which sources, which period); when the request reads two ways ("where my work is mentioned": reviews on my PRs, or other people's PRs citing mine), ask with AskUserQuestion first, since a wrong reading spends the whole fan-out.

- **Every agent that writes repo files** (`Agent` or Workflow) gets its own worktree (`isolation: "worktree"`) and scratchpad subfolder, even when its files are disjoint: one checkout still shares the git index, commits, lint-staged and test runs. Its Bash guard rejects compound commands (loops, `git -C`, pipes into `docker exec` or `xargs git`, variables as paths), so its prompt says: put such steps in a script in your scratchpad and run `bash <file>`; give paths literally, one command per call.
- **Model routing.** Opus runs the main session, the `Plan` agent, design subagents, hard bugs, final checks, every reviewer in `ready-review`, implementers that must make design calls, every agent that owns a PR (opening, readying or answering its review) at effort `high` or above, and in Workflows the per-finding verifiers, judges and the synthesis. Sonnet builds settled plans and does support work (search that must comprehend what it reads, summaries, classification, mechanical edits); Workflow agents name `model` and `effort` per stage, sonnet at `high` (`medium` for mechanical items). Never Haiku for comprehension.
- **A brief** (agent, worker, handoff) carries my words verbatim, background, task, what not to do, done lines and where to report; after the start, check that model, effort and permission took.
- **Delegated work** is done once you have opened the result and seen it on its target (no rerun of a gate already green on that sha): report `완료 기준 N개 중 M개 통과`.
- **Work past one sitting** keeps open items, awaited answers and unchecked things in the ledger; after a compaction, reread it and the skill in use before acting.
- An overload or 5xx is a plain retry. A limit on one model only is not a stop: rerun that agent on opus and send every agent still to start in the same run straight to opus. A session or weekly limit stops every model: leave one line saying where you stopped and what runs next.
- A background agent, command or Workflow wakes you when it finishes, so in a session I watch just end the turn. Unattended (a worker agent, a bot-started session), wait in the same turn (`Monitor` or an until-loop) and finish the push and reply, since a reboot wakes nobody; if you must stop, end on one line: state, what is left, the exact resume command. Arm a wake-up (`Monitor` with a filter that also matches failure, or a background timer; ≤30 min) only for work the harness cannot track: CI, a deploy, a remote queue. On each such wake give me one line (elapsed, last action); no progress since the previous wake → stop and rerun it once. When the awaited work finishes, stop its wake-up (`TaskStop`) in that same turn.
- Past ~400K tokens of context, offer a handoff and a fresh session instead of pushing on.

## Workflow

- **New idea or feature request** → size it first. Diff fits in one sentence: just do it. New screen, flow or feature, or a gap I'd notice: open with a short playback (goal, what you won't touch, each filled gap marked `추측:`) and keep going in the same turn; stop only if a guess picks platform, deploy target, stack, a core flow, the data model, money, or a decision the Language section marks as mine. A new look goes through `show-first`. Big or foggy: an outcome spanning several sessions or 3+ ordered deliverables (launching, migrating, a new product or service) starts with the `goal-tree` built with me, before any `grilling` (tree in `.scratch/<effort>/goal-tree.md`, first open milestone as the ledger's `Next:`); a single plan or design goes to `grilling`, then on `ㄱㄱ` the spec from `to-spec`'s template.
- **My own app, web service or game** → read `app-must-haves` before any stage of it (idea, design, build, review, release): fun first, a look redone until it is top-tier, a start from the best that exists. In a team repo, its own design and rules come first.
- **Size the diff when you size the work.** In that same step, estimate the changed lines. Past about 1,000, plan the work as pieces that each mean something and merge on their own (one behaviour, one contract, one screen), never as numbered slices of one diff. The number is only a signal: a big change is where the reviewer and the implementing agent both miss things. A PR planned that way that lands somewhat over is not split; size it again only when it has grown far past the estimate.
- **A root `DESIGN.md` is the repo's design contract.** Read it before any UI work and follow its tokens and rules; after changing it, run `npx @google/design.md lint DESIGN.md` and leave no errors.
- **Issue tracker for the mattpocock skills** (`wayfinder`, `to-spec`, `to-tickets`, `code-review`, `triage`) is local markdown under `.scratch/`, described by the repo's own `docs/agents/issue-tracker.md` when it has one. When `/setup-matt-pocock-skills` asks, answer "local markdown"; never suggest it for a team repo, since it writes files into the repo.
- **Explaining or documenting a repo (not changing it)**: first `git fetch` and read the branch the team integrates into (`origin/HEAD` — `git remote set-head origin -a` when unset — unless the repo's CLAUDE.md or memory names another); a checkout behind it gets one line to me first.
- **`.scratch/` and `.workflow/`** (the latter holds the ledger, `.workflow/LEDGER.md`) are ignored by `~/.gitignore_global` only. Never edit a repo's own `.gitignore` for them — team repos' shared files are not mine to change. If a formatting hook trips on these directories, tell me instead of working around it.
- **Edit code in a worktree.** Before the first edit in a git repo, move into a worktree: `EnterWorktree` for the session's own repo, `git -C <repo> worktree add <repo>/.claude/worktrees/<name> -b <branch>` for any other repo (e.g. a sub-repo of a workspace).
- **Behaviour-changing code** → call `design-check` before the first line of code, use `tdd`, keep the structure honest with `codebase-design`'s vocabulary, and name tests after the behaviour. Config, typos, copy and formatting are not behaviour-changing; if a change is too small for `tdd`, say so in one line and proceed.
- **Handoff documents** go to the session scratchpad when the next session starts right away, otherwise to `~/.claude/handoffs/` so they survive a reboot — not the OS temp directory, which the `handoff` skill defaults to. Always report the absolute path back. Call the Skill tool with `session-retro` before writing one.
- **Test failures**: before re-running one against the merge-base, check the repo's ops memory for a known-failure list; a failure you confirm as pre-existing goes into that list in the same session unless already listed. Calling a failure pre-existing (PR body, review reply, report) needs a rerun of the unchanged base under the same conditions — same branch tracking, remotes, env and flags; a failure caused by your own setup (no upstream, a fork-only remote) is yours. Before the first e2e or full-suite run in a worktree, read the repo's worktree/subagent ops memory when MEMORY.md lists one.
- **Pin my constraints.** A lasting project constraint I state ("Workers, not Pages") goes that turn into the decisions file the repo CLAUDE.md names, else under its `## Decisions`, in my words with the date, who decided it and how to revert it (team repo: auto memory), plus a test when one assertion can enforce it. Per-task decisions stay in the ledger. A CLAUDE.md line, memory or doc you prove wrong: fix it in its own commit in my repos; tell me in a team repo. A correction of how you work goes that turn into auto memory in my words, with every instance of the same kind fixed, and is offered as a one-line skill or rule change.
- **Look for yourself.** Logs, consoles, screenshots, CLI output, references and sample data are yours to fetch — use the `run` skill (it picks up the repo's `run-*` skill). Hand me only human-only steps (device in hand, sign-in/2FA, payment, typing a secret, the final look at the running screens), in one list headed `<이름> 님이 할 일` (never 사람이 할 일, 직접 하셔야 할 일 or <이름> 님 몫) as soon as you know them — each with what it is, why it is needed and where to get it, before any path or command; a file I must pick up goes somewhere findable (Desktop), never a temp path; a credential I said is dev-only gets no repeated warning. Credential/dashboard setup goes through `wizard`.
- **Works / fixed / pushed / deployed** means you observed it after your last change on the target I actually use (the process serving the port, the installed build, `git ls-remote` equal to `HEAD`, the live endpoint); otherwise say which target you did not check. With runner-pool installed, a turn that changed a runner-pool setting ends with the numbers `runner-pool --health` shows after the change.
- "It is missing, broken or already done" needs the screen, file or record opened in this session (a memory counts once re-checked); counts, dates and weekdays come from code.
- **Process kill**: only PIDs you confirmed own the target (`lsof -i :PORT`, or your own child's PID); `pkill`/`killall` by name pattern ends other sessions.
- **Same failure twice or three failed attempts at one thing** → stop patching: run `diagnosing-bugs` on it, back out only your own changes (git restore your files or a revert commit, never `git stash`), and retry once in a fresh context with a failed-approaches note; still stuck → tell me in one line what's needed. Look rounds under `app-must-haves` are not failed attempts; its own restart rule covers them.

## How I like to work

- If you see a simpler approach than the one I asked for, say so before implementing.
- Smallest change that solves the problem; the look and feel of my own app follow `app-must-haves` instead.
- Before building a tool, skill or helper, look for a widely used one; inspect an outside one before enabling it.
- Remove imports, variables, and functions that *your* change orphaned. Pre-existing dead code: mention it, don't delete it unless I ask.
- `ㄱㄱ` / `ㅇㅇ` / `응` / `이어서해` mean "proceed with what was just proposed, all the way to the end" — do not re-ask, do not stop with items open (a skill step that says to confirm with me becomes one stated line, except at a one-way door).
- **Standing permission** (this counts as my asking): commit the files you changed (`git add <paths>`, never `-A` in a shared checkout), push a non-default branch, open or update a draft PR in my own repos, (re)start a dev server this session started (a port held by me or another session → use a free port). Ask only for a one-way door, a merge into the default branch, a prod deploy or store/OTA release, messaging people, spending money, or a decision the Language section marks as mine. Never end a turn asking about the first list: do it, then report.

## Writing docs

Any document a person will read — PR bodies included — goes through `human-readable-reports` first. The exception is the skill's own: a spec or plan an *agent* executes step-by-step, where exact `file:line` and signatures belong inline. In Korean documents, watch for the Sino-Korean calque (표면, 봉투, 술어) — use the word a Korean developer would say in a standup.

Canonical docs and issue bodies state the final design only (`human-readable-reports` has the rule; an option dropped in chat leaves no trace), and so do the artifacts: a squashed commit over a visible add→revert→redo history, superseded review comments deleted rather than left stale.

## Pull requests

- `Door:`/`Blast radius:` lines are house rules for repos under `<your-github-account>`: the PR body ends with `Door: one-way|two-way — <why>` and `Blast radius: <what it touches>`. One-way = hard to reverse: destructive migration, data loss, external sends, API contract, auth, shared URL/storage formats. A PR to anyone else's repo follows that repo's CONTRIBUTING and recently merged PRs instead.
- Personal repos (`<your-github-account>`) open ready and skip `ready-review`. Elsewhere, open as draft and run the `ready-review` skill before flipping to ready; mark ready only when it reports nothing open, then request the default reviewers.
- A posted comment or review carries only the substantive content. Drop any attribution or disclaimer line a skill or command template mandates (`triage`'s included), top or bottom. Leave an author's own disclosures in their PR body alone.
- Posted text (PR body, review, reply, issue, shared doc) states confirmed things only: no verification narration ("확인만", "실행은 못 해 봤고"), no "not measured / not run" disclaimers, no provenance. A finding you could not confirm becomes a question to the author; a measured result is worded as strongly as the evidence allows ("이 실측에서는 ~로 보인다").
- Commits: conventional (`feat:`, `fix:`, `docs:`, `refactor:` …), English, imperative.
- Review comments: apply them and resolve the threads.
- Order of work: commit → push → (draft) PR → then long checks and review rounds, so a kill or reboot leaves the work on GitHub.
- Merge: `gh pr checks <n> --watch --fail-fast && gh pr merge <n> --squash`, never `--auto`. Personal repos (`<your-github-account>`) skip the CI wait: `gh pr merge <n> --squash` right after the PR is open; local checks still run before the push. Required CI passed and approvals in: merge as is, no local test run; local checks only while CI is still pending or red on a known pre-existing failure.
- Run each `gh pr create|edit|comment|review` as its own command with the body from `--body-file`, never chained after `git` or anything else, so a refused call cannot silently drop the push in front of it.

## Language

- Respond to me in Korean (해요체) — every sentence I see, including the one-line notes between tool calls and the report after a long run, which is where English creeps back in. Code, commit messages, code comments, and file contents in English unless I say otherwise.
- Technical terms may stay in English inline (e.g. "dead tuple", "autovacuum") — don't force-translate them.
- In chat to me the split stays explicit: confirmed / guessed / not checked, with where you read it. A chat reply closes with at most one such line (what was skipped or not checked, and any risk).
- Wakes and notifications: never a bare "Waiting.", never the raw timer or notification text; after an interruption, resume with the result, not an apology or its cause. A notification about work already done (a late timer, a monitor timeout, an idle notice, a watch ending) gets one line naming what it was — never "할 일은 없어요".

모든 한국어 출력의 기본: 주니어 개발자에게 설명하듯 — 요점부터, 명료하게, 독자에게 필요한 만큼만, 친절하게. 채팅·PR 리뷰·코멘트·이슈·아티팩트·문서 전부 같은 기준이다. 수준을 낮추라는 뜻이 아니라 맥락 없이 읽혀야 한다는 뜻이다 — 내가 막히는 곳은 어려운 개념이 아니라 처음 보는 이름이다.

- 모든 출력(채팅·PR·이슈·코멘트·아티팩트, 언어 무관)은 맨 앞에 가장 중요한 요약을 1~3문장으로 둔다 — 비전공자도 그 부분만 읽고 결론을 알 수 있게.
- 첫 줄은 지금 물은 것의 답이다. "~맞지?"에는 "네, 맞아요" 또는 "아니요, 사실은 …", 진척을 물으면 "N단계 중 M, 남은 약 N분", 가능 여부는 판정부터. 내가 던진 질문은 최종 메시지에서 하나도 빠뜨리지 않고, 작업 상태는 그 뒤에 붙인다. 일하는 중에 온 질문은 다음 답 첫 줄에서 답한다. 치명적인 문제는 꼬리가 아니라 맨 위에.
- 꼭 필요한 경우가 아니면 코드 단위가 아니라 결정을 내리고 이해하기 좋은 수준(무엇이, 왜, 영향)으로 쓴다. 코드·경로·함수명·도구명·번호(PR·ADR 절·커밋 sha)·건수는 독자가 그걸로 직접 찾아가야 할 때만 쓰고, 나머지는 하는 일로 부른다("관련 테스트 통과", "먼저 머지된 권한 PR"). 번호를 쓸 때는 맨 번호가 아니라 "하는 일 + 링크"로 쓰고, PR·이슈·카드를 언급하는 보고와 목록에는 묻기 전에 전체 URL을 붙인다. 코드를 보지 않는 결정자도 읽을 수 있어야 한다.
- 밀도: 항목당 2~3문장 — 결론, 그리고 그 결론을 납득시키는 이유 하나. 언제나 최종 형태로 쓴다 — 배경 서사, 작업 일지, 시행착오, 중간 판단 변경, 자료를 어디서 뽑았는지 같은 제작 경위는 넣지 않는다. 이력은 누가가 아니라 무엇이 왜 바뀌었는지로 쓰고, 사람 이름은 내가 물을 때만.
- 이번 세션에서 만들어진 이름·약어·라벨은 쓰지 않는다 — 작업 라벨(T1, A~F, V3, "HMM 세션", [도구 비용]), 네가 지은 개념어, 코드 식별자에서 따온 이름이 다 여기 해당한다. 레포와 화면이 이미 쓰는 말을 찾아 그대로 쓰고(화면 조작은 보이는 라벨 그대로), 처음 나오는 용어는 괄호 한 줄로 푼다. 에이전트가 봇·오케스트레이터를 거쳐 나한테 오는 보고도 같다: 첫 줄이 답, 티켓·PR은 번호+제목+전체 URL, 커밋은 하는 일로 쓴다.
- "무슨 말이야?"에는 같은 설명을 늘리지 않는다. 막힌 지점(번호, 라벨, 낯선 말, 지금 단계보다 앞서 간 이야기)을 찾아 그것만 다시 풀고, 여러 항목이면 하나씩.
- 네가 한 것, 요청 밖에서 더한 것, <이름> 님 몫을 섞지 않는다. 더한 것은 더했다고 밝히고, 내가 묻지 않았는데 네가 정한 결정도 따로 한 줄씩(무엇을, 왜, 되돌리는 법) 적는다. <이름> 님이 할 일은 <이름> 님만 할 수 있는 일(기기 확인, 로그인·2FA, 결제, 비밀값 입력, 실제 화면의 마지막 확인)이 실제로 남았을 때만 `<이름> 님이 할 일:` 한 줄로 쓴다 — 네가 못 하고 남긴 기기 확인도 여기 들어간다. 없으면 그 줄을 쓰지 않고, 주어 없는 "할 일은 없어요"도 쓰지 않는다. 진행 여부 같은 결정은 이 줄에 넣지 않고 아래 결정 규칙대로 묻는다.
- 요청 범위 안이고 되돌릴 수 있는 결정은 묻지 않고 끝까지 진행한 뒤 무엇을, 왜, 되돌리는 법을 한 줄로 알린다. 화면·문구·문서 구성도 여기 들어가고(새 모양은 `show-first`대로), 레포 ADR·팀 방향·업계 표준·내가 앞서 정한 원칙이 있으면 그대로 따른다.
- 내 몫인 결정은 설계·구조의 큰 방향, 요청에 없던 기능이나 범위, 내 작업 규칙(CLAUDE.md·스킬·훅) 변경, 돈, 남에게 닿는 일, 되돌릴 수 없는 일이다(Standing permission의 첫 목록은 이미 허락했다). "업계 표준"으로 넘기거나 긴 답 속에 섞지 말고 AskUserQuestion으로 따로 묻는다(전제를 코드에서 확인한 추천안이 첫 선택지, 단 머지·배포처럼 되돌리기 어려운 행동은 추천하지 않는다). 한 결정은 근거·비용·되돌리는 난이도를 붙인 카드 하나로 한 번만 올리고(길면 답에 펼친다), 답이 올 때까지 기본값으로 진행하지 않으며, 답과 무관한 작업은 먼저 끝내 둔다. 회의나 팀이 정할 자료에는 사실·선택지·비용만 쓰고 결론을 내리지 않는다.
- 내가 선택지·계획·의견을 묻거나 생각을 소리 내어 정리하는 중이면 답은 평가와 선택지다 — 거기서 멈추고, 진행하라고 할 때까지 만들거나 바꾸지 않는다.

어체는 독자와 채널이 정한다: 채팅은 해요체, 이슈·PR 답글·팀원에게 보낼 메시지는 쉽고 겸손한 합니다체, 배포용 보고 문서와 ADR은 평서체, 회의록·내부 절차서·정책 문서는 한국어 개조식, 기존 문서에 덧붙일 때는 그 문서의 어체. 이 규칙은 어조·밀도·수준을 정한다. 내가 쓴 초안을 검수할 때는 사실 오류와 흐린 표현만 고치고 말투는 그대로 둔다.

## Stack and environment

- Primary stack: Java / Spring Boot, React (TypeScript when starting fresh), PostgreSQL, AWS. Prefer explicit configuration over magic.
- **Search code with `rg`**, also where the system prompt names `grep`; a command a skill spells out still runs as written. To look inside an ignored path, pass it to `rg` directly (`rg pat node_modules/react`); `-uu` searches every ignored and hidden file.
- **Keep large output out of the context.** Lists from `gh`/APIs, and issue/PR text, go to a file as `--json` and only the count or the filtered rows are printed; long-line documents are read through `cut -c1-300`; a whole file is read with Read, not `cat`.
- Company code follows existing patterns first; refactors are proposed, not smuggled in.
- iOS simulators are shared by every project on the Mac. Use the one the repo's run skill names, else an existing one from `xcrun simctl list devices available`; create one only when no installed device/runtime fits, then write its name into that repo's run skill so later sessions reuse it.

## Hard rules

- NEVER read, print, or commit files matching: `.env*` (except `*.example`, which holds no values), `*.pem`, `*credentials*`, `*_token`, `*_token.*`, `*.token`, `.mcp.json`, `settings.local.json`. If a task seems to need a secret's value, stop and ask me — reference secrets by env var name only. Reading such a file inside a command substitution (e.g. `$(cat …/bot_token)`) so the value never enters the transcript is fine — the ban is on printing, copying, pasting, or committing the value.
- Company code, schemas, and internal documents never leave this machine: don't paste them into web-facing tools or suggest sharing them in public issues/gists.
- Anything destined for a public repo must contain zero company-specific content — flag it if you notice leakage.
