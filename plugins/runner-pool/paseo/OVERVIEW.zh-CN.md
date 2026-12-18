# Runner Pool

多个 Claude Code 会话同时运行测试、类型检查和构建时，每个会话都会尽量占满所有核心：电脑卡住，测试超时，会话再重试，情况更糟。runner-pool Claude Code 插件让这些命令排队，共享核心，并把大检查发到你能通过 ssh 访问的其他电脑（节点）上。

这个插件在 Paseo 中展示这一切：这台 Mac 和每个节点上哪些运行占着检查槽位，队列里在等什么、预计何时开始，以及过去一周的运行情况。进程、端口与服务、Docker 标签页以及这台 Mac 的 CPU 和内存，没有 runner-pool 也能用。

![概览：两个运行在等待，这台 Mac 的槽位和图表，两个槽位已满的节点，以及带预计开始时间的队列](https://raw.githubusercontent.com/SummerRiversound/awesome-claude-harness/runner-pool-paseo-v0.13.0/plugins/runner-pool/paseo/assets/overview.zh-CN.png)

## 设置

- 运行 Paseo 守护进程的电脑上需要 [runner-pool](https://github.com/SummerRiversound/awesome-claude-harness/tree/main/plugins/runner-pool) Claude Code 插件和 Python 3。runner-pool 自身的设置会提高 Claude Code 的 Bash 时间上限（`BASH_MAX_TIMEOUT_MS`），这样排队的运行等待之后仍能跑完。
- Paseo 守护进程运行在 macOS 上，节点运行 Linux。
- 排队的是 Claude Code 会话运行的命令（通过 Claude Code 钩子实现）。Codex 等其他代理的命令不经过队列，但仍会显示在进程标签页中。
- 插件会在 Claude Code 的插件缓存（设置了 `CLAUDE_CONFIG_DIR` 时在其下，否则在 `~/.claude`）和 PATH 中查找 runner-pool。装在别处时，把 `RUNNER_POOL_BIN` 设为它的路径。找不到时，概览会说明如何获取以及查找过哪些位置。
- 节点写在 `~/.config/runner-pool/nodes`（可用 `RUNNER_POOL_NODES` 指向别处）中，每行一个，格式为 `<ssh 主机> [slots=N] [workers=N]`；`runner-pool --add-node <ssh 主机>` 可添加一个。插件每次采样都会重新读取该文件，增删节点无需重启。

## 显示内容

全部使用应用的语言：English、한국어、日本語、简体中文、繁體中文、Español、Português (Brasil)、Deutsch 或 Français。把指针移到条或槽位上（触屏则轻点），可看到项目、命令、等待、运行时间和结果。

**概览**

- 顶部一句话说明当前最重要的情况，例如节点槽位空着却有运行在等，或哪个节点没有响应，并附上最近一小时的典型等待时间和在节点上运行的比例。
- 这台 Mac：当前的 CPU、内存、交换和磁盘（点击可看每核条形、内存构成、交换或卷），被运行占用的检查槽位，以及 3 分钟、15 分钟或 1 小时内的 CPU 和内存。
- 每个节点一张卡片：健康状况、CPU 和内存、槽位，以及所选时段的 CPU。点击卡片打开该节点的完整面板。
- 按顺序排列的队列、每个运行已等待的时间和预计开始时间：根据前面的运行通常耗时多久、哪个槽位先空出来算出一个范围。运行中的槽位同样显示剩余时间，底部的细条显示进度（输出中有信息时用 pytest 的百分比或 vitest 已完成的测试文件数，否则按通常耗时估算）。
- 每台机器最近 15 分钟：等待为虚线，运行为条，失败的带红边。
- 右键或长按等待中的运行可取消，右键或长按运行中的槽位可停止。两者都会二次确认，发送前插件会再次检查该进程仍是那次运行、属于你、并且是 runner-pool 包装进程。

**运行**：整份运行日志（最多一周），可按机器、类型、结果和项目筛选，并在命令、项目和备注中搜索。包括按机器分的各时段运行数、等待的 p50 和 p90、失败、按类型和按项目的运行时间与等待、等待最久的运行，以及含完整命令的可排序表格。

![运行标签页：按机器每半小时的运行数、等待和失败，以及按类型、按项目的统计和等待最久的运行](https://raw.githubusercontent.com/SummerRiversound/awesome-claude-harness/runner-pool-paseo-v0.13.0/plugins/runner-pool/paseo/assets/runs.zh-CN.png)

**进程**：这台 Mac 或某个节点的 CPU 和内存被谁使用，按 Paseo 代理（进程或其父进程环境中的 `PASEO_AGENT_ID`，只读取这个值）、runner-pool 运行、Paseo、操作系统和其他划分。进程菜单会说明它是什么，并可停止它（先 TERM，被忽略后再 KILL），每次都需确认；Paseo、系统和其他用户的进程不能停止。包装进程已退出但测试或构建进程仍在运行的，会标为残留，一个按钮即可停止。

**端口与服务**：这台 Mac 或某个节点上有什么在监听、为谁工作、谁能访问。容器端口标出容器名；runner-pool 通过 ssh 在这台 Mac 和节点之间转发的端口两边都会标出。端口菜单可打开或复制 `localhost:<端口>`，或停止进程。

**Docker**：按 compose 项目分组的容器及其状态、端口、CPU、内存和运行时长；日志、启动、停止、重启和删除；磁盘占用及可回收量，删除已停止的容器或无标签镜像，以及按大小排列的镜像。从不动卷，也不运行 `prune -a`。这台 Mac 上引擎未运行时，有按钮可打开 Docker、OrbStack 或 Rancher Desktop。

## 读取与发送

守护进程一侧在屏幕打开时每 5 秒、仅有侧边栏行时每 15 秒运行 `runner-pool --status --json`，并读取 runner-pool 的运行日志 `~/.cache/runner-pool/runs.jsonl`。查看图表时每 5 秒、否则每 30 秒采样这台 Mac 和每个节点；每个节点使用各自保持打开的 ssh 连接，慢的节点不会拖慢其他节点。图表历史保存在守护进程内存中，重启后从空开始。

它只运行 runner-pool、`ps`、`lsof`、`ss` 和 `docker`，不向任何地方发送数据。只向你取消或停止的运行、你操作的进程或容器发送信号。只连接节点文件中的主机。
