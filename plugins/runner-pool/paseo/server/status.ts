import { execFile } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { hourSummary, type LoggedRun, parseRuns, type StatusView } from '../shared/status'
import { withEta } from '../shared/eta'
import { toSpans } from '../shared/view'
import { readTail, withProgress } from './progress'

const CACHE = join(homedir(), '.claude', 'plugins', 'cache', 'awesome-claude-harness', 'runner-pool')

/** RUNNER_POOL_BIN, else the newest installed runner-pool plugin's wrapper. */
export function runnerPoolPath(): string | null {
  if (process.env.RUNNER_POOL_BIN && existsSync(process.env.RUNNER_POOL_BIN)) return process.env.RUNNER_POOL_BIN
  if (!existsSync(CACHE)) return null
  const newest = readdirSync(CACHE)
    .filter(v => /^\d+\.\d+\.\d+$/.test(v) && existsSync(join(CACHE, v, 'scripts', 'runner-pool')))
    .sort((a, b) => a.split('.').map(Number).reduce((d, x, i) => d || x - Number(b.split('.')[i]), 0))
    .pop()
  return newest ? join(CACHE, newest, 'scripts', 'runner-pool') : null
}

function statusJson(bin: string): Promise<Record<string, any>> {
  return new Promise((resolve, reject) =>
    execFile(bin, ['--status', '--json'], { timeout: 20_000 }, (err, stdout) => (err ? reject(err) : resolve(JSON.parse(stdout)))))
}

/** The last ~200 KB of the run log, read from its end: enough for the recent list and the last hour. */
const tail = (path: string): string => readTail(path, 200_000)?.text ?? ''

const empty = (error: string): StatusView =>
  ({ now: Date.now(), mac: null, nodes: [], spans: [], hour: hourSummary([], Date.now()), error })

/** The view from `runner-pool --status --json` and the run log: each node as configured, every run on every node. */
export function toView(s: Record<string, any>, runs: LoggedRun[], now: number): StatusView {
  const nodes: Record<string, any>[] = s.nodes ?? []
  const view: StatusView = {
    now,
    mac: { cores: s.cores, tokens: s.tokens, used: s.tokens_in_use, load: s.load?.[0] ?? null, memFree: s.mem_free ?? null, lane: s.small_lane ?? 0 },
    nodes: nodes.map(n => ({ host: n.host, slots: n.slots, down: !!n.down, load: n.down ? null : (n.load?.[0] ?? null), cores: n.cores ?? null })),
    spans: toSpans(runs, {
      holders: s.holders ?? [], waiting: s.waiting ?? [],
      node: nodes.flatMap(n => (n.running ?? []).map((h: Record<string, any>) => ({ ...h, host: h.host ?? n.host }))),
    }, now),
    hour: hourSummary(runs, now),
    error: null,
  }
  return { ...view, spans: withEta(view, runs) }
}

const FRESH_MS = 3_000
let last: { at: number; view: Promise<StatusView> } | null = null

/** The status, shared by every read within three seconds, so the sidebar, the screen and other windows cost one run. */
export function loadStatus(): Promise<StatusView> {
  const now = Date.now()
  if (!last || now - last.at >= FRESH_MS) last = { at: now, view: readStatus() }
  return last.view
}

async function readStatus(): Promise<StatusView> {
  const bin = runnerPoolPath()
  if (!bin) return empty('runner-pool is not installed')
  try {
    const s = await statusJson(bin)
    const view = toView(s, parseRuns(tail(s.runs_log ?? join(homedir(), '.cache', 'runner-pool', 'runs.jsonl'))), Date.now())
    return { ...view, spans: await withProgress(view.spans, view.now) }
  } catch (e) {
    return empty(`runner-pool --status failed: ${(e as Error).message.slice(0, 200)}`)
  }
}
