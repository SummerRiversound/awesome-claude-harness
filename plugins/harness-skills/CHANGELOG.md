# Changelog

Installed copies update only when `version` in `.claude-plugin/plugin.json` changes, so every
change to a file in this plugin folder (a skill, the manifest, the README) bumps it and adds an
entry here. Versions before 1.10.2 are in the git history.

## 1.12.0 — 2026-12-26
- New skill app-must-haves: the bar for apps, web services and games you make as your own product.
  Fun comes first, the look is redone until it holds up beside the best shipped products, and
  interactions and technology start from the best that already exist. It stays out of company,
  team and client repos.
- show-first follows it in your own apps: more top products as references, and compare-and-fix
  rounds that go on until the bar is met. The 2-round cap stays everywhere else, and so does the
  one wait for your pick.
- design-check holds a design for your own app against it before the first line of code.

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
