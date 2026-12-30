# awesome-claude-harness

**One place to install a working Claude Code setup**, the skills and rules I use every day:

- Run many sessions without freezing your computer ([runner-pool](./plugins/runner-pool))
- See your GitHub reviews beside the prompt ([Review Inbox](https://github.com/SummerRiversound/review-inbox))
- Three reviews before a PR goes ready, and a retrospective that improves the setup over time
- References before building a new look, goal trees for big jobs
- Reports a person can read on the first pass

![license](https://img.shields.io/badge/license-MIT-555) ![works with](https://img.shields.io/badge/works%20with-Claude%20Code-2f8f5b)

## Easiest install: ask Claude

Paste this into Claude Code:

```
Install https://github.com/SummerRiversound/awesome-claude-harness by following its INSTALL.md
```

It asks which pieces you want, installs them, and sets up the starter rules. Agents: the steps are in [`INSTALL.md`](./INSTALL.md).

## What's inside

| Plugin | What it does |
|---|---|
| [`harness-skills`](./plugins/harness-skills) | **app-must-haves**: the bar for apps, web services and games you make yourself: fun first, a look redone until it holds up beside the best, a purpose clear at a glance, and a start from the best that already exists. **ready-review**: three reviews in parallel (defects on Opus, or Codex when you opt in; standards; spec) before a draft PR goes ready, then one agent fixes what it cannot refute and the fixes are reviewed again. **session-retro**: a one-turn retrospective that proposes changes to your setup, not your code. **show-first**: gathers references and shows you options before building a screen, icon or other look you judge by eye. **design-check**: a checklist distilled from repeated review findings (dependency direction, docs moving with code, tests that claim only real guarantees), run before coding and before a PR. |
| [`runner-pool`](./plugins/runner-pool) | Run many sessions at once without freezing the computer, and put your other machines to work: tests, type checks and builds queue for one pool of CPU tokens here and for slots on machines you attach over ssh (`runner-pool --add-node <host>`); worker counts follow the share, leftover test workers are stopped. In [Paseo](https://paseo.sh), see the queue and who is using the CPU with [Runner Pool](https://paseo.sh/plugins/summerriversound/runner-pool). |
| [`goal-tree`](https://github.com/SummerRiversound/goal-tree) | Before a big job, builds the goal tree with you: top goal, sub-goals, ordered milestones you can check. |
| [`human-readable-reports`](https://github.com/SummerRiversound/human-readable-reports) | Rules that make agent-written reports, PR bodies and docs readable on the first pass. |
| [`review-inbox`](https://github.com/SummerRiversound/review-inbox) | A drawer with your GitHub work: PRs waiting for your review, your PRs and your issues. |

All skills are model-invoked: Claude reaches for them when the situation fits, so you rarely type them.

## Install by hand

```
/plugin marketplace add https://github.com/SummerRiversound/awesome-claude-harness.git
/plugin install harness-skills@awesome-claude-harness
/plugin install runner-pool@awesome-claude-harness
/plugin install goal-tree@awesome-claude-harness
/plugin install human-readable-reports@awesome-claude-harness
/plugin install review-inbox@awesome-claude-harness
```

Install only the ones you want. `/plugin update` keeps them current.

Installed `heavy-run` before? It was renamed to `runner-pool`, and `/plugin update` keeps the old one at its last version. Remove it first with `/plugin uninstall heavy-run@awesome-claude-harness`; with both installed, a test or build command is wrapped by both hooks and queues in two separate pools.

## Works best with

These are other people's plugins the skills above lean on. Install them from their own repos:

| Plugin | Why |
|---|---|
| [mattpocock/skills](https://github.com/mattpocock/skills) | `ready-review` uses its `code-review`; `show-first` uses its `prototype`; also `tdd`, `grilling`, `diagnosing-bugs` |
| [ponytail](https://github.com/DietrichGebert/ponytail) | Smallest-change discipline and short replies |
| [interfaces](https://github.com/jakubkrehel/skills) | UI reviews (accessibility, layout, typography, color) |
| [fluent-korean](https://github.com/snflkd/fluent-korean) | Natural Korean output |
| [korean-report-skills](https://github.com/JangHyun-bin/korean-report-skills) | Sentence rules for Korean reports |
| [superpowers](https://github.com/obra/superpowers) | `receiving-code-review`: verify review feedback before applying it |

## Starter rules

[`templates/CLAUDE.md`](./templates/CLAUDE.md) is my global `~/.claude/CLAUDE.md` with the private and company lines removed, last regenerated from my own copy on 2026-12-18. Every skill it names comes from this marketplace or from mattpocock/skills.

1. Copy it to `~/.claude/CLAUDE.md` (or merge it into yours).
2. Replace `<이름>` with your name and `<your-github-account>` with your GitHub account.
3. Cut anything that does not fit how you work. The language section assumes you want answers in Korean; rewrite it if not. Rules that name a plugin you have not installed can be skipped.

## Support

If this setup saves you time, you can [buy me a coffee](https://ko-fi.com/riversound) ☕ — it helps keep the project going. Thank you!

<a href="https://ko-fi.com/riversound"><img src="https://ko-fi.com/img/githubbutton_sm.svg" alt="Support me on Ko-fi" height="36"></a>

## License

MIT, see [`LICENSE`](./LICENSE). The linked third-party plugins keep their own licenses.
