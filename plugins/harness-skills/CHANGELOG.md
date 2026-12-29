# Changelog

Installed copies update only when `version` in `.claude-plugin/plugin.json` changes, so every
change to a file in this plugin folder (a skill, the manifest, the README) bumps it and adds an
entry here. Versions before 1.10.2 are in the git history.

## 1.13.0 — 2026-12-29
- app-must-haves has six rules: the purpose is clear at a glance (fresh reviewers name it from the
  first screen alone), and nothing the viewer does not need is said. A new list,
  `references/screens.md`, covers settings, about, credits, copy and buttons on every screen.
- app-must-haves starts by checking whose repo it is, and stops there in a team, company or client repo.
- app-must-haves separates building from shipping. While you build, the look is still ranked and
  redone without a cap, against products fixed before the first round. Once you say to ship, five
  conditions decide instead of another ranking. An AI ranking never replaces your own look.
- app-must-haves checks before a release: every platform and every position a user can reach, the
  flaws of earlier builds, a reported broken screen on a real device, a name search, and a build the
  owner can try on their own device.
- design-check: a changed screen is looked at before it is called done, and one item you point at
  stands for the whole set it belongs to.
- session-retro also runs at the end of a session in which you corrected the agent, adds a date to
  a friction it has seen before instead of a new entry, and reports a repeat of an adopted change first.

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
