---
name: app-must-haves
description: "The bar for apps, web services and games the user makes as their own product: fun first, a look redone until it holds up beside the best shipped products, a purpose clear at a glance, no needless text, interactions and technology that start from the best that already exist. Read it before any stage of that work, even when only one stage is asked for: idea, plan or spec (기획), design, building a screen (화면 만들기), polish, reviewing a screen or a build (화면 검토, 출시해도 돼?), release. Not for company, team or client repos, whose own design and rules come first, and not for internal scripts, CLIs or libraries."
---

# App must-haves

First check whose repo this is: its README, CLAUDE.md or CODEOWNERS, and who else commits. If it belongs to a company, a team or a client, stop reading here and follow that repo's own design and rules.

Six rules that come before every other quality rule when the user makes their own app, web service or game. A build that passes every test and misses one of these is not done. Once the user says to ship, the five shipping conditions below decide instead.

1. **Using it is fun.** This matters most. The fun sits in the act the user repeats, not only on a result screen. What form it takes follows the app and the times: game juice, things pouring out, numbers and collections that grow, surprise, playing with friends.
2. **The look is top-tier, and you repeat until it is.** Nothing that reads as a prototype, a mockup or AI-made ships.
3. **Usability copies the best and mixes them.** The best interactions, and the rules behind them, already exist. Take them from several top products; do not invent one from a hunch or settle on the first one or two you think of.
4. **Do not reinvent the wheel.** Start level with the best existing features, technology, design and structure, then improve on it, then mix in what is the user's own. Being different for its own sake makes things worse, and copying is a starting point, never the result.
5. **It is clear at a glance what this is for.** Before anyone is asked whether it looks good, show five fresh reviewers only the first screen (or the first five seconds of a video), with no explanation, and have each write what it is and why someone would use it. Write the intended sentence down first and do not change it afterwards; four of five must match.
6. **Say nothing the viewer does not need.** On screens, videos, store pages and web pages, drop explanations of the obvious, reassurances and apologies such as "example", "prototype" or "results may differ". Keep once, where needed, what law or a store requires (including AI disclosure), safety notices, price and supported devices. Never claim a feature or a number that does not exist.

## At each stage

Start from whichever stage the task is in. When an earlier stage left nothing to work from, do its row first, at the size the task needs.

| Stage | Do |
|---|---|
| Plan | Start with who uses it, when and why, and whether it is meant to earn money or to make the maker known. Name the one act users repeat most and three different kinds of fun it could carry; choose one and say why. Name at least five top products to start from, what to take from each, and what their low reviews complain about. Put the look and the fun in the first version's scope, never under "later". Search the target stores for a name before proposing it; an empty result is searched again with other words. |
| Design | Collect real screens of those products, with links. For each interaction (tap, drag, undo, first run, empty, waiting, paying, sharing) write down whose version you start from and why it is the best. |
| Build | Use the platform's own features and widely used, maintained libraries before writing your own; check the licence allows a shipped product. Build the repeated act first, with its motion, feedback and sound. |
| Review | Judge the six rules first, then bugs. Run the real thing and use it; reading code cannot tell whether it is fun. Run every platform it ships on, and look from every position and state a user can reach. Check zoomed-in against the flaws found in earlier builds. Reproduce a reported broken screen on the shipped build or a real device before naming a cause. Walk every screen with [references/screens.md](references/screens.md) until nothing breaks it. Name what reads as a prototype or AI-made, and the top product each weak spot should be measured against. A miss on any of them means "not ready", unless the user has said to ship and the shipping conditions hold. |
| Release | Hold the icon, store images, empty, error, loading and payment screens to the same bar. No placeholder text or art is left. Put the build where the owner can try it on their own device (a tester group or a preview link) before calling it ready; uploading to a store's tester track or an update channel still needs its own approval. |

## Fun

- Something fun happens within the first ten seconds, and something is still different the tenth time.
- Make two or three moving versions of the repeated act and compare them; pick what fits instead of adding them all.
- Never slow down a frequent action for an effect: a tap skips it. Follow reduced motion and mute.
- No betting, and no paid random draws.
- Keep the fun part separate enough to swap when tastes change.

## Repeating until the look is right

Pick the products you compare against before the first round, write them down and keep them: raising the opponent every round never ends.

A round: capture the running screens and motion → have a fresh reviewer, one who saw no earlier round, rank them mixed in with the real screens of the top products, without being told which is ours → fix the three weakest things.

- **Pass:** two rounds in a row where ours is not ranked the weakest and nobody says prototype, mockup or AI-made.
- **There is no cap on these rounds while you build.** A round limit written elsewhere for loops or taste does not apply to the look of the user's own app. What stops endless polishing instead: after three rounds without improvement, drop the current direction and start again from a different top product; the products you rank against stay the same.
- **When the user says to ship**, stop opening ranking rounds, keep the best build so far, and ship once all five hold: four of five fresh reviewers say what it is and why; at most one of five calls it a prototype or AI-made; no broken, money, privacy or data-loss flaw is left; all tests pass; no needless text remains. Fix what fails and check again. Report it as shipped on these conditions, not as top-tier. The user's word to ship does not cover a step that needs its own approval, such as paying or submitting to a store.
- Limits on money, usage and time, and a stop the user set, still hold. Reaching one ends the run, not the standard: report "not at the bar yet", with what is still weakest and where to resume. Never report it as a pass.
- A ranking by AI reviewers is a filter for weak spots. It never stands in for the user's own look at the running screens.
- An AI reviewer is not a person. Say "passed our check", never "users love it"; the user gives the final verdict on taste and fun.

## Borrowing without stealing

1. **Level:** rebuild the best version's behaviour until yours is as good side by side: timing, spring, finger tracking, target size.
2. **Better:** fix what its users complain about.
3. **Yours:** add the user's own scene, art and voice, and what you took from other top products.

- Keep proven layouts, names of common actions, order and motion. Change one only because the new one is better, and say how.
- Never take names, logos, characters, art, sound, text or code without a licence. If a first-time viewer could mistake the result for the original's maker, add more of steps 2 and 3 instead of twisting step 1.
- Keep one line per interaction in the project's docs: what, taken from where (link), why it is the best, what changed.

## When rules disagree

For this work these six win over general habits such as "smallest change", "no new dependency", "write it yourself", "make it original" and "design later". The smallest change is still right for a bug fix and for code nobody sees.

They never loosen security, privacy, accessibility, licences, spending, store rules, or asking before something hard to undo. In a company, team or client repo, that repo's design and rules come first and this skill stays out.
