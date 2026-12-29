# runner-pool

**Run many Claude Code sessions on one computer without freezing it.** Each session that starts a
test suite, type check or build normally grabs every core it can. With five sessions doing that at
once, the laptop stalls, tests time out and the sessions retry, which makes it worse. This plugin
makes those commands share the cores instead.

![runner-pool in Paseo: two runs waiting, this Mac's slots and charts, two nodes with full slots, and the queue](paseo/assets/overview.png)

## Install

```
/plugin marketplace add https://github.com/SummerRiversound/awesome-claude-harness.git
/plugin install runner-pool@awesome-claude-harness
```

Then add this to `env` in `~/.claude/settings.json` and restart Claude Code. It raises Claude
Code's Bash limit to its maximum, two hours, so a run can wait for tokens and still finish. The
hook asks Claude to run whole suites in the background, which has the same two-hour ceiling.

```json
"BASH_MAX_TIMEOUT_MS": "7200000"
```

Needs Python 3 and macOS or Linux.

Installed `heavy-run` before? That is this plugin's old name, and `/plugin update` keeps it at its last version. Remove it with `/plugin uninstall heavy-run@awesome-claude-harness`; with both installed, a test or build command is wrapped by both hooks and queues in two separate pools.

After `/plugin update`, sessions already running keep the hook and script of the version they
started with; that older copy hands each run and each hook call to the newest version installed
in the same plugin cache, so an update reaches them without a restart.

## See it in Paseo

If you run your sessions in [Paseo](https://paseo.sh), the Runner Pool plugin from its plugin
marketplace shows the pool as a screen: the slots each run holds here and on every node, the
queue with when each waiting run should start, a week of runs, and which agent is using the CPU,
ports and Docker; the picture above is that screen. Its source is in [`paseo/`](paseo/).

## What it does

A hook sends tests, type checks and builds through `runner-pool`, which hands out a fixed pool of
CPU tokens: each run waits for its share, and its worker count is set to match. Machines you
attach over ssh take runs too. The details:

<details>
<summary>How the hook, the token pool and the remote slots work</summary>

1. A hook checks every Bash and Monitor call. Tests, type checks, builds, e2e runs and
   `pre-commit run` are rewritten
   to run through `runner-pool` (a leading `cd <dir> &&` stays outside), and the Bash timeout is
   raised to two hours so the run can wait for tokens. A timeout the call asked for still holds: it goes
   along as `--limit <seconds>`, counted from when the run starts, and a run past it is stopped with
   exit code 124, so a hung command does not sit there for two hours. Claude does not have to resend anything.
   The hook only changes the command: your permission rules still decide whether it runs, now
   against the wrapped command. Where wrapping would change what runs (a command sent to the
   background with `&`, or one that already calls `runner-pool` in part), the call is sent back
   with the exact command to use instead. Git commands (a commit or push too, whatever its hooks
   run), linters, `npm run lint` and a run of one test file are left alone: they are short and
   block the work after them. `RUNNER_POOL_BYPASS=1` is refused outside a checkout of this
   repository, where it exists only to test the queue itself.
2. `runner-pool` takes tokens from one pool shared by every session (cores minus one). A whole
   suite or build takes 3; a run narrowed to a test file or test name (`vitest related <files>` counts as the
   test files whose imports reach those files: up to 20 is narrowed, more is big and goes to a node as a
   suite; a run pointed at folders counts the test files they hold the same way, and stays a whole suite when
   they hold half the project's test files or more; `jest --findRelatedTests` stays big; a test runner's `$(cat list)` counts as the files it names when the list holds at most 20 files
   of this folder, and is then sent to a node like them) and a formatter or linter on named files (or on `$(cat list)` or
   `$(git diff --name-only ...)`) take 1, and so do `pre-commit run` naming one scanner or linter hook (trivy,
   gitleaks, semgrep, eslint and the like) and a command whose tools it cannot name (one node script);
   a shell script is sized by what it runs. Git commands and package installs (`npm ci`, `pnpm install`) cost
   nothing and start at once, a commit or push even when its hooks run checks; a chain that also runs a test or
   build pays for that part as usual. Two tokens are
   kept for those small runs, so a quick check never waits behind a queue of whole suites. When
   the pool is empty the run waits; whole suites and builds go in arrival order, and small runs
   cannot take the shared tokens a waiting one needs. A run never gives up: after 30 minutes it
   says who holds the tokens and keeps its place. A wait whose session is gone (the shell that
   started it, or the session above that shell, ended) leaves the queue on its own.
   A shell script run as `bash <file>` holds no tokens when every heavy step in it calls its tool by
   name (`npx`, `npm`, `vitest`, `pytest`, `uv`, `tsc`, `eslint` and the like): the script starts at
   once, and each of those calls queues on its own, small or big, and may go to a node, while its
   edits, commits and echoes never wait. A script that starts a heavy step by path or through a
   variable (`.venv/bin/python -m pytest`) or runs another script waits as one big run.
   A script the hook cannot read before it runs (one the same command writes first, or one named
   through a variable such as `bash $S/check.sh`) is wrapped too and runs the same way, its calls
   by name each queuing on their own. `bash` or `sh` reads it once the shell has filled in the path, and
   if it starts a heavy step by path (Unity, `.venv/bin/pytest`), that script waits as one big run.
   So does a chain such as `F="a.test.ts b.test.ts"; npx vitest run $F`:
   each tool called by name queues alone, sized and placed by its arguments as the shell expands
   them, while the light steps around it run at once.
3. The run gets as many worker processes as tokens: it sets the caps vitest, pytest-xdist,
   cargo, make and gradle read, adds `--maxWorkers` or `--workers` for jest and Playwright, `-t` for Blender and `-jobs` for xcodebuild, and
   sets `RUNNER_POOL_WORKERS` for anything else. A build or render that
   runs no tests also gets a lower priority, so on a full machine servers and apps go first
   (`RUNNER_POOL_LOW_BUILDS=0` turns it off).
4. When the run ends, its whole process group is stopped, so no test workers are left behind.
5. A plain `npm ci` (quiet flags, `--prefix`, output redirections) that succeeds leaves a stamp of
   what it installed in `node_modules`: the lock, the dependency fields of `package.json` and the
   Node.js build. The next `npm ci` with the same stamp is skipped at once. On macOS, a worktree with
   no `node_modules` gets a copy-on-write clone of another worktree's matching tree in one call
   (about a second, no extra disk), without the tools' caches, and its root install scripts
   (`prepare` and the like) run there. `RUNNER_POOL_NPM_CI=always` installs every time, e.g. after
   `npm install --no-save` changed `node_modules` without touching the lock.
   That includes anything started inside it with `&`. If the wrapper itself is killed, the
   command keeps its tokens until it exits, and so does anything it left running in the background.
5. If memory is short (free memory under 15%, or macOS reports memory pressure) and other runs
   are going, a new run waits for memory too. A whole test suite also waits while another one runs
   on this machine, since a suite keeps growing after it starts; other big runs go ahead of it.
6. Other machines you reach by ssh (a desktop, a spare laptop, a home server: as many as you have)
   take checks too. Attach each one with `runner-pool --add-node <ssh host>`: it checks that the
   machine answers without a password and has git, Node.js, uv, Rust and a C compiler, says what is
   missing and for which checks, and writes a line to `~/.config/runner-pool/nodes`
   (`<ssh host> slots=N [workers=N]`, slots defaulting to a third of its cores).
   `runner-pool --remove-node <ssh host>` takes it off. Add `checks=npm` (or `checks=uv`) to keep one
   kind of project off a machine that runs it slowly or with tests that read local history, and
   `kinds=check,lint` (of check, lint, test, batch, suite) to send a machine only the kinds of check
   it is quick at: one that is fast at type checks can still be several times slower per test file.
   `batch` is a `vitest related` run or a folder run reaching more than 20 test files, which waits here like a whole
   suite but takes a fraction of its time; `suite` covers it too, so `kinds=check,batch` sends such
   runs to a machine while whole suites stay here. `batch_max=N` keeps a batch that reaches more than
   N test files here as well, since a related or folder run can reach a third of the suite.
   - What goes: whole checks that only read the tree (type check, full unit run, lint without
     fixes; `uv run pytest` and `uv run pyright` in a uv project), also called by path from the top of the
     repository (`node_modules/.bin/vitest run`, `.venv/bin/python -m pytest`). Pipes into text filters
     (`tail`, `grep`, `sed`, `cut` and the like) run here. The working tree as it is,
     uncommitted edits included, goes over as a git snapshot on top of the newest commit under HEAD
     that `origin` has. The node fetches that commit from `origin` over its own connection, so only
     the changes since cross the link between the machines; a node that cannot fetch it (no access
     to the repository, a fork-only remote) gets the whole tree. `npm ci` or `uv sync` runs there when
     the lock file changed, once per repository (its worktrees share it), and each node slot keeps
     the last three installed trees by manifest, so a branch on an earlier lock gets its tree (and the
     type checker's incremental state inside it) back without a reinstall. This worktree's
     `node_modules/.tmp` (where tsc keeps its build info in a Vite TypeScript setup) replaces the
     slot's before the check, so tsc continues from this branch, not from the last branch the slot
     checked. tsc on macOS writes its build info with lowercased paths, which tsc on Linux does not
     match, so the node renames each path to its real case first (a portal type check on a Linux node:
     143 s with the build info as macOS wrote it, 56 s with the paths renamed). The output streams back
     and the exit code is the check's. Ports this machine's Docker containers publish are forwarded
     to the same ports on the node, so a test that needs the local database reaches it there too.
   - Where it goes: free tokens here first. A check that has to wait here takes a slot on the node
     with the largest share of its slots free as soon as one is free. Run times are not compared: they
     say how loaded a machine was, not how fast it is, so set what a slow node should take with
     `kinds=` and how much at once with `slots=`. A node that does not answer is
     skipped for two minutes, and a repository whose install fails on a node runs elsewhere for
     30 minutes; either way the check tries the next node, then the tokens here.
   - What stays here: commands that write files (`--fix`, `-u`, `--write`, coverage), checks that name a
     file git ignores (it does not go over), commits and pushes, e2e runs, and everything when no node is free.
7. Every run appends one line to `~/.cache/runner-pool/runs.jsonl`: where it ran, seconds waited and
   run, exit code, and why it stayed here. The log keeps the last week. `runner-pool --status --json` adds each node (host, slots,
   its runs, down or not, load), the log's path, and for each running run the file its output is
   redirected to (`log`), for a dashboard. A vitest run started through `vitest`, `npx vitest` or `npm test` gets a
   silent reporter next to its own, added through a preload so the output and the npm script line stay as they were,
   that keeps its finished test files in `~/.cache/runner-pool/progress-<pid>.json` (`progress` in the status).

Counting shares instead of measuring idle CPU is deliberate. Two sessions that both see six idle
cores start at the same moment and overload the machine; counted shares cannot double-book.
Kubernetes, the GNU make jobserver and Bazel admit work the same way.

</details>

## Use

You rarely type anything: the hook wraps heavy commands itself.

```
runner-pool -- npx vitest run            one command, argv form
runner-pool 'npm test && npm run lint'   one shell string
runner-pool --status                     who holds the tokens, load, free memory
runner-pool --status --json              the same as one JSON object for programs (a parallel runner reads tokens_free to decide how many units to start)
runner-pool --health [--json]            tokens in use, big runs queued and the longest wait, last hour's waits, node use
runner-pool --reap [--kill]              orphaned test workers older than 30 minutes
```

Settings and tuning are in [`skills/runner-pool/SKILL.md`](./skills/runner-pool/SKILL.md).
When changing the plugin itself, `RUNNER_POOL_BYPASS=1` in front of a command skips the check; the hook
refuses it anywhere but inside a checkout of this repository.

## Limits

- Programs started outside the wrapper (Docker containers, editors, a video call) are not
  counted. The memory gate is the backstop for those.
- Worker caps work for tools that read them. A tool that ignores them can use more than its share.
- Dev servers and watch mode (`--watch`, `test:watch`) never finish, so they are let through, not
  wrapped and not counted.
- The hook reads the command line, plus any shell script it runs (`bash <file>`, `sh -e <file>`,
  `./<file>` with a shell shebang): up to three levels deep, the first 256 KB of each. A sourced file
  (`source`, `.`) is not read, since those are mostly rc and env files.
  `npm run test` is caught because the script name says so, but a custom
  script name such as `npm run ci` is not either, and neither is a Python or Node script that starts
  tests itself.
- Commands passed through `xargs`, `watch` or `find -exec` are not caught.

## Tests

```
python3 -m unittest discover -s plugins/runner-pool/tests
```
