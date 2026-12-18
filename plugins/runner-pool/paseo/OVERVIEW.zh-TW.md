# Runner Pool

多個 Claude Code 工作階段同時執行測試、型別檢查和建置時，每個工作階段都會盡量占滿所有核心：電腦當住，測試逾時，工作階段再重試，情況更糟。runner-pool Claude Code 外掛讓這些指令排隊、共用核心，並把大型檢查送到你能用 ssh 連線的其他電腦（節點）。

這個外掛在 Paseo 中呈現這一切：這台 Mac 和每個節點上哪些執行占著檢查槽位，佇列裡在等什麼、預計何時開始，以及過去一週的執行情況。處理程序、連接埠與服務、Docker 分頁，以及這台 Mac 的 CPU 和記憶體，沒有 runner-pool 也能用。

![概覽：兩個執行在等待，這台 Mac 的槽位和圖表，兩個槽位已滿的節點，以及附預計開始時間的佇列](https://raw.githubusercontent.com/SummerRiversound/awesome-claude-harness/runner-pool-paseo-v0.13.0/plugins/runner-pool/paseo/assets/overview.png)

## 設定

- 執行 Paseo 常駐程式的電腦上需要 [runner-pool](https://github.com/SummerRiversound/awesome-claude-harness/tree/main/plugins/runner-pool) Claude Code 外掛和 Python 3。runner-pool 本身的設定會提高 Claude Code 的 Bash 時間上限（`BASH_MAX_TIMEOUT_MS`），讓排隊的執行等待之後仍能跑完。
- Paseo 常駐程式在 macOS 上執行，節點執行 Linux。
- 排隊的是 Claude Code 工作階段執行的指令（透過 Claude Code 掛鉤）。Codex 等其他代理的指令不經過佇列，但仍會顯示在處理程序分頁中。
- 外掛會在 Claude Code 的外掛快取（設定了 `CLAUDE_CONFIG_DIR` 時在其下，否則在 `~/.claude`）和 PATH 中尋找 runner-pool。裝在別處時，把 `RUNNER_POOL_BIN` 設為它的路徑。找不到時，概覽會說明如何取得以及找過哪些位置。
- 節點寫在 `~/.config/runner-pool/nodes`（可用 `RUNNER_POOL_NODES` 指向別處），每行一個，格式為 `<ssh 主機> [slots=N] [workers=N]`；`runner-pool --add-node <ssh 主機>` 可新增一個。外掛每次取樣都會重新讀取這個檔案，增減節點不必重新啟動。

## 顯示內容

全部使用應用程式的語言：English、한국어、日本語、简体中文、繁體中文、Español、Português (Brasil)、Deutsch 或 Français。把指標移到長條或槽位上（觸控則輕點），可看到專案、指令、等待、執行時間和結果。

**概覽**

- 頂端一句話說明目前最重要的狀況，例如節點槽位空著卻有執行在等，或哪個節點沒有回應，並附上最近一小時的典型等待時間和在節點上執行的比例。
- 這台 Mac：目前的 CPU、記憶體、置換和磁碟（點按可看每核長條、記憶體組成、置換或磁碟區），被執行占用的檢查槽位，以及 3 分鐘、15 分鐘或 1 小時內的 CPU 和記憶體。
- 每個節點一張卡片：健康狀況、CPU 和記憶體、槽位，以及所選時段的 CPU。點按卡片會開啟該節點的完整面板。
- 依序排列的佇列、每個執行已等待的時間和預計開始時間：根據前面的執行通常要多久、哪個槽位先空出來算出一個範圍。執行中的槽位同樣顯示剩餘時間，底部的細條顯示進度（輸出中有資訊時用 pytest 的百分比或 vitest 已完成的測試檔數，否則依通常時間估算）。
- 每台機器最近 15 分鐘：等待為虛線，執行為長條，失敗的帶紅框。
- 在等待中的執行上按右鍵或長按可取消，在執行中的槽位上可停止。兩者都會再確認一次，送出前外掛會再檢查該處理程序仍是那次執行、屬於你，而且是 runner-pool 包裝程式。

**執行**：整份執行記錄（最多一週），可依機器、類型、結果和專案篩選，並在指令、專案和備註中搜尋。包括依機器分的各時段執行數、等待的 p50 和 p90、失敗、依類型和依專案的執行時間與等待、等待最久的執行，以及含完整指令的可排序表格。

![執行分頁：依機器每半小時的執行數、等待和失敗，以及依類型、依專案的統計和等待最久的執行](https://raw.githubusercontent.com/SummerRiversound/awesome-claude-harness/runner-pool-paseo-v0.13.0/plugins/runner-pool/paseo/assets/runs.png)

**處理程序**：這台 Mac 或某個節點的 CPU 和記憶體被誰使用，依 Paseo 代理（處理程序或其父處理程序環境中的 `PASEO_AGENT_ID`，只讀取這個值）、runner-pool 執行、Paseo、作業系統和其他區分。處理程序選單會說明它是什麼，並可停止它（先 TERM，被忽略後再 KILL），每次都要確認；Paseo、系統和其他使用者的處理程序不能停止。包裝程式已結束但測試或建置處理程序仍在執行的，會標為殘留，一個按鈕即可停止。

**連接埠與服務**：這台 Mac 或某個節點上有什麼在監聽、為誰工作、誰能連線。容器連接埠會標出容器名稱；runner-pool 透過 ssh 在這台 Mac 和節點之間轉送的連接埠兩邊都會標出。連接埠選單可開啟或複製 `localhost:<連接埠>`，或停止處理程序。

**Docker**：依 compose 專案分組的容器及其狀態、連接埠、CPU、記憶體和運作時間；記錄、啟動、停止、重新啟動和刪除；磁碟用量及可回收量，刪除已停止的容器或無標籤映像檔，以及依大小排列的映像檔。從不動磁碟區，也不執行 `prune -a`。這台 Mac 上引擎沒有執行時，有按鈕可開啟 Docker、OrbStack 或 Rancher Desktop。

## 讀取與送出

常駐程式端在畫面開啟時每 5 秒、只有側邊欄列時每 15 秒執行 `runner-pool --status --json`，並讀取 runner-pool 的執行記錄 `~/.cache/runner-pool/runs.jsonl`。查看圖表時每 5 秒、否則每 30 秒取樣這台 Mac 和每個節點；每個節點使用各自保持開啟的 ssh 連線，慢的節點不會拖慢其他節點。圖表歷史保存在常駐程式記憶體中，重新啟動後從空白開始。

它只執行 runner-pool、`ps`、`lsof`、`ss` 和 `docker`，不向任何地方送出資料。只對你取消或停止的執行、你操作的處理程序或容器送出訊號。只連線到節點檔案中的主機。
