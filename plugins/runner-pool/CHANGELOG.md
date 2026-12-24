# Changelog

Installed copies update only when `version` in `.claude-plugin/plugin.json` changes, so every
change to a file the Claude Code plugin ships (hook, script, skill, manifest, README) bumps it and
adds an entry here. The Paseo panel under `paseo/` has its own version in `paseo/paseo-plugin.json`.
Versions before 2.17.1 are in the git history.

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
