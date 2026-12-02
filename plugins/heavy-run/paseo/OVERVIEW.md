# Heavy Run

Shows how the Claude Code sessions on this machine share its CPU through the heavy-run plugin.

## How it works

The daemon side samples this Mac and the node every five seconds and keeps an hour, whether or not the screen is open; the node is read over one kept-open ssh connection (about 50 ms a read).

The daemon side runs `heavy-run --status --json` and reads the run log heavy-run keeps in `~/.cache/heavy-run/runs.jsonl`, every five seconds while the screen or the sidebar row is visible.

## Setup

Needs the heavy-run Claude Code plugin from awesome-claude-harness on the daemon machine (macOS or Linux). A remote node shows when `~/.config/heavy-run/remote` names one.

## What it shows

In the app's language (English or Korean). Hover a bar or slot (tap, on touch) for its project, command, wait, run time and result.

- One sentence on top saying what matters now, such as runs waiting while node slots sit free.
- Four numbers: running, waiting, the typical wait and the share of runs on the node over the last hour.
- A card per machine, side by side for this Mac and the node: CPU, memory, swap and disk now (tap one for per-core bars, the memory breakdown, swap or the volume), the check slots filled by the runs holding them, and CPU and memory over 3 minutes, 15 minutes or an hour. Pointing at one chart moves a crosshair through all of them with the values at that moment.
- The queue in order, each run's wait as a bar.
- The last fifteen minutes per machine: a dotted line for each run's wait, then a bar for its run, red-edged when it failed.

The ten-minute history is kept by the daemon from the polls, so it starts empty after a restart.

It reads local files and runs heavy-run only; it sends nothing anywhere. Checking the node's load opens one ssh connection to it.
