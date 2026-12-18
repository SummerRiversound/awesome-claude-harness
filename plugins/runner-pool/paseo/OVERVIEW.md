# Runner Pool

When several Claude Code sessions run tests, type checks and builds at once, each grabs every core it can: the computer stalls, tests time out and the sessions retry, which makes it worse. The runner-pool Claude Code plugin fixes that by queuing those commands so they share the cores, and by sending big checks to other computers you reach over ssh (its nodes).

This plugin shows that pool in Paseo: which runs hold the check slots on this Mac and on each node, what waits in the queue and when it should start, and how runs went over the last week. Its Processes, Ports & services and Docker tabs, and this Mac's CPU and memory, also work without runner-pool.

![The overview: two runs waiting, this Mac's slots and charts, two nodes with full slots, and the queue with when each run should start](https://raw.githubusercontent.com/SummerRiversound/awesome-claude-harness/runner-pool-paseo-v0.13.0/plugins/runner-pool/paseo/assets/overview.png)

## Setup

- The [runner-pool](https://github.com/SummerRiversound/awesome-claude-harness/tree/main/plugins/runner-pool) Claude Code plugin on the machine that runs the Paseo daemon, with Python 3. Its own setup raises Claude Code's Bash time limit (`BASH_MAX_TIMEOUT_MS`) so a queued run can wait and still finish.
- The Paseo daemon on macOS. Nodes run Linux.
- It queues what Claude Code sessions run, through a Claude Code hook. Commands from other agents, such as Codex, do not go through the queue, though they still show in the Processes tab.
- The plugin finds runner-pool in Claude Code's plugin cache (under `CLAUDE_CONFIG_DIR` when set, else `~/.claude`) or on PATH. Installed elsewhere, set `RUNNER_POOL_BIN` to its path. Without it, the overview says how to get it and which places it checked.
- Nodes are listed in `~/.config/runner-pool/nodes` (`RUNNER_POOL_NODES` points elsewhere), one per line as `<ssh host> [slots=N] [workers=N]`; `runner-pool --add-node <ssh host>` adds one. The plugin reads that file again on each sample, so a node added or removed shows without a restart.

## What it shows

Everything is in the app's language: English, 한국어, 日本語, 简体中文, 繁體中文, Español, Português (Brasil), Deutsch or Français. Hover a bar or slot (tap, on touch) for its project, command, wait, run time and result.

**Overview**

- One sentence on top saying what matters now, such as runs waiting while node slots sit free, or which node is not answering, with the typical wait and the share of runs on nodes over the last hour.
- This Mac: CPU, memory, swap and disk now (press one for per-core bars, the memory breakdown, swap or the volume), the check slots filled by the runs holding them, and CPU and memory over 3 minutes, 15 minutes or an hour.
- A card per node: its health, CPU and memory, its slots and CPU over the chosen range. Press a card to open that node's full panel.
- The queue in order, each run's wait so far, and when it should start: a range from how long the runs ahead of it usually take and which slots free first. A running slot shows its time left the same way, and a thin strip shows how far it is (from pytest's percentage or vitest's finished test files when the output says, else from its usual time).
- The last fifteen minutes per machine: a dotted line for each run's wait, then a bar for its run, red-edged when it failed.
- Right-click or hold a waiting run to cancel it, or a running slot to stop it. Both ask twice, and the plugin checks again that the process is still that run, is yours and is a runner-pool wrapper before it sends anything.

**Runs**: the whole run log (up to a week), with filters by machine, kind, result and project and a search over the command, project and note. Runs per time slot by machine, the wait p50 and p90, failures, run time and wait per kind and per project, the longest waits, and every run in a sortable table with its full command.

![The Runs tab: runs per half hour by machine, waits and failures, then by kind, by project and the longest waits](https://raw.githubusercontent.com/SummerRiversound/awesome-claude-harness/runner-pool-paseo-v0.13.0/plugins/runner-pool/paseo/assets/runs.png)

**Processes**: who uses the CPU and memory of this Mac or one node, split by Paseo agent (the `PASEO_AGENT_ID` in a process's environment or its parent's; only that id is read), runner-pool run, Paseo, the OS and the rest. A process's menu says what it is and can stop it (TERM, then KILL once TERM was ignored), each confirmed; Paseo, the system and other users' processes cannot be stopped. A run whose wrapper has exited but whose test or build processes still run shows as left over, with one button that stops them.

**Ports & services**: what listens on this Mac or one node, grouped by who it works for, with who can reach each port. Container ports name the container, and a port runner-pool forwards between this Mac and a node over ssh is marked on both sides. A port's menu opens or copies `localhost:<port>` or stops the process.

**Docker**: containers by compose project with state, ports, CPU, memory and uptime; logs, start, stop, restart and remove; disk use with what is reclaimable, removing stopped containers or untagged images, and images by size. Volumes are never touched and nothing runs `prune -a`. When the engine is down on this Mac, a button opens Docker, OrbStack or Rancher Desktop.

## What it reads and sends

The daemon side runs `runner-pool --status --json` and reads runner-pool's run log in `~/.cache/runner-pool/runs.jsonl`, every five seconds while the screen is open and every 15 seconds for the sidebar row alone. It samples this Mac and each node every five seconds while the charts are read and every 30 seconds otherwise, each node over its own kept-open ssh connection, so a slow node delays no other. The charts' history lives in the daemon's memory and starts empty after a restart.

It runs runner-pool, `ps`, `lsof`, `ss` and `docker` only, and sends nothing anywhere. It signals only a run you cancel or stop, or a process or container you act on. It connects only to hosts in the node file.
