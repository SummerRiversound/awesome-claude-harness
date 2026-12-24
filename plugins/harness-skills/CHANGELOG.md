# Changelog

Installed copies update only when `version` in `.claude-plugin/plugin.json` changes, so every
change to a file in this plugin folder (a skill, the manifest, the README) bumps it and adds an
entry here. Versions before 1.10.2 are in the git history.

## 1.11.1 — 2026-12-24
- design-check asks for a failure table as a test when an entry point deletes for good or decides
  a permission: each outside call fails in turn (raises, raises after the write took effect, keeps
  failing for one target), and every row asserts that a success reply leaves nothing behind and
  that a failed read never passes the permission check. A prose list of failure paths does not
  replace it.

## 1.11.0 — 2026-12-22
- ready-review grades the diff against the user's own request first. The spec source now takes
  the user's words from the conversation (or the brief of an unattended run), the linked issue,
  and an `AB#` or Jira ticket's text before a spec file, and falls back to the PR
  body only when none exists, because the implementer wrote that body.
- The Defects reviewer runs on Opus by default. Codex runs it only when the user's own
  instructions ask for a second model family.

## 1.10.2 — 2026-12-18
- A README for the plugin: what each skill does, an example of ready-review's closing summary,
  and the companion plugin it needs.
- A listing icon.
