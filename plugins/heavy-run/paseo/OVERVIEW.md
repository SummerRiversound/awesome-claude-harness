# Heavy Run

Shows how the Claude Code sessions on this machine share its CPU through the heavy-run plugin.

## How it works

The daemon side runs `heavy-run --status --json` and reads the run log heavy-run keeps in `~/.cache/heavy-run/runs.jsonl`, every five seconds while the screen or the sidebar row is visible.

## Setup

Needs the heavy-run Claude Code plugin from awesome-claude-harness on the daemon machine (macOS or Linux). A remote node shows when `~/.config/heavy-run/remote` names one.

## What it shows

Pictures first; tap any block or bar for its command, where it ran, how long it waited and ran, and its exit code.

- Four numbers: runs going now, runs waiting, the median wait and the share of runs on the node over the last hour.
- A card per machine: CPU demand (load over cores, with a mark at 100 %), a cell per token or node slot coloured by what holds it, and the last ten minutes of demand.
- The queue: a block per waiting run, as wide as the tokens it needs.
- The last fifteen minutes per machine: a dashed stretch for each run's wait, then a bar for its run, red-edged when it failed.

The ten-minute history is kept by the daemon from the polls, so it starts empty after a restart.

It reads local files and runs heavy-run only; it sends nothing anywhere. Checking the node's load opens one ssh connection to it.
