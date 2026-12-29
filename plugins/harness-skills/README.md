# harness-skills

**Five skills that raise what a coding agent hands you:** a bar for the apps you make yourself, a review gate before a draft PR goes ready, a design checklist before coding, references before building a new look, and a short retrospective that improves your setup instead of your code. Claude picks each one up when the situation fits, so you rarely type them.

## The skills

**app-must-haves** — the bar for apps, web services and games you make as your own product. Using it is fun, the look is redone until it holds up beside the best shipped products, a stranger can tell what it is for from the first screen, nothing needless is said, and interactions and technology start from the best that already exist. Claude reads it at every stage, from the idea to the release; when you say to ship, a short list of conditions replaces the open-ended look rounds. It stays out of company and team repos, whose own design and rules come first.

**ready-review** — the gate before a draft PR is marked ready. Three read-only reviews run in parallel: defects (Opus, or Codex when your own instructions ask for a second model family), standards and spec. One agent then fixes every finding it cannot refute with evidence, and a fresh reviewer checks only those fixes. Only open questions come back to you; with nothing open, the PR goes ready. The summary you get at the end reads like this example:

```
Reviewed at 4f2c1ab (defects: opus, standards, spec)
Fixed: 3 — empty list crashed the export, a missing permission check on the
       second entry point, a test whose mock could never fail
Refuted with evidence: 1
Open for you: 1 — keep the old CSV column order for the finance sheet,
              or switch to the new one? (recommended: keep)
```

**design-check** — a checklist distilled from repeated review findings, read before writing code from a design and again before a PR opens. It asks about dependency direction, where a shared guard lives, docs that must change with the code, every copy of a cause you fixed, looking at a screen you changed, the paths the change did not edit, fakes that match the real service, failure and empty states, and tests that claim only what they really check.

**show-first** — for a look you judge by eye (a new screen, an icon, store screenshots). Before building, Claude gathers references and shows you a few directions to pick from, instead of building one guess and polishing it. In your own app it then compares and fixes until the result meets app-must-haves.

**session-retro** — a one-turn retrospective, run right after a PR goes ready, before a handoff, or at the end of a session in which you corrected the agent. It counts a friction that comes back instead of listing it twice. It proposes changes to the agent's environment (rules, checks, shortcuts to the right file), never to the code, and saves them under `~/.claude/retro/` so a compacted conversation cannot lose them.

## Install

```
/plugin marketplace add https://github.com/SummerRiversound/awesome-claude-harness.git
/plugin install harness-skills@awesome-claude-harness
```

ready-review and show-first call skills from [mattpocock/skills](https://github.com/mattpocock/skills) (`code-review` and `prototype`), so install that marketplace too. ready-review uses the GitHub CLI (`gh`) to read the PR and mark it ready.

## License

MIT, see [`LICENSE`](../../LICENSE).
