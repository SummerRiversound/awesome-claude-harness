# Runner Pool

Shows how the Claude Code sessions on this machine share its CPU through the runner-pool plugin.

## How it works

The daemon side samples this Mac and every node every five seconds while the screen's charts are read, and every 30 seconds once nobody has read them for a minute. Each node is read over its own kept-open ssh connection (about 50 ms a read), on its own, so a slow or unreachable node delays none of the others.

The daemon side runs `runner-pool --status --json` and reads the run log runner-pool keeps in `~/.cache/runner-pool/runs.jsonl`, every five seconds while the screen is open and every 15 seconds for the sidebar row alone; reads within three seconds share one run.

## Setup

Needs the runner-pool Claude Code plugin from awesome-claude-harness on the daemon machine (macOS or Linux).

Nodes are the other computers runner-pool sends big checks to, any number of them: a desktop and two laptops can all be attached. They are listed in `~/.config/runner-pool/nodes` (`RUNNER_POOL_NODES` points elsewhere), one per line as `<ssh host> [slots=N] [workers=N]`; `runner-pool --add-node <ssh host>` adds one. The plugin reads that file again on each sample, so a node added or removed shows without a restart.

## What it shows

In the app's language: English, 한국어, 日本語, 简体中文, 繁體中文, Español, Português (Brasil), Deutsch or Français. Hover a bar or slot (tap, on touch) for its project, command, wait, run time and result.

- One sentence on top saying what matters now, such as runs waiting while node slots sit free, or which node is not answering.
- Four numbers: running, waiting, the typical wait and the share of runs on the nodes over the last hour.
- This Mac's panel: CPU, memory, swap and disk now (tap one for per-core bars, the memory breakdown, swap or the volume), the check slots filled by the runs holding them, and CPU and memory over 3 minutes, 15 minutes or an hour. Pointing at one chart moves a crosshair through all of them with the values at that moment.
- A compact card per node by its ssh host, up to four in a row (one on a phone): its health, CPU and memory now, its check slots (hover a slot for the run, right-click or hold it to cancel or stop) and CPU over the chosen range; a node that does not answer says so. Press a card to open that node's full panel, like this Mac's, under its row; press it again to close it. A single node opens by itself.
- The queue in order, each run's wait as a bar, and when it should start: a range from the likely time to a long one, from how long the runs ahead of it usually take (the same command in that project, else the same kind there, else the same kind anywhere) and from which tokens and node slots free first, the slots of every node that answers counted as one pool. A running slot shows its time left the same way; hover for what the guess rests on. A thin strip along the bottom of a running slot shows how far it is: solid when its output says so (pytest's percentage, or vitest's finished test files against the files the run covers, read from the file the command writes its output to), faint when it is only the time so far against the usual time. For a vitest run, runner-pool adds a silent reporter of its own next to the run's own reporters, which counts finished test files whatever reporter the session sees; a run whose reporters it cannot tell (its config sets them, or it starts through pnpm or yarn) shows the time-based strip.
- The last fifteen minutes per machine: a dotted line for each run's wait, then a bar for its run, red-edged when it failed.
- Right-click or hold a waiting run in the queue (or its ⋯ button) to cancel it, or a running slot to stop it; both ask twice. The plugin checks again at that moment that the process is still that run, is yours and is a runner-pool wrapper before it sends anything.

The Runs tab reads the whole run log (up to a week) every 30 seconds while it is open:

- Filters by machine (this Mac or any node), kind, result and project, and a search over the command, project and note; every chart and list follows them.
- Runs per time slot split by machine (this Mac in grey, each node in its own colour in the node file's order), the wait p50 and p90, and failures, with one crosshair across the three charts.
- Run time and wait per kind and per project (sortable), and the longest waits.
- Every run in a sortable table; press one for its full logged command, folder, note and timings, and copy the command.

The ten-minute history is kept by the daemon from the polls, so it starts empty after a restart.

The Processes tab shows the processes of this Mac or of one node (picked by its ssh host), read every five seconds while the tab is open:

- Who is using the CPU and the memory, as two bars split by Paseo agent (the `PASEO_AGENT_ID` in a process's environment or its parent's; only that id is read), runner-pool run (its kind and project, and the agent that started it), Paseo, the OS and the rest. Hover a part for its top processes; press it to filter the table.
- The processes: sortable columns, search by name, command or PID, filter chips, 50 rows at a time.
- A process's menu (press, right-click or long-press): what it is (its owner, whether it is starting up, bursting, busy all along or holding memory, and whether it has left its agent's tree), stop with TERM, and force stop with KILL once TERM was ignored. Each asks to confirm; Paseo itself, the system and other users' processes cannot be stopped. The daemon checks again, at that moment, that the PID is still the same process.
- A run whose runner-pool wrapper has exited but whose test or build processes are still running shows as left over, with one button that stops them.

The Ports & services tab shows what listens on this Mac or one node, read every five seconds while the tab is open:

- Running apps: each listener grouped by who it works for (agent, runner-pool run, container, Paseo, the system), its ports as chips coloured by who can reach them (every interface, one interface, or this machine only).
- Every port in a sortable table with search and a scope filter; IPv4 and IPv6 binds of one process are one row. A container's published port names the container; a port runner-pool forwards between this Mac and a node over ssh is marked on both sides.
- A port's menu: open or copy `localhost:<port>`, what the process is, and stop it, with the same confirm and checks as the Processes tab.

The Docker tab shows the containers, disk use and images of this Mac or one node, every ten seconds while open:

- Containers grouped by compose project (Testcontainers and hand-started ones apart), with state, image, published ports (press one to see it in Ports), CPU, memory and uptime.
- A container's menu: logs (last 200 lines, copy, refresh), start, stop, restart, remove a stopped one; the daemon checks at that moment that the id still names the container you saw.
- Disk use per kind with what is reclaimable, removing stopped containers or untagged images, and the images by size with untagged ones flagged. Volumes are never touched and nothing runs `prune -a`.
- When the engine is down on this Mac, a button opens Docker, OrbStack or Rancher Desktop, whichever is installed. `docker` is looked up on PATH and in the usual install places.

It reads local files and runs runner-pool, `ps`, `lsof`, `ss` and `docker` only; it sends nothing anywhere, and signals only a run you cancel or stop or a process you stop. Checking a node opens one ssh connection to it, which also carries the stop signals you confirm; it only connects to hosts in the node file.
