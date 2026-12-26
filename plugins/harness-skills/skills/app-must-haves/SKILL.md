---
name: app-must-haves
description: "The bar for apps, web services and games the user makes as their own product: fun first, a look redone until it holds up beside the best shipped products, interactions and technology that start from the best that already exist. Read it before any stage of that work, even when only one stage is asked for: idea, plan or spec (기획), design, building a screen (화면 만들기), polish, reviewing a screen or a build (화면 검토, 출시해도 돼?), release. Not for company, team or client repos, whose own design and rules come first, and not for internal scripts, CLIs or libraries."
---

# App must-haves

Four rules that come before every other quality rule when the user makes their own app, web service or game. A build that passes every test and misses one of these is not done.

1. **Using it is fun.** This matters most. The fun sits in the act the user repeats, not only on a result screen. What form it takes follows the app and the times: game juice, things pouring out, numbers and collections that grow, surprise, playing with friends.
2. **The look is top-tier, and you repeat until it is.** Nothing that reads as a prototype, a mockup or AI-made ships.
3. **Usability copies the best and mixes them.** The best interactions, and the rules behind them, already exist. Take them from several top products; do not invent one from a hunch or settle on the first one or two you think of.
4. **Do not reinvent the wheel.** Start level with the best existing features, technology, design and structure, then improve on it, then mix in what is the user's own. Being different for its own sake makes things worse, and copying is a starting point, never the result.

## At each stage

Start from whichever stage the task is in. When an earlier stage left nothing to work from, do its row first, at the size the task needs.

| Stage | Do |
|---|---|
| Plan | Name the one act users repeat most and three different kinds of fun it could carry; choose one and say why. Name at least five top products to start from, what to take from each, and what their low reviews complain about. Put the look and the fun in the first version's scope, never under "later". |
| Design | Collect real screens of those products, with links. For each interaction (tap, drag, undo, first run, empty, waiting, paying, sharing) write down whose version you start from and why it is the best. |
| Build | Use the platform's own features and widely used, maintained libraries before writing your own; check the licence allows a shipped product. Build the repeated act first, with its motion, feedback and sound. |
| Review | Judge the four rules first, then bugs. Run the real thing and use it; reading code cannot tell whether it is fun. Name what reads as a prototype or AI-made, and the top product each weak spot should be measured against. A miss on any of the four means "not ready". |
| Release | Hold the icon, store images, empty, error, loading and payment screens to the same bar. No placeholder text or art is left. |

## Fun

- Something fun happens within the first ten seconds, and something is still different the tenth time.
- Make two or three moving versions of the repeated act and compare them; pick what fits instead of adding them all.
- Never slow down a frequent action for an effect: a tap skips it. Follow reduced motion and mute.
- No betting, and no paid random draws.
- Keep the fun part separate enough to swap when tastes change.

## Repeating until the look is right

A round: capture the running screens and motion → have a fresh reviewer, one who saw no earlier round, rank them mixed in with the real screens of the top products, without being told which is ours → fix the three weakest things.

- **Pass:** two rounds in a row where ours is not ranked the weakest and nobody says prototype, mockup or AI-made.
- **There is no cap on these rounds.** A round limit written elsewhere for loops or taste does not apply to the look of the user's own app. What stops endless polishing instead: after three rounds without improvement, drop the current direction and start again from a different top product.
- Limits on money, usage and time, and a stop the user set, still hold. Reaching one ends the run, not the standard: report "not at the bar yet", with what is still weakest and where to resume. Never report it as a pass.
- An AI reviewer is not a person. Say "passed our check", never "users love it"; the user gives the final verdict on taste and fun.

## Borrowing without stealing

1. **Level:** rebuild the best version's behaviour until yours is as good side by side: timing, spring, finger tracking, target size.
2. **Better:** fix what its users complain about.
3. **Yours:** add the user's own scene, art and voice, and what you took from other top products.

- Keep proven layouts, names of common actions, order and motion. Change one only because the new one is better, and say how.
- Never take names, logos, characters, art, sound, text or code without a licence. If a first-time viewer could mistake the result for the original's maker, add more of steps 2 and 3 instead of twisting step 1.
- Keep one line per interaction in the project's docs: what, taken from where (link), why it is the best, what changed.

## When rules disagree

For this work these four win over general habits such as "smallest change", "no new dependency", "write it yourself", "make it original" and "design later". The smallest change is still right for a bug fix and for code nobody sees.

They never loosen security, privacy, accessibility, licences, spending, store rules, or asking before something hard to undo. In a company, team or client repo, that repo's design and rules come first and this skill stays out.
