---
name: runner-pool
description: Check or tune how Claude sessions on this computer share CPU for tests, type checks and builds. Use when a run waits for tokens, when the user asks why tests are slow or who is running what, when the machine is overloaded by parallel sessions, or when setting up or tuning the runner-pool plugin (token count, memory floor, wait limit, shared service stack).
---

# runner-pool

The plugin's hook rewrites every heavy Bash or Monitor command to run through `runner-pool` and
notes it in the call's context; below the wrapper's full path is written as `runner-pool`. It denies
a call only when wrapping would change what runs (a trailing `&`, or a command that already calls
`runner-pool` in part), and then names the command to use.

## How the sharing works

The computer has one pool of tokens, cores minus one by default. A whole suite, build or e2e run
takes 3 tokens and gets 3 worker processes; a run narrowed to test files or a name
filter (`vitest related` when its imports reach at most 20 test files, a folder holding at most 20; not `jest --findRelatedTests`), prettier, eslint, ruff or markdownlint on named
files (or on `$(cat list)` / `$(git diff --name-only ...)`), and a command whose tools it cannot name take 1 token
and 1 worker; git commands (a commit or push too, whatever its hooks run: they are short and block the work after
them) and package installs (`npm ci`) take none and start at once. The hook leaves git, linters, `npm run lint`
and a run of one test file unwrapped; an explicit `-n N` or `--workers N` takes N tokens (up to the
tokens outside the lane). Playwright always counts as big, and so do Unity `-batchmode`, `xcodebuild`, `blender -b`,
`expo run:* --no-bundler` and `ffmpeg` encodes (joining single pictures into one starts at once). `pre-commit run`
takes 3 tokens, or 1 when it names one scanner or linter hook (`pre-commit run semgrep --files a.py`). `runner-pool --size <command>` prints which
size a command gets. Two tokens (the small-run lane) are kept for 1-token runs, so a small run
starts at once while a lane token is free, even with big runs queued. Big runs wait in arrival
order, and the first one waiting keeps each shared token as it frees up; with the lane full, a
small run takes a shared token only when one is left over beyond that. This is the same model
Kubernetes requests, the GNU make jobserver and Bazel's local resources use: admission counts
declared shares, not live CPU readings, because two sessions reading "6 cores idle" at the same
moment would both start and overload the machine. Live memory is checked as a second gate: free
memory and, on macOS, the kernel's pressure level, since macOS shows a high free percentage while it
swaps. Whole test suites also run one at a time per machine: a suite grows after it starts, so the
check at its start cannot see what it will use.

## Running a long suite

Run a whole suite, e2e run or build with `run_in_background: true`; the hook raises the Bash
timeout to 7200000 ms (Claude Code's maximum) and keeps your `run_in_background`, and you are
woken when it ends. A `timeout` you give the call still holds: it is counted from when the run
starts, not while it waits for tokens, and a run past it ends with exit code 124. Give one to a
command that may hang, long enough for the run on a busy computer. A foreground call
is fine for a narrowed run. When the run ends or the call is stopped, everything it started is
stopped too, including a server you started inside it with `&`.

## When a run waits

1. Run `runner-pool --health` for the numbers (tokens in use, big runs queued and the longest wait, last
   hour's waits, node use) and `runner-pool --status` to see who holds the tokens and since when.
   A run never gives up: past the wait limit it says so and keeps its place.
   Use `runner-pool --status --json` when a program reads the result, e.g. a parallel runner checking `tokens_free`.
2. If you only need part of the suite, narrow it (a file path, `-t name`, `-k name`, `file::test`):
   it then takes 1 token and usually starts at once.
3. Otherwise wait. Do not split the suite into pieces to dodge the queue. `RUNNER_POOL_BYPASS=1`
   is only for testing this plugin; the hook refuses it outside a checkout of its repository.
4. `runner-pool --reap` lists test workers whose parent died more than 30 minutes ago;
   `--reap --kill` stops them. Ask before killing.

## Other machines

When the user has another machine (a desktop, a spare laptop, a server) reachable over ssh, attach it
with `runner-pool --add-node <ssh host>`; repeat for each machine. It reports what the machine lacks
(git, Node.js, uv, Rust, a C compiler) and for which checks; installing those is the user's step on that
machine. A check then goes to a node when it would wait here and the node has a free slot; `kinds=` on the node's line limits which checks it takes.
Attach as many slots as the machine runs well at once: a third of its cores is the default, fewer for a slow one.
`runner-pool --status` shows each node's slots; `--remove-node <ssh host>` takes one off.

After changing a setting or a node, run `runner-pool --health` once the next runs have gone through and
report its numbers with the change, so the effect is measured, not assumed.

## Settings (environment variables, in `settings.json` under `env`)

Each can also go in `~/.config/runner-pool/settings`, one `KEY=VALUE` per line (`#` starts a comment line).
That file is read on every run and every hook call, so a change there reaches sessions already running;
`env` in `settings.json` reaches only sessions started after the change, and wins when both set a key.

| Variable | Default | What it sets |
|---|---|---|
| `RUNNER_POOL_TOKENS` | cores minus 1 | Size of the shared pool |
| `RUNNER_POOL_BIG` | 3 | Tokens and workers for a whole suite or build (at most the tokens outside the lane) |
| `RUNNER_POOL_SMALL_LANE` | 2 | Tokens only 1-token runs may take; big runs hold at most the rest |
| `RUNNER_POOL_LOW_BUILDS` | 1 | A build or render that names no test runs at a lower priority (utility class on macOS, nice 10 on Linux), so servers and apps go first on a full machine; 0 turns it off. Does not reach a Gradle daemon already running |
| `RUNNER_POOL_MEM_MIN` | 15 | A new run waits while free memory is under this percent, or macOS reports memory pressure, and someone else is running; 0 turns both off |
| `RUNNER_POOL_SUITES` | 1 | Whole test suites (a test runner no file, filter or `related` narrows) running at once on this machine |
| `RUNNER_POOL_SUITE_MEM` | 0 (off) | GiB one whole suite reaches here. A further suite starts only while free memory covers it plus what the running suites have yet to grow into |
| `RUNNER_POOL_WAIT_MAX` | 1800 | Seconds a run waits in total (service lock and tokens) before it says who holds them; it keeps waiting in its place |
| `RUNNER_POOL_SERVICE_PATTERN` | unset | Regex for commands that use one shared service stack (fixed container names or ports); they run one at a time |
| `RUNNER_POOL_INNER_HOOK` | unset | Path of another Bash hook that should also check each command inside `runner-pool`; its deny or ask is passed on, its allow is not |
| `RUNNER_POOL_INNER_HOOK_LIMIT` | 15 | Seconds that hook has for each wrapped command. No answer in time denies the call |
| `RUNNER_POOL_SIZE` | guessed | `small` or `big` for one run, when the guess is wrong |

Worker caps: vitest (`VITEST_MAX_WORKERS`, and the threads and forks caps for vitest 3 and older),
pytest-xdist with `-n auto`, cargo and Rust tests, make (unless `MAKEFLAGS` already has `-j`) and
gradle read variables; jest, Playwright, Blender and xcodebuild read none, so after `runner-pool --` they get
`--maxWorkers=N`, `--workers=N`, `-t N` or `-jobs N` added to their arguments. Unity and ffmpeg get no cap.

Also raise Claude Code's own Bash limit to its maximum, two hours, so a run can wait and then
finish: `"BASH_MAX_TIMEOUT_MS": "7200000"`. It caps foreground calls, and background calls cannot
run longer than two hours either. Sessions pick up `env` changes after a restart.
