# Changelog

Installed copies update only when `version` in `.claude-plugin/plugin.json` changes, so every
change to a file the Claude Code plugin ships (hook, script, skill, manifest, README) bumps it and
adds an entry here. The Paseo panel under `paseo/` has its own version in `paseo/paseo-plugin.json`.
Versions before 2.17.1 are in the git history.

## 2.21.0 — 2026-12-29
- A build or render that runs no tests (Gradle assemble, xcodebuild build, Unity, Blender, ffmpeg, `npm run build`)
  gets a lower priority, so on a full machine servers and apps go first. A local server stopped answering while
  builds and tests from several sessions kept every core busy. macOS uses its utility class, since there a niced
  process got as much CPU as any other. Tests keep their priority: starved of CPU, the ones that measure time fail.
  `RUNNER_POOL_LOW_BUILDS=0` turns it off.

## 2.20.3 — 2026-12-29
- A script whose steps queue one by one now stops what it left running with `&` when it ends, as a plain run always
  did. A dev server, or a check still running or waiting in the background, used to outlive the script. The same goes
  for a light step next to a check that ran on a node. To keep a server for later use, start it in a call that runs
  no check.

## 2.20.2 — 2026-12-29
- A wrapped command that the hook in `RUNNER_POOL_INNER_HOOK` did not answer for in time is denied, with a message to
  run it again. It went through unchecked, so a guard slowed down by a busy machine or a hung `git` protected nothing.
  The hook has 15 seconds for each wrapped command instead of 4 (`RUNNER_POOL_INNER_HOOK_LIMIT`).

## 2.20.1 — 2026-12-28
- `ffmpeg` that only joins or converts single pictures into one (`-i a.png -i b.png ... out.jpg`) starts at once. It
  counted as an encode, and a session sat for half an hour behind whole suites for a one-second call. Reading a video,
  numbered frames or a glob still queues.
- `pre-commit run <hook>` naming one scanner or linter (trivy, gitleaks, semgrep, prettier, eslint, ruff, markdownlint)
  takes 1 token instead of 3, so it uses the small-run lane. With `--all-files` only trivy and gitleaks do. Any other
  hook, and a run that names none, stays big.

## 2.20.0 — 2026-12-28
- More checks go to a node when they would wait here: ones called by path at the top of the repository
  (`node_modules/.bin/vitest run`, `.venv/bin/python -m pytest`), `uv run python -m pytest`, and checks piped into
  `grep`, `rg`, `sed`, `cut`, `sort`, `uniq`, `wc` or `tr`. The filters run here.
- A check that names a file git ignores stays here, since ignored files do not go over to the node.
- The hook has 60 seconds instead of 10. On an overloaded machine it ran out of time, and Claude Code then
  started the heavy command outside the pool, which loaded the machine further.

## 2.19.0 — 2026-12-24
- An app a script starts by its full path (Unity, `.venv/bin/pytest`) now queues when the script is named
  through a variable (`bash $S/test.sh`) or written by the same command. `bash` and `sh` called by name
  inside a wrapped command read the file once the shell has filled in its path; a script with such a step
  waits as one run, and other scripts keep queuing step by step.
- A script or app run directly through a variable set in the same command (`S=/x; $S/test.sh`) is read too.
- Git hooks started through `env bash` still never queue.
- A `runner-pool` call inside a wrapped script no longer waits for tokens its own run holds.

## 2.18.0 — 2026-12-24
- The hook now routes app builds, renders and encodes: Gradle variant tasks (`assembleDebug`,
  `bundleRelease`, `testDebugUnitTest`, `connectedDebugAndroidTest`), Unity with `-batchmode`,
  `xcodebuild`, `expo run:ios|android --no-bundler`, Blender with `-b` and `ffmpeg` encodes. Each
  takes a big share. Before, they started at once whatever else was running.
- `runner-pool -- blender -b ...` gets `-t N` and an `xcodebuild` build or test gets `-jobs N`, N being its tokens.
- Still unwrapped: `expo run:*` without `--no-bundler` (it stays open as the Metro server), ffmpeg
  probes, single frames and stream copies.

## 2.17.1 — 2026-12-18
- README: a screenshot, then install, the Bash timeout setting and a note for people who installed
  the old `heavy-run` name; the full description of the hook and the pool folds under
  "What it does".
- A listing icon.
