# Heavy Run

Shows how the Claude Code sessions on this machine share its CPU through the heavy-run plugin.

## How it works

The daemon side runs `heavy-run --status --json` and reads the run log heavy-run keeps in `~/.cache/heavy-run/runs.jsonl`, every five seconds while the screen or the sidebar row is visible.

## Setup

Needs the heavy-run Claude Code plugin from awesome-claude-harness on the daemon machine (macOS or Linux). A remote node shows when `~/.config/heavy-run/remote` names one.

## What it shows

- This machine: tokens in use, the runs holding them, the queue, load and free memory.
- The remote node: slots in use, its runs, its load, and whether it is answering.
- The last hour: runs, how many ran on the node, how many stayed here because of the node, and the median wait.
- The last twenty runs with where they ran, how long they waited and ran, and their exit code.

It reads local files and runs heavy-run only; it sends nothing anywhere. Checking the node's load opens one ssh connection to it.
